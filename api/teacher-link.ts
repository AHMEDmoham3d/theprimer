import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

// A teacher's first sign-in links their login to the teacher row the admin
// created for them.
//
// The rule, decided by Ahmed: the admin creates the teacher row with the school
// email, and the first sign-in with that email claims it. A login can never
// create a teacher row for itself, and a row already claimed by someone else
// cannot be taken.

type LessonBody = {
  action?: string;
  lessonId?: string;
  summary?: string;
  keyPoints?: string;
  focusNote?: string;
  sourceText?: string;
  limit?: number;
  offset?: number;
};

type TeacherRow = {
  id: string;
  name: string;
  email?: string | null;
  subject: string;
  can_edit_lessons?: boolean | null;
};

const DETAIL_FIELDS = ['summary', 'key_points', 'focus_note', 'source_text'] as const;

// A teacher writes the details of their own subject's lessons, and nothing
// else: no students, no subscriptions, no money, no settings. Every changed
// field is recorded with who wrote it and what it said before.
async function lessonAction(
  res: VercelResponse,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any,
  teacher: TeacherRow,
  email: string,
  editorUserId: string,
  body: LessonBody
) {
  if (body.action === 'lessons_me') {
    return res.status(200).json({
      data: {
        name: teacher.name,
        subject: teacher.subject,
        can_edit_lessons: teacher.can_edit_lessons !== false,
      },
    });
  }

  if (teacher.can_edit_lessons === false) {
    return res.status(403).json({ error: 'التعديل موقوف على حسابك. كلّم الإدارة.' });
  }

  // The teacher row carries a short key ('math', 'english'), while a curriculum
  // subject carries a fuller one ('math_ar', 'english_fl1'). Matching the key
  // exactly would hand every teacher an empty page, so a subject belongs to the
  // teacher when its key is the same key or starts with it.
  const teacherKey = String(teacher.subject || '').trim().toLowerCase();

  const { data: allSubjects, error: subjectsError } = await db
    .from('curriculum_grade_subjects')
    .select('id,subject_name_ar,subject_name,grade,subject_key,curriculum_id');

  if (subjectsError) {
    return res.status(400).json({ error: 'مش قادر أقرأ موادك.' });
  }

  const subjects = (allSubjects || []).filter((row: { subject_key?: string }) => {
    const key = String(row.subject_key || '').toLowerCase();
    if (!teacherKey) return false;
    return key === teacherKey || key.indexOf(teacherKey + '_') === 0;
  });

  const subjectIds = subjects.map((row: { id: string }) => row.id);

  if (body.action === 'lessons_list') {
    const pageSize = Math.min(Math.max(Number(body.limit) || 200, 1), 500);
    const pageOffset = Math.max(Number(body.offset) || 0, 0);

    if (subjectIds.length === 0) {
      return res.status(200).json({
        data: {
          subjects: [],
          units: [],
          lessons: [],
          total: 0,
          done: 0,
          offset: 0,
          limit: pageSize,
          subject_key: teacher.subject,
        },
      });
    }

    // الصفحات: PostgREST بيرجّع 1000 صف كحد أقصى، فبنجيب الوحدات على دفعات
    const units: Array<{
      id: string;
      subject_id: string;
      name: string | null;
      name_ar: string | null;
      sort_order: number | null;
      term: string | null;
    }> = [];

    for (let from = 0; ; from += 1000) {
      const { data: unitPage, error: unitsError } = await db
        .from('curriculum_units')
        .select('id,subject_id,name,name_ar,sort_order,term')
        .in('subject_id', subjectIds)
        .order('sort_order')
        .order('id')
        .range(from, from + 999);

      if (unitsError) {
        return res.status(400).json({ error: 'مش قادر أقرأ وحداتك.' });
      }

      units.push(...((unitPage || []) as typeof units));

      if (!unitPage || unitPage.length < 1000) break;
    }

    const unitIds = units.map(row => row.id);

    let lessons: unknown[] = [];
    let total = 0;
    let done = 0;

    if (unitIds.length) {
      const { data: lessonPage, error: lessonsError, count } = await db
        .from('curriculum_lessons')
        .select(
          'id,unit_id,name,name_ar,summary,key_points,focus_note,source_text,details_updated_at,sort_order',
          { count: 'exact' }
        )
        .in('unit_id', unitIds)
        .order('sort_order')
        .order('id')
        .range(pageOffset, pageOffset + pageSize - 1);

      if (lessonsError) {
        return res.status(400).json({ error: 'مش قادر أقرأ الدروس.' });
      }

      lessons = lessonPage || [];
      total = typeof count === 'number' ? count : lessons.length;

      const { count: doneCount, error: doneError } = await db
        .from('curriculum_lessons')
        .select('id', { count: 'exact', head: true })
        .in('unit_id', unitIds)
        .not('details_updated_at', 'is', null)
        .neq('summary', '');

      if (!doneError && typeof doneCount === 'number') {
        done = doneCount;
      }
    }

    return res.status(200).json({
      data: {
        subjects,
        units,
        lessons,
        total,
        done,
        offset: pageOffset,
        limit: pageSize,
        subject_key: teacher.subject,
      },
    });
  }

  if (body.action !== 'lessons_save') {
    return res.status(400).json({ error: 'طلب غير معروف.' });
  }

  if (typeof body.lessonId !== 'string' || !body.lessonId) {
    return res.status(400).json({ error: 'الدرس مطلوب.' });
  }

  const { data: lesson, error: lessonError } = await db
    .from('curriculum_lessons')
    .select('id,unit_id,summary,key_points,focus_note,source_text')
    .eq('id', body.lessonId)
    .maybeSingle();

  if (lessonError) {
    return res.status(400).json({ error: 'مش قادر أقرأ الدرس.' });
  }
  if (!lesson) {
    return res.status(404).json({ error: 'الدرس مش موجود.' });
  }

  const current = lesson as Record<string, unknown>;

  const { data: unit } = await db
    .from('curriculum_units')
    .select('id,subject_id')
    .eq('id', current.unit_id as string)
    .maybeSingle();

  if (!unit || !subjectIds.includes((unit as { subject_id: string }).subject_id)) {
    return res.status(403).json({ error: 'الدرس ده مش في مادتك، فمش من حقك تعدّله.' });
  }

  const text = (value: unknown, max: number) =>
    typeof value === 'string' ? value.trim().slice(0, max) : '';

  const next = {
    summary: text(body.summary, 2000),
    key_points: text(body.keyPoints, 4000),
    focus_note: text(body.focusNote, 2000),
    source_text: text(body.sourceText, 40000),
  };

  const stamp = new Date().toISOString();

  const { error: saveError } = await db
    .from('curriculum_lessons')
    .update({
      ...next,
      // A lesson without what it talks about is still only a title, and the
      // student must see that instead of a half-written lesson.
      details_updated_at: next.summary ? stamp : null,
      updated_at: stamp,
    })
    .eq('id', body.lessonId);

  if (saveError) {
    return res.status(400).json({ error: 'مش قادر أحفظ الدرس.' });
  }

  const changes = DETAIL_FIELDS.map(fieldName => ({
    lesson_id: body.lessonId as string,
    editor_auth_user_id: editorUserId,
    editor_name: String(teacher.name || ''),
    editor_email: email,
    field: fieldName,
    old_value: (current[fieldName] as string | null) ?? null,
    new_value: (next[fieldName as keyof typeof next] as string | null) ?? null,
  })).filter(row => (row.old_value || '') !== (row.new_value || ''));

  if (changes.length > 0) {
    const logged = await db.from('lesson_detail_edits').insert(changes);
    if (logged.error) {
      console.log(
        '[lesson-detail-audit]',
        JSON.stringify({
          lesson_id: body.lessonId,
          by: email,
          fields: changes.map(row => row.field),
        })
      );
    }
  }

  return res.status(200).json({
    data: {
      id: body.lessonId,
      ...next,
      details_updated_at: next.summary ? stamp : null,
      changed_fields: changes.map(row => row.field),
    },
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !anonKey || !serviceKey) {
    return res.status(500).json({ error: 'إعدادات الخادم ناقصة.' });
  }

  // Before a teacher creates a password we tell them, plainly, whether the
  // admin has registered this email. Only the boolean leaves the server.
  const body = (req.body || {}) as {
    action?: string;
    email?: string;
    lessonId?: string;
    summary?: string;
    keyPoints?: string;
    focusNote?: string;
    sourceText?: string;
  };
  if (body.action === 'check') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email || !email.includes('@')) {
      return res.status(400).json({ registered: false });
    }
    const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: row } = await db.from('teachers').select('id').ilike('email', email).maybeSingle();
    return res.status(200).json({ registered: !!row });
  }

  const header = req.headers.authorization;
  const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ error: 'سجّل دخول الأول.' });
  }

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: who, error: whoError } = await authClient.auth.getUser(token);
  const user = who?.user;

  if (whoError || !user?.email) {
    return res.status(401).json({ error: 'الجلسة انتهت. سجّل دخول تاني.' });
  }

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const email = String(user.email).trim();

  const { data: row, error: rowError } = await db
    .from('teachers')
    .select('*')
    .ilike('email', email)
    .maybeSingle();

  if (rowError) {
    return res.status(500).json({ error: 'مش قادر أقرأ بيانات المدرّس.' });
  }

  if (!row) {
    // A signup for an email the admin never registered leaves nothing behind:
    // the fresh auth user is removed so no orphan login sits in the project.
    const created = user.created_at ? Date.now() - new Date(user.created_at).getTime() : Infinity;
    if (created < 10 * 60 * 1000) {
      await db.auth.admin.deleteUser(user.id).catch(() => undefined);
    }
    return res.status(404).json({
      error: 'الإيميل ده مش مسجل عند الإدارة. كلّم المدرسة تتأكد من الإيميل اللي سجّلته لك.',
    });
  }

  if (row.auth_user_id && row.auth_user_id !== user.id) {
    return res.status(409).json({
      error: 'صف المدرّس ده مربوط بحساب تاني. كلّم الإدارة.',
    });
  }

  // The teacher's lesson work rides on this same login and the same row: a new
  // serverless function would be a thirteenth on a plan that allows twelve.
  if (
    body.action === 'lessons_me' ||
    body.action === 'lessons_list' ||
    body.action === 'lessons_save'
  ) {
    if (!row.auth_user_id) {
      const { data: claimed, error: claimError } = await db
        .from('teachers')
        .update({ auth_user_id: user.id })
        .eq('id', row.id)
        .is('auth_user_id', null)
        .select('id,name,email,subject,can_edit_lessons')
        .maybeSingle();

      if (claimError) {
        return res.status(500).json({ error: 'مش قادر أربط الحساب.' });
      }
      if (!claimed) {
        return res.status(409).json({ error: 'حد تاني ربط الصف ده دلوقتي. جرّب تاني.' });
      }

      return await lessonAction(res, db, claimed, user.email, user.id, body);
    }

    return await lessonAction(res, db, row, user.email, user.id, body);
  }

  if (!row.auth_user_id) {
    const { data: linked, error: linkError } = await db
      .from('teachers')
      .update({ auth_user_id: user.id })
      .eq('id', row.id)
      .is('auth_user_id', null)
      .select('id, name, school_id, school_name, subject')
      .maybeSingle();

    if (linkError) {
      return res.status(500).json({ error: 'مش قادر أربط الحساب.' });
    }
    if (!linked) {
      return res.status(409).json({ error: 'حد تاني ربط الصف ده دلوقتي. جرّب تاني.' });
    }
    return res.status(200).json({ linked: true, teacher: linked });
  }

  return res.status(200).json({
    linked: false,
    teacher: { id: row.id, name: row.name, school_id: row.school_id, school_name: row.school_name, subject: row.subject },
  });
}
