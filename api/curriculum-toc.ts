import { createClient } from '@supabase/supabase-js';

import { arabicServerError } from './_arabic-error.js';

import type {
  VercelRequest,
  VercelResponse,
} from '@vercel/node';

// Reading a whole student book and asking the vision model for its table of
// contents takes longer than the default ceiling.
export const config = { maxDuration: 60 };

// The ministry books are scanned images with no text layer, so the model has to
// look at the pages. The ids are tried in order; a model the account cannot use
// answers 404 and the next one is tried.
const TOC_MODELS = [
  'gemini-3.8-flash',
  'gemini-3-flash',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
];

// Inline data stops at 20 MB, so the file goes through the File API. Books
// bigger than this are refused with a clear message instead of failing deep
// inside the upload.
const MAX_BOOK_BYTES = 45 * 1024 * 1024;

const PROMPT = `أنت تقرأ أول صفحات كتاب مدرسي مصري ممسوح ضوئيًا.
المطلوب: فهرس الكتاب (جدول المحتويات) فقط.

قواعد صارمة:
- انقل أسماء الوحدات والفصول والدروس كما هي مطبوعة حرفيًا، بدون تصحيح إملائي وبدون ترجمة وبدون إضافة.
- ممنوع تلخيص أو شرح أو نسخ أي نص من داخل الدروس. الأسماء فقط.
- لو الصفحة فيها عنوان قسم يجمع وحدات (مثل «أولاً: ...» أو «القراءة العربية»)، ضعه في group.
- لو الوحدة نفسها مش موجودة، سيب group فاضي ("").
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

function sendError(res: VercelResponse, status: number, message: string) {
  return res.status(status).json({ error: message });
}

function allowedAdmins(): string[] {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(Boolean);
}

function serviceDb() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) throw new Error('إعدادات الخادم ناقصة (SUPABASE_SERVICE_ROLE_KEY).');
  return createClient(url, key, { auth: { persistSession: false } });
}

function authDb() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
  if (!url || !anon) throw new Error('إعدادات الخادم ناقصة (SUPABASE_ANON_KEY).');
  return createClient(url, anon, { auth: { persistSession: false } });
}

async function requireAdmin(req: VercelRequest): Promise<string> {
  const authorization = req.headers.authorization;
  const token =
    typeof authorization === 'string' && authorization.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : '';
  if (!token) throw new Error('401');
  const { data, error } = await authDb().auth.getUser(token);
  if (error || !data.user) throw new Error('401');
  const email = (data.user.email || '').toLowerCase();
  if (!allowedAdmins().includes(email)) throw new Error('403');
  return email;
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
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
    // Uint8Array is a valid body at runtime; the Node type for BodyInit in this
    // project does not accept it, so it is cast rather than copied.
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
    const info = (await check.json().catch(() => null)) as {
      state?: string;
      uri?: string;
    } | null;
    state = info?.state;
    if (info?.uri) uri = info.uri;
  }

  if (state !== 'ACTIVE') throw new Error('الملف لسه بيتجهز في موديل القراءة — جرّب تاني.');
  return uri;
}

async function askModel(fileUri: string, apiKey: string): Promise<{ units: TocUnit[]; model: string }> {
  const body = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: PROMPT },
          { file_data: { mime_type: 'application/pdf', file_uri: fileUri } },
        ],
      },
    ],
    generationConfig: { temperature: 0, responseMimeType: 'application/json' },
  };

  let lastError = '';
  for (const model of TOC_MODELS) {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }
    );

    const json = (await response.json().catch(() => null)) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
      error?: { message?: string };
    } | null;

    if (!response.ok) {
      lastError = json?.error?.message || `HTTP ${response.status}`;
      continue;
    }

    const text = json?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    try {
      const parsed = JSON.parse(cleaned) as { units?: TocUnit[] };
      return { units: Array.isArray(parsed.units) ? parsed.units : [], model };
    } catch {
      lastError = 'رد الموديل مش JSON صالح.';
    }
  }

  throw new Error(`موديل القراءة مردّش فهرس (${lastError}).`);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return sendError(res, 405, 'Method not allowed.');

  try {
    await requireAdmin(req);
  } catch (error) {
    const message = String((error as Error)?.message || '');
    if (message === '401') return sendError(res, 401, 'جلسة الأدمن غير صالحة. سجّل الدخول تاني.');
    if (message === '403') return sendError(res, 403, 'الحساب ده مش أدمن.');
    return sendError(res, 500, arabicServerError(error));
  }

  const body = (req.body || {}) as {
    action?: string;
    bookId?: string;
    units?: TocUnit[];
  };

  try {
    const db = serviceDb();

    if (body.action === 'extract') {
      if (!body.bookId) return sendError(res, 400, 'الكتاب مش محدد.');

      const { data: book, error } = await db
        .from('curriculum_books')
        .select('id, title, source_url, language, subject_id')
        .eq('id', body.bookId)
        .maybeSingle();

      if (error) throw new Error(error.message);
      if (!book) return sendError(res, 404, 'الكتاب مش موجود.');
      if (!String(book.source_url || '').toLowerCase().endsWith('.pdf')) {
        return sendError(res, 400, 'الكتاب ده مش PDF (محتوى تفاعلي).');
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) return sendError(res, 500, 'مفتاح قراءة الصور مش مضبوط على الخادم.');

      const pdf = await fetch(book.source_url as string);
      if (!pdf.ok) return sendError(res, 502, `تنزيل الكتاب فشل (${pdf.status}).`);

      const buffer = new Uint8Array(await pdf.arrayBuffer());
      if (buffer.byteLength > MAX_BOOK_BYTES) {
        return sendError(
          res,
          413,
          'الكتاب أكبر من الحد اللي نقدر نبعته للموديل في طلب واحد. محتاج نسخة أصغر.'
        );
      }

      const fileUri = await uploadToGemini(buffer, apiKey);
      const { units, model } = await askModel(fileUri, apiKey);

      return res.status(200).json({
        book: { id: book.id, title: book.title, language: book.language },
        model,
        units: units.filter(unit => (unit.name || '').trim()),
      });
    }

    if (body.action === 'save') {
      if (!body.bookId) return sendError(res, 400, 'الكتاب مش محدد.');
      const units = Array.isArray(body.units) ? body.units : [];
      if (!units.length) return sendError(res, 400, 'مفيش وحدات للحفظ.');

      const { data: book, error: bookError } = await db
        .from('curriculum_books')
        .select('id, subject_id, term')
        .eq('id', body.bookId)
        .maybeSingle();
      if (bookError) throw new Error(bookError.message);
      if (!book) return sendError(res, 404, 'الكتاب مش موجود.');

      let savedUnits = 0;
      let savedLessons = 0;
      let order = 0;

      for (const unit of units) {
        const name = (unit.name || '').trim();
        if (!name) continue;
        order += 1;

        const { data: existing } = await db
          .from('curriculum_units')
          .select('id')
          .eq('subject_id', book.subject_id)
          .eq('name', name)
          .eq('term', book.term || 'first')
          .maybeSingle();

        let unitId = existing?.id as string | undefined;

        if (!unitId) {
          const { data: created, error: unitError } = await db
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

          const { data: lessonExists } = await db
            .from('curriculum_lessons')
            .select('id')
            .eq('unit_id', unitId)
            .eq('name', lessonName)
            .maybeSingle();
          if (lessonExists) continue;

          const { error: lessonError } = await db.from('curriculum_lessons').insert({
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

      return res.status(200).json({ savedUnits, savedLessons });
    }

    return sendError(res, 400, 'إجراء غير معروف.');
  } catch (error) {
    return sendError(res, 500, arabicServerError(error));
  }
}
