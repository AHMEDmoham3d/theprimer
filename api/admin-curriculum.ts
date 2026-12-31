import { randomBytes, createHash } from 'node:crypto';

import type {
  VercelRequest,
  VercelResponse,
} from '@vercel/node';

import { createClient } from '@supabase/supabase-js';
import { PDFDocument } from 'pdf-lib';
import { arabicServerError } from './_arabic-error.js';

// Reading a book, trimming it and asking the vision model needs more than the
// default 10 seconds.
export const config = { maxDuration: 60 };

type Resource =
  | 'curriculum_books'
  | 'curricula'
  | 'curriculum_grades'
  | 'curriculum_grade_subjects'
  | 'curriculum_units'
  | 'curriculum_lessons';

type Action =
  | 'create'
  | 'update'
  | 'delete'
  | 'issue_claim_code'
  | 'verify'
  | 'update_publication_settings'
  | 'list_students'
  | 'update_student_content_access'
  | 'delete_student'
  | 'summer_list'
  | 'summer_generate'
  | 'summer_set_status'
  | 'subscription_requests_list'
  | 'subscription_request_decide'
  | 'audit_log'
  | 'generate_lesson_content'
  | 'bulk_source_text'
  | 'toc_preview'
  | 'toc_extract'
  | 'toc_save'
  | 'toc_next'
  | 'toc_stats'
  | 'draft_generate'
  | 'draft_list'
  | 'draft_save'
  | 'draft_decide'
  | 'draft_approve_unit'
  | 'board_prepare';

// The board figure for a lesson. Kept here rather than imported from the app
// bundle so the admin function stays self-contained.
function pickFigure(subjectKey: string, lessonName: string): string {
  const key = subjectKey.toLowerCase();
  const name = lessonName.toLowerCase();

  if (/math/.test(key)) return 'equation';
  if (/social|geograph|history/.test(key)) return 'map';
  if (/science|physics|chemistry|biology|geolog/.test(key)) return 'landscape';
  if (/فيزياء|كيمياء|أحياء|علوم|جيولوج/.test(name)) return 'landscape';
  if (/رياض/.test(name)) return 'equation';
  if (/جغراف|تاريخ|اجتماع/.test(name)) return 'map';

  return 'diagram';
}

const RESOURCE_COLUMNS: Record<Resource, string[]> = {
  curricula: [
    'name',
    'name_ar',
    'grade',
    'stage',
    'description',
  ],

  curriculum_grades: [
    'curriculum_id',
    'stage',
    'grade_code',
    'grade_name',
    'grade_name_ar',
    'sort_order',
    'is_active',
  ],

  curriculum_grade_subjects: [
    'curriculum_id',
    'stage',
    'grade',
    'subject_key',
    'subject_name',
    'subject_name_ar',
    'sort_order',
    'is_active',
    // The language the subject is taught in, and whether the year is one book
    // or two terms. Written by the curriculum builder.
    'language',
    'term_model',
  ],

  curriculum_units: [
    'subject_id',
    'name',
    'name_ar',
    'sort_order',
    'term',
  ],

  curriculum_lessons: [
    'unit_id',
    'name',
    'name_ar',
    'content',
    'source_text',
    'sort_order',
    // What makes a lesson teachable: what it talks about, the points that must
    // land, what to slow down on, and when those were written.
    'summary',
    'key_points',
    'focus_note',
    'details_updated_at',
    // The printed page a lesson starts on. It arrives with the table of
    // contents, and a wrong one has to be correctable without a database
    // console: the tutor and the importer both read it.
    'source_page',
  ],

  // A book's name and its table-of-contents state. Without this an admin could
  // not rename two books that carry the same title, and a finished book could
  // sit in the "waiting" queue for ever.
  curriculum_books: [
    'title',
    'language',
    'book_type',
    'term',
    'toc_status',
    'toc_units_count',
  ],
};

// ---------------------------------------------------------------------------
// Ministry table of contents
//
// The ministry books are scanned images with no text layer, so the model has to
// look at the pages. The file goes through the Gemini File API because inline
// data stops at 20 MB. Nothing is written until the admin reviews the result
// and asks to save it. These live here, and not in their own api/ file, because
// the Hobby plan allows 12 serverless functions and the project already has 12.
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Lesson drafts. A ministry lesson arrives with a name and nothing else: the
// book text is not ours to copy. So a draft is planned from the subject, grade,
// unit and lesson name, and it stays a draft until a human approves it. No
// board lesson is generated from a draft.
// ---------------------------------------------------------------------------

// Drafts go through the same provider the board already uses, so there is one
// working path for model text in this project instead of two.
const DRAFT_MODEL = 'openai/gpt-oss-120b';
const DRAFT_ATTEMPT_MS = 40_000;

function draftPrompt(context: {
  subject: string;
  grade: string;
  unit: string;
  lesson: string;
  term: string;
}): string {
  return `أنت تخطط درسًا لمنهج مدرسي مصري.

المعطيات الوحيدة المتاحة لك: المادة، الصف، الوحدة، اسم الدرس. ممنوع منعًا باتًا تأليف أرقام صفحات، أو ادعاء نقل نص من كتاب، أو ذكر أنك قرأت الكتاب. اكتب مسودة شرح تعليمية من فهمك العام للمنهج المصري وللموضوع نفسه.

المادة: ${context.subject}
الصف: ${context.grade}
الترم: ${context.term}
الوحدة: ${context.unit}
الدرس: ${context.lesson}

أرجع JSON فقط بالشكل ده:
{"objectives":["هدف تعليمي واضح"],
 "sections":[{"title":"عنوان الجزء","bullets":["نقطة قصيرة"]}],
 "example":{"title":"مثال محلول","steps":["خطوة"]},
 "mistakes":["خطأ شائع وتصحيحه"],
 "questions":["سؤال قصير للتقويم"]}

قواعد: هدفين لثلاثة أهداف، قسمين لثلاثة أقسام، ٣ أسئلة، نقاط قصيرة (سطر واحد لكل نقطة)، لغة عربية فصحى بسيطة، ومفيش أي إشارة لصفحات أو أرقام من الكتاب.`;
}

async function askModelForDraft(prompt: string, apiKey: string) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DRAFT_ATTEMPT_MS);

    try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: DRAFT_MODEL,
        temperature: 0.3,
        max_tokens: 900,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    const json = (await response.json().catch(() => null)) as {
      choices?: { message?: { content?: string } }[];
      error?: { message?: string };
    } | null;

    if (response.status === 429) {
      // The free tier answers 429 when the minute's tokens are gone. Waiting and
      // trying again turns that into a slow draft instead of a failed lesson.
      const waitMs = attempt < 2 ? 9000 : 18000;
      await new Promise(resolve => setTimeout(resolve, waitMs));
      continue;
    }

    if (!response.ok) {
      throw new Error(json?.error?.message || `موديل المسودات رفض الطلب (HTTP ${response.status}).`);
    }

    const text = json?.choices?.[0]?.message?.content || '';
    const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();

    try {
      return { draft: JSON.parse(cleaned) as Record<string, unknown>, model: DRAFT_MODEL };
    } catch {
      throw new Error('رد موديل المسودات مش JSON صالح.');
    }
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') {
        if (attempt < 2) continue;
        throw new Error('موديل المسودات خد وقت أطول من المسموح. جرّب تاني.');
      }
      if (attempt < 2 && /rate limit|too many requests|429/i.test((error as Error)?.message || '')) {
        await new Promise(resolve => setTimeout(resolve, 12000));
        continue;
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('موديل المسودات مش متاح دلوقتي. جرّب بعد شوية.');
}

// The names a draft is built from, and the row they belong to.
type LooseClient = { from: (table: string) => any };

async function lessonContext(adminClient: LooseClient, lessonId: string) {
  const { data: lesson } = await adminClient
    .from('curriculum_lessons')
    .select('id, name, name_ar, unit_id, source, content')
    .eq('id', lessonId)
    .maybeSingle();

  if (!lesson) return null;

  const { data: unit } = await adminClient
    .from('curriculum_units')
    .select('name_ar, name, term, subject_id')
    .eq('id', lesson.unit_id)
    .maybeSingle();

  let subject = '';
  let grade = '';
  if (unit?.subject_id) {
    const { data: subjectRow } = await adminClient
      .from('curriculum_grade_subjects')
      .select('subject_name_ar, subject_name, grade, stage')
      .eq('id', unit.subject_id)
      .maybeSingle();
    subject = String(subjectRow?.subject_name_ar || subjectRow?.subject_name || '');
    if (subjectRow?.grade) {
      const { data: gradeRow } = await adminClient
        .from('curriculum_grades')
        .select('grade_name_ar')
        .eq('grade_code', subjectRow.grade)
        .maybeSingle();
      grade = String(gradeRow?.grade_name_ar || subjectRow.grade);
    }
  }

  return {
    lesson,
    unitName: String(unit?.name_ar || unit?.name || ''),
    term: String(unit?.term || ''),
    subject,
    grade,
  };
}

const TOC_MODELS = [
  'gemini-3.8-flash',
  'gemini-3-flash',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
];

// The public PDF link is not permission to hand a whole book to an outside
// model: only the pages that hold the table of contents are sent.
const TOC_PAGE_LIMIT = 8;
// Reading the table of contents goes through the same provider as the lesson
// drafts: the Gemini call ran past the function's 60 seconds on a single page.
const TOC_MODEL = 'qwen/qwen3.8-27b';
const TOC_ATTEMPT_MS = 45_000;
// The vision model takes three images per request, so three pages per book.
const TOC_IMAGE_LIMIT = 3;
// Inline PDF data has to fit the request body; anything bigger goes to the File API.
const INLINE_PDF_LIMIT = 12 * 1024 * 1024;
const MAX_BOOK_BYTES = 80 * 1024 * 1024;

const TOC_PROMPT = `أنت تقرأ أول صفحات كتاب مدرسي مصري ممسوح ضوئيًا.
المطلوب: فهرس الكتاب (جدول المحتويات) فقط.

قواعد صارمة:
- انقل أسماء الوحدات والفصول والدروس كما هي مطبوعة حرفيًا، بدون تصحيح إملائي وبدون ترجمة وبدون إضافة.
- ممنوع تلخيص أو شرح أو نسخ أي نص من داخل الدروس. الأسماء فقط.
- لو الصفحة فيها عنوان قسم يجمع وحدات (مثل «أولاً: ...» أو «القراءة العربية»)، ضعه في group.
- لو مفيش قسم، سيب group فاضي ("").
- رقم الصفحة (page) هو الرقم المطبوع في الفهرس لو موجود، وإلا null.
- لو مفيش فهرس في الصفحات المعروضة، رجّع {"units": []}.

أرجع JSON فقط بالشكل ده:
{"units":[{"group":"","name":"","page":null,"lessons":[{"name":"","page":null}]}]}`;

type TocUnit = {
  group?: string | null;
  name?: string;
  page?: number | null;
  lessons?: { name?: string; page?: number | null }[];
};

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Keeps the first pages only. A ministry book is 150-230 scanned pages; the
// table of contents sits in the first few, so the rest never leaves the server.
async function firstPagesPdf(bytes: Uint8Array): Promise<{ pdf: Uint8Array; pages: number }> {
  const source = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const total = source.getPageCount();
  const keep = Math.min(TOC_PAGE_LIMIT, total);

  const out = await PDFDocument.create();
  const pages = await out.copyPages(source, Array.from({ length: keep }, (_, index) => index));
  for (const page of pages) out.addPage(page);

  return { pdf: await out.save(), pages: keep };
}

// Builds a PDF from exactly the pages the caller named (1-based). Used by the
// extraction step so only the pages the admin confirmed as the table of
// contents leave the server, never the book body.
async function selectPagesPdf(
  bytes: Uint8Array,
  pageNumbers: number[]
): Promise<{ pdf: Uint8Array; pages: number[] }> {
  const source = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const total = source.getPageCount();

  const wanted = Array.from(new Set(pageNumbers))
    .filter(page => Number.isInteger(page) && page >= 1 && page <= total)
    .sort((a, b) => a - b);

  if (!wanted.length) throw new Error('مفيش صفحات فهرس محددة.');
  if (wanted.length > TOC_PAGE_LIMIT) {
    throw new Error(`أقصى عدد صفحات فهرس في المرة الواحدة ${TOC_PAGE_LIMIT}.`);
  }

  const out = await PDFDocument.create();
  const pages = await out.copyPages(source, wanted.map(page => page - 1));
  for (const page of pages) out.addPage(page);

  return { pdf: await out.save(), pages: wanted };
}

async function uploadToGemini(bytes: Uint8Array, apiKey: string): Promise<string> {
  const start = await fetch(
    `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(bytes.byteLength),
        'X-Goog-Upload-Header-Content-Type': 'application/pdf',
      },
      body: JSON.stringify({ file: { display_name: 'ministry-book' } }),
    }
  );

  const uploadUrl = start.headers.get('x-goog-upload-url');
  if (!start.ok || !uploadUrl) {
    throw new Error(`رفع الملف لموديل القراءة فشل (${start.status}).`);
  }

  const done = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(bytes.byteLength),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
    body: bytes as unknown as BodyInit,
  });

  const uploaded = (await done.json().catch(() => null)) as {
    file?: { name?: string; uri?: string; state?: string };
  } | null;

  if (!done.ok || !uploaded?.file?.name || !uploaded.file.uri) {
    throw new Error(`رفع الملف لموديل القراءة فشل (${done.status}).`);
  }

  let state = uploaded.file.state;
  let uri = uploaded.file.uri;
  for (let i = 0; i < 20 && state !== 'ACTIVE'; i += 1) {
    await sleep(1000);
    const check = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/${uploaded.file.name}?key=${encodeURIComponent(apiKey)}`
    );
    const info = (await check.json().catch(() => null)) as { state?: string; uri?: string } | null;
    state = info?.state;
    if (info?.uri) uri = info.uri;
  }

  if (state !== 'ACTIVE') throw new Error('الملف لسه بيتجهز في موديل القراءة — جرّب تاني.');
  return uri;
}


// A PDF part for the model: inline while it is small enough for the request
// body, otherwise through the File API.
async function pdfPart(pdf: Uint8Array, apiKey: string): Promise<unknown> {
  if (pdf.byteLength <= INLINE_PDF_LIMIT) {
    return {
      inline_data: { mime_type: 'application/pdf', data: Buffer.from(pdf).toString('base64') },
    };
  }
  const fileUri = await uploadToGemini(pdf, apiKey);
  return { file_data: { mime_type: 'application/pdf', file_uri: fileUri } };
}

async function askModelForToc(
  pageParts: unknown[],
  apiKey: string
): Promise<{ units: TocUnit[]; model: string }> {
  // Groq's vision model takes at most three images per request, which is also
  // the rule for these books: only the pages that hold the table of contents
  // are ever sent, never the body.
  const images = pageParts.slice(0, 3);

  for (let attempt = 0; attempt < 3; attempt += 1) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TOC_ATTEMPT_MS);

  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: TOC_MODEL,
        temperature: 0,
        // The account's output-tokens-per-minute ceiling for this model is 1000,
        // and a request that asks for more is refused before it runs.
        max_tokens: 800,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'user',
            content: [{ type: 'text', text: TOC_PROMPT }, ...images],
          },
        ],
      }),
    });

    const json = (await response.json().catch(() => null)) as {
      choices?: { message?: { content?: string } }[];
      error?: { message?: string };
    } | null;

    if (response.status === 429) {
      // The account's per-minute token ceiling is tight; waiting beats failing.
      if (attempt < 2) {
        await sleep(attempt === 0 ? 12000 : 20000);
        continue;
      }
      const quotaError = new Error(json?.error?.message || 'HTTP 429') as Error & { quota?: boolean };
      quotaError.quota = true;
      throw quotaError;
    }

    if (!response.ok) {
      throw new Error(json?.error?.message || `موديل قراءة الفهرس رفض الطلب (HTTP ${response.status}).`);
    }

    const text = json?.choices?.[0]?.message?.content || '';
    const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();

    let parsed: { units?: TocUnit[] };
    try {
      parsed = JSON.parse(cleaned) as { units?: TocUnit[] };
    } catch {
      throw new Error('رد موديل قراءة الفهرس مش JSON صالح.');
    }

    return { units: Array.isArray(parsed.units) ? parsed.units : [], model: TOC_MODEL };
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      if (attempt < 2) continue;
      throw new Error('موديل قراءة الفهرس خد وقت أطول من المسموح. جرّب تاني.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
  }

  throw new Error('موديل قراءة الفهرس مش متاح دلوقتي. جرّب بعد شوية.');
}

function cairoDayStartIso(): string {
  const now = new Date();
  const local = new Date(now.toLocaleString('en-US', { timeZone: 'Africa/Cairo' }));
  const offsetMs = local.getTime() - now.getTime();
  const startLocal = Date.UTC(local.getFullYear(), local.getMonth(), local.getDate());
  return new Date(startLocal - offsetMs).toISOString();
}

function sendError(
  res: VercelResponse,
  status: number,
  message: string
) {
  return res.status(status).json({
    error: message,
  });
}

function getAllowedAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(Boolean);
}

function sanitizePayload(
  resource: Resource,
  value: unknown
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    throw new Error('Invalid request data.');
  }

  const input = value as Record<string, unknown>;
  const allowed = RESOURCE_COLUMNS[resource];

  const payload: Record<string, unknown> = {};

  for (const column of allowed) {
    if (
      Object.prototype.hasOwnProperty.call(
        input,
        column
      )
    ) {
      payload[column] = input[column];
    }
  }

  if (Object.keys(payload).length === 0) {
    throw new Error(
      'No valid fields were supplied.'
    );
  }

  if (
    'name' in payload &&
    (
      typeof payload.name !== 'string' ||
      !payload.name.trim()
    )
  ) {
    throw new Error(
      'The name field is required.'
    );
  }

  if (
    'name_ar' in payload &&
    payload.name_ar !== null &&
    typeof payload.name_ar !== 'string'
  ) {
    throw new Error(
      'The Arabic name must be text or null.'
    );
  }

  if (
    'content' in payload &&
    typeof payload.content !== 'string'
  ) {
    throw new Error(
      'Lesson content must be text.'
    );
  }

  // The pasted lesson text. A teacher may paste a whole book chapter, so the
  // only ceiling is a guard against an accidental multi-megabyte paste.
  if (
    'source_text' in payload &&
    payload.source_text !== null &&
    typeof payload.source_text !== 'string'
  ) {
    throw new Error(
      'Lesson source text must be text or null.'
    );
  }

  if (
    typeof payload.source_text === 'string' &&
    payload.source_text.length > 400000
  ) {
    throw new Error(
      'Lesson source text is too long.'
    );
  }

  if (
    'sort_order' in payload &&
    (
      !Number.isInteger(payload.sort_order) ||
      Number(payload.sort_order) < 0
    )
  ) {
    throw new Error(
      'sort_order must be a non-negative integer.'
    );
  }

  if (
    'term' in payload &&
    !['first', 'second', 'full_year'].includes(
      String(payload.term)
    )
  ) {
    throw new Error(
      'term must be first, second, or full_year.'
    );
  }

  return payload;
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');

    return sendError(
      res,
      405,
      'Method not allowed.'
    );
  }

  const supabaseUrl =
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL;

  const anonKey =
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;

  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY;

  const allowedEmails =
    getAllowedAdminEmails();

  if (
    !supabaseUrl ||
    !anonKey ||
    !serviceRoleKey ||
    allowedEmails.length === 0
  ) {
    return sendError(
      res,
      500,
      'Admin API is not configured. Check server environment variables.'
    );
  }

  // Verify the authenticated admin session.
  const authorization =
    req.headers.authorization;

  const accessToken =
    typeof authorization === 'string' &&
    authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : '';

  if (!accessToken) {
    return sendError(
      res,
      401,
      'A valid Supabase session is required.'
    );
  }

  const authClient = createClient(
    supabaseUrl,
    anonKey,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    }
  );

  const {
    data: authData,
    error: authError,
  } = await authClient.auth.getUser(accessToken);

  if (authError || !authData.user) {
    return sendError(
      res,
      401,
      'Your session is invalid or has expired. Please sign in again.'
    );
  }

  const userEmail =
    authData.user.email?.toLowerCase();

  if (
    !userEmail ||
    !authData.user.email_confirmed_at ||
    !allowedEmails.includes(userEmail)
  ) {
    return sendError(
      res,
      403,
      'This account is not authorized to access the admin tools.'
    );
  }

  const body = (req.body || {}) as {
    action?: Action;
    resource?: Resource;
    id?: string;
    student_id?: string;
    content_access_enabled?: boolean;
    status?: string;
    data?: unknown;
    bookId?: string;
    units?: unknown;
    pages?: unknown;
    toc_replace?: boolean;
    pdf_base64?: unknown;
    rows?: unknown;
    dry?: boolean;
    grade_code?: string;
    subject_key?: string;
    images?: unknown;
    unitId?: string;
    lessonId?: string;
    draft?: unknown;
    decision?: string;
    grade_code?: string;
    subject_key?: string;
    limit?: number;
  };

  if (body.action === 'verify') {
    return res.status(200).json({
      ok: true,
      email: userEmail,
    });
  }

  // Admin-only database client.
  // The service role key must remain on the server.
  const adminClient = createClient(
    supabaseUrl,
    serviceRoleKey,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    }
  );

  try {

    // ==========================================
    // LESSON CONTENT — written from the lesson's own name
    // ==========================================
    //
    // A ministry lesson exists as a name, a unit and a page. Its explanation is
    // written here in small batches, stored on the lesson, and checked before
    // the batch reports success. Nothing is generated when a student opens a
    // lesson: the catalog is filled by an explicit run.
    if (body.action === 'generate_lesson_content') {
      const groqKey = process.env.GROQ_API_KEY;
      if (!groqKey) return sendError(res, 500, 'مفتاح التوليد مش متظبط.');

      const gradeCode = String(body.grade_code || '').trim();
      const subjectKey = String(body.subject_key || '').trim();
      const limit = Math.min(Math.max(Number(body.limit) || 3, 1), 5);

      if (!gradeCode) return sendError(res, 400, 'اختار الصف الأول.');

      const { data: curriculum } = await adminClient
        .from('curricula')
        .select('id')
        .eq('source', 'ministry')
        .limit(1)
        .maybeSingle();

      if (!curriculum?.id) return sendError(res, 500, 'منهج الوزارة مش موجود.');

      let subjectQuery = adminClient
        .from('curriculum_grade_subjects')
        .select('id,subject_key,subject_name_ar,grade,stage')
        .eq('curriculum_id', curriculum.id)
        .eq('grade', gradeCode);

      if (subjectKey) subjectQuery = subjectQuery.eq('subject_key', subjectKey);

      const { data: subjects } = await subjectQuery;
      const subjectRows = (subjects || []) as Array<{
        id: string; subject_key: string; subject_name_ar: string; grade: string; stage: string;
      }>;

      if (subjectRows.length === 0) {
        return sendError(res, 404, 'مفيش مواد للصف ده في منهج الوزارة.');
      }

      const { data: units } = await adminClient
        .from('curriculum_units')
        .select('id,name_ar,term,subject_id,sort_order')
        .in('subject_id', subjectRows.map(row => row.id))
        .order('sort_order');

      const unitRows = (units || []) as Array<{
        id: string; name_ar: string; term: string; subject_id: string; sort_order: number;
      }>;

      if (unitRows.length === 0) {
        return sendError(res, 404, 'مفيش وحدات للصف ده.');
      }

      const { data: lessons } = await adminClient
        .from('curriculum_lessons')
        .select('id,name_ar,name,source_page,unit_id,content,sort_order')
        .in('unit_id', unitRows.map(unit => unit.id))
        .order('sort_order');

      const lessonRows = (lessons || []) as Array<{
        id: string; name_ar: string; name: string; source_page: number | null;
        unit_id: string; content: string; sort_order: number;
      }>;

      const pending = lessonRows
        .filter(lesson => !String(lesson.content || '').trim())
        .slice(0, limit);

      if (pending.length === 0) {
        return res.status(200).json({
          generated: [],
          failed: [],
          remaining: 0,
          message: 'كل دروس الصف ده ليها شرح.',
        });
      }

      const unitById = new Map(unitRows.map(unit => [unit.id, unit]));
      const subjectById = new Map(subjectRows.map(row => [row.id, row]));
      const gradeName = String((subjectRows[0] as { grade?: string }).grade || gradeCode);

      const generated: Array<{ id: string; name: string; chars: number }> = [];
      const failed: Array<{ id: string; name: string; reason: string }> = [];

      for (const lesson of pending) {
        const unit = unitById.get(lesson.unit_id);
        const subject = unit ? subjectById.get(unit.subject_id) : undefined;
        const title = lesson.name_ar || lesson.name || '';

        const prompt = [
          'انت مدرّس مصري بيكتب شرح درس لمنهج وزارة التربية والتعليم.',
          `الصف: ${gradeName}`,
          `المادة: ${subject?.subject_name_ar || ''}`,
          `الوحدة: ${unit?.name_ar || ''}`,
          `الدرس: ${title}`,
          lesson.source_page ? `صفحة الدرس في الكتاب: ${lesson.source_page}` : '',
          lesson.source_text ? `نص الدرس من الكتاب (ده المصدر الوحيد): ${String(lesson.source_text).slice(0, 4000)}` : '',
          '',
          'اكتب شرح الدرس بالعامية المصرية البسيطة، من ٣٥٠ لـ ٤٥٠ كلمة، فقرات متصلة من غير عناوين ولا نقاط ولا ماركداون.',
          'ابدأ بتعريف الفكرة الأساسية، بعدها مثال محلول، وبعدها أهم غلطة بيقع فيها الطالب.',
          'لو الدرس رياضيات اكتب الخطوات بالأرقام العربي (٠١٢٣٤٥٦٧٨٩) وبالرموز العادية.',
          'لو المادة لغة أجنبية: الشرح بعربي بسيط، لكن المصطلحات والجُمل الأساسية بلغة المادة، وفي الآخر جملة واحدة الطالب يكررها بصوته.',
          'ماتخترعش قواعد إجراء من عندك (اتجاه الكتابة، ترتيب الأرقام، خطوات ثابتة) — اشرح المفهوم وأمثلته زي ما هو. لو مش لاقي قاعدة صريحة في المصدر، متقولهاش.',
          'لو فيه نص للدرس من الكتاب، هو المصدر الوحيد: لخّصه وابني عليه ومتضيفش معلومات من برّه. لو مفيش، اشرح من اسم الدرس والصف والمادة بأمثلة بسيطة بس ومن غير أي قاعدة.',
          'الفقرة الأخيرة عن الغلطة الشائعة وإزاي يتجنبها بس. ممنوع كلام تحفيزي أو عن أهمية الدرس أو نصايح عامة.',
          'ممنوع التناقض: لو قلت إن حاجة غلط، متقولش بعدها إنها صح، ومتعيدش نفس الفكرة بصيغتين.',
          'إملاء ونحو سليمين. لو المادة عربية استخدم الأرقام العربية-الهندية (٠١٢٣٤٥٦٧٨٩).',
          'ماتألّفش معلومات مش في المنهج، ومتذكرش إن ده شرح من اسم الدرس.',
          'ماتكتبش أي مقدمة عن نفسك ولا عن الشرح — ابدأ في المضمون مباشرة.',
        ].filter(Boolean).join('\n');

        try {
          const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${groqKey}` },
            body: JSON.stringify({
              model: 'openai/gpt-oss-120b',
              temperature: 0.4,
              max_tokens: 900,
              messages: [{ role: 'user', content: prompt }],
            }),
          });

          if (response.status === 429) {
            failed.push({ id: lesson.id, name: title, reason: 'الموديل مش راضي يرد دلوقتي (429) — وقفنا.' });
            break;
          }

          const payload = (await response.json().catch(() => null)) as {
            choices?: { message?: { content?: string } }[];
            error?: { message?: string };
          } | null;

          const body_ = String(payload?.choices?.[0]?.message?.content || '').trim();

          if (!response.ok || body_.length < 200) {
            failed.push({ id: lesson.id, name: title, reason: payload?.error?.message || `رد قصير (${body_.length} حرف)` });
            continue;
          }

          const record = JSON.stringify({
            // Nothing a machine wrote is teachable until a person has read it.
            status: 'needs_review',
            body: body_,
            model: 'openai/gpt-oss-120b',
            source: 'lesson-name',
            generated_at: new Date().toISOString(),
          });

          const { error: writeError } = await adminClient
            .from('curriculum_lessons')
            .update({ content: record, updated_at: new Date().toISOString() })
            .eq('id', lesson.id);

          if (writeError) {
            failed.push({ id: lesson.id, name: title, reason: writeError.message });
            continue;
          }

          // Read it back: a batch only counts what is really stored.
          const { data: check } = await adminClient
            .from('curriculum_lessons')
            .select('content')
            .eq('id', lesson.id)
            .maybeSingle();

          const stored = String(check?.content || '');
          if (!stored.includes(body_.slice(0, 80))) {
            failed.push({ id: lesson.id, name: title, reason: 'المحتوى ما اتخزنش زي ما اتكتب.' });
            continue;
          }

          generated.push({ id: lesson.id, name: title, chars: body_.length });
        } catch (error) {
          failed.push({ id: lesson.id, name: title, reason: error instanceof Error ? error.message : 'unknown' });
        }
      }

      const remaining = lessonRows.filter(lesson => !String(lesson.content || '').trim()).length - generated.length;

      return res.status(200).json({
        generated,
        failed,
        remaining: Math.max(remaining, 0),
        grade_code: gradeCode,
      });
    }

    // ==========================================
    // BULK SOURCE TEXT
    // ==========================================

    // A school sends its own chapter text: one row per lesson, a name or an id
    // plus the text itself. Nothing is written until the same rows have been
    // through a dry run, and every refusal says why in words the sender can act
    // on. Text a person typed is the real content, so it is teachable at once;
    // the review gate exists for text a model wrote.
    if (body.action === 'bulk_source_text') {
      const incoming = Array.isArray(body.rows) ? (body.rows as unknown[]) : [];
      const dry = body.dry === true;
      const gradeCode = typeof body.grade_code === 'string' ? body.grade_code.trim() : '';
      const subjectKey = typeof body.subject_key === 'string' ? body.subject_key.trim() : '';

      if (incoming.length === 0) return sendError(res, 400, 'الملف مفيهوش صفوف.');
      if (incoming.length > 500) return sendError(res, 400, 'أقصى عدد صفوف في المرة الواحدة ٥٠٠ صف. قسّم الملف.');

      const rows = incoming.map((raw, index) => {
        const row = (raw || {}) as Record<string, unknown>;
        return {
          index: index + 1,
          lessonId: String(row.lesson_id ?? row.lessonId ?? '').trim(),
          name: String(row.name ?? row.lesson_name ?? row.title ?? '').trim(),
          text: String(row.text ?? row.source_text ?? row.content ?? ''),
        };
      });

      let scopeUnitIds: string[] | null = null;
      if (gradeCode) {
        const { data: curriculum } = await adminClient
          .from('curricula').select('id').eq('source', 'ministry').limit(1).maybeSingle();
        if (!curriculum?.id) return sendError(res, 500, 'منهج الوزارة مش موجود.');
        let subjectQuery = adminClient
          .from('curriculum_grade_subjects').select('id')
          .eq('curriculum_id', curriculum.id).eq('grade', gradeCode);
        if (subjectKey) subjectQuery = subjectQuery.eq('subject_key', subjectKey);
        const { data: subjects } = await subjectQuery;
        const subjectIds = (subjects || []).map((row: { id: string }) => row.id);
        if (subjectIds.length === 0) return sendError(res, 404, 'مفيش مواد للصف ده في منهج الوزارة.');
        const { data: units } = await adminClient
          .from('curriculum_units').select('id').in('subject_id', subjectIds);
        scopeUnitIds = (units || []).map((row: { id: string }) => row.id);
        if (scopeUnitIds.length === 0) return sendError(res, 404, 'مفيش وحدات للصف ده.');
      }

      type LessonRow = { id: string; name: string | null; name_ar: string | null; unit_id: string; source_text: string | null };
      const candidates: LessonRow[] = [];
      if (scopeUnitIds) {
        for (let i = 0; i < scopeUnitIds.length; i += 40) {
          const chunk = scopeUnitIds.slice(i, i + 40);
          const { data, error } = await adminClient
            .from('curriculum_lessons')
            .select('id, name, name_ar, unit_id, source_text')
            .in('unit_id', chunk);
          if (error) return sendError(res, 500, error.message);
          candidates.push(...((data || []) as LessonRow[]));
        }
      } else {
        const names = Array.from(new Set(rows.map((row) => row.name).filter(Boolean)));
        for (let i = 0; i < names.length; i += 40) {
          const chunk = names.slice(i, i + 40);
          const { data, error } = await adminClient
            .from('curriculum_lessons')
            .select('id, name, name_ar, unit_id, source_text')
            .in('name', chunk);
          if (error) return sendError(res, 500, error.message);
          candidates.push(...((data || []) as LessonRow[]));
          const { data: arabic, error: arabicError } = await adminClient
            .from('curriculum_lessons')
            .select('id, name, name_ar, unit_id, source_text')
            .in('name_ar', chunk);
          if (arabicError) return sendError(res, 500, arabicError.message);
          candidates.push(...((arabic || []) as LessonRow[]));
        }
      }

      const byId = new Map<string, LessonRow>();
      const byName = new Map<string, LessonRow[]>();
      for (const lesson of candidates) {
        byId.set(lesson.id, lesson);
        for (const label of [lesson.name, lesson.name_ar]) {
          const key = String(label || '').trim();
          if (!key) continue;
          const list = byName.get(key) || [];
          if (!list.some((item) => item.id === lesson.id)) list.push(lesson);
          byName.set(key, list);
        }
      }

      const rejected: Array<{ row: number; name: string; reason: string }> = [];
      const truncated: Array<{ row: number; name: string; chars: number }> = [];
      const plan: Array<{ id: string; name: string; text: string; previousChars: number }> = [];
      const claimed = new Set<string>();

      for (const row of rows) {
        const label = row.name || row.lessonId || `صف ${row.index}`;
        if (!row.text.trim()) {
          rejected.push({ row: row.index, name: label, reason: 'النص فاضي.' });
          continue;
        }

        let lesson: LessonRow | undefined;
        if (row.lessonId) {
          lesson = byId.get(row.lessonId);
          if (!lesson && !scopeUnitIds) {
            const { data } = await adminClient
              .from('curriculum_lessons')
              .select('id, name, name_ar, unit_id, source_text')
              .eq('id', row.lessonId).maybeSingle();
            lesson = (data || undefined) as LessonRow | undefined;
          }
          if (!lesson) {
            rejected.push({ row: row.index, name: label, reason: 'مفيش درس بالـid ده في النطاق المختار.' });
            continue;
          }
        } else if (row.name) {
          const matches = byName.get(row.name) || [];
          if (matches.length === 0) {
            rejected.push({ row: row.index, name: label, reason: 'مفيش درس بالاسم ده في النطاق المختار. اتأكد من الاسم أو استخدم lesson_id.' });
            continue;
          }
          if (matches.length > 1) {
            rejected.push({ row: row.index, name: label, reason: `الاسم مكرر في ${matches.length} دروس — استخدم lesson_id علشان نعرف نقصد أنهي درس.` });
            continue;
          }
          lesson = matches[0];
        } else {
          rejected.push({ row: row.index, name: label, reason: 'الصف مفيهوش اسم درس ولا lesson_id.' });
          continue;
        }

        if (claimed.has(lesson.id)) {
          rejected.push({ row: row.index, name: label, reason: 'الدرس ده متكرر في الملف — بنحفظ أول صف بس.' });
          continue;
        }
        claimed.add(lesson.id);

        let text = row.text;
        if (text.length > 400000) {
          text = text.slice(0, 400000);
          truncated.push({ row: row.index, name: label, chars: row.text.length });
        }
        plan.push({
          id: lesson.id,
          name: lesson.name_ar || lesson.name || label,
          text,
          previousChars: String(lesson.source_text || '').length,
        });
      }

      if (dry) {
        return res.status(200).json({
          dry: true,
          rows: rows.length,
          toSave: plan.length,
          rejected,
          truncated,
          lessons: plan.map((item) => ({ id: item.id, name: item.name, chars: item.text.length, previousChars: item.previousChars })),
        });
      }

      const saved: string[] = [];
      const failed: Array<{ row: string; name: string; reason: string }> = [];
      for (const item of plan) {
        const { error } = await adminClient
          .from('curriculum_lessons')
          .update({ source_text: item.text, source_updated_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq('id', item.id);
        if (error) {
          failed.push({ row: item.id, name: item.name, reason: error.message });
          continue;
        }
        saved.push(item.id);
      }

      // Count what the database really holds, not what we meant to write.
      let verified = 0;
      for (let i = 0; i < saved.length; i += 40) {
        const chunk = saved.slice(i, i + 40);
        const { data } = await adminClient
          .from('curriculum_lessons').select('id, source_text').in('id', chunk);
        for (const row of (data || []) as Array<{ source_text: string | null }>) {
          if (String(row.source_text || '').trim()) verified += 1;
        }
      }

      return res.status(200).json({
        dry: false,
        rows: rows.length,
        saved: saved.length,
        verified,
        failed,
        rejected,
        truncated,
      });
    }

    // ==========================================
    // MINISTRY TOC
    // ==========================================

    if (body.action === 'draft_list') {
      const unitId = typeof body.unitId === 'string' ? body.unitId : '';
      let query = adminClient
        .from('curriculum_lessons')
        .select('id, name_ar, name, unit_id, content, sort_order')
        .eq('source', 'ministry')
        .order('sort_order', { ascending: true });
      if (unitId) query = query.eq('unit_id', unitId);

      const { data, error } = await query.limit(300);
      if (error) throw new Error(error.message);

      const lessons = (data || []).map(row => {
        let draft: Record<string, unknown> | null = null;
        try {
          draft = row.content ? (JSON.parse(String(row.content)) as Record<string, unknown>) : null;
        } catch {
          draft = null;
        }
        return {
          id: row.id,
          name: row.name_ar || row.name || '',
          unit_id: row.unit_id,
          draft,
        };
      });

      return res.status(200).json({ lessons });
    }

    if (body.action === 'draft_generate') {
      const lessonId = typeof body.lessonId === 'string' ? body.lessonId : '';
      if (!lessonId) return sendError(res, 400, 'الدرس مش محدد.');

      const apiKey = process.env.GROQ_API_KEY;
      if (!apiKey) return sendError(res, 500, 'مفتاح موديل المسودات مش مضبوط على الخادم.');

      const ctx = await lessonContext(adminClient as unknown as LooseClient, lessonId);
      if (!ctx) return sendError(res, 404, 'الدرس مش موجود.');

      const lessonName = String(ctx.lesson.name_ar || ctx.lesson.name || '');
      let generated: { draft: Record<string, unknown>; model: string };
      try {
        generated = await askModelForDraft(
          draftPrompt({
            subject: ctx.subject,
            grade: ctx.grade,
            unit: ctx.unitName,
            lesson: lessonName,
            term: ctx.term,
          }),
          apiKey
        );
      } catch (modelError) {
        const raw = (modelError as Error)?.message || 'موديل المسودات ماردّش.';
        // The admin needs the real reason: the generic fallback is what made
        // the first attempt read as "طلب غير صالح" with nothing to act on.
        return sendError(res, 502, arabicServerError(modelError, `موديل المسودات رفض الطلب: ${raw}`));
      }

      const { draft, model } = generated;

      const payload = {
        status: 'draft',
        origin: 'names',
        model,
        generated_at: new Date().toISOString(),
        ...draft,
      };

      const { error: saveError } = await adminClient
        .from('curriculum_lessons')
        .update({ content: JSON.stringify(payload) })
        .eq('id', lessonId);
      if (saveError) throw new Error(saveError.message);

      return res.status(200).json({ lessonId, name: lessonName, draft: payload });
    }

    if (body.action === 'draft_save') {
      const lessonId = typeof body.lessonId === 'string' ? body.lessonId : '';
      if (!lessonId) return sendError(res, 400, 'الدرس مش محدد.');
      if (!body.draft || typeof body.draft !== 'object') {
        return sendError(res, 400, 'مفيش مسودة للحفظ.');
      }

      const payload = { ...(body.draft as Record<string, unknown>) };
      payload.status = 'draft';
      payload.edited_at = new Date().toISOString();

      const { error: saveError } = await adminClient
        .from('curriculum_lessons')
        .update({ content: JSON.stringify(payload) })
        .eq('id', lessonId);
      if (saveError) throw new Error(saveError.message);

      return res.status(200).json({ lessonId, draft: payload });
    }

    // Build the lesson board once, here, so the student's open reads it from the
    // row instead of calling a model. Everything comes from the approved draft:
    // no new text is invented and no provider is called.
    if (body.action === 'board_prepare') {
      const lessonId = typeof body.lessonId === 'string' ? body.lessonId : '';
      if (!lessonId) return sendError(res, 400, 'الدرس مش محدد.');

      const { data: row, error: readError } = await adminClient
        .from('curriculum_lessons')
        .select('id, name, name_ar, content, unit_id')
        .eq('id', lessonId)
        .maybeSingle();
      if (readError) throw new Error(readError.message);
      if (!row) return sendError(res, 404, 'الدرس مش موجود.');

      let payload: Record<string, unknown> = {};
      try {
        payload = row.content ? (JSON.parse(String(row.content)) as Record<string, unknown>) : {};
      } catch {
        return sendError(res, 400, 'محتوى الدرس مش مسودة صالحة.');
      }

      const objectives = Array.isArray(payload.objectives)
        ? (payload.objectives as unknown[]).map(item => String(item)).filter(Boolean)
        : [];
      const sections = Array.isArray(payload.sections)
        ? (payload.sections as Array<{ title?: string; bullets?: unknown[] }>)
        : [];
      const questions = Array.isArray(payload.questions)
        ? (payload.questions as unknown[]).map(item => String(item)).filter(Boolean)
        : [];

      if (!objectives.length && !sections.length) {
        return res.status(200).json({ lessonId, prepared: false, reason: 'no-content' });
      }

      // Every step carries blocks, because the blocks are what the board
      // actually writes. A step with narration only shows nothing on the board.
      // The figure the board draws for this lesson, chosen from its subject so
      // the board looks like the subject being taught.
      const { data: unitRow } = await adminClient
        .from('curriculum_units')
        .select('id, subject_id')
        .eq('id', String((row as { unit_id?: string }).unit_id || ''))
        .maybeSingle();

      const { data: subjectRow } = unitRow?.subject_id
        ? await adminClient
            .from('curriculum_grade_subjects')
            .select('subject_key')
            .eq('id', String(unitRow.subject_id))
            .maybeSingle()
        : { data: null as { subject_key?: string } | null };

      const figure = pickFigure(String(subjectRow?.subject_key || ''), String(row.name_ar || row.name || ''));

      const steps = [] as Array<Record<string, unknown>>;
      const title = String(row.name_ar || row.name || '');
      steps.push({
        id: 'step-1',
        label: title,
        narration: `الدرس: ${title}.`,
        durationMs: 4000,
        figure,
        blocks: [{ kind: 'title', text: title }],
        shapes: [],
      });
      objectives.slice(0, 3).forEach(objective => {
        const text = String(objective).trim();
        if (!text) return;
        steps.push({
          id: `step-${steps.length + 1}`,
          label: 'هدف الدرس',
          narration: text,
          durationMs: 5000,
          figure,
          blocks: [{ kind: 'line', text }],
          shapes: [],
        });
      });
      sections.slice(0, 4).forEach(section => {
        const bullets = Array.isArray(section.bullets)
          ? section.bullets.map(item => String(item)).filter(Boolean)
          : [];
        const heading = String(section.title || '').trim();
        const lines = bullets.map(bullet => String(bullet).trim()).filter(Boolean);
        const narration = [heading, ...lines].filter(Boolean).join(' — ');
        if (!narration.trim()) return;
        const blocks: Array<Record<string, unknown>> = [];
        if (heading) blocks.push({ kind: 'box', text: heading });
        lines.slice(0, 4).forEach(line => blocks.push({ kind: 'line', text: line }));
        if (blocks.length === 0) blocks.push({ kind: 'line', text: narration });
        steps.push({
          id: `step-${steps.length + 1}`,
          label: heading || 'شرح',
          narration,
          durationMs: 7000,
          figure,
          blocks,
          shapes: [],
        });
      });
      questions.slice(0, 3).forEach(question => {
        const text = String(question).trim();
        if (!text) return;
        steps.push({
          id: `step-${steps.length + 1}`,
          label: 'سؤال',
          narration: text,
          durationMs: 4000,
          figure,
          blocks: [{ kind: 'line', text, highlight: true }],
          shapes: [],
        });
      });

      const text = steps.map(step => String(step.narration)).join('\n');
      payload.board = { text, steps, prepared_at: new Date().toISOString() };

      const { error: saveError } = await adminClient
        .from('curriculum_lessons')
        .update({ content: JSON.stringify(payload) })
        .eq('id', lessonId);
      if (saveError) throw new Error(saveError.message);

      return res.status(200).json({ lessonId, prepared: true, steps: steps.length });
    }

    if (body.action === 'draft_approve_unit') {
      const unitId = typeof body.unitId === 'string' ? body.unitId : '';
      if (!unitId) return sendError(res, 400, 'الوحدة مش محددة.');

      const { data: rows, error: readError } = await adminClient
        .from('curriculum_lessons')
        .select('id, content')
        .eq('unit_id', unitId)
        .eq('source', 'ministry');
      if (readError) throw new Error(readError.message);

      let approved = 0;
      let needsReview = 0;

      for (const row of rows || []) {
        let payload: Record<string, unknown> = {};
        try {
          payload = row.content ? (JSON.parse(String(row.content)) as Record<string, unknown>) : {};
        } catch {
          continue;
        }

        // A lesson with a name and nothing else is not approved: nobody knows
        // what it is about, so it waits for a human. An empty or missing draft
        // is treated the same way — a name alone must never reach a student.
        const hasContent = Boolean(
          payload.objectives || payload.explanation || payload.summary || payload.elements
        );

        if (payload.status === 'needs_review' || !hasContent) {
          needsReview += 1;
          if (payload.status !== 'needs_review') {
            payload.status = 'needs_review';
            payload.decided_at = new Date().toISOString();
            await adminClient
              .from('curriculum_lessons')
              .update({ content: JSON.stringify(payload) })
              .eq('id', row.id);
          }
          continue;
        }
        if (!payload.status || payload.status === 'draft') {
          payload.status = 'approved';
          payload.decided_at = new Date().toISOString();
          const { error: saveError } = await adminClient
            .from('curriculum_lessons')
            .update({ content: JSON.stringify(payload) })
            .eq('id', row.id);
          if (saveError) throw new Error(saveError.message);
          approved += 1;
        }
      }

      return res.status(200).json({ unitId, approved, needsReview });
    }

    if (body.action === 'draft_decide') {
      const lessonId = typeof body.lessonId === 'string' ? body.lessonId : '';
      const decision =
        body.decision === 'approved'
          ? 'approved'
          : body.decision === 'rejected'
            ? 'rejected'
            : body.decision === 'needs_review'
              ? 'needs_review'
              : '';
      if (!lessonId) return sendError(res, 400, 'الدرس مش محدد.');
      if (!decision) return sendError(res, 400, 'القرار لازم يكون approved أو rejected.');

      const { data: row, error: readError } = await adminClient
        .from('curriculum_lessons')
        .select('id, content')
        .eq('id', lessonId)
        .maybeSingle();
      if (readError) throw new Error(readError.message);
      if (!row) return sendError(res, 404, 'الدرس مش موجود.');

      let payload: Record<string, unknown> = {};
      try {
        payload = row.content ? (JSON.parse(String(row.content)) as Record<string, unknown>) : {};
      } catch {
        return sendError(res, 400, 'محتوى الدرس مش مسودة صالحة.');
      }

      payload.status = decision;
      payload.decided_at = new Date().toISOString();

      const { error: saveError } = await adminClient
        .from('curriculum_lessons')
        .update({ content: JSON.stringify(payload) })
        .eq('id', lessonId);
      if (saveError) throw new Error(saveError.message);

      return res.status(200).json({ lessonId, status: decision });
    }

    if (body.action === 'toc_stats') {
      const countWhere = async (status: string) => {
        const { count } = await adminClient
          .from('curriculum_books')
          .select('id', { count: 'exact', head: true })
          .eq('source', 'ministry')
          .like('source_url', '%.pdf')
          .eq('toc_status', status);
        return count || 0;
      };

      const { count: usedToday } = await adminClient
        .from('curriculum_books')
        .select('id', { count: 'exact', head: true })
        .eq('source', 'ministry')
        .like('source_url', '%.pdf')
        .gte('toc_last_attempt_at', cairoDayStartIso());

      return res.status(200).json({
        pending: await countWhere('pending'),
        extracted: await countWhere('extracted'),
        failed: await countWhere('failed'),
        saved: await countWhere('saved'),
        usedToday: usedToday || 0,
      });
    }

    if (body.action === 'toc_next') {
      const { data: next, error: nextError } = await adminClient
        .from('curriculum_books')
        .select('id, title, language, book_type, term, source_url, toc_status, toc_units_count')
        .eq('source', 'ministry')
        .like('source_url', '%.pdf')
        .eq('toc_status', 'pending')
        .order('title')
        .limit(1)
        .maybeSingle();
      if (nextError) throw new Error(nextError.message);

      const { count: remaining } = await adminClient
        .from('curriculum_books')
        .select('id', { count: 'exact', head: true })
        .eq('source', 'ministry')
        .like('source_url', '%.pdf')
        .eq('toc_status', 'pending');

      return res.status(200).json({ book: next || null, remaining: remaining || 0 });
    }

    // Returns the first pages of the book as a PDF so the admin can look at
    // them in the browser and pick the table-of-contents pages. No provider is
    // called here and nothing is marked as an attempt.
    if (body.action === 'toc_preview') {
      if (!body.bookId) return sendError(res, 400, 'الكتاب مش محدد.');

      const { data: book, error } = await adminClient
        .from('curriculum_books')
        .select('id, title, source_url')
        .eq('id', body.bookId)
        .maybeSingle();

      if (error) throw new Error(error.message);
      if (!book) return sendError(res, 404, 'الكتاب مش موجود.');
      if (!String(book.source_url || '').toLowerCase().endsWith('.pdf')) {
        return sendError(res, 400, 'الكتاب ده مش PDF (محتوى تفاعلي).');
      }

      const download = await fetch(book.source_url as string);
      if (!download.ok) return sendError(res, 502, `تنزيل الكتاب فشل (${download.status}).`);

      const buffer = new Uint8Array(await download.arrayBuffer());
      if (buffer.byteLength > MAX_BOOK_BYTES) {
        return sendError(res, 413, 'حجم الكتاب أكبر من الحد المسموح على الخادم.');
      }

      let trimmed: { pdf: Uint8Array; pages: number };
      try {
        trimmed = await firstPagesPdf(buffer);
      } catch {
        return sendError(res, 502, 'تعذر فتح ملف الكتاب.');
      }

      return res.status(200).json({
        book: { id: book.id, title: book.title },
        pages: trimmed.pages,
        pdf_base64: Buffer.from(trimmed.pdf).toString('base64'),
      });
    }

    if (body.action === 'toc_extract') {
      if (!body.bookId) return sendError(res, 400, 'الكتاب مش محدد.');

      const { data: book, error } = await adminClient
        .from('curriculum_books')
        .select('id, title, source_url, language')
        .eq('id', body.bookId)
        .maybeSingle();

      if (error) throw new Error(error.message);
      if (!book) return sendError(res, 404, 'الكتاب مش موجود.');
      if (!String(book.source_url || '').toLowerCase().endsWith('.pdf')) {
        return sendError(res, 400, 'الكتاب ده مش PDF (محتوى تفاعلي).');
      }

      const apiKey = process.env.GROQ_API_KEY;
      if (!apiKey) return sendError(res, 500, 'مفتاح موديل قراءة الفهرس مش مضبوط على الخادم.');

      const markAttempt = async (status: 'extracted' | 'failed', units?: number, message?: string) => {
        await adminClient
          .from('curriculum_books')
          .update({
            toc_status: status,
            toc_units_count: typeof units === 'number' ? units : null,
            toc_error: message ? message.slice(0, 500) : null,
            toc_last_attempt_at: new Date().toISOString(),
          })
          .eq('id', book.id);
      };

      try {
        const wanted = Array.isArray(body.pages)
          ? (body.pages as unknown[]).map(page => Number(page))
          : [];
        if (!wanted.length) {
          return sendError(res, 400, 'اختار صفحات الفهرس الأول من المعاينة، وبعدها اضغط اقرأ.');
        }

        // The browser draws the pages the admin picked and sends them as
        // images: a few hundred KB instead of a whole PDF, so the call stays
        // well inside the 60 second limit and only the chosen pages travel.
        const images = Array.isArray(body.images)
          ? (body.images as { mime?: string; data?: string }[]).filter(
              image => typeof image?.data === 'string' && image.data
            )
          : [];

        if (images.length) {
          if (images.length > TOC_IMAGE_LIMIT) {
            return sendError(res, 400, `أقصى عدد صفحات في المرة ${TOC_IMAGE_LIMIT}.`);
          }
          const parts = images.map(image => ({
            type: 'image_url',
            image_url: { url: `data:${image.mime || 'image/jpeg'};base64,${image.data as string}` },
          }));
          const { units, model } = await askModelForToc(parts, apiKey);
          const keptImages = units.filter(unit => (unit.name || '').trim());
          await markAttempt('extracted', keptImages.length);
          return res.status(200).json({
            book: { id: book.id, title: book.title, language: book.language },
            model,
            pages_sent: images.length,
            pages: wanted,
            units: keptImages,
          });
        }

        // Nothing else is accepted: only the pages the admin picked leave the
        // browser, as images.
        return sendError(res, 400, 'مفيش صفحات مختارة للإرسال. اعمل معاينة وعلّم على صفحات الفهرس.');
      } catch (tocError) {
        const error = tocError as Error & { quota?: boolean; retryAfter?: string; model?: string };
        const message = error?.message || 'فشل غير معروف.';
        await markAttempt('failed', undefined, message);

        if (error?.quota) {
          return res.status(429).json({
            error: message,
            quota: true,
            retry_after: error.retryAfter || '',
            model: error.model || '',
          });
        }

        return sendError(res, 502, message);
      }
    }

    if (body.action === 'toc_save') {
      if (!body.bookId) return sendError(res, 400, 'الكتاب مش محدد.');
      const units = Array.isArray(body.units) ? (body.units as TocUnit[]) : [];
      if (!units.length) return sendError(res, 400, 'مفيش وحدات للحفظ.');

      const { data: book, error: bookError } = await adminClient
        .from('curriculum_books')
        .select('id, subject_id, term')
        .eq('id', body.bookId)
        .maybeSingle();
      if (bookError) throw new Error(bookError.message);
      if (!book) return sendError(res, 404, 'الكتاب مش موجود.');

      // Correcting a table of contents that was saved with wrong page numbers:
      // the insert below skips a lesson that already exists, so an explicit
      // replace clears the book's empty lessons first. Lessons that already
      // carry content are never touched.
      if (body.toc_replace === true) {
        const { data: bookUnits, error: unitsError } = await adminClient
          .from('curriculum_units')
          .select('id')
          .eq('book_id', book.id);
        if (unitsError) throw new Error(unitsError.message);
        const unitIds = (bookUnits || []).map((row: { id: string }) => row.id);
        if (unitIds.length) {
          const { error: clearError } = await adminClient
            .from('curriculum_lessons')
            .delete()
            .in('unit_id', unitIds)
            .eq('content', '');
          if (clearError) throw new Error(clearError.message);
        }
      }

      let savedUnits = 0;
      let savedLessons = 0;
      let order = 0;

      for (const unit of units) {
        const name = (unit.name || '').trim();
        if (!name) continue;
        order += 1;

        const { data: existing } = await adminClient
          .from('curriculum_units')
          .select('id')
          .eq('subject_id', book.subject_id)
          .eq('name', name)
          .eq('term', book.term || 'first')
          .maybeSingle();

        let unitId = existing?.id as string | undefined;

        if (unitId) {
          // A second save of the same table of contents is a correction, not a
          // copy: the order and the group a unit sits in are rewritten in place,
          // and a renamed unit keeps the lessons it already has.
          const { error: unitUpdateError } = await adminClient
            .from('curriculum_units')
            .update({
              sort_order: order,
              group_name: (unit.group || '').trim() || null,
              book_id: book.id,
            })
            .eq('id', unitId);
          if (unitUpdateError) throw new Error(unitUpdateError.message);
        }

        if (!unitId) {
          const { data: created, error: unitError } = await adminClient
            .from('curriculum_units')
            .insert({
              subject_id: book.subject_id,
              name,
              name_ar: name,
              sort_order: order,
              term: book.term || 'first',
              source: 'ministry',
              group_name: (unit.group || '').trim() || null,
              book_id: book.id,
            })
            .select('id')
            .single();
          if (unitError) throw new Error(unitError.message);
          unitId = created.id as string;
          savedUnits += 1;
        }

        let lessonOrder = 0;
        for (const lesson of unit.lessons || []) {
          const lessonName = (lesson.name || '').trim();
          if (!lessonName) continue;
          lessonOrder += 1;

          const { data: lessonExists } = await adminClient
            .from('curriculum_lessons')
            .select('id')
            .eq('unit_id', unitId)
            .eq('name', lessonName)
            .maybeSingle();

          if (lessonExists) {
            // The lesson is already there, so its page number and its place in
            // the unit are corrected in place. Its name and its written content
            // are never rewritten by a table of contents.
            const patch: Record<string, unknown> = { sort_order: lessonOrder };
            if (typeof lesson.page === 'number') patch.source_page = lesson.page;
            const { error: lessonUpdateError } = await adminClient
              .from('curriculum_lessons')
              .update(patch)
              .eq('id', lessonExists.id);
            if (lessonUpdateError) throw new Error(lessonUpdateError.message);
            continue;
          }

          const { error: lessonError } = await adminClient.from('curriculum_lessons').insert({
            unit_id: unitId,
            name: lessonName,
            name_ar: lessonName,
            content: '',
            sort_order: lessonOrder,
            source: 'ministry',
            source_page: typeof lesson.page === 'number' ? lesson.page : null,
          });
          if (lessonError) throw new Error(lessonError.message);
          savedLessons += 1;
        }
      }

      await adminClient
        .from('curriculum_books')
        .update({ toc_status: 'saved' })
        .eq('id', book.id);

      return res.status(200).json({ savedUnits, savedLessons });
    }

    // ==========================================
    // STUDENT MANAGEMENT
    // ==========================================


    if (body.action === 'issue_claim_code') {
      if (typeof body.student_id !== 'string') return sendError(res, 400, 'Student id required');
      const { data: target, error: lookupError } = await adminClient.from('students').select('id').eq('id', body.student_id).single();
      if (lookupError || !target) return sendError(res, 404, 'Student not found');
      const code = randomBytes(24).toString('base64url');
      const expiresAt = new Date(Date.now() + 24*60*60*1000).toISOString();
      const { error } = await adminClient.from('stage0_student_claims').upsert({
        student_id: target.id, code_hash: createHash('sha256').update(code).digest('hex'), expires_at: expiresAt, used_at: null,
      });
      if (error) return sendError(res, 503, 'Cannot issue access code');
      return res.json({ data: { code, expiresAt } });
    }

    // ==========================================
    // SUMMER COURSES (built from real student data)
    // ==========================================

    if (body.action === 'summer_list') {
      const { data, error } = await adminClient
        .from('summer_course_recommendations')
        .select('*')
        .order('updated_at', { ascending: false });
      if (error) return sendError(res, 400, arabicServerError(error));
      return res.status(200).json({ data: data || [] });
    }

    if (body.action === 'summer_set_status') {
      if (typeof body.id !== 'string') return sendError(res, 400, 'Recommendation id required');
      if (body.status !== 'confirmed' && body.status !== 'hidden' && body.status !== 'pending') {
        return sendError(res, 400, 'Invalid status');
      }
      const now = new Date().toISOString();
      const { data, error } = await adminClient
        .from('summer_course_recommendations')
        .update({ status: body.status, updated_at: now, confirmed_at: body.status === 'confirmed' ? now : null })
        .eq('id', body.id)
        .select('*')
        .single();
      if (error) return sendError(res, 400, arabicServerError(error));
      return res.status(200).json({ data });
    }

    if (body.action === 'summer_generate') {
      const SUBJECT_AR: Record<string, string> = {
        arabic: 'اللغة العربية', math: 'الرياضيات', english: 'اللغة الإنجليزية', science: 'العلوم',
        physics: 'الفيزياء', chemistry: 'الكيمياء', biology: 'الأحياء', history: 'التاريخ', geography: 'الجغرافيا',
      };
      const label = (code: string) => SUBJECT_AR[code] || code;

      let studentsQuery = adminClient.from('students').select('id,name');
      if (typeof body.student_id === 'string') studentsQuery = studentsQuery.eq('id', body.student_id);
      const { data: students, error: stErr } = await studentsQuery;
      if (stErr) return sendError(res, 400, stErr.message);

      const ids = (students || []).map((s: { id: string }) => s.id);
      if (ids.length === 0) return res.status(200).json({ data: { generated: 0, skipped: 0, total: 0 } });

      const { data: mastery, error: mErr } = await adminClient
        .from('lesson_mastery')
        .select('student_id,subject,mastery,exam_score,exam_passed,unlocked')
        .in('student_id', ids);
      if (mErr) return sendError(res, 400, mErr.message);
      const { data: progress } = await adminClient
        .from('student_progress')
        .select('student_id,subject,mastery,questions_answered,sessions_completed,strengths,weaknesses')
        .in('student_id', ids);
      const { data: existing } = await adminClient
        .from('summer_course_recommendations')
        .select('student_id,status')
        .in('student_id', ids);
      const existingStatus = new Map<string, string>((existing || []).map((r: { student_id: string; status: string }) => [r.student_id, r.status]));

      type Agg = { subject: string; lessons: number; passed: number; masterySum: number; examSum: number; exams: number; questions: number; sessions: number; weaknesses: string[]; strengths: string[] };
      let generated = 0;
      let skipped = 0;
      let kept = 0;

      for (const st of students || []) {
        const stId = (st as { id: string }).id;
        const stName = (st as { name: string }).name;
        // Do not overwrite a recommendation the admin already confirmed or hid.
        const prev = existingStatus.get(stId);
        if (prev === 'confirmed' || prev === 'hidden') { kept++; continue; }

        const bySubject = new Map<string, Agg>();
        const get = (subject: string): Agg => {
          let a = bySubject.get(subject);
          if (!a) {
            a = { subject, lessons: 0, passed: 0, masterySum: 0, examSum: 0, exams: 0, questions: 0, sessions: 0, weaknesses: [], strengths: [] };
            bySubject.set(subject, a);
          }
          return a;
        };
        (mastery || []).filter((m: { student_id: string }) => m.student_id === stId).forEach((m: { subject: string; mastery: number | null; exam_score: number | null; exam_passed: boolean | null; unlocked: boolean | null }) => {
          const a = get(m.subject);
          a.lessons += 1;
          a.masterySum += Number(m.mastery) || 0;
          if (m.exam_passed) a.passed += 1;
          if (m.exam_score !== null && m.exam_score !== undefined) { a.examSum += Number(m.exam_score) || 0; a.exams += 1; }
        });
        (progress || []).filter((p: { student_id: string }) => p.student_id === stId).forEach((p: { subject: string; questions_answered: number | null; sessions_completed: number | null; strengths: string[] | null; weaknesses: string[] | null }) => {
          const a = get(p.subject);
          a.questions += Number(p.questions_answered) || 0;
          a.sessions += Number(p.sessions_completed) || 0;
          a.weaknesses = (p.weaknesses || []).slice(0, 3);
          a.strengths = (p.strengths || []).slice(0, 3);
        });

        const rows = [...bySubject.values()].filter((a) => a.lessons > 0 || a.questions > 0 || a.sessions > 0);
        if (rows.length === 0) { skipped++; continue; }

        const scored = rows.map((a) => {
          const avg = a.lessons > 0 ? Math.round(Math.min(100, Math.max(0, a.masterySum / a.lessons))) : 0;
          const exam = a.exams > 0 ? Math.round(a.examSum / a.exams) : null;
          return { a, avg, exam, level: exam !== null ? Math.round((avg + exam) / 2) : avg };
        }).sort((x, y) => x.level - y.level);

        const courses: Array<{ title: string; description: string; duration: string; reason: string; match_score: number }> = [];
        const evidence: Array<{ factor: string; detail: string }> = [];
        const weakest = scored[0];
        const strongest = scored[scored.length - 1];

        if (weakest.level < 70) {
          courses.push({
            title: `كورس تقوية ${label(weakest.a.subject)}`,
            description: 'مراجعة الدروس اللي محتاجة تثبيت مع تمارين مركزة.',
            duration: '4 أسابيع',
            reason: `متوسط الإتقان في ${label(weakest.a.subject)} ${weakest.level}% وده أقل من حد النجاح 70%.`,
            match_score: Math.min(99, 100 - weakest.level),
          });
          evidence.push({ factor: 'نقاط تحتاج تركيز', detail: `${label(weakest.a.subject)} — إتقان ${weakest.level}% في ${weakest.a.lessons} درس` });
        }
        if (strongest.level >= 80 && strongest !== weakest) {
          courses.push({
            title: `كورس تفوق ${label(strongest.a.subject)}`,
            description: 'موضوعات متقدمة وتحديات لتوسيع مستوى الطالب.',
            duration: '4 أسابيع',
            reason: `متوسط الإتقان في ${label(strongest.a.subject)} ${strongest.level}% — مستوى قوي يستحق التوسع.`,
            match_score: Math.min(99, strongest.level),
          });
          evidence.push({ factor: 'نقاط القوة', detail: `${label(strongest.a.subject)} — إتقان ${strongest.level}%` });
        }
        if (courses.length === 0) {
          courses.push({
            title: `كورس مراجعة شاملة ${label(weakest.a.subject)}`,
            description: 'مراجعة منتظمة لتثبيت المستوى الحالي خلال الصيف.',
            duration: '3 أسابيع',
            reason: `مستوى الطالب في ${label(weakest.a.subject)} ${weakest.level}% ومحتاج استمرارية للحفاظ عليه.`,
            match_score: Math.max(60, weakest.level),
          });
        }
        scored.forEach((x) => {
          evidence.push({
            factor: 'تعلم ' + label(x.a.subject),
            detail: `${x.a.lessons} درس، ${x.a.passed} نجح فيها${x.exam !== null ? `، متوسط الامتحانات ${x.exam}%` : ''}${x.a.questions ? `، ${x.a.questions} سؤال` : ''}`,
          });
          x.a.weaknesses.forEach((w) => evidence.push({ factor: 'نقاط تحتاج تركيز', detail: w }));
          x.a.strengths.forEach((w) => evidence.push({ factor: 'نقاط القوة', detail: w }));
        });

        const reasoning = `الاقتراحات مبنية على بيانات الطالب الفعلية في ${scored.length} مادة: ` +
          scored.map((x) => `${label(x.a.subject)} ${x.level}%`).join('، ') + '.';

        const now = new Date().toISOString();
        const { error: upErr } = await adminClient
          .from('summer_course_recommendations')
          .upsert({
            student_id: stId,
            student_name: stName,
            courses,
            ai_reasoning: reasoning,
            evidence,
            status: 'pending',
            confirmed_at: null,
            updated_at: now,
            source: 'generated',
          }, { onConflict: 'student_id' });
        if (upErr) return sendError(res, 400, upErr.message);
        generated++;
      }

      return res.status(200).json({ data: { generated, skipped, kept, total: ids.length } });
    }

    // ==========================================
    // SUBSCRIPTION REQUESTS (from the landing page)
    // ==========================================

    if (body.action === 'subscription_requests_list') {
      const { data, error } = await adminClient
        .from('subscription_requests')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) return sendError(res, 400, arabicServerError(error));
      return res.status(200).json({ data: data || [] });
    }

    if (body.action === 'subscription_request_decide') {
      if (typeof body.id !== 'string') return sendError(res, 400, 'A request id is required.');
      const decision = body.status;
      if (decision !== 'contacted' && decision !== 'activated' && decision !== 'cancelled') {
        return sendError(res, 400, 'Invalid status');
      }

      const found = await adminClient
        .from('subscription_requests')
        .select('*')
        .eq('id', body.id)
        .maybeSingle();
      if (found.error) return sendError(res, 400, arabicServerError(found.error));
      if (!found.data) return sendError(res, 404, 'Request not found');

      // Activating a request must change a real account, so an unlinked
      // request cannot be activated: the admin links the student first.
      if (decision === 'activated') {
        if (!found.data.student_id) {
          return sendError(res, 400, 'الطلب مش مربوط بحساب طالب. اربط الحساب الأول أو فعّله من قائمة الطلبة.');
        }
        const days = found.data.plan === 'summer' ? 56 : 30;
        const end = new Date();
        end.setDate(end.getDate() + days);
        const updated = await adminClient
          .from('students')
          .update({
            subscription_status: 'active',
            subscription_end_date: end.toISOString().slice(0, 10),
          })
          .eq('id', found.data.student_id);
        if (updated.error) return sendError(res, 400, arabicServerError(updated.error));
      }

      const decided = await adminClient
        .from('subscription_requests')
        .update({
          status: decision,
          decided_at: new Date().toISOString(),
          decided_by: userEmail,
        })
        .eq('id', body.id)
        .select('*')
        .single();
      if (decided.error) return sendError(res, 400, arabicServerError(decided.error));
      return res.status(200).json({ data: decided.data });
    }

    // Fetch real students from Supabase.
    // Who changed which lesson field. The admin screen reads this so the
    // promise "you will know who changed what" is visible in the product.
    if (body.action === 'audit_log') {
      const { data: edits, error: editsError } = await adminClient
        .from('lesson_detail_edits')
        .select('id,lesson_id,editor_name,editor_email,field,old_value,new_value,created_at')
        .order('created_at', { ascending: false })
        .limit(80);

      if (editsError) {
        return sendError(res, 400, arabicServerError(editsError));
      }

      const rows = (edits || []) as Array<Record<string, unknown>>;
      const lessonIds = Array.from(
        new Set(rows.map(row => String(row.lesson_id || '')).filter(Boolean))
      );

      const lessonsById: Record<string, Record<string, unknown>> = {};
      const unitsById: Record<string, Record<string, unknown>> = {};

      if (lessonIds.length > 0) {
        const { data: lessons } = await adminClient
          .from('curriculum_lessons')
          .select('id,name,name_ar,unit_id')
          .in('id', lessonIds);

        const unitIds = Array.from(
          new Set(
            ((lessons || []) as Array<Record<string, unknown>>)
              .map(lesson => String(lesson.unit_id || ''))
              .filter(Boolean)
          )
        );

        if (unitIds.length > 0) {
          const { data: units } = await adminClient
            .from('curriculum_units')
            .select('id,name,name_ar')
            .in('id', unitIds);

          ((units || []) as Array<Record<string, unknown>>).forEach(unit => {
            unitsById[String(unit.id)] = unit;
          });
        }

        ((lessons || []) as Array<Record<string, unknown>>).forEach(lesson => {
          lessonsById[String(lesson.id)] = {
            ...lesson,
            unit: unitsById[String(lesson.unit_id || '')] || null,
          };
        });
      }

      return res.status(200).json({
        data: rows.map(row => ({
          ...row,
          lesson: lessonsById[String(row.lesson_id || '')] || null,
        })),
      });
    }

    if (body.action === 'list_students') {

      const {
        data,
        error,
      } = await adminClient
        .from('students')
        .select(
          `
          id,
          name,
          grade,
          stage,
          grade_code,
          school_name,
          email,
          student_email,
          parent_name,
          subscription_status,
          content_access_enabled,
          created_at
          `
        )
        .order('created_at', {
          ascending: false,
        });

      if (error) {
        return sendError(res, 400, arabicServerError(error));
      }

      return res.status(200).json({
        data: data || [],
      });
    }

    // Enable or disable content access
    // for one specific student.
    if (
      body.action ===
      'update_student_content_access'
    ) {

      if (
        typeof body.student_id !== 'string' ||
        !body.student_id.trim()
      ) {
        return sendError(
          res,
          400,
          'A valid student_id is required.'
        );
      }

      if (
        typeof body.content_access_enabled !==
        'boolean'
      ) {
        return sendError(
          res,
          400,
          'content_access_enabled must be true or false.'
        );
      }

      const {
        data,
        error,
      } = await adminClient
        .from('students')
        .update({
          content_access_enabled:
            body.content_access_enabled,

          updated_at:
            new Date().toISOString(),
        })
        .eq('id', body.student_id)
        .select(
          `
          id,
          name,
          grade,
          stage,
          grade_code,
          school_name,
          email,
          student_email,
          parent_name,
          subscription_status,
          content_access_enabled,
          created_at
          `
        )
        .maybeSingle();

      if (error) {
        return sendError(res, 400, arabicServerError(error));
      }

      if (!data) {
        return sendError(
          res,
          404,
          'Student was not found.'
        );
      }

      return res.status(200).json({
        data,
      });
    }

    // ==========================================
    // DELETE A STUDENT AND THEIR LOGIN
    // ==========================================

    // A wrong signup, a duplicate, or a school asking for a family's data to
    // go: the account has to be removable. The student's own rows cascade with
    // the student; the auth user behind them does not, so it is removed here.
    if (body.action === 'delete_student') {

      if (
        typeof body.student_id !== 'string' ||
        !body.student_id.trim()
      ) {
        return sendError(
          res,
          400,
          'A valid student_id is required.'
        );
      }

      const studentId = body.student_id.trim();

      const {
        data: existing,
        error: fetchError,
      } = await adminClient
        .from('students')
        .select('id,name,auth_user_id')
        .eq('id', studentId)
        .maybeSingle();

      if (fetchError) {
        return sendError(res, 400, arabicServerError(fetchError));
      }

      if (!existing) {
        return sendError(
          res,
          404,
          'الطالب غير موجود أو تم حذفه بالفعل.'
        );
      }

      // Never let an admin delete the account they are signed in with.
      const targetAuthUser =
        (existing as { auth_user_id?: string | null })
          .auth_user_id || null;

      if (targetAuthUser && targetAuthUser === authData.user.id) {
        return sendError(
          res,
          400,
          'مش ممكن تحذف الحساب اللي إنت داخل بيه.'
        );
      }

      // Quota rows reference the student without a cascade, so they go first.
      const quota = await adminClient
        .from('stage0_ai_quota')
        .delete()
        .eq('student_id', studentId);

      if (quota.error) {
        return sendError(res, 400, arabicServerError(quota.error));
      }

      const {
        error: deleteError,
      } = await adminClient
        .from('students')
        .delete()
        .eq('id', studentId);

      if (deleteError) {
        return sendError(res, 400, arabicServerError(deleteError));
      }

      const authUserId =
        (existing as { auth_user_id?: string | null })
          .auth_user_id || null;

      let authUserDeleted = false;
      let authUserError: string | null = null;

      if (authUserId) {
        const removed =
          await adminClient.auth.admin.deleteUser(authUserId);

        if (removed.error) {
          authUserError = removed.error.message;
        } else {
          authUserDeleted = true;
        }
      }

      // Who deleted whom, and when. There is no audit table yet, so the entry
      // goes to the function log, which the deployment keeps.
      console.log(
        '[admin-audit]',
        JSON.stringify({
          actor_email: userEmail,
          actor_user_id: authData.user.id,
          action: 'delete_student',
          target_id: studentId,
          target_label: existing.name,
          auth_user_id: authUserId,
          auth_user_deleted: authUserDeleted,
          auth_user_error: authUserError,
        })
      );

      return res.status(200).json({
        data: {
          id: studentId,
          name: existing.name,
          auth_user_deleted: authUserDeleted,
          auth_user_error: authUserError,
        },
      });
    }

    // ==========================================
    // GLOBAL CURRICULUM PUBLICATION SETTINGS
    // ==========================================

    if (
      body.action ===
      'update_publication_settings'
    ) {

      if (
        !body.data ||
        typeof body.data !== 'object' ||
        Array.isArray(body.data)
      ) {
        return sendError(
          res,
          400,
          'Invalid publication settings data.'
        );
      }

      const settings =
        body.data as Record<string, unknown>;

      if (
        settings.current_term !== 'first' &&
        settings.current_term !== 'second'
      ) {
        return sendError(
          res,
          400,
          'current_term must be first or second.'
        );
      }

      const {
        data,
        error,
      } = await adminClient
        .from('curriculum_publication_settings')
        .upsert(
          {
            id: 'global',
            current_term: settings.current_term,
            updated_at: new Date().toISOString(),
          },
          {
            onConflict: 'id',
          }
        )
        .select('*')
        .single();

      if (error) {
        return sendError(res, 400, arabicServerError(error));
      }

      return res.status(200).json({
        data,
      });
    }

    // ==========================================
    // CURRICULUM MANAGEMENT
    // ==========================================

    const resources: Resource[] = [
      'curriculum_books',
      'curricula',
      'curriculum_grades',
      'curriculum_grade_subjects',
      'curriculum_units',
      'curriculum_lessons',
    ];

    if (
      !body.resource ||
      !resources.includes(body.resource)
    ) {
      return sendError(
        res,
        400,
        'Unsupported curriculum resource.'
      );
    }

    if (
      !['create', 'update', 'delete'].includes(
        body.action || ''
      )
    ) {
      return sendError(
        res,
        400,
        'Unsupported action.'
      );
    }

    if (
      (
        body.action === 'update' ||
        body.action === 'delete'
      ) &&
      !body.id
    ) {
      return sendError(
        res,
        400,
        'A record id is required.'
      );
    }

    const table = body.resource;

    // Create a curriculum record.
    if (body.action === 'create') {

      const payload = sanitizePayload(
        table,
        body.data
      );

      const {
        data,
        error,
      } = await adminClient
        .from(table)
        .insert(payload)
        .select('*')
        .single();

      if (error) {
        return sendError(res, 400, arabicServerError(error));
      }

      return res.status(201).json({
        data,
      });
    }

    // Update a curriculum record.
    if (body.action === 'update') {

      const payload = sanitizePayload(
        table,
        body.data
      );

      if (
        table === 'curriculum_units' ||
        table === 'curriculum_lessons'
      ) {
        payload.updated_at =
          new Date().toISOString();
      }

      // The details a lesson is taught from are the school's own words. Read
      // them before they change, so the edit can name the old and new value
      // instead of only the result.
      let beforeDetails: Record<string, unknown> | null = null;

      if (table === 'curriculum_lessons') {
        const current = await adminClient
          .from('curriculum_lessons')
          .select('summary,key_points,focus_note,source_text')
          .eq('id', body.id as string)
          .maybeSingle();

        if (!current.error) {
          beforeDetails =
            (current.data as Record<string, unknown> | null) || null;
        }
      }

      const {
        data,
        error,
      } = await adminClient
        .from(table)
        .update(payload)
        .eq('id', body.id as string)
        .select('*')
        .single();

      if (error) {
        return sendError(res, 400, arabicServerError(error));
      }

      // Who wrote a lesson's details, which field, and what it said before.
      // Best effort: a log that cannot be written never fails the save the
      // editor already made.
      if (table === 'curriculum_lessons' && beforeDetails) {
        const detailFields = [
          'summary',
          'key_points',
          'focus_note',
          'source_text',
        ];

        const changes = detailFields
          .filter(fieldName =>
            Object.prototype.hasOwnProperty.call(payload, fieldName)
          )
          .map(fieldName => ({
            lesson_id: body.id as string,
            editor_auth_user_id: authData.user.id,
            editor_name:
              String(
                (authData.user.user_metadata as { full_name?: string })
                  ?.full_name || ''
              ),
            editor_email: userEmail || '',
            field: fieldName,
            old_value:
              (beforeDetails?.[fieldName] as string | null) ?? null,
            new_value:
              (payload[fieldName] as string | null) ?? null,
          }))
          .filter(
            row => (row.old_value || '') !== (row.new_value || '')
          );

        if (changes.length > 0) {
          const logged = await adminClient
            .from('lesson_detail_edits')
            .insert(changes);

          if (logged.error) {
            console.log(
              '[lesson-detail-audit]',
              JSON.stringify({
                lesson_id: body.id,
                by: userEmail,
                fields: changes.map(row => row.field),
              })
            );
          }
        }
      }

      return res.status(200).json({
        data,
      });
    }

    // Delete a curriculum record.
    const {
      error,
    } = await adminClient
      .from(table)
      .delete()
      .eq('id', body.id as string);

    if (error) {
      return sendError(res, 400, arabicServerError(error));
    }

    return res.status(200).json({
      ok: true,
    });

  } catch (error) {

    return sendError(
      res,
      400,
      arabicServerError(error, 'طلب غير صالح.')
    );
  }
}
