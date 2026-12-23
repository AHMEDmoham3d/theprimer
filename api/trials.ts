import type {
  VercelRequest,
  VercelResponse,
} from '@vercel/node';

import {
  createClient,
  type SupabaseClient,
} from '@supabase/supabase-js';

import { createHash, randomBytes } from 'node:crypto';

import { recordUsage } from './_guard.js';
import { arabicServerError } from './_arabic-error.js';

// The trial is the product demo: one generated lesson, one single-use link.
// The link is consumed on entry, the session carries its own token so a refresh
// does not destroy the lesson, and every model call records what it cost.

const CHAT_MODEL = 'openai/gpt-oss-120b';
const MAX_COMPLETION_TOKENS = 2400;
const MAX_REPORT_TOKENS = 1200;
const MAX_MESSAGE_CHARS = 1500;
const MAX_HISTORY_MESSAGES = 24;

// A trial session cannot run up a silent bill: once the cap is reached the
// session stops taking turns and the report is written.
const SESSION_TOKEN_CAP = Math.max(
  6000,
  Number(process.env.TRIAL_SESSION_TOKEN_CAP) || 24000
);
const MAX_TURNS = Math.max(6, Number(process.env.TRIAL_MAX_TURNS) || 40);

type Action =
  | 'create_lesson'
  | 'list_lessons'
  | 'revoke_lesson'
  | 'open'
  | 'resume'
  | 'chat'
  | 'finish';

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

type GroqResult = {
  text: string;
  promptTokens: number;
  completionTokens: number;
  model: string;
};

function sendError(res: VercelResponse, status: number, message: string) {
  return res.status(status).json({ error: message });
}

function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(Boolean);
}

function serviceDb(): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error('Server database configuration is missing.');
  }

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function requireAdmin(
  req: VercelRequest,
  res: VercelResponse
): Promise<{ userId: string; email: string } | null> {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const header = req.headers.authorization || '';

  if (!url || !key) {
    sendError(res, 500, 'إعدادات الخادم ناقصة.');
    return null;
  }

  if (!header.startsWith('Bearer ')) {
    sendError(res, 401, 'سجّل دخول الأدمن الأول.');
    return null;
  }

  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await db.auth.getUser(header.slice(7));

  if (error || !data.user?.email) {
    sendError(res, 401, 'جلسة الدخول انتهت. سجّل الدخول تاني.');
    return null;
  }

  const email = data.user.email.toLowerCase();
  const allowed = adminEmails();

  if (allowed.length > 0 && !allowed.includes(email)) {
    sendError(res, 403, 'الحساب ده مش من إدارة The Primer.');
    return null;
  }

  return { userId: data.user.id, email };
}

function parseJson(text: string): Record<string, unknown> {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(item => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean)
    .slice(0, 12);
}

async function callModel(
  messages: ChatMessage[],
  maxTokens: number
): Promise<GroqResult> {
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    throw new Error('مفتاح الموديل مش مضبوط على الخادم (GROQ_API_KEY).');
  }

  const response = await fetch(
    'https://api.groq.com/openai/v1/chat/completions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: CHAT_MODEL,
        messages,
        temperature: 0.5,
        max_completion_tokens: maxTokens,
        response_format: { type: 'json_object' },
        stream: false,
      }),
    }
  );

  const data = (await response.json().catch(() => null)) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    model?: string;
    error?: { message?: string };
  } | null;

  if (!response.ok) {
    throw new Error(
      data?.error?.message || 'الموديل مش راضي يرد. جرّب تاني.'
    );
  }

  const text = data?.choices?.[0]?.message?.content || '';

  if (!String(text).trim()) {
    throw new Error('رد فاضي من الموديل.');
  }

  return {
    text: String(text),
    promptTokens: Number(data?.usage?.prompt_tokens) || 0,
    completionTokens: Number(data?.usage?.completion_tokens) || 0,
    model: String(data?.model || CHAT_MODEL),
  };
}

// Usage goes through the same recorder the rest of the app uses, so trial
// spending shows up in the invoices page without a second accounting path.
async function logUsage(input: {
  type: string;
  lessonName: string;
  subject: string | null;
  result: GroqResult;
}) {
  try {
    await recordUsage({
      studentId: null,
      studentName: `ترايل — ${input.lessonName}`,
      type: input.type,
      subject: input.subject,
      promptTokens: input.result.promptTokens,
      completionTokens: input.result.completionTokens,
      model: input.result.model,
    });
  } catch (error) {
    console.error('trial usage logging failed', error);
  }
}

// The explanation belongs to the lesson, not to the student who happened to
// open the first link: the same lesson asked for again reuses what was already
// generated and stored, and only the student's own answers are new.
function libraryToken(input: {
  curriculum: string;
  stage: string;
  term: string;
  language: string;
  lessonName: string;
  curriculumLessonId?: string;
}) {
  const curriculumLessonId = String(input.curriculumLessonId || '').trim();

  // A curriculum lesson has a stable id, so the explanation follows the lesson
  // itself and both doors read the same row.
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(curriculumLessonId)) {
    return `lib_${curriculumLessonId.toLowerCase()}`;
  }

  const key = [
    input.curriculum.trim().toLowerCase(),
    input.stage.trim().toLowerCase(),
    input.term.trim().toLowerCase(),
    input.language,
    input.lessonName.trim().toLowerCase().replace(/\s+/g, ' '),
  ].join('|');
  return `lib_${createHash('sha256').update(key).digest('hex').slice(0, 40)}`;
}

function termLabel(term: string): string {
  if (term === 'term2') return 'الترم التاني';
  if (term === 'full') return 'السنة كاملة';
  return 'الترم الأول';
}

function lessonBrief(row: Record<string, unknown>) {
  const content = (row.content || {}) as Record<string, unknown>;

  return {
    id: row.id,
    entry_token: row.entry_token,
    lesson_name: row.lesson_name,
    curriculum: row.curriculum,
    stage: row.stage,
    term: row.term,
    language: row.language,
    students_count: row.students_count,
    status: row.status,
    tokens_used: row.tokens_used,
    cost_usd: row.cost_usd,
    created_at: row.created_at,
    used_at: row.used_at,
    completed_at: row.completed_at,
    title: asString(content.title, asString(row.lesson_name)),
    objectives: asStringList(content.objectives),
    sections: Array.isArray(content.sections) ? content.sections : [],
    questions: Array.isArray(content.questions) ? content.questions : [],
    prerequisites: Array.isArray(row.prerequisites) ? row.prerequisites : [],
    estimated_minutes: estimateMinutes(content.segments),
  };
}

// A lesson's length is a fact of its own words: the voice runs about 630
// characters a minute, so the script says how long the lesson is before a
// single line is spoken.
function estimateMinutes(segments: unknown): number | null {
  if (!Array.isArray(segments)) return null;
  const chars = segments.reduce((total: number, segment) => {
    const say = (segment as { say?: unknown })?.say;
    return total + (typeof say === 'string' ? say.trim().length : 0);
  }, 0);
  return chars > 0 ? Math.round((chars / 630) * 10) / 10 : null;
}

function tutorSystemPrompt(row: Record<string, unknown>): string {
  const content = (row.content || {}) as Record<string, unknown>;
  const students = Number(row.students_count) || 1;
  const language = row.language === 'en' ? 'en' : 'ar';
  const prerequisites = Array.isArray(row.prerequisites)
    ? (row.prerequisites as string[]).join('، ')
    : '';
  const sections = Array.isArray(content.sections)
    ? (content.sections as Array<Record<string, unknown>>)
        .map(
          (section, index) =>
            `${index + 1}) ${asString(section.title)}: ${asString(
              section.explanation
            )}${section.example ? ` — مثال: ${asString(section.example)}` : ''}`
        )
        .join('\n')
    : '';
  const questions = Array.isArray(content.questions)
    ? (content.questions as Array<Record<string, unknown>>)
        .map(
          (q, index) =>
            `${index + 1}) ${asString(q.prompt)} — الإجابة: ${asString(
              q.answer
            )}`
        )
        .join('\n')
    : '';

  const audience =
    students === 1
      ? 'طالب واحد في جلسة فردية. خاطبه بصيغة المفرد وتابع تركيزه لحظة بلحظة.'
      : students <= 5
        ? `مجموعة من ${students} طلاب. اعمل منافسة شريفة: وجّه كل سؤال لطالب بالاسم أو الرقم، احسب نقط، وخلّي فيه حماس ونشاط.`
        : `${students} طالب — إنت واقف قدام فصل وأولياء أمور. اتعامل بأعلى كفاءة، خطاب واضح للفصل كله، نظّم التفاعل، وابادر دايمًا.`;

  return `إنت «المدرس الذكي» في Primer وبتدير جلسة تجربة لدرس واحد. مهمتك إنك تشرح وتتأكد إن الطالب فهم فعلًا، مش إنك تلخّص.

الدرس: ${asString(row.lesson_name)}
المنهج: ${asString(row.curriculum, 'غير محدد')} — ${asString(
    row.stage,
    'غير محدد'
  )} — ${termLabel(asString(row.term, 'term1'))} — اللغة: ${
    language === 'en' ? 'إنجليزي' : 'عربي'
  }
المتطلبات السابقة: ${prerequisites || 'مفيش'}

محتوى الدرس المعتمد (التزم بيه وماتخرجش عنه):
${sections || 'اشرح الدرس من عنوانه.'}

أسئلة التحقق الجاهزة:
${questions || 'جهّز أسئلتك بنفسك من الشرح.'}

الجمهور: ${audience}

قواعد الجلسة:
1. ابدأ فورًا: ترحيب في سطر، خطة الجلسة في ٣ نقط، وبعدين اشرح أول فكرة من محتوى الدرس نفسه. ممنوع تسأل الطالب «عايز تتعلم إيه؟» أو «عايز تبقى مميز في إيه؟» أو أي سؤال افتتاحي — إنت اللي بتشرح، هو اللي بيتعلم.
2. اشرح الفكرة كاملة الأول (٣ لـ ٥ جمل فيها المعلومة والمثال)، وبعدين اسأل سؤال تحقق واحد، ومتكملش قبل ما الطالب يرد.
3. لو الطالب سرح (رد قصير، خارج الموضوع، «مش فاهم» من غير محاولة): ارجع خطوة، اشرح بمثال تاني، واسأل سؤال أسهل.
4. لو الطالب كسل («قولي الإجابة»): متديش الإجابة. ادّي تلميح، ولو فضل كسل بسّط السؤال لأصغر خطوة.
5. لو الإجابة غلط: وضّح الغلط فين بالظبط، وادّي فرصة تانية قبل الشرح.
6. اربط بالمتطلبات السابقة: «إنت أخدت قبل كده ...».
7. إنت المبادر دايمًا. لو الطالب سكت، اسأل سؤال مباشر.
8. ممنوع تكتب الإجابة النهائية قبل ما الطالب يحاول.
9. خلي كل رد قصير (أقل من ١٢٠ كلمة) إلا لو بتشرح مثال جديد.
10. ${
    language === 'en'
      ? 'اكتب الردود بالإنجليزي.'
      : 'اكتب الردود بعربي مصري بسيط وواضح.'
  }

ارجع JSON بالمفاتيح دي بالظبط:
{"reply":"نص الرد للطالب","state":{"engagement":"focused|drifting|lazy","understanding":0,"mastered":[],"needs_review":[],"asked_question":true,"ready_to_finish":false}}`;
}

function reportSystemPrompt(row: Record<string, unknown>): string {
  const content = (row.content || {}) as Record<string, unknown>;
  const objectives = asStringList(content.objectives);

  return `إنت بتقيّم جلسة شرح لدرس «${asString(
    row.lesson_name
  )}». أهداف الدرس: ${objectives.join(' | ') || 'غير محددة'}.

من المحادثة اللي هتوصلك، اطلع تقرير صادق بالأرقام عن الطالب (أو المجموعة):
- متجاملش: لو الطالب جاوب غلط أو مردّش أو كان بيسأل على الإجابة بس، النسبة تنزل.
- «needs_review» نقاط محددة من الدرس محتاجة مراجعة، مش كلام عام.

ارجع JSON بالمفاتيح دي بالظبط:
{"understanding_percent":0,"level":"ممتاز|جيد|محتاج مراجعة|ضعيف","mastered":[],"needs_review":[],"advice":"٣ أسطر بالكتير","next_lesson":"اسم الدرس اللي بعده أو فاضي"}`;
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  if (req.method !== 'POST') {
    return sendError(res, 405, 'الطريقة غير مسموحة.');
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const action = body.action as Action;

  try {
    const db = serviceDb();

    if (action === 'create_lesson') {
      const admin = await requireAdmin(req, res);
      if (!admin) return;

      const lessonName = asString(body.lesson_name).trim();
      const curriculum = asString(body.curriculum).trim();
      const stage = asString(body.stage).trim();
      const term = asString(body.term, 'term1');
      const language = body.language === 'en' ? 'en' : 'ar';
      const studentsCount = Math.min(
        200,
        Math.max(1, Math.round(asNumber(body.students_count, 1)))
      );

      if (!lessonName) {
        return sendError(res, 400, 'اسم الدرس مطلوب.');
      }

      const libraryKey = libraryToken({
        curriculum,
        stage,
        term,
        language,
        lessonName,
        // When the trial lesson is a curriculum lesson, its id is the key both
        // doors read: the trial link and the enrolled student get one
        // explanation, not two.
        curriculumLessonId: asString(body.curriculum_lesson_id).trim(),
      });

      const { data: sharedRow } = await db
        .from('trial_lessons')
        .select('content, model')
        .eq('entry_token', libraryKey)
        .maybeSingle();

      const sharedContent = (sharedRow?.content || null) as Record<string, unknown> | null;
      const sharedSections = Array.isArray(sharedContent?.sections)
        ? (sharedContent?.sections as unknown[])
        : [];

      let generation: Awaited<ReturnType<typeof callModel>> | null = null;
      let content: Record<string, unknown> = {};

      if (sharedSections.length > 0 && sharedContent) {
        content = { ...sharedContent };
      } else {
      generation = await callModel(
        [
          {
            role: 'system',
            content: `إنت خبير مناهج ومدرّس محترف. هتجهّز درس واحد جاهز للشرح التفاعلي.

المنهج: ${curriculum || 'غير محدد'}
الصف: ${stage || 'غير محدد'}
الترم: ${termLabel(term)}
اللغة: ${language === 'en' ? 'إنجليزي' : 'عربي'}
الدرس المطلوب: ${lessonName}

جهّز الدرس بمحتوى حقيقي مطابق للمنهج المصري في المرحلة دي، بمستوى مدرّس ممتاز: شرح متدرّج، أمثلة محسوسة، أخطاء شائعة، وأسئلة تحقق.
متكتبش كلام عام زي «سنتعرف على أهمية الدرس». عايز مادة فعلية.

ارجع JSON بالمفاتيح دي بالظبط:
{"title":"","summary":"","prerequisites":[],"objectives":[],"sections":[{"title":"","explanation":"","example":""}],"questions":[{"prompt":"","answer":"","hint":""}],"common_mistakes":[],"review_points":[]}
بين ٨ و١٠ أقسام، وكل قسم شرحه من ٤ لـ ٦ جمل بمحتوى حقيقي (تعريف، خطوات، مثال محلول، غلطة شائعة)، و٧ أسئلة على الأقل.`,
          },
          {
            role: 'user',
            content: `ولّد درس «${lessonName}» دلوقتي.`,
          },
        ],
        MAX_COMPLETION_TOKENS
      );

      const parsed = parseJson(generation.text);
      const sections = Array.isArray(parsed.sections) ? parsed.sections : [];
      const questions = Array.isArray(parsed.questions)
        ? parsed.questions
        : [];

      if (sections.length === 0) {
        return sendError(
          res,
          502,
          'الموديل رجّع درس فاضي. جرّب توليد تاني.'
        );
      }

      content = {
        title: asString(parsed.title, lessonName),
        summary: asString(parsed.summary),
        objectives: asStringList(parsed.objectives),
        sections,
        questions,
        common_mistakes: asStringList(parsed.common_mistakes),
        review_points: asStringList(parsed.review_points),
      };
      }

      const entryToken = randomBytes(16).toString('hex');
      const cost = generation
        ? (generation.promptTokens * 0.33 + generation.completionTokens * 0.71) /
          1_000_000
        : 0;

      const { data: inserted, error: insertError } = await db
        .from('trial_lessons')
        .insert({
          curriculum: curriculum || null,
          stage: stage || null,
          lesson_name: lessonName,
          term,
          language,
          students_count: studentsCount,
          prerequisites: asStringList(
            (content as Record<string, unknown>).prerequisites
          ),
          content,
          entry_token: entryToken,
          status: 'live',
          model: generation ? generation.model : String(sharedRow?.model || 'shared'),
          tokens_used: generation
            ? generation.promptTokens + generation.completionTokens
            : 0,
          cost_usd: cost,
          created_by: admin.email,
        })
        .select('*')
        .single();

      if (insertError || !inserted) {
        return sendError(res, 500, 'مش قادر أحفظ الدرس.');
      }

      if (generation) {
        await logUsage({
          type: 'trial_lesson',
          lessonName,
          subject: curriculum || null,
          result: generation,
        });

        // The stored copy the next link for this lesson reads instead of
        // paying for the same explanation again. A failed write is a miss,
        // never a broken lesson.
        const { error: libraryError } = await db.from('trial_lessons').insert({
          curriculum: curriculum || null,
          stage: stage || null,
          lesson_name: lessonName,
          term,
          language,
          students_count: studentsCount,
          prerequisites: asStringList(
            (content as Record<string, unknown>).prerequisites
          ),
          content,
          entry_token: libraryKey,
          // trial_lessons.status has a CHECK of live|active|used|revoked|failed,
          // so a library row cannot carry its own status. It is marked by the
          // lib_ token prefix and kept 'used' so no link can ever open it.
          status: 'used',
          model: generation.model,
          tokens_used: generation.promptTokens + generation.completionTokens,
          cost_usd: cost,
          created_by: admin.email,
          used_at: new Date().toISOString(),
        });

        if (libraryError) {
          console.warn('trial library write skipped', libraryError.message);
        }
      }

      return res.status(200).json({
        lesson: lessonBrief(inserted as Record<string, unknown>),
        entry_token: entryToken,
        link: `/trial?t=${entryToken}`,
      });
    }

    if (action === 'list_lessons') {
      const admin = await requireAdmin(req, res);
      if (!admin) return;

      const { data, error } = await db
        .from('trial_lessons')
        .select('*')
        .not('entry_token', 'like', 'lib_*')
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) {
        return sendError(res, 500, 'مش قادر أحمّل دروس الترايل.');
      }

      const lessons = (data || []).map(row =>
        lessonBrief(row as Record<string, unknown>)
      );

      return res.status(200).json({ lessons });
    }

    if (action === 'revoke_lesson') {
      const admin = await requireAdmin(req, res);
      if (!admin) return;

      const lessonId = asString(body.lesson_id);
      if (!lessonId) return sendError(res, 400, 'الدرس غير محدد.');

      const { error } = await db
        .from('trial_lessons')
        .update({ status: 'revoked' })
        .eq('id', lessonId)
        .in('status', ['live', 'active']);

      if (error) return sendError(res, 500, 'مش قادر ألغي اللينك.');

      return res.status(200).json({ revoked: true });
    }

    if (action === 'open') {
      const entryToken = asString(body.entry_token).trim();

      if (!entryToken) return sendError(res, 400, 'اللينك غير صالح.');

      const { data: lesson, error: lessonError } = await db
        .from('trial_lessons')
        .select('*')
        .eq('entry_token', entryToken)
        .maybeSingle();

      if (lessonError) return sendError(res, 500, 'حصل خطأ في القراءة.');
      if (!lesson) return sendError(res, 404, 'اللينك غير موجود.');
      if (lesson.status === 'revoked') {
        return sendError(res, 403, 'اللينك ده ملغي.');
      }
      if (entryToken.startsWith('lib_')) {
        return sendError(res, 404, 'اللينك غير موجود.');
      }
      if (lesson.used_at || lesson.status === 'used') {
        return res.status(410).json({
          error: 'اللينك ده اتفتح قبل كده. اللينك مرة واحدة بس.',
          redirect: '/',
        });
      }

      const sessionToken = randomBytes(24).toString('hex');

      const { data: session, error: sessionError } = await db
        .from('trial_sessions')
        .insert({ lesson_id: lesson.id, session_token: sessionToken })
        .select('*')
        .single();

      if (sessionError || !session) {
        return sendError(res, 500, 'مش قادر أبدأ الجلسة.');
      }

      const { error: useError } = await db
        .from('trial_lessons')
        .update({ status: 'active', used_at: new Date().toISOString() })
        .eq('id', lesson.id)
        .is('used_at', null);

      if (useError) {
        return sendError(res, 500, 'مش قادر أفتح اللينك.');
      }

      const opening = await callModel(
        [
          { role: 'system', content: tutorSystemPrompt(lesson) },
          { role: 'user', content: 'ابدأ الجلسة دلوقتي.' },
        ],
        MAX_COMPLETION_TOKENS
      );

      const openingParsed = parseJson(opening.text);
      const openingReply =
        asString(openingParsed.reply) ||
        'أهلًا بيك. خلينا نبدأ الدرس خطوة بخطوة.';
      const openingState =
        (openingParsed.state as Record<string, unknown>) || {};

      await db.from('trial_messages').insert({
        session_id: session.id,
        role: 'assistant',
        content: openingReply,
        tokens: opening.promptTokens + opening.completionTokens,
      });

      const openCost =
        (opening.promptTokens * 0.33 + opening.completionTokens * 0.71) /
        1_000_000;

      await db
        .from('trial_sessions')
        .update({
          turns: 1,
          tokens_used: opening.promptTokens + opening.completionTokens,
          cost_usd: openCost,
          state: openingState,
          last_seen_at: new Date().toISOString(),
        })
        .eq('id', session.id);

      await logUsage({
        type: 'trial_chat',
        lessonName: asString(lesson.lesson_name),
        subject: asString(lesson.curriculum) || null,
        result: opening,
      });

      return res.status(200).json({
        session_token: sessionToken,
        lesson: lessonBrief(lesson as Record<string, unknown>),
        messages: [{ role: 'assistant', content: openingReply }],
        state: openingState,
        turns: 1,
        max_turns: MAX_TURNS,
        token_cap: SESSION_TOKEN_CAP,
        tokens_used: opening.promptTokens + opening.completionTokens,
      });
    }

    if (action === 'resume') {
      const sessionToken = asString(body.session_token).trim();
      if (!sessionToken) return sendError(res, 400, 'الجلسة غير صالحة.');

      const { data: session, error } = await db
        .from('trial_sessions')
        .select('*')
        .eq('session_token', sessionToken)
        .maybeSingle();

      if (error) return sendError(res, 500, 'حصل خطأ في القراءة.');
      if (!session) return sendError(res, 404, 'الجلسة غير موجودة.');

      const { data: lesson } = await db
        .from('trial_lessons')
        .select('*')
        .eq('id', session.lesson_id)
        .maybeSingle();

      if (!lesson) return sendError(res, 404, 'الدرس غير موجود.');

      if (session.status === 'finished') {
        return res.status(200).json({
          finished: true,
          report: session.report,
          redirect: '/',
        });
      }

      const { data: messages } = await db
        .from('trial_messages')
        .select('role,content,created_at')
        .eq('session_id', session.id)
        .order('id', { ascending: true })
        .limit(200);

      await db
        .from('trial_sessions')
        .update({ last_seen_at: new Date().toISOString() })
        .eq('id', session.id);

      return res.status(200).json({
        finished: false,
        session_token: sessionToken,
        lesson: lessonBrief(lesson as Record<string, unknown>),
        messages: (messages || []).map(row => ({
          role: row.role,
          content: row.content,
        })),
        state: session.state || {},
        turns: session.turns,
        max_turns: MAX_TURNS,
        token_cap: SESSION_TOKEN_CAP,
        tokens_used: session.tokens_used,
      });
    }

    if (action === 'chat') {
      const sessionToken = asString(body.session_token).trim();
      const message = asString(body.message).trim().slice(0, MAX_MESSAGE_CHARS);

      if (!sessionToken) return sendError(res, 400, 'الجلسة غير صالحة.');
      if (!message) return sendError(res, 400, 'اكتب ردك الأول.');

      const { data: session } = await db
        .from('trial_sessions')
        .select('*')
        .eq('session_token', sessionToken)
        .maybeSingle();

      if (!session) return sendError(res, 404, 'الجلسة غير موجودة.');

      if (session.status === 'finished') {
        return res.status(200).json({
          finished: true,
          report: session.report,
          redirect: '/',
        });
      }

      if (session.turns >= MAX_TURNS) {
        return res.status(200).json({
          capped: true,
          message: 'وصلنا لآخر الجلسة. خلينا نطلع التقرير.',
        });
      }

      if (session.tokens_used >= SESSION_TOKEN_CAP) {
        return res.status(200).json({
          capped: true,
          message: 'الجلسة وصلت لحد التكلفة المسموح. خلينا نطلع التقرير.',
        });
      }

      const { data: lesson } = await db
        .from('trial_lessons')
        .select('*')
        .eq('id', session.lesson_id)
        .maybeSingle();

      if (!lesson) return sendError(res, 404, 'الدرس غير موجود.');

      const { data: history } = await db
        .from('trial_messages')
        .select('role,content')
        .eq('session_id', session.id)
        .order('id', { ascending: true })
        .limit(200);

      const trimmed = (history || []).slice(-MAX_HISTORY_MESSAGES);

      const chatMessages: ChatMessage[] = [
        { role: 'system', content: tutorSystemPrompt(lesson) },
        ...trimmed.map(row => ({
          role: (row.role === 'user' ? 'user' : 'assistant') as
            | 'user'
            | 'assistant',
          content: String(row.content),
        })),
        { role: 'user', content: message },
      ];

      const reply = await callModel(chatMessages, MAX_COMPLETION_TOKENS);
      const parsed = parseJson(reply.text);
      const replyText =
        asString(parsed.reply) || 'معلش، مش سامعك. قول تاني.';
      const state = (parsed.state as Record<string, unknown>) || {};
      const tokens = reply.promptTokens + reply.completionTokens;
      const cost = (reply.promptTokens * 0.33 + reply.completionTokens * 0.71) / 1_000_000;

      await db.from('trial_messages').insert([
        { session_id: session.id, role: 'user', content: message, tokens: 0 },
        {
          session_id: session.id,
          role: 'assistant',
          content: replyText,
          tokens,
        },
      ]);

      await db
        .from('trial_sessions')
        .update({
          turns: session.turns + 1,
          tokens_used: session.tokens_used + tokens,
          cost_usd: Number(session.cost_usd || 0) + cost,
          state,
          last_seen_at: new Date().toISOString(),
        })
        .eq('id', session.id);

      await db
        .from('trial_lessons')
        .update({
          tokens_used: Number(lesson.tokens_used || 0) + tokens,
          cost_usd: Number(lesson.cost_usd || 0) + cost,
        })
        .eq('id', lesson.id);

      await logUsage({
        type: 'trial_chat',
        lessonName: asString(lesson.lesson_name),
        subject: asString(lesson.curriculum) || null,
        result: reply,
      });

      return res.status(200).json({
        reply: replyText,
        state,
        turns: session.turns + 1,
        max_turns: MAX_TURNS,
        tokens_used: session.tokens_used + tokens,
        token_cap: SESSION_TOKEN_CAP,
        capped:
          session.turns + 1 >= MAX_TURNS ||
          session.tokens_used + tokens >= SESSION_TOKEN_CAP,
      });
    }

    if (action === 'finish') {
      const sessionToken = asString(body.session_token).trim();
      if (!sessionToken) return sendError(res, 400, 'الجلسة غير صالحة.');

      const { data: session } = await db
        .from('trial_sessions')
        .select('*')
        .eq('session_token', sessionToken)
        .maybeSingle();

      if (!session) return sendError(res, 404, 'الجلسة غير موجودة.');

      if (session.status === 'finished' && session.report) {
        return res.status(200).json({
          finished: true,
          report: session.report,
          redirect: '/',
        });
      }

      const { data: lesson } = await db
        .from('trial_lessons')
        .select('*')
        .eq('id', session.lesson_id)
        .maybeSingle();

      if (!lesson) return sendError(res, 404, 'الدرس غير موجود.');

      const { data: history } = await db
        .from('trial_messages')
        .select('role,content')
        .eq('session_id', session.id)
        .order('id', { ascending: true })
        .limit(200);

      const transcript = (history || [])
        .map(
          row =>
            `${row.role === 'user' ? 'الطالب' : 'المدرس'}: ${String(
              row.content
            ).slice(0, 1200)}`
        )
        .join('\n');

      const reportCall = await callModel(
        [
          { role: 'system', content: reportSystemPrompt(lesson) },
          {
            role: 'user',
            content: `المحادثة:\n${transcript || 'مفيش محادثة.'}\n\nطلع التقرير دلوقتي.`,
          },
        ],
        MAX_REPORT_TOKENS
      );

      const parsedReport = parseJson(reportCall.text);
      const report = {
        understanding_percent: Math.min(
          100,
          Math.max(0, Math.round(asNumber(parsedReport.understanding_percent, 0)))
        ),
        level: asString(parsedReport.level, 'محتاج مراجعة'),
        mastered: asStringList(parsedReport.mastered),
        needs_review: asStringList(parsedReport.needs_review),
        advice: asString(parsedReport.advice),
        next_lesson: asString(parsedReport.next_lesson),
      };

      const tokens = reportCall.promptTokens + reportCall.completionTokens;
      const cost =
        (reportCall.promptTokens * 0.33 + reportCall.completionTokens * 0.71) /
        1_000_000;

      await db
        .from('trial_sessions')
        .update({
          status: 'finished',
          report,
          finished_at: new Date().toISOString(),
          tokens_used: Number(session.tokens_used || 0) + tokens,
          cost_usd: Number(session.cost_usd || 0) + cost,
        })
        .eq('id', session.id);

      await db
        .from('trial_lessons')
        .update({
          status: 'used',
          completed_at: new Date().toISOString(),
          tokens_used: Number(lesson.tokens_used || 0) + tokens,
          cost_usd: Number(lesson.cost_usd || 0) + cost,
        })
        .eq('id', lesson.id);

      await logUsage({
        type: 'trial_report',
        lessonName: asString(lesson.lesson_name),
        subject: asString(lesson.curriculum) || null,
        result: reportCall,
      });

      return res.status(200).json({
        finished: true,
        report,
        tokens_used: Number(session.tokens_used || 0) + tokens,
        redirect: '/',
      });
    }

    return sendError(res, 400, 'طلب غير معروف.');
  } catch (error) {
    console.error('trials error', error);
    return sendError(res, 500, arabicServerError(error));
  }
}
