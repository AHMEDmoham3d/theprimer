import { createClient } from '@supabase/supabase-js';

import { estimateCostUsd, recordUsage, ttsClaimInflight, ttsReleaseInflight, ttsReserve } from './_guard.js';
import { buildLessonExcerpt } from './_lessonSource.js';
import { layoutTriangleFurniture } from './_boardLayout.js';
import { applyBoardHygiene, checkArithmetic, cleanMathBlock, isBoardBlock, isMathBlock, layoutMathFlow } from './_boardMath.js';
import { createHash, randomBytes } from 'crypto';
import { TEACH_LANGUAGES, dropFalseErrorLines, fixElision, languageNeedsElision, lessonBrief, teachLanguage } from './_teachBlocks.js';

// The demo has to open for him on a preview link, with no admin sign-in and no
// new provider spend. Audio is served from the same cache the tutor already
// fills; a stranger's visit can only replay a line that was spoken before.
function cacheKey(text: string) {
  return createHash('sha256').update(`${TTS_MODEL}|${VOICE}|${text.trim()}`).digest('hex');
}

async function readCachedSpeech(text: string): Promise<string | null> {
  try {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return null;
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await client
      .from('tts_audio_cache')
      .select('audio_base64')
      .eq('id', cacheKey(text))
      .maybeSingle();
    return typeof data?.audio_base64 === 'string' && data.audio_base64 ? data.audio_base64 : null;
  } catch {
    return null;
  }
}


import type { VercelRequest, VercelResponse } from '@vercel/node';

// Voicing a lesson is a few lines per call with a budget, but the call still has
// to be allowed to finish: the default ceiling cut lessons off mid-sentence.
export const config = { maxDuration: 60 };

// The lesson name is a title, not the lesson. The real content is the row the
// admin already entered for that grade, term and subject; if it is not there we
// say so instead of inventing a curriculum.
async function findCurriculumLesson(topic: string, stage: string, term: string) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { found: false as const, reason: 'server-env' };
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const normalise = (text: string) =>
    text
      .replace(/[\u064B-\u0652\u0670]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/\s+/g, ' ')
      .trim();

  const { data: exact } = await db
    .from('curriculum_lessons')
    .select('id, name_ar, content, source_text, unit_id')
    .ilike('name_ar', `%${topic}%`)
    .limit(8);
  let rows = exact || [];
  if (rows.length === 0) {
    // The admin types «أنا مميز» and the curriculum row says «انا مميز»: the
    // difference is a hamza, and a lesson must not be refused over spelling.
    const wanted = normalise(topic);
    const { data: pool } = await db
      .from('curriculum_lessons')
      .select('id, name_ar, content, source_text, unit_id')
      .limit(400);
    rows = (pool || []).filter(row => normalise(String(row.name_ar || '')).includes(wanted));
  }
  if (rows.length === 0) return { found: false as const, reason: 'no-row' };

  const candidates: Array<{ id: string; content: string; unit: string; subject: string; grade: string; term: string; name: string }> = [];
  for (const row of rows) {
    // The pasted lesson text is what the teacher actually wrote the lesson in;
    // the structured sections are the fallback for lessons that only have those.
    const content = String(row.source_text || row.content || '').trim();
    if (!content) continue;
    const { data: unit } = await db
      .from('curriculum_units')
      .select('name_ar, term, subject_id')
      .eq('id', row.unit_id)
      .maybeSingle();
    let subject = '';
    let grade = '';
    if (unit?.subject_id) {
      const { data: subjectRow } = await db
        .from('curriculum_grade_subjects')
        .select('subject_name_ar, grade')
        .eq('id', unit.subject_id)
        .maybeSingle();
      subject = String(subjectRow?.subject_name_ar || '');
      if (subjectRow?.grade) {
        const { data: gradeRow } = await db
          .from('curriculum_grades')
          .select('grade_name_ar')
          .eq('grade_code', subjectRow.grade)
          .maybeSingle();
        grade = String(gradeRow?.grade_name_ar || '');
      }
    }
    candidates.push({
      // The curriculum lesson's own id: the key the shared explanation is
      // stored under, so an enrolled student on this lesson reads the same
      // explanation a trial link paid for.
      id: String(row.id || ''),
      // A pasted lesson can be thousands of words; the board only needs the part
      // that matters for the topic it was asked to draw.
      content: buildLessonExcerpt({ text: content, question: topic }).excerpt,
      unit: String(unit?.name_ar || ''),
      subject,
      grade,
      term: String(unit?.term || ''),
      name: String(row.name_ar || row.name || topic),
    });
  }
  if (candidates.length === 0) return { found: false as const, reason: 'no-content' };

  const termWord = /ثاني|second|2/i.test(term) ? 'second' : 'first';
  const scored = candidates
    .map(candidate => {
      let score = 0;
      if (stage && candidate.grade.includes(stage.replace('الصف ', '').replace(' الابتدائي', ''))) score += 2;
      if (stage && (candidate.grade.includes('الابتدائي') === stage.includes('الابتدائي'))) score += 1;
      if (candidate.term === termWord) score += 2;
      return { candidate, score };
    })
    .sort((a, b) => b.score - a.score);
  return { found: true as const, best: scored[0].candidate };
}

const CHAT_MODEL = 'openai/gpt-oss-120b';

type Stroke = {
  kind: 'line' | 'text' | 'circle' | 'rect' | 'arrow' | 'math' | 'mathline' | 'notes';
  id?: string;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  x?: number;
  y?: number;
  r?: number;
  w?: number;
  h?: number;
  text?: string;
  size?: number;
  color?: string;
  // Maths blocks: the model supplies the expression, the layout supplies x/y/w/h.
  nodes?: import('./_boardMath.js').MathNode[];
  lines?: import('./_boardMath.js').MathLine[];
  emphasis?: 'new' | 'changed' | 'faded';
  delayMs?: number;
  durationMs?: number;
};

type Segment = { say: string; shapes: Stroke[] };

const ALLOWED: Stroke['kind'][] = ['line', 'text', 'circle', 'rect', 'arrow', 'math', 'mathline', 'notes'];

function sendError(res: VercelResponse, status: number, message: string) {
  return res.status(status).json({ error: message });
}

function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(Boolean);
}

async function requireAdmin(req: VercelRequest, res: VercelResponse) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    sendError(res, 500, 'إعدادات الخادم ناقصة.');
    return null;
  }

  const header = req.headers.authorization;
  const token =
    typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';

  if (!token) {
    sendError(res, 401, 'سجّل دخول الإدارة الأول.');
    return null;
  }

  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await client.auth.getUser(token);

  if (error || !data.user) {
    sendError(res, 401, 'الجلسة انتهت. سجّل دخول تاني.');
    return null;
  }

  const email = String(data.user.email || '').toLowerCase();
  const allowed = adminEmails();

  if (!allowed.includes(email)) {
    sendError(res, 403, 'الحساب ده مش من إدارة النظام.');
    return null;
  }

  return { email };
}

// The same question as requireAdmin, asked quietly: no session or a session
// that is not an admin answers null instead of an error. Used where a visitor
// may or may not be signed in, such as opening a lesson link.
async function peekAdmin(req: VercelRequest): Promise<{ email: string } | null> {
  const header = req.headers.authorization;
  const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;

  try {
    const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await client.auth.getUser(token);
    const email = String(data?.user?.email || '').toLowerCase();
    return adminEmails().includes(email) ? { email } : null;
  } catch {
    return null;
  }
}

// Every number the model sends is clamped into the board it will be drawn on,
// so a wild coordinate can never push a stroke off the visible sheet.
function clamp(value: unknown, min: number, max: number, fallback: number) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(Math.max(number, min), max);
}

// The model sometimes writes a stroke as a call string, "circle(200,1200,5)",
// instead of an object. Same shape, different spelling: read it rather than
// throw the whole segment away.
function parseStrokeCall(raw: string): Record<string, unknown> | null {
  const match = raw.trim().match(/^([a-z]+)\s*\(([^)]*)\)$/i);
  if (!match) return null;
  const kind = match[1].toLowerCase();
  const args = match[2].match(/(?:[^,"']|"[^"]*"|'[^']*')+/g)?.map(value => value.trim().replace(/^["']|["']$/g, '')) ?? [];
  const num = (index: number) => Number(args[index]);
  if (kind === 'circle') return { kind, x: num(0), y: num(1), r: num(2) };
  if (kind === 'line' || kind === 'arrow') return { kind, x1: num(0), y1: num(1), x2: num(2), y2: num(3) };
  if (kind === 'rect') return { kind, x: num(0), y: num(1), w: num(2), h: num(3) };
  if (kind === 'text') return { kind, x: num(0), y: num(1), text: args[2] ?? '', size: num(3) };
  return null;
}

function cleanStroke(raw: unknown): Stroke | null {
  const item = (typeof raw === 'string' ? parseStrokeCall(raw) : raw || {}) as Record<string, unknown>;
  const kind = String(item.kind || '').toLowerCase() as Stroke['kind'];

  if (!ALLOWED.includes(kind)) return null;

  const color = typeof item.color === 'string' && item.color.startsWith('#') ? item.color : undefined;

  // Blocks go through their own sanitizer: no coordinate the model chose for a
  // maths or notes block ever reaches the board, only the content.
  if (isBoardBlock(item)) {
    const block = cleanMathBlock(item);
    return block ? (block as unknown as Stroke) : null;
  }

  // Timing and emphasis belong to every drawn stroke: they are what turns a
  // redrawn board into a derivation the eye can follow.
  const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 40) : undefined;
  const emphasis =
    item.emphasis === 'changed' || item.emphasis === 'faded' || item.emphasis === 'new'
      ? (item.emphasis as Stroke['emphasis'])
      : undefined;
  const delayMs = Number.isFinite(Number(item.delayMs)) ? Math.max(0, Number(item.delayMs)) : undefined;
  const durationMs = Number.isFinite(Number(item.durationMs))
    ? Math.min(Math.max(Number(item.durationMs), 120), 4000)
    : undefined;
  const part = Number((item as Record<string, unknown>).part);
  const partTitle = String((item as Record<string, unknown>).partTitle ?? '').slice(0, 80);
  const timing = { id, emphasis, delayMs, durationMs, ...(Number.isFinite(part) && part > 0 ? { part } : {}), ...(partTitle ? { partTitle } : {}) };

  if (kind === 'text') {
    const text = String(item.text ?? '').trim().slice(0, 80);
    if (!text) return null;
    return {
      kind,
      text,
      x: clamp(item.x, 0, 1000, 60),
      y: clamp(item.y, 0, 1400, 60),
      size: clamp(item.size, 16, 64, 34),
      color,
      ...timing,
    };
  }

  if (kind === 'circle') {
    return {
      kind,
      x: clamp(item.x, 0, 1000, 500),
      y: clamp(item.y, 0, 1400, 500),
      r: clamp(item.r, 4, 400, 30),
      color,
      ...timing,
    };
  }

  if (kind === 'rect') {
    return {
      kind,
      x: clamp(item.x, 0, 1000, 400),
      y: clamp(item.y, 0, 1400, 400),
      w: clamp(item.w, 20, 900, 200),
      h: clamp(item.h, 20, 900, 120),
      color,
      ...timing,
    };
  }

  return {
    kind,
    x1: clamp(item.x1, 0, 1000, 100),
    y1: clamp(item.y1, 0, 1400, 100),
    x2: clamp(item.x2, 0, 1000, 400),
    y2: clamp(item.y2, 0, 1400, 400),
    color,
    ...timing,
  };
}

function cleanSegments(raw: unknown): Segment[] {
  if (!Array.isArray(raw)) return [];

  return raw
    .map(item => {
      const segment = (item || {}) as Record<string, unknown>;
      const say = String(segment.say ?? '').trim().slice(0, 900);
      const rawShapes: unknown[] = Array.isArray(segment.shapes) ? [...segment.shapes] : [];

      // The model sometimes hangs the maths block off the segment itself,
      // "math": {...}, instead of putting it in shapes. It is the same
      // structured block, so it is read from there rather than lost.
      for (const key of ['math', 'mathline'] as const) {
        const loose = segment[key];
        if (loose && typeof loose === 'object' && !rawShapes.some(shape => {
          const s = shape as Record<string, unknown> | null;
          return s && s.kind === key;
        })) {
          rawShapes.push({ ...(loose as Record<string, unknown>), kind: key });
        }
      }

      const shapes = rawShapes.map(cleanStroke).filter((shape): shape is Stroke => Boolean(shape)).slice(0, 8);

      if (!say) return null;

      const part = Number(segment.part);
      const partTitle = String(segment.partTitle ?? '').trim().slice(0, 80);
      return {
        say,
        shapes,
        ...(Number.isFinite(part) && part > 0 ? { part } : {}),
        ...(partTitle ? { partTitle } : {}),
      };
    })
    .filter((segment): segment is Segment => Boolean(segment))
    .slice(0, 26);
}

// The fixed triangle the demo falls back to when the model returns something
// the board cannot draw. Written as a teacher draws it: one stroke per breath.
const TRIANGLE: { title: string; segments: Segment[] } = {
  title: 'المثلث — من أول ضلع لآخر ضلع',
  segments: [
    { say: 'تعالى نرسم مثلث. أول حاجة بنحدد الرأس اللي فوق، ونسميه أ.', shapes: [
      { kind: 'circle', x: 500, y: 210, r: 10, color: '#1f2937' },
      { kind: 'text', x: 545, y: 222, text: 'أ', size: 40, color: '#1f2937' },
    ] },
    { say: 'من أ ننزل بضلع مايل على الشمال، لحد النقطة ب. ده أول ضلع.', shapes: [
      { kind: 'line', x1: 500, y1: 210, x2: 250, y2: 720, color: '#1f2937' },
      { kind: 'circle', x: 250, y: 720, r: 10, color: '#1f2937' },
      { kind: 'text', x: 195, y: 780, text: 'ب', size: 40, color: '#1f2937' },
    ] },
    { say: 'ومن ب نمشي أفقي على اليمين، لحد النقطة ج. ده الضلع التاني.', shapes: [
      { kind: 'line', x1: 250, y1: 720, x2: 760, y2: 720, color: '#1f2937' },
      { kind: 'circle', x: 760, y: 720, r: 10, color: '#1f2937' },
      { kind: 'text', x: 815, y: 780, text: 'ج', size: 40, color: '#1f2937' },
    ] },
    { say: 'ونقفل الشكل بضلع راجع من ج لفوق عند أ. كده المثلث اتقفل.', shapes: [
      { kind: 'line', x1: 760, y1: 720, x2: 500, y2: 210, color: '#1f2937' },
    ] },
    { say: 'بقى عندنا تلات أضلاع: أ ب، و ب ج، و ج أ. وتلات رؤوس: أ و ب و ج.', shapes: [
      { kind: 'text', x: 235, y: 880, text: 'أ ب', size: 34, color: '#1a3f8f' },
      { kind: 'text', x: 235, y: 940, text: 'ب ج', size: 34, color: '#1a3f8f' },
      { kind: 'text', x: 235, y: 1000, text: 'ج أ', size: 34, color: '#1a3f8f' },
    ] },
    { say: 'وكل مثلث مجموع زواياه الداخلية مية وتمانين درجة، مهما كان شكله.', shapes: [
      { kind: 'text', x: 300, y: 1110, text: 'مجموع الزوايا = ١٨٠°', size: 34, color: '#8a6d00' },
    ] },
    { say: 'لو الضلعين أ ب و ج أ طلعوا متساويين في الطول، يبقى ده مثلث متساوي الساقين.', shapes: [
      { kind: 'line', x1: 460, y1: 640, x2: 520, y2: 620, color: '#0f766e' },
      { kind: 'line', x1: 545, y1: 640, x2: 605, y2: 620, color: '#0f766e' },
    ] },
  ],
};



// Fractions and powers are cases the schema can express only one way, so the
// answer has to use them: a circle-and-arrow sketch of a fraction is not a
// fraction, and it is refused rather than rendered.
function missingNotation(topic: string, segments: Segment[]): string {
  const wantsFraction = /كسر|كسور|fraction/i.test(topic);
  const wantsPower = /أس|اسس|قوى|power|exponent/i.test(topic);
  const wantsEquation = /معادل|equation/i.test(topic);

  // A lesson that is not maths is written, not drawn. If the topic carries no
  // maths at all, the board has to carry notes blocks with the lesson's own
  // content; a triangle with the lesson's name stuck at the end is refused.
  const isMathsTopic =
    /رياض|معادل|كسر|كسور|أس|اسس|قوى|جمع|طرح|ضرب|قسمة|مساحة|محيط|زاوية|زوايا|مثلث|مستطيل|مربع|دائرة|هندسة|عدد|أعداد|اعداد|نسبة|نسب|تقريب|طرح|graph|equation|fraction|power|geometry/i.test(
      topic,
    ) || /[0-9٠-٩]/.test(topic);

  if (!isMathsTopic) {
    const hasNotes = segments.some(segment =>
      segment.shapes.some(shape => String(shape.kind || '') === 'notes'),
    );
    if (!hasNotes) return 'the lesson is not maths and the board carries no notes block';
  }

  // An equation is not four dots with letters next to them. If the topic asks
  // for one to be solved, the answer has to carry a maths block the layout can
  // place; a hand-drawn sketch of the steps is refused.
  if (wantsEquation && !segments.some(segment => segment.shapes.some(shape => shape.kind === 'math' || shape.kind === 'mathline'))) {
    return 'the topic is an equation and the answer drew no maths block';
  }

  if (!wantsFraction && !wantsPower) return '';

  const nodes: { t?: string }[] = [];
  for (const segment of segments) {
    for (const shape of segment.shapes) {
      const anyShape = shape as unknown as {
        nodes?: { t?: string }[];
        lines?: { left?: { t?: string }[]; right?: { t?: string }[] }[];
      };
      if (Array.isArray(anyShape.nodes)) nodes.push(...anyShape.nodes);
      for (const line of anyShape.lines ?? []) {
        nodes.push(...(line.left ?? []), ...(line.right ?? []));
      }
    }
  }

  if (wantsFraction && !nodes.some(node => node.t === 'frac')) {
    return 'the topic is fractions and the answer drew none';
  }
  if (wantsPower && !nodes.some(node => node.t === 'sup')) {
    return 'the topic is powers and the answer drew no power';
  }
  return '';
}

const TTS_MODEL = 'gemini-3.8-flash-tts';
const VOICE = 'Leda';
const SAMPLE_RATE = 24000;
const DELIVERY_STYLE =
  'A warm, clear Egyptian teacher standing at a board: unhurried, plain words, a small pause before each point that matters, never a newsreader.';

// The provider refuses a burst: a whole lesson asked for at once comes back
// with a handful of lines spoken and the rest dropped, and the lesson used to be
// stored that way. Each line is asked for on its own, retried once after the
// wait the provider itself asks for, and cached the moment it lands.
const SPEECH_MAX_ATTEMPTS = 2;
const SPEECH_MAX_WAIT_SECONDS = 20;
// One line never gets longer than this, whatever the provider is doing: a hung
// request used to eat the whole function and the call died at the platform cap.
const SPEECH_REQUEST_TIMEOUT_MS = 15_000;

function sleep(ms: number) {
  return new Promise<void>(resolve => setTimeout(resolve, ms));
}

function providerRetrySeconds(detail: string, header: string | null): number {
  const fromBody = detail.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  if (fromBody) return Number(fromBody[1]);
  const fromHeader = Number(header);
  return Number.isFinite(fromHeader) && fromHeader > 0 ? fromHeader : 0;
}

async function speak(
  apiKey: string,
  text: string,
  timeoutMs = SPEECH_REQUEST_TIMEOUT_MS,
  maxWaitSeconds = SPEECH_MAX_WAIT_SECONDS
): Promise<{ audio: string | null; waitSeconds: number; status: number; ms: number; detail: string }> {
  let waitSeconds = 0;
  let detail = '';
  const startedAt = Date.now();

  for (let attempt = 1; attempt <= SPEECH_MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
        signal: controller.signal,
        body: JSON.stringify({
          model: TTS_MODEL,
          input: [
            {
              type: 'user_input',
              content: [
                { type: 'text', text: text.trim(), annotations: [{ type: 'speech_metadata', style: DELIVERY_STYLE }] },
              ],
            },
          ],
          response_format: { type: 'audio', mime_type: 'audio/l16', sample_rate: SAMPLE_RATE },
          generation_config: { speech_config: [{ voice: VOICE }] },
          stream: true,
        }),
      });

      if (!response.ok || !response.body) {
        detail = await response.text().catch(() => '');
        waitSeconds = providerRetrySeconds(detail, response.headers.get('retry-after'));
        console.error('board tts failed', response.status, waitSeconds, detail.slice(0, 500));

        const retryable = response.status === 429 || response.status >= 500;
        if (retryable && attempt < SPEECH_MAX_ATTEMPTS && waitSeconds <= maxWaitSeconds) {
          await sleep(Math.min(waitSeconds || 3, maxWaitSeconds) * 1000);
          continue;
        }

        return { audio: null, waitSeconds, status: response.status, ms: Date.now() - startedAt, detail: detail.slice(0, 240) };
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const chunks: Buffer[] = [];
      let pending = '';

      const handle = (block: string) => {
        const lines = block
          .split(/\r?\n/)
          .filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trim());

        if (lines.length === 0) return;

        const payload = lines.join('\n');
        if (!payload || payload === '[DONE]') return;

        try {
          const event = JSON.parse(payload);
          const delta = event?.delta;
          if (delta?.type === 'audio' && typeof delta.data === 'string') {
            const bytes = Buffer.from(delta.data, 'base64');
            if (bytes.length > 0) chunks.push(bytes);
          }
        } catch {
          // A partial event is dropped, never fatal: the next block parses whole.
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        pending = pending.replace(/\r\n/g, '\n');
        let separator = pending.indexOf('\n\n');
        while (separator !== -1) {
          handle(pending.slice(0, separator));
          pending = pending.slice(separator + 2);
          separator = pending.indexOf('\n\n');
        }
      }

      if (pending.trim()) handle(pending);

      if (chunks.length === 0) {
        console.error('board tts returned no audio', text.slice(0, 80));
        return { audio: null, waitSeconds: 0, status: 200, ms: Date.now() - startedAt, detail: 'no audio in stream' };
      }

      return { audio: Buffer.concat(chunks).toString('base64'), waitSeconds: 0, status: 200, ms: Date.now() - startedAt, detail: '' };
    } catch (error) {
      console.error('board tts error', error);
      return { audio: null, waitSeconds: 0, status: 0, ms: Date.now() - startedAt, detail: String((error as Error)?.message || error).slice(0, 160) };
    } finally {
      clearTimeout(timer);
    }
  }

  return { audio: null, waitSeconds, status: 0, ms: Date.now() - startedAt, detail };
}

async function writeCachedSpeech(text: string, encoded: string) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  await client.from('tts_audio_cache').upsert({
    id: cacheKey(text),
    model: TTS_MODEL,
    voice: VOICE,
    text_preview: text.slice(0, 160),
    byte_size: Math.round((encoded.length * 3) / 4),
    audio_base64: encoded,
  }, { onConflict: 'id' });
}

// A lesson is voiced a few lines per request, never all at once, and the call
// stops on its own budget instead of being cut by the platform. Each clip is
// cached the moment it lands, so the next call carries on from where this one
// stopped rather than starting the lesson over.
const VOICE_BUDGET_MS = 40_000;

// A stored lesson keeps the clips it already had: filling the gaps must never
// take a line that was already spoken and put it back to silence.
function mergeAudio(stored: unknown, cached: (string | null)[]): (string | null)[] {
  const kept = Array.isArray(stored) ? stored : [];
  return cached.map((clip, index) => {
    if (clip) return clip;
    const old = kept[index];
    return typeof old === 'string' && old ? old : null;
  });
}

const VOICE_BATCH = process.env.TTS_BATCHING === 'on' ? 3 : 1;

function rmsFrames(pcm: Buffer, frameMs = 20): number[] {
  const frameBytes = Math.round((SAMPLE_RATE * frameMs) / 1000) * 2;
  const out: number[] = [];
  for (let offset = 0; offset + frameBytes <= pcm.length; offset += frameBytes) {
    let sum = 0;
    for (let i = offset; i < offset + frameBytes; i += 2) {
      const sample = pcm.readInt16LE(i) / 32768;
      sum += sample * sample;
    }
    out.push(Math.sqrt(sum / (frameBytes / 2)));
  }
  return out;
}

// Split at silences, using character share as the expected boundary. A take
// whose pieces do not look right is refused, and the caller falls back to
// asking for the lines one at a time.
function splitTake(
  pcm: Buffer,
  texts: string[]
): { ok: boolean; pieces: Buffer[]; reason: string } {
  const levels = rmsFrames(pcm);
  if (levels.length < 40) return { ok: false, pieces: [], reason: 'too-short' };

  const totalChars = texts.reduce((sum, text) => sum + text.length, 0) || 1;
  const peak = Math.max(...levels, 0.0001);
  const quiet = levels.map(value => value < peak * 0.12);

  // Every silence long enough to be a pause between lines, wherever it is.
  const pauses: number[] = [];
  let cursor = 0;
  while (cursor < quiet.length) {
    if (!quiet[cursor]) {
      cursor += 1;
      continue;
    }
    let end = cursor;
    while (end < quiet.length && quiet[end]) end += 1;
    if (end - cursor >= 5) pauses.push(Math.round((cursor + end) / 2));
    cursor = end;
  }
  if (pauses.length === 0) return { ok: false, pieces: [], reason: 'no-silence' };

  const totalSeconds = pcm.length / 2 / SAMPLE_RATE;

  // Where each boundary should fall, by character share. The share is only a
  // hint: the cut goes to the pause nearest it, not to a guess between words.
  const expected: { frame: number; seconds: number }[] = [];
  let running = 0;
  for (const text of texts.slice(0, -1)) {
    running += text.length;
    const share = running / totalChars;
    expected.push({ frame: levels.length * share, seconds: totalSeconds * share });
  }

  const cuts: number[] = [];
  let previous = 0;
  for (const boundary of expected) {
    const candidates = pauses.filter(pause => pause > previous + 5);
    if (candidates.length === 0) return { ok: false, pieces: [], reason: 'no-silence' };
    candidates.sort((a, b) => Math.abs(a - boundary.frame) - Math.abs(b - boundary.frame));
    cuts.push(candidates[0]);
    previous = candidates[0];
  }

  cuts.sort((a, b) => a - b);
  const frameBytes = Math.round((SAMPLE_RATE * 20) / 1000) * 2;
  const bounds = [0, ...cuts, levels.length];
  const pieces = bounds.slice(0, -1).map((from, index) => pcm.subarray(from * frameBytes, bounds[index + 1] * frameBytes));

  if (pieces.length !== texts.length) return { ok: false, pieces: [], reason: 'count' };

  // A piece far from its expected length means the cut landed in the wrong
  // pause: refuse the take rather than ship a line that lost its words.
  for (let index = 0; index < pieces.length; index += 1) {
    const share = texts[index].length / totalChars;
    const expectedSeconds = totalSeconds * share;
    const actual = pieces[index].length / 2 / SAMPLE_RATE;
    if (expectedSeconds > 2 && (actual < expectedSeconds * 0.5 || actual > expectedSeconds * 1.5)) {
      return { ok: false, pieces: [], reason: 'piece-length' };
    }
  }

  return { ok: true, pieces, reason: '' };
}

async function voiceSegments(
  apiKey: string,
  segments: Segment[],
  cached: (string | null)[],
  budgetMs = VOICE_BUDGET_MS,
  maxWaitSeconds = SPEECH_MAX_WAIT_SECONDS
): Promise<{
  audio: (string | null)[];
  pending: number;
  stopped: string;
  tookMs: number;
  clips: { i: number; ms: number; status: number; wait: number; detail: string }[];
  batches: { segments: number; mode: 'batch' | 'solo' | 'fallback'; ms: number; status: number; reason?: string }[];
}> {
  const audio = [...cached];
  const started = Date.now();
  const clips: { i: number; ms: number; status: number; wait: number; detail: string }[] = [];
  let refusals = 0;
  let stopped = '';

  // The platform kills the function at 60s: stop well before that, whatever
  // the budget says, so a slow batch is a pause and never a lost call.
  const hardDeadline = started + 45_000;
  const batchLog: { segments: number; mode: 'batch' | 'solo' | 'fallback'; ms: number; status: number; reason?: string }[] = [];

  for (let index = 0; index < segments.length; index += 1) {
    if (audio[index]) continue;

    const spent = Date.now() - started;
    if (spent > budgetMs) {
      stopped = 'budget';
      break;
    }
    if (Date.now() > hardDeadline) {
      stopped = 'deadline';
      break;
    }

    // The day's speech budget is asked before the provider is called, and a
    // spent budget stops the lesson here: the rest stays silent, never retried.
    try {
      if (!(await ttsReserve())) {
        stopped = 'tts_budget';
        break;
      }
    } catch {
      stopped = 'tts_budget';
      break;
    }

    // A group of up to three unvoiced lines goes in one request.
    const group: number[] = [];
    for (let next = index; next < segments.length && group.length < VOICE_BATCH; next += 1) {
      if (!audio[next]) group.push(next);
    }

    const texts = group.map(segmentIndex => segments[segmentIndex].say);
    let handled = false;

    if (group.length > 1) {
      const leftToDeadline = Math.max(hardDeadline - Date.now(), 1_000);
      const batched = await speak(
        apiKey,
        texts.join('\n\n'),
        Math.min(25_000, leftToDeadline),
        maxWaitSeconds
      );

      if (batched.audio) {
        const take = Buffer.from(batched.audio, 'base64');
        const split = splitTake(take, texts);

        if (split.ok) {
          group.forEach((segmentIndex, position) => {
            const clip = split.pieces[position].toString('base64');
            audio[segmentIndex] = clip;
            void writeCachedSpeech(segments[segmentIndex].say, clip).catch(() => undefined);
          });
          batchLog.push({ segments: group.length, mode: 'batch', ms: batched.ms, status: batched.status });
          refusals = 0;
          handled = true;
        } else {
          // A take that will not split cleanly is thrown away and the lines are
          // asked for one at a time: a lesson never ships with a clipped line.
          batchLog.push({ segments: group.length, mode: 'fallback', ms: batched.ms, status: batched.status, reason: split.reason });
        }
      } else {
        batchLog.push({ segments: group.length, mode: 'fallback', ms: batched.ms, status: batched.status, reason: 'no-audio' });
        if (batched.waitSeconds > maxWaitSeconds) {
          stopped = 'provider_wait';
          break;
        }
      }
    }

    if (handled) continue;

    for (const segmentIndex of group) {
      const left = budgetMs - (Date.now() - started);
      if (left <= 0) {
        stopped = 'budget';
        break;
      }

      const result = await speak(
        apiKey,
        segments[segmentIndex].say,
        Math.min(SPEECH_REQUEST_TIMEOUT_MS, left + 5_000),
        maxWaitSeconds
      );
      clips.push({ i: segmentIndex, ms: result.ms, status: result.status, wait: result.waitSeconds, detail: result.detail });
      batchLog.push({ segments: 1, mode: 'solo', ms: result.ms, status: result.status });

      if (result.audio) {
        audio[segmentIndex] = result.audio;
        refusals = 0;
        try {
          await writeCachedSpeech(segments[segmentIndex].say, result.audio);
        } catch {
          // A cache that will not write never stops the lesson from playing.
        }
      } else {
        refusals += 1;
        if (result.waitSeconds > maxWaitSeconds) {
          stopped = 'provider_wait';
          break;
        }
        if (result.waitSeconds > 0) {
          await sleep(Math.min(result.waitSeconds, maxWaitSeconds) * 1000);
        }
        if (refusals >= 3) {
          stopped = 'provider';
          break;
        }
      }
    }

    if (stopped) break;
  }

  const pending = audio.filter(clip => !clip).length;

  return { audio, pending, stopped, tookMs: Date.now() - started, clips, batches: batchLog };
}


function serviceDb() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return sendError(res, 405, 'Method not allowed.');

  const body = (req.body || {}) as { topic?: string; probe?: boolean; students?: unknown; entry?: string; session?: string; deliver?: boolean; students_count?: unknown; audience?: string; cleanup?: string; dry?: boolean; curriculum?: string; stage?: string; term?: string; language?: string; action?: string; lesson_id?: string; part_index?: number; audio_limit?: number; lesson_content?: string; lesson_url?: string; student_id?: string; part?: number; question?: string; segment?: number; position_ms?: number; answer?: string; audioBase64?: string; mimeType?: string };

  // A student opening a lesson the school wrote. The lesson's details are the
  // only source the tutor is given, the language is the subject's, and a lesson
  // that carries only a name is refused instead of being invented.
  if (body.action === 'teach' || body.action === 'teach_fill') {
    const db = serviceDb();
    if (!db) return sendError(res, 500, 'مش قادر أفتح الدرس.');

    const lessonId = String(body.lesson_id || '').trim();
    if (!lessonId) return sendError(res, 400, 'الدرس مش محدد.');

    const studentId = String(body.student_id || '').trim();
    const { data: student } = await db
      .from('students')
      .select('id,name,content_access_enabled')
      .eq('id', studentId)
      .maybeSingle();

    if (!student) return sendError(res, 403, 'افتح الدرس من حساب الطالب.');
    if ((student as { content_access_enabled?: boolean }).content_access_enabled === false) {
      return sendError(res, 403, 'الوصول للمحتوى مقفول على الحساب ده.');
    }

    const { data: lessonRow } = await db
      .from('curriculum_lessons')
      .select('id,name,name_ar,content,source_text,summary,key_points,focus_note,unit_id')
      .eq('id', lessonId)
      .maybeSingle();
    if (!lessonRow) return sendError(res, 404, 'الدرس مش موجود.');

    const { data: unitRow } = await db
      .from('curriculum_units')
      .select('name,name_ar,term,subject_id')
      .eq('id', (lessonRow as { unit_id?: string }).unit_id || '')
      .maybeSingle();

    const { data: subjectRow } = unitRow?.subject_id
      ? await db
        .from('curriculum_grade_subjects')
        .select('subject_name,subject_name_ar,language,grade')
        .eq('id', unitRow.subject_id)
        .maybeSingle()
      : { data: null };

    const lang = teachLanguage(subjectRow?.language);
    const partIndex = Math.min(Math.max(Number(body.part) || 1, 1), 6);
    const token = `teach_${lessonId}_${lang}_p${partIndex}`;

    const { data: storedRow } = await db
      .from('trial_lessons')
      .select('id,content')
      .eq('entry_token', token)
      .maybeSingle();

    const storedContent = (storedRow?.content || {}) as Record<string, unknown>;
    const storedSegments = (Array.isArray(storedContent.segments) ? storedContent.segments : []) as Segment[];
    const speechKey = process.env.GEMINI_API_KEY;

    // Already prepared: serve what is stored and voice what is still missing.
    // The part is paid for once, and every student after that opens it.
    if (storedSegments.length > 0) {
      const cached = await Promise.all(storedSegments.map(segment => readCachedSpeech(segment.say)));
      const kept = mergeAudio(storedContent.audio, cached);
      const missing = kept.filter(clip => !clip).length;
      let audio = kept;
      let pending = missing;

      if (speechKey && missing > 0) {
        const voiced = await voiceSegments(speechKey, storedSegments, kept, 30_000, 3);
        audio = voiced.audio;
        pending = voiced.pending;
        await db
          .from('trial_lessons')
          .update({ content: { ...storedContent, audio } })
          .eq('id', (storedRow as { id: string }).id);
      }

      return res.status(200).json({
        title: String(storedContent.title || ''),
        segments: storedSegments,
        audio,
        sampleRate: Number(storedContent.sampleRate) || SAMPLE_RATE,
        voice: String(storedContent.voice || VOICE),
        total: storedSegments.length,
        pending,
        part: partIndex,
        total_parts: Number(storedContent.total_parts) || null,
        language: lang,
        prepared: true,
      });
    }

    if (body.action === 'teach_fill') {
      return sendError(res, 404, 'الجزء ده لسه ما اتولّدش.');
    }

    const brief = lessonBrief(lessonRow as Record<string, unknown>);
    if (!brief.text || brief.missing.length === 2) {
      return res.status(422).json({
        error: 'الدرس ده لسه عليه اسمه بس: مفيش تفاصيل (بيتكلم عن إيه / النقط المهمة). مش هألّف محتوى من عنوان — المدرسة أو الأدمن لازم يكتبوا تفاصيله الأول.',
        lesson_id: lessonId,
        missing: brief.missing,
      });
    }

    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) return sendError(res, 500, 'مفتاح الموديل مش مضبوط على الخادم.');

    const languageInfo = TEACH_LANGUAGES[lang];
    const lessonName = String(
      (lessonRow as { name_ar?: string; name?: string }).name_ar
      || (lessonRow as { name?: string }).name
      || ''
    );
    const subjectName = String(subjectRow?.subject_name_ar || subjectRow?.subject_name || 'غير محددة');
    const unitName = String(unitRow?.name_ar || unitRow?.name || 'غير محددة');

    const teachPrompt = [
      'أنت مدرّس مصري قدام سبورة، بتشرح درس من المنهج، والسبورة بتترسم مع كلامك.',
      `الدرس: ${lessonName}. المادة: ${subjectName}. الوحدة: ${unitName}. الصف: ${subjectRow?.grade || 'غير محدد'}.`,
      `الجزء المطلوب: ${partIndex}. ${partIndex === 1 ? 'ابدأ من أول فكرة في الدرس.' : 'كمّل من غير ما تعيد اللي قبله.'}`,
      `لغة الشرح: ${languageInfo.name}. ${languageInfo.rule}`,
      languageNeedsElision(lang)
        ? 'قاعدة إلزامية في اللغة دي: الإليزيون. الأداة المعرفة قبل حرف متحرك بتندمج: l\'article مش le article، l\'école مش la école، l\'amico مش lo amico، l\'italiano مش la italiano. أي عنوان أو سطر على السبورة فيه أداة قبل حرف متحرك لازم يتكتب بالشكل المضغوط ده.'
        : '',
      'مصدر الحقيقة الوحيد هو تفاصيل الدرس دي (اللي المدرسة كتبتها). ممنوع تألّف محتوى من عندك، وممنوع تتكلم عن العنوان كفكرة عامة:',
      brief.text,
      'شكل الرد:',
      '- من ٥ لـ ٧ segments للجزء الواحد، وكل segment من ٥٠ لـ ٨٠ كلمة كلام حقيقي عن الدرس.',
      '- كل segment فيه بلوك على السبورة: notes لدرس مش رياضيات، أو math / mathline للرياضيات.',
      '- سطور البلوك بنفس لغة المحتوى، وكل سطر معلومة من الدرس نفسه (تعريف، مثال، خطوة) — مش كلام عام.',
      '- لو هتنبّه على غلط، اكتبه بصيغة المنع بس: «ما تكتبش le article» أو «الغلط: كتابة le قبل حرف متحرك». ممنوع تمامًا تسمية شكل صحيح بأنه غلط، وممنوع سطر فيه كلمة (incorrect/خطأ/غلط) وهو بيشاور على شكل مضبوط زي l\'école.',
      '- ممنوع segment من غير بلوك على السبورة، وممنوع رسم أشكال هندسية أو إحداثيات في درس مش رياضيات.',
      'رجّع JSON بالشكل ده بالظبط:',
      '{"title":"عنوان الجزء","parts":3,"segments":[{"say":"فقرة شرح كاملة","shapes":[{"kind":"notes","text":["سطر أول","سطر تاني"]}]}]}',
      'و"parts" = عدد أجزاء الدرس الكاملة اللي محتاجها الدرس ده (من ٢ لـ ٤). الطالب لازم يعرف إن فيه باقي.',
      'مثال بلوك notes: {"kind":"notes","text":["Le article défini: le, la, les","le + nom masculin"]}',
      'مثال بلوك رياضيات: {"kind":"math","nodes":[{"t":"text","v":"2x"},{"t":"op","v":"+"},{"t":"text","v":"5"},{"t":"op","v":"="},{"t":"text","v":"13"}]}',
    ].join('\n');

    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model: CHAT_MODEL,
          messages: [{ role: 'user', content: teachPrompt }],
          temperature: 0.4,
          max_completion_tokens: 4200,
          response_format: { type: 'json_object' },
          stream: false,
        }),
      });

      const data = (await response.json().catch(() => null)) as {
        choices?: { message?: { content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
        model?: string;
        error?: { message?: string };
      } | null;

      if (!response.ok) {
        const message = String(data?.error?.message || '');
        const wait = Number((message.match(/try again in ([0-9.]+)s/i) || [])[1]);
        return res.status(response.status === 429 ? 429 : 502).json({
          error: 'المزوّد مش راضي يشرح دلوقتي. جرّب تاني بعد شوية.',
          detail: message.slice(0, 300),
          retry_after: Number.isFinite(wait) ? Math.ceil(wait) + 2 : 20,
        });
      }

      const parsed = JSON.parse(String(data?.choices?.[0]?.message?.content || '')) as {
        title?: string;
        parts?: unknown;
        segments?: unknown;
      };
      const totalParts = Math.min(Math.max(Math.round(Number(parsed.parts) || 0), 0), 6) || null;
      const cleaned = applyBoardHygiene(layoutMathFlow(layoutTriangleFurniture(cleanSegments(parsed.segments))));
      const spokenChars = cleaned.reduce((total, segment) => total + segment.say.length, 0);
      const withBoard = cleaned.filter(segment => segment.shapes.length > 0).length;

      // A part that talks but never draws is not a board lesson, and a part
      // that stops after two lines is the model giving up: both are refused,
      // and nothing is stored or invoiced.
      if (cleaned.length < 4 || spokenChars < 700 || withBoard < Math.ceil(cleaned.length / 2)) {
        return res.status(502).json({
          error: 'الجزء ده مرجّعش شرح صالح، فمفيش حاجة اتسجلت. جرّب تاني.',
          segments: cleaned.length,
          chars: spokenChars,
          drawn: withBoard,
          retry_after: 5,
        });
      }

      const promptTokens = Number(data?.usage?.prompt_tokens) || 0;
      const completionTokens = Number(data?.usage?.completion_tokens) || 0;
      const model = String(data?.model || CHAT_MODEL);
      // Elision is corrected on the text that reaches the board, not left to
      // the model: "Le article défini" teaches the wrong article.
      // A line that labels a correct form as the mistake teaches the opposite
      // of the lesson: it is dropped before it ever reaches the board.
      cleaned.forEach(segment => {
        segment.shapes.forEach(shape => {
          const block = shape as unknown as { kind?: string; text?: unknown };
          if (block.kind === 'notes' && Array.isArray(block.text)) {
            block.text = dropFalseErrorLines(block.text as string[]);
          }
        });
      });

      if (languageNeedsElision(lang)) {
        cleaned.forEach(segment => {
          segment.say = fixElision(segment.say);
          segment.shapes.forEach(shape => {
            const block = shape as unknown as { kind?: string; text?: unknown };
            if (block.kind === 'notes' && Array.isArray(block.text)) {
              block.text = (block.text as string[]).map(line => fixElision(line));
            }
          });
        });
      }

      const title = (languageNeedsElision(lang) ? fixElision(String(parsed.title || lessonName)) : String(parsed.title || lessonName)).slice(0, 80);

      // Voicing is budgeted like every other lesson: what does not fit now is
      // filled on the next open, and every line is cached the moment it lands.
      let audio = await Promise.all(cleaned.map(segment => readCachedSpeech(segment.say)));
      let pending = audio.filter(clip => !clip).length;

      if (speechKey && pending > 0) {
        const voiced = await voiceSegments(speechKey, cleaned, audio, 30_000, 3);
        audio = voiced.audio;
        pending = voiced.pending;
      }

      const term = unitRow?.term === 'first' ? 'term1' : unitRow?.term === 'second' ? 'term2' : 'full';

      const { error: insertError } = await db.from('trial_lessons').insert({
        curriculum: String(subjectRow?.subject_name_ar || subjectRow?.subject_name || '').slice(0, 120) || null,
        stage: String(subjectRow?.grade || '').slice(0, 80) || null,
        lesson_name: lessonName.slice(0, 120),
        term,
        language: lang,
        students_count: 1,
        prerequisites: [],
        content: {
          kind: 'board',
          title,
          segments: cleaned,
          audio,
          sampleRate: SAMPLE_RATE,
          voice: VOICE,
          language: lang,
          part: partIndex,
          total_parts: totalParts,
          lesson_id: lessonId,
        },
        // A prepared part is not a link: nothing opens it as one, it is read
        // back by lesson, language and part.
        entry_token: token,
        status: 'used',
        used_at: new Date().toISOString(),
        model,
        tokens_used: promptTokens + completionTokens,
        cost_usd: estimateCostUsd(promptTokens, completionTokens),
        created_by: 'school-content',
      });

      if (insertError) {
        console.warn('teach lesson store skipped', insertError.message);
      }

      try {
        await recordUsage({
          studentId: String((student as { id?: string }).id || '') || null,
          studentName: String((student as { name?: string }).name || 'طالب'),
          type: 'board_lesson',
          subject: subjectName,
          promptTokens,
          completionTokens,
          model,
        });
      } catch (error) {
        console.warn('teach usage logging skipped', error);
      }

      return res.status(200).json({
        title,
        segments: cleaned,
        audio,
        sampleRate: SAMPLE_RATE,
        voice: VOICE,
        total: cleaned.length,
        pending,
        part: partIndex,
        total_parts: totalParts,
        language: lang,
        model,
      });
    } catch (error) {
      return res.status(502).json({
        error: 'الشرح فشل. جرّب تاني.',
        detail: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300),
        retry_after: 10,
      });
    }
  }


  // A lesson stored before a whole lesson could be voiced fills the rest the
  // first time someone opens it: the opener holds the session key, and every
  // line is cached, so the spend happens once for every student after that.

  // ------------------------------------------------------------- stop and ask
  //
  // A student stops the explanation and asks a question. The answer is written
  // from the lesson's own content only, drawn on the board beside what was
  // being explained, and logged with the place the student stopped at — the
  // record a per-student profile is built from later. Nothing here guesses who
  // the student is or what they already know: it answers what they asked.
  if (body.action === 'ask' || body.action === 'ask_voice' || body.action === 'ask_audio' || body.action === 'pause' || body.action === 'replay') {
    const db = serviceDb();
    if (!db) return sendError(res, 500, 'مش قادر أفتح الدرس.');

    const startedAt = Date.now();
    const part = Math.min(Math.max(Number(body.part) || 1, 1), 12);
    const segmentIndex = Math.max(Number(body.segment) || 0, 0);
    const lessonId = String(body.lesson_id || '').trim();
    const entryToken = String(body.entry || '').trim();
    const sessionKey = String(body.session || '').trim();
    const studentId = String(body.student_id || '').trim();
    const positionMs = Math.max(Number(body.position_ms) || 0, 0);

    // A question asked by voice: the recording is transcribed here, on the
    // same board the answer will be written on, so the student never leaves
    // the lesson to ask.
    if (body.action === 'ask_audio') {
      const speechKey = process.env.GROQ_API_KEY;
      if (!speechKey) return sendError(res, 500, 'خدمة الصوت مش مضبوطة على الخادم.');

      const raw = String(body.audioBase64 || '').replace(/^data:audio\/[^;]+;base64,/, '').trim();
      const mimeType = String(body.mimeType || '').split(';')[0].trim().toLowerCase();
      const extensions: Record<string, string> = {
        'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/mp4': 'mp4', 'audio/mpeg': 'mp3',
      };
      const extension = extensions[mimeType];
      if (!extension || !/^[A-Za-z0-9+/]*={0,2}$/.test(raw)) {
        return sendError(res, 400, 'الصوت مش مقروء.');
      }

      const bytes = Buffer.from(raw, 'base64');
      if (bytes.length === 0 || bytes.length > 2 * 1024 * 1024) {
        return sendError(res, 413, 'الصوت طويل أوي. اسأل في جملة واحدة.');
      }

      const audioBlob = new Blob(
        [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
        { type: mimeType }
      );
      const form = new FormData();
      form.append('file', audioBlob, `question.${extension}`);
      form.append('model', 'whisper-large-v3');
      form.append('language', 'ar');
      form.append('response_format', 'json');
      form.append('temperature', '0');
      form.append(
        'prompt',
        [
          'The speaker is an Egyptian student asking a question about a school lesson.',
          'Transcribe exactly what the speaker says in Egyptian Arabic, in Arabic script.',
          'Preserve English words and technical terms in English.',
          'Do not translate, paraphrase or correct the speaker.',
        ].join(' ')
      );

      const transcribed = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${speechKey.trim()}` },
        body: form,
      });

      if (!transcribed.ok) {
        return res.status(502).json({ error: 'مسعتش السؤال. جرّب تكتبه.', text: '' });
      }

      const result = (await transcribed.json().catch(() => null)) as { text?: string } | null;
      const text = String(result?.text || '').trim().slice(0, 600);
      return res.status(200).json({ text, hasSpeech: Boolean(text) });
    }

    // Where the student stopped is worth keeping on its own: the parts they
    // stop in are the parts that need a better explanation.
    if (body.action === 'pause' || body.action === 'replay') {
      const { error: pauseError } = await db.from('lesson_questions').insert({
        kind: body.action === 'replay' ? 'replay' : 'pause',
        student_id: studentId || null,
        lesson_id: lessonId || null,
        entry_token: entryToken || null,
        part,
        segment_index: segmentIndex,
        position_ms: Math.round(positionMs),
      });
      // The lesson goes on either way, but a record that failed is reported so
      // it is never mistaken for one that landed.
      if (pauseError) {
        console.warn('lesson question not recorded', pauseError.message);
        return res.status(200).json({ logged: false, error: pauseError.message });
      }
      return res.status(200).json({ logged: true });
    }

    const question = String(body.question || '').trim().slice(0, 600);
    if (question.length < 2) return sendError(res, 400, 'اكتب سؤالك الأول.');

    // What the student is being taught, from the board they are looking at.
    let title = '';
    let says: string[] = [];
    let sourceLessonId = lessonId;

    if (entryToken) {
      const { data: row } = await db
        .from('trial_lessons')
        .select('id,lesson_name,content')
        .eq('entry_token', entryToken)
        .maybeSingle();
      const content = (row?.content || {}) as Record<string, unknown>;
      const storedKey = String(content.session_key || '');
      if (storedKey && sessionKey && storedKey !== sessionKey) {
        return sendError(res, 403, 'اللينك مش مفتوح من هنا.');
      }
      const segments = Array.isArray(content.segments) ? (content.segments as { say?: string }[]) : [];
      says = segments.map(item => String(item?.say || '')).filter(Boolean);
      title = String(content.title || row?.lesson_name || '');
      sourceLessonId = String(content.lesson_id || '') || lessonId;
    }

    if (says.length === 0 && sourceLessonId) {
      // The prepared part the board plays: the answer is written from the same
      // words the student heard, so a part that was already explained is never
      // answered from a different lesson.
      const { data: rows } = await db
        .from('trial_lessons')
        .select('id,content')
        .like('entry_token', `teach_${sourceLessonId}_%`);
      const stored = (rows || []).map(row => ({ row, content: (row.content || {}) as Record<string, unknown> }));
      const match = stored.find(item => Number(item.content.part || 1) === part) || stored[0];
      if (match) {
        const segments = Array.isArray(match.content.segments) ? (match.content.segments as { say?: string }[]) : [];
        says = segments.map(item => String(item?.say || '')).filter(Boolean);
        title = title || String(match.content.title || '');
      }
    }

    let details = '';
    if (sourceLessonId) {
      const { data: lessonRow } = await db
        .from('curriculum_lessons')
        .select('name,name_ar,summary,key_points,focus_note,source_text,content')
        .eq('id', sourceLessonId)
        .maybeSingle();
      if (lessonRow) {
        title = title || String(lessonRow.name_ar || lessonRow.name || '');
        details = [
          String(lessonRow.summary || '').trim(),
          String(lessonRow.key_points || '').trim(),
          String(lessonRow.focus_note || '').trim(),
          String(lessonRow.source_text || lessonRow.content || '').trim().slice(0, 3000),
        ].filter(Boolean).join('\n');
      }
    }

    const sourceText = [details, says.join('\n')].filter(Boolean).join('\n').trim();

    // A lesson that carries only its name is not taught, and it is not
    // answered from a model's memory either: the student is told the truth.
    if (!sourceText) {
      const honest = 'الدرس ده لسه عليه اسمه بس، مفيش شرح مكتوب أجاوب منه. مش هألّف إجابة من عندي.';
      const { error: emptyError } = await db.from('lesson_questions').insert({
        kind: 'ask',
        student_id: studentId || null,
        lesson_id: sourceLessonId || null,
        entry_token: entryToken || null,
        part,
        segment_index: segmentIndex,
        position_ms: Math.round(positionMs),
        question,
        answer: honest,
        scope: 'no_content',
        latency_ms: Date.now() - startedAt,
      });
      if (emptyError) console.warn('ask log skipped', emptyError.message);
      return res.status(200).json({
        answer: honest,
        scope: 'no_content',
        board: [],
        audio: null,
        sampleRate: SAMPLE_RATE,
        latency_ms: Date.now() - startedAt,
      });
    }

    // A prepared answer is served again for the same question on the same
    // part: a second student asking what the first one asked costs nothing.
    const questionKey = createHash('sha256')
      .update(`${sourceLessonId || entryToken}|${part}|${question.replace(/\s+/g, ' ').trim()}`)
      .digest('hex');

    if (body.action === 'ask_voice') {
      // The voice is fetched on its own so the written answer is on the board
      // while the speech is still being made.
      const spokenText = String(body.answer || '').trim().slice(0, 700);
      if (!spokenText) return sendError(res, 400, 'مفيش نص يتقال.');
      const cached = await readCachedSpeech(spokenText);
      if (cached) {
        return res.status(200).json({ audio: cached, sampleRate: SAMPLE_RATE, cached: true, latency_ms: Date.now() - startedAt });
      }
      const speechKey = process.env.GEMINI_API_KEY;
      if (!speechKey) return res.status(200).json({ audio: null, sampleRate: SAMPLE_RATE, reason: 'no-key' });
      try {
        if (!(await ttsReserve())) return res.status(200).json({ audio: null, sampleRate: SAMPLE_RATE, reason: 'budget' });
      } catch {
        return res.status(200).json({ audio: null, sampleRate: SAMPLE_RATE, reason: 'budget' });
      }
      const spoken = await speak(speechKey, spokenText, 20_000, 2);
      if (!spoken.audio) {
        return res.status(200).json({ audio: null, sampleRate: SAMPLE_RATE, reason: 'provider', detail: spoken.detail });
      }
      await writeCachedSpeech(spokenText, spoken.audio);
      return res.status(200).json({ audio: spoken.audio, sampleRate: SAMPLE_RATE, latency_ms: Date.now() - startedAt });
    }

    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) return sendError(res, 500, 'مفتاح الموديل مش مضبوط على الخادم.');

    const askPrompt = [
      'أنت المدرّس اللي بيشرح الدرس ده على السبورة، وطالب وقّف الشرح عشان يسأل سؤال.',
      title ? `الدرس: ${title}.` : '',
      'مصدر الحقيقة الوحيد هو محتوى الدرس ده بالظبط:',
      '"""',
      sourceText.slice(0, 6000),
      '"""',
      'السؤال:',
      question,
      'قواعد إلزامية:',
      '- جاوب من محتوى الدرس ده بس. ممنوع تجيب معلومة من بره الدرس.',
      '- لو السؤال مش موجود في الدرس، خلي scope = "outside"، واكتب في answer جملة واحدة صريحة إن الحاجة دي مش في الدرس ده، واذكر أقرب حاجة في الدرس ليها من المحتوى اللي فوق، من غير ما تخترع.',
      '- answer هتتقال بصوت: من ٢٥ لـ ٦٠ كلمة، مصري بسيط، وتبدأ بالجواب على طول من غير مقدمات.',
      '- board: من سطر لـ ٤ سطور قصيرة (كل سطر أقل من ٦٠ حرف) هتتكتب على السبورة جنب الشرح: خلاصة الجواب أو الخطوة.',
      '- لو الدرس رياضيات والجواب فيه معادلة، استخدم {"kind":"math","nodes":[...]} بدل notes، بنفس شكل {"t":"text","v":"2x"},{"t":"op","v":"+"}.',
      'رجّع JSON بالشكل ده بالظبط: {"scope":"lesson","answer":"...","board":{"kind":"notes","text":["سطر أول","سطر تاني"]}}',
    ].filter(Boolean).join('\n');

    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model: CHAT_MODEL,
          messages: [{ role: 'user', content: askPrompt }],
          temperature: 0.3,
          max_completion_tokens: 900,
          response_format: { type: 'json_object' },
          stream: false,
        }),
      });

      const data = (await response.json().catch(() => null)) as {
        choices?: { message?: { content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
        model?: string;
        error?: { message?: string };
      } | null;

      if (!response.ok) {
        const message = String(data?.error?.message || '');
        const wait = Number((message.match(/try again in ([0-9.]+)s/i) || [])[1]);
        return res.status(response.status === 429 ? 429 : 502).json({
          error: 'مش قادر أجاوب دلوقتي. جرّب تاني بعد شوية.',
          detail: message.slice(0, 300),
          retry_after: Number.isFinite(wait) ? Math.ceil(wait) + 2 : 10,
        });
      }

      const parsed = JSON.parse(String(data?.choices?.[0]?.message?.content || '{}')) as {
        scope?: string;
        answer?: string;
        board?: unknown;
      };

      const answer = String(parsed.answer || '').trim().slice(0, 700);
      if (!answer) {
        return res.status(502).json({ error: 'الرد جه فاضي. جرّب تسأل تاني.', retry_after: 5 });
      }

      // Only the two block kinds the board can draw are accepted; anything else
      // is dropped rather than drawn as a broken shape.
      const boardInput = Array.isArray(parsed.board) ? parsed.board : parsed.board ? [parsed.board] : [];
      const shapes: Stroke[] = [];
      boardInput.slice(0, 2).forEach(item => {
        const block = (item || {}) as Record<string, unknown>;
        if (block.kind === 'notes') {
          const lines = (Array.isArray(block.text) ? block.text : [])
            .map(line => String(line || '').trim().slice(0, 80))
            .filter(Boolean)
            .slice(0, 4);
          if (lines.length > 0) shapes.push({ kind: 'notes', text: lines } as unknown as Stroke);
          return;
        }
        if (block.kind === 'math' || block.kind === 'mathline') {
          const cleaned = cleanStroke({ ...block, kind: block.kind });
          if (cleaned) shapes.push(cleaned);
        }
      });

      const scope = String(parsed.scope || 'lesson') === 'outside' ? 'outside' : 'lesson';
      const promptTokens = Number(data?.usage?.prompt_tokens) || 0;
      const completionTokens = Number(data?.usage?.completion_tokens) || 0;
      const model = String(data?.model || CHAT_MODEL);

      const { error: logError } = await db.from('lesson_questions').insert({
        kind: 'ask',
        student_id: studentId || null,
        lesson_id: sourceLessonId || null,
        entry_token: entryToken || null,
        part,
        segment_index: segmentIndex,
        position_ms: Math.round(positionMs),
        question,
        question_hash: questionKey,
        answer,
        scope,
        board: shapes as unknown as Record<string, unknown>[],
        model,
        tokens: promptTokens + completionTokens,
        latency_ms: Date.now() - startedAt,
      });
      if (logError) console.warn('ask log skipped', logError.message);

      try {
        await recordUsage({
          studentId: studentId || null,
          studentName: 'طالب',
          type: 'board_question',
          subject: null,
          promptTokens,
          completionTokens,
          model,
        });
      } catch (error) {
        console.warn('ask usage logging skipped', error);
      }

      return res.status(200).json({
        answer,
        scope,
        board: shapes,
        audio: null,
        sampleRate: SAMPLE_RATE,
        model,
        latency_ms: Date.now() - startedAt,
      });
    } catch (error) {
      return res.status(502).json({
        error: 'الرد فشل. جرّب تسأل تاني.',
        detail: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300),
        retry_after: 10,
      });
    }
  }

  if (body.action === 'fill') {
    const db = serviceDb();
    if (!db) return sendError(res, 500, 'مش قادر أفتح الدرس.');

    const speechKey = process.env.GEMINI_API_KEY;
    const entryToken = String(body.entry || '').trim();
    const sessionKey = String(body.session || '').trim();

    const { data: row } = await db.from('trial_lessons').select('id,content').eq('entry_token', entryToken).maybeSingle();
    const content = (row?.content || {}) as Record<string, unknown>;
    const stored = (Array.isArray(content.segments) ? content.segments : []) as Segment[];

    if (!row || stored.length === 0) return sendError(res, 404, 'اللينك مش موجود.');
    if (!sessionKey || content.session_key !== sessionKey) return sendError(res, 403, 'اللينك مش مفتوح من هنا.');

    const cached = await Promise.all(stored.map(segment => readCachedSpeech(segment.say)));
    const kept = mergeAudio(content.audio, cached);
    const missing = kept.filter(clip => !clip).length;

    if (!speechKey || missing === 0) {
      return res.status(200).json({
        total: stored.length,
        voiced: kept.length - missing,
        pending: missing,
        stopped: missing === 0 ? undefined : 'no_key',
      });
    }

    const voiced = await voiceSegments(speechKey, stored, kept, 25_000, 4);
    await db.from('trial_lessons').update({ content: { ...content, audio: voiced.audio } }).eq('id', row.id);

    return res.status(200).json({
      total: stored.length,
      voiced: stored.length - voiced.pending,
      pending: voiced.pending,
      stopped: voiced.stopped || undefined,
      tookMs: voiced.tookMs,
      clips: voiced.clips,
    });
  }

  // A student opening the single-use link: the lesson is consumed here, and a
  // second open sends them to the main site instead of an error page.
  if (body.entry) {
    const entryToken = String(body.entry).trim();
    // A library row is the stored explanation, not a link: no one opens it.
    if (entryToken.startsWith('lib_')) {
      return res.status(404).json({ error: 'اللينك مش موجود.', redirect: '/' });
    }
    const db = serviceDb();
    if (!db) return sendError(res, 500, 'مش قادر أفتح الدرس.');

    const { data: row } = await db.from('trial_lessons').select('*').eq('entry_token', entryToken).maybeSingle();
    const content = (row?.content || null) as {
      kind?: string;
      title?: string;
      segments?: Segment[];
      audio?: (string | null)[];
      sampleRate?: number;
      voice?: string;
      session_key?: string;
    } | null;

    if (!row || content?.kind !== 'board' || !content.segments) {
      return res.status(404).json({ error: 'اللينك مش موجود.', redirect: '/' });
    }

    // An admin opening the link is reviewing, not attending: he sees the
    // lesson and the link stays unspent, first open or tenth. Only a real
    // student open spends it.
    const viewer = await peekAdmin(req);
    if (viewer) {
      const adminAudio = content.audio || [];
      return res.status(200).json({
        title: content.title || '',
        segments: applyBoardHygiene(layoutTriangleFurniture(content.segments)),
        audio: adminAudio,
        sampleRate: content.sampleRate || SAMPLE_RATE,
        voice: content.voice || VOICE,
        source: 'model',
        model: String(row.model || CHAT_MODEL),
        silent: content.segments
          .map((segment, index) => (adminAudio[index] ? null : index + 1))
          .filter((value): value is number => value !== null),
        owner: true,
      });
    }

    // A refresh in the same browser must not kill the lesson: the first open
    // hands out a resume key, and only that key can read the lesson again.
    if (row.used_at || row.status === 'used' || row.status === 'active') {
      const resumeKey = String(body.session || '');

      if (resumeKey && content.session_key && resumeKey === content.session_key) {
        const resumeAudio = content.audio || [];
        return res.status(200).json({
          title: content.title || '',
          segments: applyBoardHygiene(layoutTriangleFurniture(content.segments)),
          audio: resumeAudio,
          sampleRate: content.sampleRate || SAMPLE_RATE,
          voice: content.voice || VOICE,
          source: 'model',
          model: String(row.model || CHAT_MODEL),
          silent: content.segments
            .map((segment, index) => (resumeAudio[index] ? null : index + 1))
            .filter((value): value is number => value !== null),
          resumed: true,
        });
      }

      return res.status(410).json({ error: 'اللينك اتفتح خلاص.', redirect: '/' });
    }

    const sessionKey = randomBytes(16).toString('hex');

    const { data: claimed } = await db
      .from('trial_lessons')
      .update({
        status: 'active',
        used_at: new Date().toISOString(),
        content: { ...content, session_key: sessionKey },
      })
      .eq('id', row.id)
      .is('used_at', null)
      .select('id');

    if (!claimed || claimed.length === 0) {
      return res.status(410).json({ error: 'اللينك اتفتح خلاص.', redirect: '/' });
    }

    const audio = content.audio || [];
    const silent = content.segments
      .map((segment, index) => (audio[index] ? null : index + 1))
      .filter((value): value is number => value !== null);

    return res.status(200).json({
      title: content.title || '',
      segments: applyBoardHygiene(layoutTriangleFurniture(content.segments)),
      audio,
      sampleRate: content.sampleRate || SAMPLE_RATE,
      voice: content.voice || VOICE,
      source: 'model',
      model: String(row.model || CHAT_MODEL),
      silent,
      once: true,
      session: sessionKey,
    });
  }

  // Deleting a synthetic test lesson is an admin action, done through the app
  // so nobody has to open the shared database by hand.
  if (body.cleanup) {
    const who = (await requireAdmin(req, res)) as { email: string } | null;
    if (!who) return;

    const db = serviceDb();
    if (!db) return sendError(res, 500, 'مش قادر أمسح الدرس.');

    const token = String(body.cleanup).trim();
    const { data: removed } = await db.from('trial_lessons').delete().eq('entry_token', token).select('id');

    return res.status(200).json({ deleted: (removed || []).length });
  }

  // The board asks who is asking before it decides what to show: an admin gets
  // the entry step, a stranger gets the fixed demo.
  if (body.probe) {
    const who = (await requireAdmin(req, res)) as { email: string } | null;
    if (!who) return;
    return res.status(200).json({ admin: true, email: who.email });
  }

  const students = Array.isArray(body.students)
    ? body.students.map(value => String(value)).filter(Boolean).slice(0, 12)
    : [];

  const audienceCount = Math.min(40, Math.max(1, Math.round(Number(body.students_count) || students.length || 1)));
  const audienceNote = String(body.audience || '').slice(0, 200);

  const topic = String(body.topic || 'المثلث').slice(0, 120);
  const stageHint = String(body.stage || '').slice(0, 80);
  const termHint = String(body.term || 'term1').slice(0, 20);
  const subjectHint = String(body.subject || '').slice(0, 80);
  const curriculumHint = String(body.curriculum || '').slice(0, 120);
  const isTriangleTopic = /مثلث|triangle/i.test(topic);

  // The triangle demo opens for anyone on the preview: it replays cached
  // speech only. Any other topic needs the admin session, because it spends
  // tokens the moment it is asked for.
  let admin: { email: string } | null = null;

  if (isTriangleTopic) {
    const header = req.headers.authorization;
    const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : '';
    if (token) admin = (await requireAdmin(req, res)) as { email: string } | null;
    if (!admin && res.headersSent) return;
  } else {
    admin = (await requireAdmin(req, res)) as { email: string } | null;
    if (!admin) return;
  }
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) return sendError(res, 500, 'مفتاح الموديل مش مضبوط على الخادم.');

  // The lesson must come from the curriculum the admin already entered. A title
  // alone is not content, and inventing a curriculum is the worst thing this
  // product could do.
  const pastedContent = String(body.lesson_content || '').trim().slice(0, 6000);
  const lessonLink = String(body.lesson_url || '').trim().slice(0, 500);
  let linkedText = '';
  if (!pastedContent && /^https?:\/\//i.test(lessonLink)) {
    try {
      const page = await fetch(lessonLink, { headers: { 'User-Agent': 'primer-lesson-bot' } });
      const html = await page.text();
      linkedText = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 6000);
    } catch {
      linkedText = '';
    }
  }
  const grounding = body.action === 'reissue'
    ? { found: true as const, best: { id: '', content: '', unit: '', subject: '', grade: '', term: '', name: topic } }
    : pastedContent || linkedText
    ? { found: true as const, best: { id: '', content: pastedContent || linkedText, unit: '', subject: '', grade: '', term: '', name: topic } }
    : isTriangleTopic && !admin
      ? { found: true as const, best: { content: '', unit: '', subject: '', grade: '', term: '', name: topic } }
      : await findCurriculumLesson(topic, stageHint, termHint);
  if (!grounding.found && body.action !== 'reissue') {
    return res.status(422).json({
      error: 'مش عارف محتوى الدرس ده. حط نص الدرس أو لينك ليه في فورم الترايل (أو ضيفه في المنهج المسجل — curriculum_lessons). مش هولّد درس من عنوان بس.',
      detail: grounding.reason,
      topic,
      stage: stageHint,
    });
  }
  const curriculumBlock = grounding.best.content
    ? `المحتوى الحقيقي للدرس من المنهج المسجل (ده مصدر الحقيقة الوحيد): ${grounding.best.content} | المادة: ${subjectHint || grounding.best.subject || 'غير محددة'} | الصف: ${stageHint || grounding.best.grade || 'غير محدد'} | الترم: ${termHint} | الوحدة: ${grounding.best.unit || 'غير محددة'} | المنهج: ${curriculumHint || 'غير محدد'}`
    : '';

  const prompt = [
    'أنت مدرّس مصري قدام سبورة، بتشرح الدرس المطلوب بالمنهج والسياق اللي تحت، وبتكتب على السبورة وهو بيتكلم.',
    `الدرس المطلوب: ${topic}.`,
    audienceCount > 5
      ? `الجمهور: ${audienceCount} طالب — إنت واقف قدام فصل وأولياء أمور. ابدأ بنظرة عامة سريعة، وبعدين ادخل في التفاصيل، وخلّي كل جملة مفهومة من آخر الصف.`
      : audienceCount > 1
        ? `الجمهور: ${audienceCount} طلاب في مجموعة. خاطبهم بصيغة الجمع، وخلّي السبورة مفهومة لكل واحد فيهم.`
        : 'الجمهور: طالب واحد. خاطبه بصيغة المفرد.',
    audienceNote ? `المنهج والسياق: ${audienceNote}.` : '',
    curriculumBlock,
    curriculumBlock
      ? 'قاعدة صارمة: اشرح محتوى الدرس المسجل فوق بالتحديد — الحروف والقصة والأمثلة اللي فيه. ممنوع تتكلم عن عنوان الدرس كفكرة عامة، وممنوع تألّف محتوى منهج من عندك. لو المحتوى المسجل ناقص، اشرح اللي فيه وابنِ عليه أمثلة من نفس المادة والصف.'
      : '',
    'رجّع JSON بالشكل ده بالظبط:',
    '{"title":"عنوان الدرس","segments":[{"say":"فقرة كاملة بالعامية المصرية","shapes":[...]}]}',
    'شكل الدرس — ده الأهم:',
    '- الدرس حصة كاملة، مش عنوان. من ١٦ لـ ٢٠ segment بالترتيب، مقسومة ٣ أجزاء.',
    '- كل جزء ٦ لـ ٧ segments وكل segment فيه "part" (١ أو ٢ أو ٣) و"partTitle" (عنوان الجزء بالعربي). كل جزء بيغطي فكرة كاملة من الدرس في ٥ لـ ٧ دقايق كلام.',
    '- آخر segment في كل جزء يلخّص الجزء في سطرين قبل ما تبدأ اللي بعده.',
    '- كل segment فقرة شرح كاملة: من ٦ لـ ٨ جمل (١٠٠ لـ ١٤٠ كلمة)، عن محتوى الدرس نفسه من المنهج والمرحلة اللي فوق.',
    '- كل segment لازم يكتب على السبورة حاجة مفيدة من محتوى الفقرة: بلوك notes من ٤ لـ ٦ سطور في الدرس اللي مش رياضيات، أو math/mathline في الرياضيات. ممنوع segment من غير بلوك على السبورة.',
    '- الترتيب: أول segment يفتح الدرس ويقول إحنا هنفهم إيه النهاردة من غير ما يسأل الطالب حاجة. بعده فقرات الشرح واحد ورا التاني، كل فقرة تبني على اللي قبلها. آخر segment أو اتنين تلخيص وأسئلة تقييم.',
    '- ممنوع أي segment في وسط الشرح يبدأ بسؤال للطالب أو يقول «عايز تبقى مميز في إيه؟» أو أي سؤال افتتاحي. الأسئلة في الآخر بس، كتقييم.',
    '- ممنوع جمل عامة زي «النهاردة هنتكلم عن أهمية الدرس» — كل جملة لازم فيها معلومة من الدرس: تعريف، مثال، خطوة، أو غلطة شائعة.',
    'قواعد الرسم:',
    '- لوحة إحداثيات عرضها ١٠٠٠ وارتفاعها ١٤٠٠، نقطة الأصل فوق على الشمال.',
    '- الأنواع المسموحة بس: line (x1,y1,x2,y2) و text (x,y,text,size) و circle (x,y,r) و rect (x,y,w,h) و arrow (x1,y1,x2,y2).',
    '- كل segment فيه ضربة أو اتنين بالكتير، بالترتيب اللي المدرس بيرسم بيه فعلاً: النقطة الأول، وبعدين الضلع، وبعدين اللي بعده.',
    'مثال segment واحد صح (shapes جواه objects، مش نصوص):',
    '{"say":"هبدأ بنقطة أ فوق","shapes":[{"kind":"circle","x":500,"y":200,"r":10},{"kind":"text","x":540,"y":212,"text":"أ","size":36}]}',
    'ممنوع تكتب الشكل كنص زي "circle(200,1200,5)" أو "line(1,2,3,4)". كل شكل لازم يكون object فيه kind والمفاتيح بتاعته.',
    '- ممنوع ترسم الشكل النهائي مرة واحدة. ممنوع segment من غير shapes إلا لو بتتكلم بس.',
    'قواعد الدرس اللي مش رياضيات (لغة عربية، دين، علوم، أي مادة تانية):',
    '- الدرس بيتكتب على السبورة كلام منظم في بلوك notes، والمحرك هو اللي بيحط السطور تحت بعض في عمود.',
    '{"kind":"notes","text":["العنوان أو الفكرة الأولى","نقطة تانية من الدرس نفسه","نقطة تالتة"]}',
    '- ٤ لـ ٦ سطور في البلوك، وكل سطر معلومة من محتوى الدرس الحقيقي (تعريف، مثال، خطوة، غلطة شايعة) — مش سطر واحد.',
    '- ممنوع ترسم مثلث أو نقط أو أضلاع أو أسهم في درس مش رياضيات. ممنوع تحط إحداثيات. ممنوع تكتب كلام الدرس كشكل text بإحداثيات.',
    '- ممنوع تحشر كلمة الدرس كسطر أخير في درس مرسوم؛ الدرس كله لازم يبقى notes في الدرس غير الرياضي.',
    'قواعد الرياضيات (المعادلات والكسور والأسس) — للدروس الرياضية بس:',
    '- ممنوع تكتب معادلة كشكل text، وممنوع تحسب مكان المعادلة بإحداثيات. المعادلة بتتكتب بلوك math أو mathline والمحرك هو اللي بيحطها في عمود تحت بعض.',
    '- math: تعبير واحد. mathline: أكتر من سطر متحاذي على علامة يساوي.',
    '{"kind":"math","nodes":[{"t":"text","v":"٢س"},{"t":"op","v":"+"},{"t":"text","v":"٥"},{"t":"op","v":"="},{"t":"text","v":"١٣"}]}',
    '{"kind":"mathline","lines":[{"left":"٢س + ٥","right":"١٣"},{"left":"٢س","right":"٨","changed":true},{"left":"س","right":"٤","changed":true}]}',
    '- الكسر: {"t":"frac","n":"٥","d":"٢"} — الأس: {"t":"sup","v":"٢"} — الدليل تحت: {"t":"sub","v":"١"}.',
    '- الكسر ممنوع يتكتب كنص زي «١/٢»، والأس ممنوع يتكتب زي «٢^٣»: الكسر frac node والأس sup node، ومفيش طريقة تانية.',
    '- مثال كسر كامل: {"kind":"mathline","lines":[{"left":[{"t":"frac","n":"١","d":"٢"},{"t":"op","v":"+"},{"t":"frac","n":"١","d":"٣"}],"right":[{"t":"frac","n":"٥","d":"٦"}],"changed":true}]}',
    '- مثال أسس: {"kind":"math","nodes":[{"t":"text","v":"٢"},{"t":"sup","v":"٣"},{"t":"op","v":"×"},{"t":"text","v":"٢"},{"t":"sup","v":"٢"},{"t":"op","v":"="},{"t":"text","v":"٢"},{"t":"sup","v":"٥"}]}',
    '- ممنوع ترسم خطوات المعادلة نقط وحروف أو شرطات: كل خطوة بلوك math أو mathline، والشرطات القصيرة للحكاية الهندسية بس.',
    '- السطر اللي اتغير بيتعلم changed:true، والمحرك بيحطه تحت اللي قبله ومتحاذي معاه على =. ممنوع تحسب إحداثياته.',
    '- لو حد بيتشال من الطرفين، علّمه strike:true جوه text node في السطر، وممنوع ترسم خط بنفسك عليه.',
    '- كل عنصر ممكن ياخد delayMs (من أول الجملة، بالميلي ثانية) و durationMs، و emphasis: "changed" أو "faded".',
    '- مثال لحل ٢س + ٥ = ١٣ في ٤ جمل: جملة ١ math فيها المعادلة، جملة ٢ mathline فيها سطر المعادلة وسطر بعد طرح ٥، جملة ٣ mathline فيها القسمة على ٢، جملة ٤ math فيها س = ٤ مع emphasis "changed".',
    '- البلوك بيتحط جوه shapes زي أي شكل تاني، مش مفتاح لوحده في الـ segment. مثال segment كامل: {"say":"نكتب المعادلة","shapes":[{"kind":"math","nodes":[{"t":"text","v":"٢س"},{"t":"op","v":"+"},{"t":"text","v":"٥"},{"t":"op","v":"="},{"t":"text","v":"١٣"}]}]}',
    '- الكلام يتكلم عن اللي بيترسم في نفس اللحظة، ويقول اسم النقطة أو الضلع اللي بيرسمه.',
    '- لو هتعلّم على ضلعين إنهم متساويين: ارسم في نفس الـ segment شرطة قصيرة (خط طوله بين ١٥ و ٣٠) على كل ضلع من الضلعين، والكلام في نفس الـ segment يذكر نفس الضلعين بنفس الحروف اللي كتبتها عند النقط (زي «أ ب» و«أ ج»).',
    '- ممنوع تكتب أسماء النقط أو الضلعين بحروف لاتينية زي AB أو AC. الحروف اللي فوق النقط هي نفسها اللي في الكلام.',
    '- ممنوع تكتب علامة يساوي «=» كشكل text في وسط الشكل. التساوي بيبان من الشرطة اللي على الضلعين.',
    '- ١٦ لـ ٢٠ segment في ٣ أجزاء، والأرقام في الكلام بالحروف أو بالعربي.',
  ].join('\n');

  // A spent link can be replaced without regenerating the lesson: the content
  // is already paid for, and a reviewer's open must not cost the school its link.
  if (body.action === 'reissue') {
    const db = serviceDb();
    if (!db) return sendError(res, 500, 'مش قادر أجدّد اللينك.');
    const lessonId = String(body.lesson_id || '');
    const oldToken = String((body as { entry_token?: string }).entry_token || '');
    const fresh = randomBytes(16).toString('hex');
    const { data: updated, error: updateError } = await db
      .from('trial_lessons')
      .update({ entry_token: fresh, status: 'live', used_at: null })
      .eq(oldToken ? 'entry_token' : 'id', oldToken || lessonId)
      .select('id')
      .maybeSingle();
    if (updateError || !updated?.id) return res.status(500).json({ error: 'مش قادر أجدّد اللينك.', detail: updateError?.message || 'no-row', lesson_id: lessonId });
    return res.status(200).json({ link: `/board?t=${fresh}` });
  }

  // One part per request. The provider's per-minute budget cannot hold a whole
  // three-part lesson, and a part that arrives is written down before the next
  // one is asked for, so a cut connection costs one part, not the lesson.
  if (body.action === 'part') {
    const db = serviceDb();
    if (!db) return sendError(res, 500, 'مش قادر أحفظ الجزء.');
    const partIndex = Math.min(Math.max(Number(body.part_index) || 1, 1), 6);
    const partPrompt = `${prompt}\n\nاطلب دلوقتي الجزء ${partIndex} من ٦ بس: من ٤ لـ ٥ segments، كل segment فيه "part": ${partIndex} و"partTitle"، و١٠٠ لـ ١٤٠ كلمة، وبلوك على السبورة في كل segment. ممنوع تكتب أجزاء تانية.`;
    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model: CHAT_MODEL,
          messages: [{ role: 'user', content: partPrompt }],
          temperature: 0.4,
          max_completion_tokens: 4200,
          response_format: { type: 'json_object' },
          stream: false,
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        choices?: { message?: { content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
        error?: { message?: string };
      } | null;
      if (!response.ok) {
        const message = String(data?.error?.message || '');
        const wait = Number((message.match(/try again in ([0-9.]+)s/i) || [])[1]);
        return res.status(response.status === 429 ? 429 : 502).json({
          error: 'المزوّد مش راضي يرد دلوقتي.',
          detail: message,
          retry_after: Number.isFinite(wait) ? Math.ceil(wait) + 2 : 20,
          part_index: partIndex,
        });
      }
      const parsed = JSON.parse(String(data?.choices?.[0]?.message?.content || '')) as { segments?: unknown };
      const cleaned = cleanSegments(parsed.segments).map(segment => ({ ...segment, part: partIndex }));
      if (cleaned.length === 0) {
        return res.status(502).json({ error: 'الجزء ده مرجّعش فقرات صالحة.', part_index: partIndex, retry_after: 5 });
      }
      const chars = cleaned.reduce((total, segment) => total + segment.say.length, 0);
      // A part is five to seven minutes of teaching. Anything shorter is the
      // model stopping early, and asking again costs less than a thin lesson.
      if (cleaned.length < 3 || chars < 1500) {
        return res.status(502).json({
          error: `الجزء ده قصير: ${cleaned.length} فقرة و${chars} حرف. محتاج ٣ فقرات و١٥٠٠ حرف على الأقل.`,
          part_index: partIndex,
          retry_after: 3,
        });
      }
      const partTitle = String((cleaned[0] as Record<string, unknown>).partTitle || '');
      const part = { index: partIndex, title: partTitle, segments: cleaned, chars };

      let lessonId = String(body.lesson_id || '');
      if (lessonId) {
        const { data: existing } = await db.from('trial_lessons').select('content').eq('id', lessonId).maybeSingle();
        const content = (existing?.content || {}) as Record<string, unknown>;
        const parts = Array.isArray(content.parts) ? (content.parts as unknown[]) : [];
        const next = parts.filter(item => Number((item as Record<string, unknown>).index) !== partIndex);
        next.push(part);
        next.sort((a, b) => Number((a as Record<string, unknown>).index) - Number((b as Record<string, unknown>).index));
        const { error: updateError } = await db
          .from('trial_lessons')
          .update({
            content: { ...content, kind: 'board-draft', parts: next },
            tokens_used: Number(data?.usage?.prompt_tokens || 0) + Number(data?.usage?.completion_tokens || 0),
          })
          .eq('id', lessonId);
        if (updateError) return sendError(res, 500, 'مش قادر أحفظ الجزء.');
      } else {
        const { data: created, error: insertError } = await db
          .from('trial_lessons')
          .insert({
            curriculum: String(body.curriculum || '').trim() || null,
            stage: String(body.stage || '').trim() || null,
            lesson_name: topic,
            term: ['term1', 'term2', 'full'].includes(String(body.term || '')) ? String(body.term) : 'full',
            language: body.language === 'en' ? 'en' : 'ar',
            students_count: audienceCount,
            prerequisites: [],
            content: { kind: 'board-draft', parts: [part] },
            // Not openable while it is being written: no live token, and a state
            // the reader treats as closed until finish() flips it.
            entry_token: randomBytes(16).toString('hex'),
            status: 'failed',
            model: CHAT_MODEL,
            tokens_used: Number(data?.usage?.prompt_tokens || 0) + Number(data?.usage?.completion_tokens || 0),
            cost_usd: estimateCostUsd(Number(data?.usage?.prompt_tokens || 0), Number(data?.usage?.completion_tokens || 0)),
            created_by: admin.email,
          })
          .select('id')
          .maybeSingle();
        if (insertError || !created?.id) return sendError(res, 500, 'مش قادر أفتح ملف الدرس.');
        lessonId = String(created.id);
      }
      return res.status(200).json({
        lesson_id: lessonId,
        part_index: partIndex,
        title: partTitle,
        segments: cleaned.length,
        chars,
        promptTokens: Number(data?.usage?.prompt_tokens || 0),
        completionTokens: Number(data?.usage?.completion_tokens || 0),
      });
    } catch (error) {
      return res.status(502).json({
        error: 'الجزء ده فشل.',
        detail: error instanceof Error ? error.message : String(error),
        part_index: partIndex,
        retry_after: 10,
      });
    }
  }

  let segments: Segment[] = [];
  let title = TRIANGLE.title;
  let source: 'model' | 'fallback' = 'fallback';
  let generationError = '';
  let shapeSample = '';
  let model = CHAT_MODEL;
  let promptTokens = 0;
  let completionTokens = 0;

  // One retry: the model occasionally answers with a script that never draws.
  // A second attempt costs a chat call, and a board lesson that is really
  // generated is worth that. It is not a loop that hammers the provider.
  for (let attempt = 1; attempt <= 2 && segments.length === 0; attempt += 1) {
  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: CHAT_MODEL,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.4,
        max_completion_tokens: 9000,
        response_format: { type: 'json_object' },
        stream: false,
      }),
    });

    const data = (await response.json().catch(() => null)) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      model?: string;
      error?: { message?: string };
    } | null;

    if (!response.ok) throw new Error(data?.error?.message || 'الموديل مش راضي يرد.');

    promptTokens = Number(data?.usage?.prompt_tokens) || 0;
    completionTokens = Number(data?.usage?.completion_tokens) || 0;
    model = String(data?.model || CHAT_MODEL);

    const text = String(data?.choices?.[0]?.message?.content || '');
    const finishReason = String(data?.choices?.[0]?.finish_reason || '');
    if (finishReason && finishReason !== 'stop') {
      // A cut-off answer is not a bad schema: it is a budget that ran out, and
      // the provider's own validator reports it as invalid JSON.
      generationError = `attempt ${attempt}: the model stopped at ${finishReason} after ${text.length} characters`;
      shapeSample = text.slice(-160);
      continue;
    }
    const parsed = JSON.parse(text) as { title?: string; segments?: unknown };
    const cleaned = cleanSegments(parsed.segments);
    const drawn = cleaned.filter(segment => segment.shapes.length > 0);

    // A script that talks but never draws is not a board lesson, neither is a
    // fractions or powers answer that avoided the one node it had to use, and
    // nothing that adds up wrong is allowed onto a board at all.
    const notationGap = missingNotation(topic, cleaned);
    const arithmetic = notationGap ? { ok: true as const } : checkArithmetic(cleaned);
    const arithmeticGap = arithmetic.ok ? '' : `the arithmetic is wrong: ${arithmetic.reason}`;

    const spoken = cleaned.reduce((total, segment) => total + segment.say.length, 0);
    const parts = new Set(cleaned.map(segment => (segment as Record<string, unknown>).part).filter(Boolean));
    const longEnough = cleaned.length >= 14 && spoken >= 9000 && parts.size >= 3;
    if (drawn.length >= 14 && longEnough && !notationGap && !arithmeticGap) {
      segments = cleaned;
      title = String(parsed.title || TRIANGLE.title).slice(0, 80);
      source = 'model';
    } else {
      generationError = notationGap
        ? `attempt ${attempt}: ${notationGap}`
        : arithmeticGap
          ? `attempt ${attempt}: ${arithmeticGap}`
          : `attempt ${attempt}: the model answered ${cleaned.length} segments in ${parts.size} parts (${drawn.length} drawing, ${spoken} characters of speech), which is not a full lesson`;
      shapeSample = text.slice(0, 160);
    }
  } catch (error) {
    generationError = `attempt ${attempt}: ${error instanceof Error ? error.message : String(error)}`;
    console.error('board-lesson generation failed', error);
  }
  }

  // Voicing a lesson that is already saved: the admin page calls this until the
  // whole lesson has a voice, one budgeted batch at a time, so a long lesson is
  // never a single request the platform cuts in half.
  if (body.action === 'voice') {
    const who = (await requireAdmin(req, res)) as { email: string } | null;
    if (!who) return;

    const db = serviceDb();
    if (!db) return sendError(res, 500, 'مش قادر أقرأ الدرس.');

    const speechKey = process.env.GEMINI_API_KEY;
    if (!speechKey) return sendError(res, 500, 'مفتاح الصوت مش متظبط.');

    const lessonId = String(body.lesson_id || '');
    const { data: row } = await db.from('trial_lessons').select('id,content').eq('id', lessonId).maybeSingle();
    const content = (row?.content || {}) as Record<string, unknown>;
    const stored = (Array.isArray(content.segments) ? content.segments : []) as Segment[];

    if (!row || stored.length === 0) return sendError(res, 404, 'الدرس مش موجود.');

    const cached = await Promise.all(stored.map(segment => readCachedSpeech(segment.say)));
    const voiced = await voiceSegments(speechKey, stored, mergeAudio(content.audio, cached));

    await db.from('trial_lessons').update({ content: { ...content, audio: voiced.audio } }).eq('id', lessonId);

    return res.status(200).json({
      lesson_id: lessonId,
      total: stored.length,
      voiced: stored.length - voiced.pending,
      pending: voiced.pending,
      stopped: voiced.stopped || undefined,
    });
  }

  if (body.action === 'finish') {
    const db = serviceDb();
    if (!db) return sendError(res, 500, 'مش قادر أقرأ الدرس.');
    const lessonId = String(body.lesson_id || '');
    const { data: row } = await db.from('trial_lessons').select('content').eq('id', lessonId).maybeSingle();
    const content = (row?.content || {}) as Record<string, unknown>;
    const parts = (Array.isArray(content.parts) ? content.parts : []) as Array<Record<string, unknown>>;
    const assembled = parts.flatMap(part => (Array.isArray(part.segments) ? (part.segments as Segment[]) : []));
    const spokenChars = assembled.reduce((total, segment) => total + segment.say.length, 0);
    if (parts.length < 6 || assembled.length < 18 || spokenChars < 9000) {
      return res.status(422).json({
        error: 'الدرس لسه مش كامل: محتاج ٦ أجزاء على الأقل ومجموع كلام أكبر.',
        parts: parts.length,
        segments: assembled.length,
        chars: spokenChars,
      });
    }
    segments = assembled;
    title = topic.slice(0, 80);
    source = 'model';
    await db.from('trial_lessons').delete().eq('id', lessonId);
  }

  // The provider's per-minute token budget cannot hold a whole three-part
  // lesson in one answer, so when the single call comes back short each part is
  // asked for on its own, with a pause between them. Only the joined result,
  // checked as a whole, may reach the board.
  if (segments.length === 0 && !isTriangleTopic && curriculumBlock) {
    const partSegments: Segment[] = [];
    for (let partIndex = 1; partIndex <= 3; partIndex += 1) {
      if (partIndex > 1) await new Promise(resolve => setTimeout(resolve, 14000));
      try {
        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model: CHAT_MODEL,
            messages: [
              {
                role: 'user',
                content: `${prompt}\n\nاطلب دلوقتي الجزء ${partIndex} من ٣ بس: من ٥ لـ ٦ segments، كل segment فيه "part": ${partIndex} و"partTitle"، و١٠٠ لـ ١٤٠ كلمة، وبلوك على السبورة في كل segment. ممنوع تكتب أجزاء تانية.`,
              },
            ],
            temperature: 0.4,
            max_completion_tokens: 3000,
            response_format: { type: 'json_object' },
            stream: false,
          }),
        });
        const data = (await response.json().catch(() => null)) as {
          choices?: { message?: { content?: string } }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number };
          error?: { message?: string };
        } | null;
        if (!response.ok) throw new Error(data?.error?.message || 'part failed');
        promptTokens += Number(data?.usage?.prompt_tokens) || 0;
        completionTokens += Number(data?.usage?.completion_tokens) || 0;
        const parsed = JSON.parse(String(data?.choices?.[0]?.message?.content || '')) as { segments?: unknown };
        partSegments.push(...cleanSegments(parsed.segments).map(segment => ({ ...segment, part: partIndex })));
      } catch (error) {
        generationError = `part ${partIndex}: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
    const spokenParts = partSegments.reduce((total, segment) => total + segment.say.length, 0);
    const partCount = new Set(partSegments.map(segment => (segment as Record<string, unknown>).part)).size;
    if (partSegments.length >= 14 && spokenParts >= 8000 && partCount >= 3) {
      segments = partSegments;
      title = topic.slice(0, 80);
      source = 'model';
    }
  }

  // The fixed triangle is only for the demo that opens on a preview link with
  // no admin and no delivery: it replays cached speech and is never saved as a
  // lesson. Anything an admin asked for has to be really generated: a fallback
  // lesson that looks generated is worse than an error, because it is filed,
  // invoiced and sent to a student as if the model had written it.
  if (segments.length === 0) {
    const isTriangle = /مثلث|triangle/i.test(topic);
    const wantsRealLesson = Boolean(body.deliver) || Boolean(admin);

    if (wantsRealLesson) {
      return res.status(502).json({
        error: 'الموديل مرجّعش درس صالح، فمفيش درس اتسجل ومفيش لينك. جرّب تولّد تاني.',
        detail: generationError || 'empty response',
        sample: shapeSample || undefined,
        source: 'failed',
      });
    }

    if (!isTriangle) {
      return res.status(422).json({
        error: 'السبورة لسه مش بتعرف ترسم الموضوع ده. جرّب موضوع فيه أشكال هندسية أو خطوات.',
        source: 'refused',
      });
    }

    segments = TRIANGLE.segments;
    title = TRIANGLE.title;
  }

  // Ticks and side labels are placed from the triangle that was drawn, not from
  // the coordinates the model guessed for them. Maths blocks are placed in a
  // column by the layout, never by a coordinate the model chose.
  segments = applyBoardHygiene(layoutMathFlow(layoutTriangleFurniture(segments)));

  // A dry run answers the drawing question without spending a speech request:
  // the admin gets the segments the model wrote, laid out exactly as the board
  // would draw them, and nothing is saved.
  if (body.dry && admin) {
    return res.status(200).json({
      title,
      segments,
      source,
      model,
      dry: true,
      promptTokens,
      completionTokens,
      cost_usd: estimateCostUsd(promptTokens, completionTokens),
      detail: generationError || undefined,
    });
  }

  const speechKey = process.env.GEMINI_API_KEY;

  // What was already spoken is reused before anything is asked of the provider:
  // a student's visit replays the cache and never spends a synthesis call.
  let audio: (string | null)[] = await Promise.all(segments.map(segment => readCachedSpeech(segment.say)));
  let voicePending = audio.filter(clip => !clip).length;
  let voiceStopped = '';

  // Only the admin's own build spends a synthesis call. A student, and the
  // triangle demo, replay what is already cached.
  if (speechKey && admin && voicePending > 0) {
    const voiced = await voiceSegments(speechKey, segments, audio);
    audio = voiced.audio;
    voicePending = voiced.pending;
    voiceStopped = voiced.stopped;
  }

  if (promptTokens + completionTokens > 0) {
    try {
      await recordUsage({
        studentId: null,
        studentName: students.length > 0 ? students.join('، ') : 'تجربة السبورة — مثلث',
        type: 'board_lesson',
        subject: 'الرياضيات',
        promptTokens,
        completionTokens,
        model,
      });
    } catch (error) {
      console.warn('board lesson usage logging skipped', error);
    }
  }

  const silent = audio.map((clip, index) => (clip ? null : index + 1)).filter((value): value is number => value !== null);

  // What was voiced and what was refused travels back with the lesson, so the
  // admin page can carry on filling it instead of guessing why it is quiet.
  const voiceReport = {
    total: segments.length,
    voiced: segments.length - voicePending,
    pending: voicePending,
    stopped: voiceStopped || undefined,
  };

  // A lesson that cannot speak at all is a failure, not a quiet board: say so
  // instead of drawing along with no voice.
  if (admin && voicePending === segments.length) {
    return res.status(502).json({
      error: 'الصوت مش راضي يتولد دلوقتي. السبورة مش هتشتغل من غير كلام.',
      ...voiceReport,
    });
  }

  // The admin flow ends in a link he can send: one lesson, one open, then dead.
  if (body.deliver && admin) {
    const db = serviceDb();
    if (!db) return sendError(res, 500, 'مش قادر أحفظ الدرس عشان اللينك.');

    const entryToken = randomBytes(16).toString('hex');

    const { data: savedRow, error: insertError } = await db.from('trial_lessons').insert({
      // What the admin chose in the form is the record of what was asked; it
      // is not decoration, it is how the lesson is found and audited later.
      curriculum: String(body.curriculum || '').trim() || null,
      stage: String(body.stage || '').trim() || null,
      lesson_name: topic,
      // term is NOT NULL on trial_lessons (check: term1|term2|full); a board lesson is not term-bound.
      term: ['term1', 'term2', 'full'].includes(String(body.term || '')) ? String(body.term) : 'full',
      language: body.language === 'en' ? 'en' : 'ar',
      students_count: audienceCount,
      prerequisites: [],
      content: { kind: 'board', title, segments, audio, sampleRate: SAMPLE_RATE, voice: VOICE, students },
      entry_token: entryToken,
      status: 'live',
      model,
      tokens_used: promptTokens + completionTokens,
      // The invoice line is the tokens that were really spent at the model's
      // published rate, not a zero placeholder.
      cost_usd: estimateCostUsd(promptTokens, completionTokens),
      created_by: admin.email,
    }).select('id').single();

    if (insertError) return sendError(res, 500, 'مش قادر أحفظ الدرس عشان اللينك.');

    // The explanation this link just paid for is kept once for the lesson, keyed
    // by the curriculum lesson it came from, so the next trial link for the same
    // lesson and an enrolled student on it read these words instead of paying
    // for them again. A failed write is a miss, never a broken lesson.
    const libraryLessonId = String((grounding.best as { id?: string }).id || '').trim();
    if (libraryLessonId) {
      const { error: libraryError } = await db.from('trial_lessons').insert({
        curriculum: String(body.curriculum || '').trim() || null,
        stage: String(body.stage || '').trim() || null,
        lesson_name: topic,
        term: ['term1', 'term2', 'full'].includes(String(body.term || '')) ? String(body.term) : 'full',
        language: body.language === 'en' ? 'en' : 'ar',
        students_count: audienceCount,
        prerequisites: [],
        content: { kind: 'board', title, segments, sampleRate: SAMPLE_RATE, voice: VOICE },
        entry_token: `lib_${libraryLessonId.toLowerCase()}`,
        status: 'used',
        model,
        tokens_used: promptTokens + completionTokens,
        cost_usd: estimateCostUsd(promptTokens, completionTokens),
        created_by: admin.email,
        used_at: new Date().toISOString(),
      });

      if (libraryError) {
        console.warn('board library write skipped', libraryError.message);
      }
    }

    return res.status(200).json({
      title,
      segments,
      audio,
      sampleRate: SAMPLE_RATE,
      voice: VOICE,
      source,
      model,
      silent,
      link: `/board?t=${entryToken}`,
      lesson_id: savedRow?.id,
      ...voiceReport,
    });
  }

  return res.status(200).json({ title, segments, audio, sampleRate: SAMPLE_RATE, voice: VOICE, source, model, silent, ...voiceReport });
}
