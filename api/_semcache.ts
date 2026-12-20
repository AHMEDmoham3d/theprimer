// Semantic answer cache, one lesson at a time.
//
// A student question is embedded, compared only against the questions already
// stored for the lesson the student is actually on, and served from the stored
// answer only when two independent gates both pass:
//
//   1. the nearest stored question is at least SIMILARITY_THRESHOLD away from
//      the new one (0.92 by default, deliberately high), and
//   2. a small model confirms the stored answer really answers the new
//      question and adapts it to this student.
//
// Any doubt, any error, any missing key: generate fresh. A wrong cached answer
// costs more than a generation, so the cache is never allowed to guess.
//
// Everything here is best effort. If the tables or the keys are missing the
// tutor answers exactly as before.

import { createHash } from 'crypto';
import type { VercelRequest } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { serverDb } from './_guard.js';

// Model ids move, so every one of them can be overridden without a code change.
const EMBED_MODEL = (process.env.SEMCACHE_EMBED_MODEL || 'gemini-embedding-2').trim();
const EMBED_DIMS = Number(process.env.SEMCACHE_EMBED_DIMS || 768);
const VERIFY_MODEL = (process.env.SEMCACHE_VERIFY_MODEL || 'gemini-3.5-flash-lite').trim();
const VERIFY_FALLBACKS = ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'];

// How many stored questions of one lesson are compared per lookup. Per-lesson
// scoping keeps this small; a lesson that outgrows it needs a vector index.
const MAX_CANDIDATES = 60;

const configured = Number(process.env.SEMCACHE_THRESHOLD || 0.92);
export const SIMILARITY_THRESHOLD =
  Number.isFinite(configured) && configured > 0 && configured <= 1 ? configured : 0.92;

export type CachedAnswer = {
  id: string;
  question: string;
  answerText: string;
  boardSteps: unknown;
  similarity: number;
};

export type LookupResult = {
  hit: CachedAnswer | null;
  embedding: number[] | null;
  similarity: number;
  candidateCount: number;
  reason: string;
};

// Arabic spelling drifts between a student and the tutor: diacritics, alef
// forms, ya/alef-maqsura, ta-marbuta. Two questions that differ only there are
// the same question, so the hash that detects an exact repeat sees through it.
export function normalizeQuestion(input: string): string {
  return input
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ئ/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function questionHash(input: string): string {
  return createHash('sha256').update(normalizeQuestion(input)).digest('hex');
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

function asVector(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const numbers = value.map((item) => Number(item));
  return numbers.every((item) => Number.isFinite(item)) ? numbers : null;
}

// One embedding call. Returns null rather than throwing: a cache that cannot
// embed simply does not cache.
export async function embedQuestion(text: string): Promise<number[] | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:embedContent?key=${encodeURIComponent(key)}`;
  const content = { parts: [{ text: text.slice(0, 2000) }] };

  const send = async (body: Record<string, unknown>) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return response;
  };

  let response = await send({
    content,
    ...(Number.isFinite(EMBED_DIMS) && EMBED_DIMS > 0
      ? { outputDimensionality: EMBED_DIMS }
      : {}),
  });

  // The dimensionality field is the only part of this body that has moved
  // between API versions; if it is rejected, ask for the default size instead.
  if (response.status === 400) {
    const detail = await response.text().catch(() => '');
    console.warn('[semcache] embedding with dimensions failed:', response.status, detail.slice(0, 200));
    response = await send({ content });
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    console.warn('[semcache] embedding failed:', response.status, detail.slice(0, 200));
    return null;
  }

  const json = (await response.json().catch(() => null)) as
    | { embedding?: { values?: unknown }; embeddings?: { values?: unknown }[] }
    | null;

  return asVector(json?.embedding?.values ?? json?.embeddings?.[0]?.values);
}

export async function lookupCachedAnswer(input: {
  lessonId: string;
  question: string;
  lessonHash?: string | null;
}): Promise<LookupResult> {
  const empty: LookupResult = {
    hit: null,
    embedding: null,
    similarity: 0,
    candidateCount: 0,
    reason: 'no_lookup',
  };

  if (!input.lessonId) return { ...empty, reason: 'no_lesson' };

  const embedding = await embedQuestion(input.question);
  if (!embedding) return { ...empty, reason: 'no_embedding' };

  const db = serverDb();
  const query = db
    .from('lesson_answer_cache')
    .select('id,question,embedding,dims,answer_text,board_steps')
    .eq('lesson_id', input.lessonId)
    .is('deleted_at', null);

  // An answer is only valid for the lesson text it was generated from. When the
  // teacher edits the lesson the hash changes, so the old rows stop matching
  // and the next question regenerates instead of replaying stale teaching.
  const scoped = input.lessonHash
    ? query.eq('lesson_hash', input.lessonHash)
    : query.is('lesson_hash', null);

  const { data, error } = await scoped
    .order('created_at', { ascending: false })
    .limit(MAX_CANDIDATES);

  if (error) {
    console.warn('[semcache] cache read skipped:', error.message);
    return { ...empty, embedding, reason: 'table_missing' };
  }

  const rows = Array.isArray(data) ? data : [];
  let best: CachedAnswer | null = null;
  let bestScore = 0;

  for (const row of rows) {
    const vector = asVector(row.embedding);
    if (!vector || vector.length !== embedding.length) continue;
    const score = cosineSimilarity(embedding, vector);
    if (score > bestScore) {
      bestScore = score;
      best = {
        id: String(row.id),
        question: String(row.question || ''),
        answerText: String(row.answer_text || ''),
        boardSteps: row.board_steps,
        similarity: score,
      };
    }
  }

  if (!best || !best.answerText.trim()) {
    return {
      hit: null,
      embedding,
      similarity: bestScore,
      candidateCount: rows.length,
      reason: rows.length === 0 ? 'empty_lesson' : 'below_threshold',
    };
  }

  if (bestScore < SIMILARITY_THRESHOLD) {
    return {
      hit: null,
      embedding,
      similarity: bestScore,
      candidateCount: rows.length,
      reason: 'below_threshold',
    };
  }

  return {
    hit: best,
    embedding,
    similarity: bestScore,
    candidateCount: rows.length,
    reason: 'candidate',
  };
}

const VERIFY_PROMPT = `أنت مراجع دقيق قبل ما إجابة قديمة تتبعت لطالب.
عندك: سؤال الطالب الجديد، وسؤال قديم متخزن، والإجابة القديمة اللي اتقالت على السؤال القديم.

قواعد صارمة:
1. لو السؤال الجديد بيطلب حاجة زيادة، أو رقم مختلف، أو خطوة مختلفة، أو فيه أي شك إن الإجابة القديمة مش بتجاوبه، رجّع same = false.
2. لو الإجابة القديمة فيها معلومة مخالفة للمطلوب، رجّع same = false.
3. ممنوع تأليف أي معلومة جديدة. التعديل المسموح: اسم الطالب، طريقة المخاطبة، ترتيب الكلام، والتركيز على الجزء اللي الطالب سأل عنه. الحقائق والأرقام والأمثلة تفضل زي ما هي.
4. لو same = true، اكتب answer كإجابة كاملة مفهومة لوحدها، لأن الطالب مش شايف السؤال القديم.
5. الشك يعني false. الإجابة الغلط أغلى من توليد جديد.

رجّع JSON فقط بالشكل ده:
{"same": true أو false, "reason": "سطر واحد", "answer": "الإجابة المعدّلة"}`;

async function callVerifier(
  model: string,
  prompt: string
): Promise<{ text: string } | { error: string }> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { error: 'no_key' };

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
          maxOutputTokens: 1500,
        },
      }),
    }
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    return { error: `${response.status} ${detail.slice(0, 200)}` };
  }

  const json = (await response.json().catch(() => null)) as
    | { candidates?: { content?: { parts?: { text?: string }[] } }[] }
    | null;

  const text =
    json?.candidates?.[0]?.content?.parts
      ?.map((part) => part?.text)
      .filter((value): value is string => Boolean(value))
      .join('\n') || '';

  return text.trim() ? { text } : { error: 'empty' };
}

export async function verifyCachedAnswer(input: {
  question: string;
  cachedQuestion: string;
  cachedAnswerText: string;
  studentName: string;
  grade: string;
  subjectName: string;
}): Promise<{ ok: boolean; answerText: string; reason: string; model: string }> {
  const prompt = `${VERIFY_PROMPT}

اسم الطالب: ${input.studentName}
الصف: ${input.grade}
المادة: ${input.subjectName || 'غير محددة'}

<new_question>
${input.question.slice(0, 1500)}
</new_question>

<old_question>
${input.cachedQuestion.slice(0, 1500)}
</old_question>

<old_answer>
${input.cachedAnswerText.slice(0, 6000)}
</old_answer>`;

  const models = [VERIFY_MODEL, ...VERIFY_FALLBACKS].filter(Boolean);

  for (const model of models) {
    const result = await callVerifier(model, prompt);
    if ('error' in result) {
      console.warn('[semcache] verifier failed on', model, result.error);
      continue;
    }

    let parsed: { same?: unknown; reason?: unknown; answer?: unknown };
    try {
      parsed = JSON.parse(result.text);
    } catch {
      console.warn('[semcache] verifier returned invalid JSON from', model);
      continue;
    }

    const answer = typeof parsed.answer === 'string' ? parsed.answer.trim() : '';
    const same = parsed.same === true;
    const reason = typeof parsed.reason === 'string' ? parsed.reason.slice(0, 200) : '';

    if (same && answer) {
      return { ok: true, answerText: answer, reason, model };
    }

    return { ok: false, answerText: '', reason: reason || 'verifier_said_different', model };
  }

  return { ok: false, answerText: '', reason: 'verifier_unavailable', model: '' };
}

export async function storeAnswer(input: {
  lessonId: string;
  question: string;
  answerText: string;
  boardSteps: unknown;
  embedding: number[] | null;
  model: string;
  lessonHash?: string | null;
}): Promise<void> {
  if (!input.lessonId || !input.question.trim() || !input.answerText.trim()) return;

  const embedding = input.embedding ?? (await embedQuestion(input.question));
  if (!embedding) return;

  const db = serverDb();
  const { error } = await db.from('lesson_answer_cache').upsert(
    {
      lesson_id: input.lessonId,
      question: input.question.slice(0, 2000),
      question_hash: questionHash(input.question),
      embedding,
      dims: embedding.length,
      answer_text: input.answerText,
      board_steps: Array.isArray(input.boardSteps) ? input.boardSteps : [],
      model: input.model,
      lesson_hash: input.lessonHash ?? null,
      deleted_at: null,
    },
    { onConflict: 'lesson_id,question_hash' }
  );

  if (error) {
    console.warn('[semcache] cache write skipped:', error.message);
  }
}

export async function logUse(input: {
  cacheId?: string | null;
  lessonId: string;
  studentId?: string | null;
  question: string;
  similarity: number | null;
  decision: string;
  verifierModel?: string | null;
}): Promise<void> {
  const db = serverDb();
  const { error } = await db.from('lesson_answer_cache_uses').insert({
    cache_id: input.cacheId ?? null,
    lesson_id: input.lessonId || null,
    student_id: input.studentId ?? null,
    question: input.question.slice(0, 2000),
    similarity: input.similarity,
    decision: input.decision,
    verifier_model: input.verifierModel ?? null,
  });

  if (error) {
    console.warn('[semcache] use log skipped:', error.message);
  }
}

// The hit counter is a convenience for judging the threshold, never a gate: if
// the write fails the answer still goes out.
export async function countHit(cacheId: string): Promise<void> {
  const db = serverDb();
  const { error } = await db
    .from('lesson_answer_cache')
    .update({ last_hit_at: new Date().toISOString() })
    .eq('id', cacheId);
  if (error) console.warn('[semcache] hit counter skipped:', error.message);
}

export async function forgetAnswer(cacheId: string): Promise<boolean> {
  const db = serverDb();
  const { error } = await db
    .from('lesson_answer_cache')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', cacheId);

  if (error) {
    console.warn('[semcache] forget failed:', error.message);
    return false;
  }

  return true;
}

export async function listAnswers(lessonId: string, limit = 50) {
  const db = serverDb();
  const { data, error } = await db
    .from('lesson_answer_cache')
    .select('id,lesson_id,question,answer_text,hits,last_hit_at,created_at,deleted_at')
    .eq('lesson_id', lessonId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    console.warn('[semcache] list failed:', error.message);
    return [];
  }

  return Array.isArray(data) ? data : [];
}

// Admin check, the same rule the other admin endpoints use: a confirmed session
// whose email is in ADMIN_EMAILS.
export async function peekAdmin(req: VercelRequest): Promise<{ email: string } | null> {
  const header = req.headers.authorization;
  const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;

  const admins = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);

  try {
    const client = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data } = await client.auth.getUser(token);
    const email = String(data?.user?.email || '').toLowerCase();
    return admins.includes(email) ? { email } : null;
  } catch {
    return null;
  }
}

// The student's own copy of an answer: the shared cache holds what was said
// once, and this holds how it was said to this student. Reading it back costs
// nothing, so a question this student already asked is answered from their own
// copy instead of paying a verifier call to re-say the same thing.
export async function readStudentCopy(input: {
  studentId: string;
  lessonId: string;
  question: string;
}): Promise<{ answerText: string; boardSteps: unknown[] } | null> {
  if (!input.studentId || !input.lessonId || !input.question.trim()) return null;

  const db = serverDb();
  const { data, error } = await db
    .from('student_answer_copies')
    .select('answer_text, board_steps')
    .eq('student_id', input.studentId)
    .eq('lesson_id', input.lessonId)
    .eq('question_hash', questionHash(input.question))
    .is('deleted_at', null)
    .maybeSingle();

  if (error || !data) return null;

  const answerText = typeof data.answer_text === 'string' ? data.answer_text : '';
  if (!answerText.trim()) return null;

  return {
    answerText,
    boardSteps: Array.isArray(data.board_steps) ? data.board_steps : [],
  };
}

export async function saveStudentCopy(input: {
  studentId: string;
  lessonId: string;
  question: string;
  answerText: string;
  boardSteps: unknown;
  sourceCacheId?: string | null;
}): Promise<void> {
  if (!input.studentId || !input.lessonId) return;
  if (!input.question.trim() || !input.answerText.trim()) return;

  const db = serverDb();
  const { error } = await db.from('student_answer_copies').upsert(
    {
      student_id: input.studentId,
      lesson_id: input.lessonId,
      question: input.question.slice(0, 2000),
      question_hash: questionHash(input.question),
      answer_text: input.answerText,
      board_steps: Array.isArray(input.boardSteps) ? input.boardSteps : [],
      source_cache_id: input.sourceCacheId ?? null,
      deleted_at: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'student_id,lesson_id,question_hash' }
  );

  if (error) {
    console.warn('[semcache] student copy write skipped:', error.message);
  }
}
