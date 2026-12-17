import type {
  VercelRequest,
  VercelResponse,
} from '@vercel/node';

import {
  createClient,
  type SupabaseClient,
} from '@supabase/supabase-js';

import { arabicServerError } from './_arabic-error.js';

const BUCKET = 'exam-papers';
const MAX_PAGES = 6;
const MAX_IMAGE_BYTES = 3_500_000;
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'];

// The vision model is read from the environment because model ids move; the
// fallbacks are tried in order and the model that answered is stored on the
// submission so a mark can always be traced back to what read the paper.
// Ordered so the newest ids this project is most likely to have are tried
// first. A 404 moves to the next id; the ids that were tried are kept in the
// error so a first failed run says exactly what to set GEMINI_VISION_MODEL to.
const VISION_MODEL_FALLBACKS = [
  'gemini-3.8-flash',
  'gemini-3-flash',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-flash-latest',
];

type AnswerKeyItem = {
  no: number;
  question?: string;
  answer: string;
  max: number;
};

type ProposedAnswer = {
  no: number;
  student_answer: string | null;
  awarded: number | null;
  max: number;
  confidence: number;
  note?: string;
};

type Action =
  | 'list_exams'
  | 'create_exam'
  | 'get_exam'
  | 'add_submission'
  | 'grade_submission'
  | 'confirm_submission'
  | 'delete_submission'
  | 'delete_exam';

function sendError(
  res: VercelResponse,
  status: number,
  message: string
) {
  return res.status(status).json({ error: message });
}

function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(Boolean);
}

function serviceDb(): SupabaseClient {
  const url =
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error('Server database configuration is missing.');
  }

  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

async function requireAdmin(
  req: VercelRequest,
  res: VercelResponse
): Promise<{ userId: string; email: string } | null> {
  const url =
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL;
  const anonKey =
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    sendError(res, 500, 'إعدادات الخادم ناقصة.');
    return null;
  }

  const header = req.headers.authorization;
  const token =
    typeof header === 'string' &&
    header.startsWith('Bearer ')
      ? header.slice(7).trim()
      : '';

  if (!token) {
    sendError(res, 401, 'سجّل دخول الإدارة الأول.');
    return null;
  }

  const authClient = createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const { data, error } = await authClient.auth.getUser(token);

  if (error || !data.user) {
    sendError(res, 401, 'الجلسة انتهت. سجّل الدخول تاني.');
    return null;
  }

  const email = (data.user.email || '').toLowerCase();
  const allowed = adminEmails();

  if (
    !email ||
    !data.user.email_confirmed_at ||
    allowed.length === 0 ||
    !allowed.includes(email)
  ) {
    sendError(res, 403, 'الحساب ده مش مسموح له بأدوات الإدارة.');
    return null;
  }

  return { userId: data.user.id, email };
}

function normaliseKey(value: unknown): AnswerKeyItem[] {
  if (!Array.isArray(value)) {
    throw new Error('مفتاح الإجابة مطلوب.');
  }

  const items = value
    .map((raw, index) => {
      const item = (raw || {}) as Record<string, unknown>;
      const max = Number(item.max);
      const answer = String(item.answer ?? '').trim();

      if (!Number.isFinite(max) || max <= 0) {
        throw new Error(
          `درجة السؤال ${index + 1} لازم تكون أكبر من صفر.`
        );
      }

      return {
        no: Number.isFinite(Number(item.no))
          ? Number(item.no)
          : index + 1,
        question: String(item.question ?? '').trim(),
        answer,
        max,
      };
    })
    .sort((a, b) => a.no - b.no);

  if (items.length === 0) {
    throw new Error('ضيف سؤال واحد على الأقل في مفتاح الإجابة.');
  }

  return items;
}

function buildPrompt(
  title: string,
  key: AnswerKeyItem[],
  pageNo: number,
  pageCount: number
) {
  const keyJson = key.map(item => ({
    no: item.no,
    question: item.question || '',
    expected: item.answer,
    max: item.max,
  }));

  return [
    'أنت مصحح امتحانات في مدرسة. أمامك صورة ورقة إجابة مكتوبة بخط يد طالب.',
    `الامتحان: ${title}. الصورة دي صفحة ${pageNo} من ${pageCount}.`,
    'مفتاح الإجابة:',
    JSON.stringify(keyJson),
    'اقرأ إجابة الطالب لكل سؤال ظاهر في الصورة كما هي مكتوبة، وبعدين اقترح درجة.',
    'قواعد لازم تلتزم بيها:',
    '- الإجابة الفارغة: awarded = 0، confidence = 0.9، note = "لم يجب".',
    '- لو الخط مش مقروء أو الصورة مش واضحة: awarded = null، confidence = 0، note = "غير مقروء". ممنوع تخمّن.',
    '- لو قرأت الإجابة بس الحكم على صحتها فيه شك: confidence أقل من 0.6 واكتب سبب الشك في note.',
    '- awarded لا يزيد عن max السؤال ومينفعش يكون بالسالب.',
    '- لو الإجابة مطابقة للمطلوب: awarded = max و confidence 0.9 أو أعلى.',
    '- الأسئلة اللي مش ظاهرة في الصورة دي مترجعهاش خالص.',
    '- student_name زي ما هو مكتوب في الورقة، ولو مش موجود خليه null.',
    'أخرج JSON فقط بدون أي كلام تاني بالشكل ده:',
    '{"student_name": null, "answers": [{"no": 1, "student_answer": "نص إجابة الطالب", "awarded": 1.5, "max": 2, "confidence": 0.8, "note": ""}]}',
  ].join('\n');
}

function parseModelJson(text: string): {
  student_name: string | null;
  answers: ProposedAnswer[];
} {
  const cleaned = text
    .replace(/^\s*```(?:json)?/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');

  if (start === -1 || end === -1 || end <= start) {
    throw new Error('الموديل رجّع رد مش JSON.');
  }

  const parsed = JSON.parse(cleaned.slice(start, end + 1)) as {
    student_name?: unknown;
    answers?: unknown;
  };

  const answers = Array.isArray(parsed.answers)
    ? parsed.answers.map((raw, index) => {
        const item = (raw || {}) as Record<string, unknown>;
        const awardedRaw = item.awarded;
        const confidence = Number(item.confidence);

        return {
          no: Number.isFinite(Number(item.no))
            ? Number(item.no)
            : index + 1,
          student_answer:
            typeof item.student_answer === 'string' &&
            item.student_answer.trim()
              ? item.student_answer.trim()
              : null,
          awarded:
            awardedRaw === null || awardedRaw === undefined
              ? null
              : Number.isFinite(Number(awardedRaw))
                ? Number(awardedRaw)
                : null,
          max: Number.isFinite(Number(item.max))
            ? Number(item.max)
            : 0,
          confidence: Number.isFinite(confidence)
            ? Math.min(1, Math.max(0, confidence))
            : 0,
          note:
            typeof item.note === 'string'
              ? item.note.trim()
              : '',
        } satisfies ProposedAnswer;
      })
    : [];

  return {
    student_name:
      typeof parsed.student_name === 'string' &&
      parsed.student_name.trim()
        ? parsed.student_name.trim()
        : null,
    answers,
  };
}

// A busy or rate-limited model answers 429/5xx: that is the provider asking us
// to slow down, not a reason to fail the whole paper. Retry the same model
// once after a short pause, then move on to the next id in the list. Only a
// 400/401/403 (bad image or bad key) stops the whole call, because another
// model id cannot fix those.
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS_PER_MODEL = 2;
const RETRY_BACKOFF_MS = 700;

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function callVision(
  prompt: string,
  images: { mime: string; data: string }[]
): Promise<{ text: string; model: string }> {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new Error(
      'مفتاح قراءة الصور مش مضبوط على الخادم (GEMINI_API_KEY).'
    );
  }

  const preferred = (process.env.GEMINI_VISION_MODEL || '').trim();
  const models = [preferred, ...VISION_MODEL_FALLBACKS].filter(Boolean);

  let lastError = '';
  const tried: string[] = [];

  for (const model of models) {
    tried.push(model);

    for (
      let attempt = 1;
      attempt <= MAX_ATTEMPTS_PER_MODEL;
      attempt += 1
    ) {
      const body = {
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              ...images.map(image => ({
                inline_data: {
                  mime_type: image.mime,
                  data: image.data,
                },
              })),
            ],
          },
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
        },
      };

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      );

      const json = (await response
        .json()
        .catch(() => null)) as {
        candidates?: {
          content?: { parts?: { text?: string }[] };
        }[];
        error?: { message?: string };
      } | null;

      if (response.ok) {
        const text =
          json?.candidates?.[0]?.content?.parts
            ?.map(part => part?.text)
            .filter((value): value is string => Boolean(value))
            .join('\n') || '';

        if (text.trim()) {
          return { text, model };
        }

        lastError = `رد فاضي من ${model}.`;
        break;
      }

      lastError = `(${response.status}) ${
        json?.error?.message || 'خطأ من مزوّد قراءة الصور'
      }`;

      if (RETRYABLE_STATUSES.has(response.status)) {
        if (attempt < MAX_ATTEMPTS_PER_MODEL) {
          await sleep(RETRY_BACKOFF_MS * attempt);
          continue;
        }

        // Out of attempts on this model: let the next id in the list try.
        break;
      }

      // A 400 is usually the image or the key, not the model id, and 401/403
      // mean the key itself was refused: another model id cannot fix either.
      if (response.status !== 404) {
        throw new Error(
          `${lastError} (جرّبت: ${tried.join('، ')})`
        );
      }

      // 404: this deployment does not have that model id. Try the next one.
      break;
    }
  }

  throw new Error(
    `${lastError || 'فشل قراءة الورقة.'} (جرّبت: ${tried.join('، ')})`
  );
}

async function signedPages(
  db: SupabaseClient,
  submissionIds: string[]
) {
  if (submissionIds.length === 0) {
    return new Map<string, { page_no: number; url: string | null }[]>();
  }

  const { data, error } = await db
    .from('paper_exam_pages')
    .select('submission_id,page_no,storage_path')
    .in('submission_id', submissionIds)
    .order('page_no', { ascending: true });

  if (error) throw new Error('مش قادر أقرأ صفحات الأوراق.');

  const grouped = new Map<
    string,
    { page_no: number; url: string | null }[]
  >();

  for (const row of data || []) {
    const path = String(row.storage_path);
    const { data: signed } = await db.storage
      .from(BUCKET)
      .createSignedUrl(path, 3600);

    const list = grouped.get(String(row.submission_id)) || [];
    list.push({
      page_no: Number(row.page_no) || 1,
      url: signed?.signedUrl || null,
    });
    grouped.set(String(row.submission_id), list);
  }

  return grouped;
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  if (req.method !== 'POST') {
    return sendError(res, 405, 'Method not allowed.');
  }

  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const body = (req.body || {}) as {
    action?: Action;
    exam_id?: string;
    submission_id?: string;
    title?: string;
    subject?: string;
    grade?: string;
    lesson?: string;
    input_mode?: string;
    answer_key?: unknown;
    student_name?: string;
    student_id?: string;
    pages?: { mime?: string; data?: string }[];
    final?: { answers?: ProposedAnswer[] };
  };

  const action = body.action;
  if (!action) return sendError(res, 400, 'حدد العملية المطلوبة.');

  let db: SupabaseClient;
  try {
    db = serviceDb();
  } catch {
    return sendError(res, 500, 'إعدادات قاعدة البيانات ناقصة.');
  }

  try {
    if (action === 'list_exams') {
      const { data: exams, error } = await db
        .from('paper_exams')
        .select(
          'id,title,subject,grade,lesson,total_marks,input_mode,answer_key,created_at'
        )
        .is('archived_at', null)
        .order('created_at', { ascending: false });

      if (error) throw new Error('مش قادر أقرأ الامتحانات.');

      const ids = (exams || []).map(exam => exam.id);
      let submissions: {
        exam_id: string;
        status: string;
        score: number | null;
        total_marks: number | null;
      }[] = [];

      if (ids.length > 0) {
        const { data, error: submissionsError } = await db
          .from('paper_exam_submissions')
          .select('exam_id,status,score,total_marks')
          .in('exam_id', ids);

        if (submissionsError) {
          throw new Error('مش قادر أقرأ الأوراق المرفوعة.');
        }

        submissions = data || [];
      }

      return res.status(200).json({
        exams: (exams || []).map(exam => {
          const own = submissions.filter(
            row => row.exam_id === exam.id
          );

          return {
            ...exam,
            submissions_count: own.length,
            confirmed_count: own.filter(row => row.status === 'confirmed')
              .length,
            pending_count: own.filter(
              row => row.status === 'graded' || row.status === 'uploaded'
            ).length,
          };
        }),
      });
    }

    if (action === 'create_exam') {
      const title = String(body.title || '').trim();
      if (!title) return sendError(res, 400, 'اسم الامتحان مطلوب.');

      const inputMode = ['scan', 'photo', 'both'].includes(
        String(body.input_mode)
      )
        ? String(body.input_mode)
        : 'both';

      const answerKey = normaliseKey(body.answer_key);
      const totalMarks = answerKey.reduce(
        (sum, item) => sum + item.max,
        0
      );

      const { data, error } = await db
        .from('paper_exams')
        .insert({
          title,
          subject: String(body.subject || '').trim() || null,
          grade: String(body.grade || '').trim() || null,
          lesson: String(body.lesson || '').trim() || null,
          input_mode: inputMode,
          answer_key: answerKey,
          total_marks: totalMarks,
          created_by: admin.email,
        })
        .select('id')
        .single();

      if (error || !data) {
        throw new Error('مش قادر أحفظ الامتحان.');
      }

      return res.status(200).json({ exam_id: data.id });
    }

    if (action === 'get_exam') {
      if (!body.exam_id) {
        return sendError(res, 400, 'الامتحان غير محدد.');
      }

      const { data: exam, error } = await db
        .from('paper_exams')
        .select('*')
        .eq('id', body.exam_id)
        .maybeSingle();

      if (error) throw new Error('مش قادر أقرأ الامتحان.');
      if (!exam) return sendError(res, 404, 'الامتحان مش موجود.');

      const { data: submissions, error: submissionsError } = await db
        .from('paper_exam_submissions')
        .select(
          'id,exam_id,student_name,status,proposed,final,score,total_marks,model,error,graded_at,confirmed_at,created_at'
        )
        .eq('exam_id', body.exam_id)
        .order('created_at', { ascending: false });

      if (submissionsError) {
        throw new Error('مش قادر أقرأ أوراق الطلاب.');
      }

      const pages = await signedPages(
        db,
        (submissions || []).map(row => String(row.id))
      );

      return res.status(200).json({
        exam,
        submissions: (submissions || []).map(row => ({
          ...row,
          pages: pages.get(String(row.id)) || [],
        })),
      });
    }

    if (action === 'add_submission') {
      if (!body.exam_id) {
        return sendError(res, 400, 'الامتحان غير محدد.');
      }

      const pages = Array.isArray(body.pages) ? body.pages : [];
      if (pages.length === 0) {
        return sendError(res, 400, 'ارفع صورة واحدة على الأقل.');
      }
      if (pages.length > MAX_PAGES) {
        return sendError(
          res,
          400,
          `الحد الأقصى ${MAX_PAGES} صور للورقة الواحدة.`
        );
      }

      const prepared = pages.map((page, index) => {
        const mime = String(page.mime || '').toLowerCase();
        const raw = String(page.data || '').replace(
          /^data:[^;]+;base64,/,
          ''
        );

        if (!ALLOWED_MIME.includes(mime)) {
          throw new Error('الصور لازم تكون JPG أو PNG.');
        }

        const bytes = Buffer.byteLength(raw, 'base64');
        if (bytes === 0) {
          throw new Error(`الصورة ${index + 1} فاضية.`);
        }
        if (bytes > MAX_IMAGE_BYTES) {
          throw new Error(
            `الصورة ${index + 1} كبيرة أوي (${Math.round(bytes / 1024)}KB). صوّرها بجودة أقل.`
          );
        }

        return { mime, raw, bytes, pageNo: index + 1 };
      });

      const { data: submission, error: insertError } = await db
        .from('paper_exam_submissions')
        .insert({
          exam_id: body.exam_id,
          student_name: String(body.student_name || '').trim() || null,
          student_id:
            typeof body.student_id === 'string' &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
              body.student_id
            )
              ? body.student_id
              : null,
          status: 'uploaded',
        })
        .select('id')
        .single();

      if (insertError || !submission) {
        throw new Error('مش قادر أسجّل الورقة.');
      }

      const extension = (mime: string) =>
        mime === 'image/png'
          ? 'png'
          : mime === 'image/webp'
            ? 'webp'
            : 'jpg';

      for (const page of prepared) {
        const path = `${body.exam_id}/${submission.id}/${page.pageNo}.${extension(page.mime)}`;
        const { error: uploadError } = await db.storage
          .from(BUCKET)
          .upload(path, Buffer.from(page.raw, 'base64'), {
            contentType: page.mime,
            upsert: true,
          });

        if (uploadError) {
          throw new Error('مش قادر أرفع الصورة للتخزين.');
        }

        const { error: pageError } = await db
          .from('paper_exam_pages')
          .insert({
            submission_id: submission.id,
            page_no: page.pageNo,
            storage_path: path,
            mime: page.mime,
            bytes: page.bytes,
          });

        if (pageError) {
          throw new Error('مش قادر أسجّل صفحة الورقة.');
        }
      }

      return res.status(200).json({ submission_id: submission.id });
    }

    if (action === 'grade_submission') {
      if (!body.submission_id) {
        return sendError(res, 400, 'الورقة غير محددة.');
      }

      const { data: submission, error: submissionError } = await db
        .from('paper_exam_submissions')
        .select('id,exam_id,student_name,status')
        .eq('id', body.submission_id)
        .maybeSingle();

      if (submissionError) throw new Error('مش قادر أقرأ الورقة.');
      if (!submission) return sendError(res, 404, 'الورقة مش موجودة.');
      if (submission.status === 'confirmed') {
        return sendError(
          res,
          409,
          'الورقة دي معتمدة خلاص. الغي الاعتماد الأول لو عايز تصحح تاني.'
        );
      }

      const { data: exam, error: examError } = await db
        .from('paper_exams')
        .select('title,answer_key,total_marks')
        .eq('id', submission.exam_id)
        .maybeSingle();

      if (examError || !exam) {
        throw new Error('مش قادر أقرأ مفتاح الإجابة.');
      }

      const { data: pages, error: pagesError } = await db
        .from('paper_exam_pages')
        .select('page_no,storage_path,mime')
        .eq('submission_id', submission.id)
        .order('page_no', { ascending: true });

      if (pagesError || !pages || pages.length === 0) {
        throw new Error('مفيش صور مرفوعة للورقة دي.');
      }

      await db
        .from('paper_exam_submissions')
        .update({ status: 'grading', error: null })
        .eq('id', submission.id);

      const answerKey = normaliseKey(exam.answer_key);
      const collected: ProposedAnswer[] = [];
      let studentName: string | null = null;
      let usedModel = '';

      for (const page of pages) {
        const { data: file, error: downloadError } = await db.storage
          .from(BUCKET)
          .download(String(page.storage_path));

        if (downloadError || !file) {
          throw new Error('مش قادر أقرأ صورة الورقة من التخزين.');
        }

        const buffer = Buffer.from(await file.arrayBuffer());
        const prompt = buildPrompt(
          String(exam.title),
          answerKey,
          Number(page.page_no) || 1,
          pages.length
        );

        const result = await callVision(prompt, [
          {
            mime: String(page.mime || 'image/jpeg'),
            data: buffer.toString('base64'),
          },
        ]);

        usedModel = result.model;
        const parsed = parseModelJson(result.text);

        if (!studentName && parsed.student_name) {
          studentName = parsed.student_name;
        }

        for (const answer of parsed.answers) {
          const existing = collected.find(
            item => item.no === answer.no
          );

          if (!existing || answer.confidence > existing.confidence) {
            if (existing) {
              collected.splice(collected.indexOf(existing), 1);
            }
            collected.push(answer);
          }
        }
      }

      collected.sort((a, b) => a.no - b.no);

      // Every question in the key gets a row, even if the model never saw it:
      // a missing answer must be visible to the teacher, not silently absent.
      const answers = answerKey.map(item => {
        const found = collected.find(row => row.no === item.no);

        return (
          found || {
            no: item.no,
            student_answer: null,
            awarded: null,
            max: item.max,
            confidence: 0,
            note: 'مش ظاهر في الصور',
          }
        );
      });

      const proposed = {
        answers,
        total: answers.reduce(
          (sum, item) => sum + (item.awarded ?? 0),
          0
        ),
        max: answers.reduce((sum, item) => sum + item.max, 0),
        needs_review: answers.filter(
          item => item.awarded === null || item.confidence < 0.6
        ).length,
      };

      const { error: saveError } = await db
        .from('paper_exam_submissions')
        .update({
          status: 'graded',
          proposed,
          student_name: submission.student_name || studentName,
          total_marks: proposed.max,
          model: usedModel,
          graded_at: new Date().toISOString(),
          error: null,
        })
        .eq('id', submission.id);

      if (saveError) throw new Error('مش قادر أحفظ التصحيح المقترح.');

      // One line per graded paper, so the runtime log names the model that
      // actually answered instead of leaving us to guess the id.
      console.log(
        `[paper-exams] graded ${submission.id} with model ${usedModel}`
      );

      return res.status(200).json({
        submission_id: submission.id,
        proposed,
        model: usedModel,
      });
    }

    if (action === 'confirm_submission') {
      if (!body.submission_id) {
        return sendError(res, 400, 'الورقة غير محددة.');
      }

      const answers = Array.isArray(body.final?.answers)
        ? body.final.answers
        : [];

      if (answers.length === 0) {
        return sendError(res, 400, 'مفيش درجات معتمدة.');
      }

      const cleaned = answers.map(item => ({
        no: Number(item.no),
        awarded: Math.max(0, Number(item.awarded) || 0),
        max: Math.max(0, Number(item.max) || 0),
        note: String(item.note || ''),
      }));

      const score = cleaned.reduce(
        (sum, item) => sum + Math.min(item.awarded, item.max),
        0
      );
      const max = cleaned.reduce((sum, item) => sum + item.max, 0);

      const { error } = await db
        .from('paper_exam_submissions')
        .update({
          status: 'confirmed',
          final: { answers: cleaned, total: score, max },
          score,
          total_marks: max,
          confirmed_at: new Date().toISOString(),
          confirmed_by: admin.email,
        })
        .eq('id', body.submission_id);

      if (error) throw new Error('مش قادر أعتمد الدرجة.');

      return res.status(200).json({ score, max });
    }

    if (action === 'delete_submission') {
      if (!body.submission_id) {
        return sendError(res, 400, 'الورقة غير محددة.');
      }

      const { data: pages } = await db
        .from('paper_exam_pages')
        .select('storage_path')
        .eq('submission_id', body.submission_id);

      if (pages && pages.length > 0) {
        await db.storage
          .from(BUCKET)
          .remove(pages.map(page => String(page.storage_path)));
      }

      const { error } = await db
        .from('paper_exam_submissions')
        .delete()
        .eq('id', body.submission_id);

      if (error) throw new Error('مش قادر أحذف الورقة.');

      return res.status(200).json({ deleted: true });
    }

    if (action === 'delete_exam') {
      if (!body.exam_id) {
        return sendError(res, 400, 'الامتحان غير محدد.');
      }

      const { data: submissions } = await db
        .from('paper_exam_submissions')
        .select('id')
        .eq('exam_id', body.exam_id);

      const ids = (submissions || []).map(row => String(row.id));

      if (ids.length > 0) {
        const { data: pages } = await db
          .from('paper_exam_pages')
          .select('storage_path')
          .in('submission_id', ids);

        if (pages && pages.length > 0) {
          await db.storage
            .from(BUCKET)
            .remove(pages.map(page => String(page.storage_path)));
        }
      }

      const { error } = await db
        .from('paper_exams')
        .delete()
        .eq('id', body.exam_id);

      if (error) throw new Error('مش قادر أحذف الامتحان.');

      return res.status(200).json({ deleted: true });
    }

    return sendError(res, 400, 'عملية غير معروفة.');
  } catch (error) {
    const message = arabicServerError(error);

    if (body.submission_id && action === 'grade_submission') {
      await db
        .from('paper_exam_submissions')
        .update({ status: 'failed', error: message })
        .eq('id', body.submission_id);
    }

    return sendError(res, 400, message);
  }
}
