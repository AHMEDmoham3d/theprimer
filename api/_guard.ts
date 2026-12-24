import type { VercelRequest } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

export const isUuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export function serverDb() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Server database configuration is missing');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// Every paid endpoint must verify both the session and ownership. Never trust
// a localStorage student id, a client-supplied name, or an anonymous JWT alone.
export async function authorizeStudent(
  req: VercelRequest,
  kind: 'chat' | 'transcribe' | 'tts',
  options: { reserve?: boolean } = {}
) {
  const db = serverDb();
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return { status: 401, error: 'سجّل دخولك الأول عشان تكمل.' } as const;
  const { data, error } = await db.auth.getUser(header.slice(7));
  if (error || !data.user) return { status: 401, error: 'جلسة الدخول انتهت. سجّل دخولك تاني.' } as const;
  const studentId = req.body?.studentId;
  if (!isUuid(studentId)) return { status: 400, error: 'حساب الطالب مطلوب.' } as const;
  const { data: student, error: studentError } = await db.from('students')
    .select('id,name,content_access_enabled').eq('id', studentId).eq('auth_user_id', data.user.id).maybeSingle();
  if (studentError) throw new Error('Cannot verify student ownership');
  if (!student) return { status: 403, error: 'الحساب ده مش مرتبط بجلسة دخولك. استخدم كود الدخول من الإدارة.' } as const;
  if (student.content_access_enabled === false) return { status: 403, error: 'الوصول للمحتوى متوقف. تواصل مع الإدارة.' } as const;
  // Speech is reserved where it is really spent, after the cache was checked:
  // replaying a line that was spoken before must not cost a student a request.
  if (options.reserve !== false) {
    const allowed = await reserveStudentQuota(studentId, kind);
    if (!allowed) return { status: 429, error: 'وصلت لحد الاستخدام اليومي. كمّل بكرة.' } as const;
  }

  return { status: 200, studentId: student.id as string, studentName: student.name as string } as const;
}

// The per-student allowance for one kind of call, counted by the day in Cairo.
export async function reserveStudentQuota(studentId: string, kind: 'chat' | 'transcribe' | 'tts') {
  const db = serverDb();
  const configured = Number(process.env.AI_DAILY_LIMIT || 30);
  const speech = Number(process.env.TTS_STUDENT_DAILY_LIMIT || 60);
  const limit = kind === 'chat'
    ? (Number.isInteger(configured) && configured > 0 ? configured : 30)
    : (Number.isInteger(speech) && speech > 0 ? speech : 60);
  const { data, error } = await db.rpc('stage0_reserve_ai_request', {
    p_student_id: studentId, p_kind: kind, p_limit: limit,
  });
  if (error) throw new Error('Cannot reserve AI quota');
  return data === true;
}

// The project's own speech budget, shared by every student and every lesson.
// A per-student limit is not a provider limit: without this, sixty students at
// sixty lines each all land on a quota of ten. Missing or unreadable settings
// fail closed — a quiet lesson is better than a spent account.
export async function ttsReserve(): Promise<boolean> {
  const configured = Number(process.env.TTS_DAILY_CAP || 10);
  const cap = Number.isInteger(configured) && configured > 0 ? configured : 10;
  const db = serverDb();
  const { data, error } = await db.rpc('tts_reserve', { p_cap: cap });
  if (error) throw new Error('Cannot reserve speech budget');
  return data === true;
}

// One line is spoken once. Whoever claims it first calls the provider; everyone
// else waits for that audio to land in the cache. A claim older than three
// minutes is dead and is cleared, so a crashed call cannot hold a line forever.
export async function ttsClaimInflight(id: string): Promise<boolean> {
  const db = serverDb();
  const stale = new Date(Date.now() - 180_000).toISOString();
  await db.from('tts_inflight').delete().lt('started_at', stale);
  const { data, error } = await db.from('tts_inflight').insert({ id }).select('id');
  if (error) {
    if ((error as { code?: string }).code === '23505') return false;
    throw new Error(error.message);
  }
  return Array.isArray(data) && data.length > 0;
}

export async function ttsReleaseInflight(id: string) {
  try {
    const db = serverDb();
    await db.from('tts_inflight').delete().eq('id', id);
  } catch {
    // A claim that outlives its call is cleared by the next claim.
  }
}

// Published list prices for the chat model we actually call, per 1M tokens.
// Source: https://console.groq.com/docs/models (openai/gpt-oss-120b, $0.33 in /
// $0.71 out). Overridable per deployment, but the default must be the real rate:
// a stale default silently under-reports every invoice.
export const AI_PRICE_IN_PER_M = 0.33;
export const AI_PRICE_OUT_PER_M = 0.71;

export function estimateCostUsd(promptTokens: number, completionTokens: number) {
  // Estimates from the published rate, not a billed total.
  const pin = Number(process.env.AI_PRICE_IN_PER_M) || AI_PRICE_IN_PER_M;
  const pout = Number(process.env.AI_PRICE_OUT_PER_M) || AI_PRICE_OUT_PER_M;
  return (promptTokens * pin + completionTokens * pout) / 1_000_000;
}

export async function recordUsage(input: {
  studentId: string | null; studentName: string; type: string; subject: string | null;
  promptTokens: number; completionTokens: number; model: string;
}) {
  const db = serverDb();
  const { error } = await db.rpc('stage0_record_ai_usage', {
    p_student_id: input.studentId, p_student_name: input.studentName,
    p_kind: input.type, p_subject: input.subject,
    p_tokens: input.promptTokens + input.completionTokens,
    p_cost: estimateCostUsd(input.promptTokens, input.completionTokens), p_model: input.model,
  });
  if (error) throw new Error('AI usage logging failed');
}
