// The lesson's own text, and the excerpt of it that fits in a prompt.
//
// A teacher can paste a whole lesson (thousands of words). Sending that on
// every question would blow the token budget, so the text is cut down to the
// part that matters for the question being asked: the opening, plus the
// paragraphs that share the most words with the question, in their original
// order, up to a fixed character budget.
//
// The excerpt is deterministic and cheap: no extra model call, no guessing. The
// same text and the same question always give the same excerpt.

import { createHash } from 'crypto';
import { serverDb } from './_guard.js';

// Roughly 1,500 Arabic words: a real lesson's worth, and about a third of the
// chat model's per-minute budget. Overridable per deployment.
const configured = Number(process.env.LESSON_EXCERPT_CHARS || 6000);
export const EXCERPT_BUDGET =
  Number.isFinite(configured) && configured >= 1500 ? configured : 6000;

export function normalizeForMatch(input: string): string {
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

export function lessonSourceHash(text: string): string {
  return createHash('sha256').update(normalizeForMatch(text)).digest('hex');
}

function tokens(input: string): string[] {
  return normalizeForMatch(input)
    .split(' ')
    .filter((word) => word.length >= 3);
}

// Paragraphs are the unit: a lesson pasted from a book is already broken into
// them, and they are small enough to fit a budget.
function splitParagraphs(text: string): string[] {
  const byBlank = text
    .split(/\n\s*\n+/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (byBlank.length > 1) return byBlank;

  const byLine = text
    .split(/\n+/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (byLine.length > 1) return byLine;

  // One solid block: fall back to sentences so a single huge paragraph can
  // still be trimmed instead of being sent whole or dropped.
  return text
    .split(/(?<=[.!?؟؛:])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export type LessonExcerpt = {
  excerpt: string;
  totalChars: number;
  usedChars: number;
  truncated: boolean;
  paragraphCount: number;
};

export function buildLessonExcerpt(input: {
  text: string;
  question: string;
  budgetChars?: number;
}): LessonExcerpt {
  const text = String(input.text || '').trim();
  const budget = Math.max(500, input.budgetChars || EXCERPT_BUDGET);

  if (!text) {
    return {
      excerpt: '',
      totalChars: 0,
      usedChars: 0,
      truncated: false,
      paragraphCount: 0,
    };
  }

  if (text.length <= budget) {
    return {
      excerpt: text,
      totalChars: text.length,
      usedChars: text.length,
      truncated: false,
      paragraphCount: splitParagraphs(text).length,
    };
  }

  const paragraphs = splitParagraphs(text);
  const questionWords = new Set(tokens(input.question));

  const scored = paragraphs.map((paragraph, index) => {
    const words = tokens(paragraph);
    let score = 0;
    for (const word of words) {
      if (questionWords.has(word)) score += 1;
    }
    // The opening paragraph usually carries the definitions and the aim, and a
    // paragraph with numbers usually carries the rule or the example.
    if (index === 0) score += 4;
    if (/\d/.test(paragraph)) score += 1;
    return { paragraph, index, score };
  });

  const order = [...scored].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.index - b.index;
  });

  const chosen = new Set<number>();
  let used = 0;

  for (const item of order) {
    if (used + item.paragraph.length + 2 > budget) continue;
    chosen.add(item.index);
    used += item.paragraph.length + 2;
    if (used >= budget) break;
  }

  // A question with no shared words can leave only the opening paragraph; make
  // sure the excerpt is never empty.
  if (chosen.size === 0) {
    chosen.add(0);
  }

  const excerpt = [...chosen]
    .sort((a, b) => a - b)
    .map((index) => paragraphs[index])
    .join('\n\n');

  return {
    excerpt,
    totalChars: text.length,
    usedChars: excerpt.length,
    truncated: excerpt.length < text.length,
    paragraphCount: paragraphs.length,
  };
}

export type LessonSource = {
  lessonId: string;
  nameAr: string;
  content: string;
  sourceText: string;
  hash: string | null;
};

// The lesson library stores what was actually said: a lesson plan's sections or
// a board lesson's spoken segments. Flatten either into the text the tutor reads.
// The explanation a lesson carries in its own content column: plain text, or a
// JSON record with the written body inside it.
function generatedLessonText(content: string): string {
  const text = content.trim();
  if (!text.startsWith('{') && !text.startsWith('[')) return text;
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    // An explanation still waiting for review is not a source the tutor may
    // teach from, even though the text is kept on the lesson.
    const status = String(parsed?.status ?? '').trim().toLowerCase();
    if (status === 'needs_review' || status === 'rejected') return '';
    for (const key of ['body', 'text', 'explanation', 'summary']) {
      const value = String(parsed?.[key] ?? '').trim();
      if (value) return value;
    }
    return libraryText(parsed);
  } catch {
    return text;
  }
}

function libraryText(content: unknown): string {
  const c = (content || {}) as Record<string, unknown>;
  const parts: string[] = [];

  const sections = Array.isArray(c.sections)
    ? (c.sections as Array<Record<string, unknown>>)
    : [];
  for (const section of sections) {
    for (const key of ['title', 'explanation', 'example']) {
      const value = String(section?.[key] ?? '').trim();
      if (value) parts.push(value);
    }
  }

  const segments = Array.isArray(c.segments)
    ? (c.segments as Array<Record<string, unknown>>)
    : [];
  for (const segment of segments) {
    const said = String(segment?.say ?? '').trim();
    if (said) parts.push(said);
  }

  return parts.join('\n').trim();
}

// Read server-side, so a long text never travels through the browser and the
// client cannot change what the tutor is grounded in.
export async function loadLessonSource(lessonId: string): Promise<LessonSource | null> {
  if (!lessonId) return null;

  const db = serverDb();
  const { data, error } = await db
    .from('curriculum_lessons')
    .select('id,name_ar,name,content,source_text,summary,key_points,focus_note')
    .eq('id', lessonId)
    .maybeSingle();

  if (error) {
    console.warn('[lesson-source] read skipped:', error.message);
    return null;
  }

  if (!data) return null;

  let sourceText = String(data.source_text || '').trim();

  // The details the school wrote are part of the lesson the tutor reads: a
  // lesson whose explanation lives in those fields is not a lesson without
  // content, and the chat tutor answers from them instead of from the title.
  const details = [
    String(data.summary || '').trim() ? `الدرس بيتكلم عن: ${String(data.summary).trim()}` : '',
    String(data.key_points || '').trim() ? `النقط المهمة:\n${String(data.key_points).trim()}` : '',
    String(data.focus_note || '').trim() ? `ركّز على ده لو صعب: ${String(data.focus_note).trim()}` : '',
  ].filter(Boolean).join('\n\n');

  const content = [String(data.content || '').trim(), details].filter(Boolean).join('\n\n');

  // A lesson whose explanation was written from its own name carries that
  // explanation as content; the tutor reads it exactly like a book text.
  if (!sourceText && content) {
    sourceText = generatedLessonText(content);
  }

  // One explanation, both doors. When the curriculum row has no text of its
  // own, the explanation already written for this lesson (the library row a
  // trial link filled, keyed by this curriculum lesson id) is what the tutor
  // reads — the same words a trial student heard, not a second version.
  if (!sourceText && !content) {
    const { data: libraryRow } = await db
      .from('trial_lessons')
      .select('content')
      .eq('entry_token', `lib_${lessonId}`)
      .maybeSingle();

    const shared = libraryRow ? libraryText(libraryRow.content) : '';
    if (shared) sourceText = shared;
  }

  // The cache is keyed to whatever the tutor was actually reading: the pasted
  // text when there is one, otherwise the structured sections. Editing either
  // one changes the hash, so answers generated from the old version stop being
  // served.
  const basis = sourceText || content;

  return {
    lessonId: String(data.id),
    nameAr: String(data.name_ar || data.name || ''),
    content,
    sourceText,
    hash: basis ? lessonSourceHash(basis) : null,
  };
}
