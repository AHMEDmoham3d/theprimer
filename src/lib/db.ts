import { studentAccountRequest } from '@/lib/studentAuth';

import { supabase } from '@/lib/supabase';

export interface SchoolRow {
  id: string;
  name: string;
  name_en: string;
  slug: string;
  location: string;
  school_type: 'international' | 'national' | 'private';
  contract_status: 'active' | 'pending' | 'trial' | 'expired';
  students_count: number;
  teachers_count: number;
  monthly_referral_fee: number;
  referral_per_student: number;
  join_date: string;
  email?: string | null;
  auth_user_id?: string | null;
}

export interface TeacherRow {
  id: string;
  auth_user_id?: string | null;
  name: string;
  school_id: string | null;
  school_name: string;
  subject: string;
  avatar: string;
  students_count: number;
  phone: string;
  email: string;
}

export interface StudentRow {
  id: string;
  name: string;
  grade: string;
  stage?: string | null;
  grade_code?: string | null;
  school_id: string | null;
  school_name: string;
  avatar: string;
  active_subject: string;
  last_active: string;
  streak_days: number;
  weekly_goal: number;
  weekly_progress: number;
  subscription_status: 'active' | 'trial' | 'expired';
  subscription_start: string;
  monthly_fee: number;
  parent_name: string;
  parent_phone: string;
  parent_email: string;
  student_phone: string;
  student_email: string;
  curriculum_id: string | null;
  curriculum_name: string;
  subscription_end_date: string | null;
  last_whatsapp_sent: string | null;
  trial_subjects: string[] | null;
}

export interface CurriculumRow {
  school_type?: string;
  // 'ministry' marks the imported ministry curriculum, which is the one the
  // lesson builder writes into.
  source?: string | null;
  id: string;
  name: string;
  name_ar: string | null;
  grade: string | null;
  stage: string | null;
  description: string | null;
  created_at?: string;
}

export interface CurriculumSubjectRow {
  id: string;
  curriculum_id: string;
  stage: string;
  grade: string;
  subject_key: string;
  subject_name: string;
  subject_name_ar: string;
  sort_order: number;
  is_active?: boolean;
  // The language this subject is taught in (ar, en, fr, de, it, es, ja), and
  // whether the year is one book or two terms.
  language?: string | null;
  term_model?: 'two_terms' | 'full_year' | null;
}

export interface CurriculumGradeRow {
  id: string;
  curriculum_id: string;
  stage: string;
  grade_code: string;
  grade_name: string;
  grade_name_ar: string;
  sort_order: number;
  is_active: boolean;
}

export type CurriculumTerm = 'first' | 'second' | 'full_year';

export interface CurriculumUnitRow {
  id: string;
  subject_id: string;
  name: string;
  name_ar: string | null;
  sort_order: number;
  term: CurriculumTerm;
  created_at?: string;
  updated_at?: string;
}

export interface CurriculumPublicationSettingsRow {
  id: 'global';
  current_term: 'first' | 'second';
  updated_at: string;
}

export interface CurriculumLessonRow {
  id: string;
  unit_id: string;
  name: string;
  name_ar: string | null;
  content: string;
  // The lesson's own text, pasted by the teacher. `content` stays the short
  // structured sections; this is what the tutor and the board teach from.
  source_text?: string | null;
  source_hash?: string | null;
  // The details a school (or the admin) writes so the lesson can be taught:
  // what it talks about, the points that must land, and what to slow down on.
  summary?: string | null;
  key_points?: string | null;
  focus_note?: string | null;
  details_updated_at?: string | null;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface WhatsAppTemplateRow {
  id: string;
  trigger_type?: string;
  recipient: 'student' | 'parent';
  template: string;
  enabled: boolean;
  variables: string[];
  company_sending_number: string;
}

export interface WhatsAppMessageRow {
  id: string;
  student_id: string | null;
  student_name: string;
  recipient: 'student' | 'parent';
  recipient_phone: string;
  recipient_name: string;
  recipient_email: string;
  content: string;
  trigger_type: string;
  status: 'sent' | 'pending' | 'failed';
  company_sending_number: string;
  created_at: string;
}

export interface BlockedUserRow {
  id: string;
  email: string;
  name: string;
  role: string;
  reason: string;
  blocked_at: string;
  blocked_by: string;
}

function slugify(text: string): string {
  if (!text) return '';
  return text
    .trim()
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .toLowerCase()
    .slice(0, 40);
}

export async function fetchSchools(): Promise<SchoolRow[]> {
  try {
    // The live table calls it name_ar; the app reads it as name.
    const { data, error } = await supabase.from('schools').select('*, name:name_ar').order('join_date', { ascending: false });
    if (error) { console.warn('fetchSchools warning:', error.message); return []; }
    return (data || []) as SchoolRow[];
  } catch {
    return [];
  }
}

export async function createSchool(input: {
  name: string;
  name_en: string;
  location: string;
  school_type: 'international' | 'national' | 'private';
  contract_status: 'active' | 'pending' | 'trial' | 'expired';
  referral_per_student: number;
  email?: string;
}): Promise<SchoolRow | null> {
  try {
    const slug = slugify(input.name_en || input.name);
    const { data, error } = await supabase.from('schools').insert({
      name_ar: input.name,
      name_en: input.name_en,
      slug,
      location: input.location,
      school_type: input.school_type,
      contract_status: input.contract_status,
      referral_per_student: input.referral_per_student,
      ...(input.email && input.email.trim() ? { email: input.email.trim().toLowerCase() } : {}),
    }).select().single();
    if (error) { console.warn('createSchool warning:', error.message); return null; }
    return data as SchoolRow;
  } catch {
    return null;
  }
}

// The teacher row for whoever is signed in, or null when no row is linked to
// this login yet. The page shows an honest empty state instead of a stranger's
// students.
export async function fetchMyTeacher(): Promise<TeacherRow | null> {
  try {
    const { data: session } = await supabase.auth.getUser();
    const userId = session?.user?.id;
    if (!userId) return null;

    const { data, error } = await supabase
      .from('teachers')
      .select('*')
      .eq('auth_user_id', userId)
      .maybeSingle();

    if (error) { console.warn('fetchMyTeacher warning:', error.message); return null; }
    return (data as TeacherRow) || null;
  } catch {
    return null;
  }
}

export async function fetchTeachers(): Promise<TeacherRow[]> {
  try {
    const { data, error } = await supabase.from('teachers').select('*').order('name');
    if (error) { console.warn('fetchTeachers warning:', error.message); return []; }
    return (data || []) as TeacherRow[];
  } catch {
    return [];
  }
}

export async function createTeacher(input: {
  name: string;
  school_id: string | null;
  school_name: string;
  subject: string;
  phone: string;
  email: string;
}): Promise<TeacherRow | null> {
  try {
    const avatar = input.name.split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase();
    const { data, error } = await supabase.from('teachers').insert({
      name: input.name,
      school_id: input.school_id,
      school_name: input.school_name,
      subject: input.subject,
      avatar,
      phone: input.phone,
      email: input.email,
    }).select().single();
    if (error) { console.warn('createTeacher warning:', error.message); return null; }
    return data as TeacherRow;
  } catch {
    return null;
  }
}

// The subjects that exist in the curriculum, for the teacher form. A teacher
// picks from what the school actually teaches, not from a list in the code.
export async function fetchCurriculumSubjectOptions(): Promise<
  { key: string; label: string }[]
> {
  const { data, error } = await supabase
    .from('curriculum_grade_subjects')
    .select('subject_key,subject_name_ar,subject_name')
    .eq('is_active', true);

  if (error) throw error;

  const seen = new Map<string, string>();

  for (const row of (data || []) as {
    subject_key?: string;
    subject_name_ar?: string;
    subject_name?: string;
  }[]) {
    const key = String(row.subject_key || '').trim();
    if (!key || seen.has(key)) continue;
    seen.set(key, String(row.subject_name_ar || row.subject_name || key));
  }

  return Array.from(seen.entries())
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ar'));
}

export async function fetchStudents(): Promise<StudentRow[]> {
  try {
    const { data, error } = await supabase.from('students').select('*').order('name');
    if (error) { console.warn('fetchStudents warning:', error.message); return []; }
    return (data || []) as StudentRow[];
  } catch {
    return [];
  }
}

export async function createStudent(input: {
  name: string;
  grade: string;
  stage?: string;
  grade_code?: string;
  school_id: string | null;
  school_name: string;
  curriculum_id: string | null;
  curriculum_name: string;
  parent_name: string;
  parent_phone: string;
  parent_email: string;
  student_phone: string;
  student_email: string;
  guardianConsent?: boolean;
}): Promise<StudentRow | null> {
  // The server's own Arabic message is the useful one: a missing consent, a
  // grade that is not open, or a busy hour. Swallowing it here is what made
  // every signup failure read as "حصل خطأ أثناء إنشاء الحساب".
  return (await studentAccountRequest('register', input)) as StudentRow;
}

export async function fetchCurriculumPublicationSettings(): Promise<CurriculumPublicationSettingsRow> {
  const { data, error } = await supabase
    .from('curriculum_publication_settings')
    .select('*')
    .eq('id', 'global')
    .maybeSingle();

  if (error) throw error;

  if (!data) {
    return {
      id: 'global',
      current_term: 'first',
      updated_at: '',
    };
  }

  return data as CurriculumPublicationSettingsRow;
}

export async function fetchCurricula(): Promise<CurriculumRow[]> {
  const { data, error } = await supabase.from('curricula').select('*').order('name');
  if (error) throw error;
  return (data || []) as CurriculumRow[];
}

export async function createCurriculum(input: {
  name: string; name_ar?: string | null; grade?: string | null;
  stage?: string | null; description?: string | null;
}): Promise<CurriculumRow> {
  const { data, error } = await supabase.from('curricula').insert({
    name: input.name.trim(), name_ar: input.name_ar?.trim() || null,
    grade: input.grade?.trim() || null, stage: input.stage?.trim() || null,
    description: input.description?.trim() || null,
  }).select('*').single();
  if (error) throw error;
  return data as CurriculumRow;
}

export async function updateCurriculum(id: string, input: Partial<Omit<CurriculumRow, 'id' | 'created_at'>>): Promise<CurriculumRow> {
  const { data, error } = await supabase.from('curricula').update(input).eq('id', id).select('*').single();
  if (error) throw error;
  return data as CurriculumRow;
}

export async function deleteCurriculum(id: string): Promise<void> {
  const { error } = await supabase.from('curricula').delete().eq('id', id);
  if (error) throw error;
}

export async function fetchCurriculumGrades(curriculumId: string): Promise<CurriculumGradeRow[]> {
  const { data, error } = await supabase.from('curriculum_grades').select('*')
    .eq('curriculum_id', curriculumId).eq('is_active', true).order('sort_order');
  if (error) throw error;
  return (data || []) as CurriculumGradeRow[];
}

export async function createCurriculumGrade(input: Omit<CurriculumGradeRow, 'id' | 'is_active'> & { is_active?: boolean }): Promise<CurriculumGradeRow> {
  const { data, error } = await supabase.from('curriculum_grades').insert({ ...input, is_active: input.is_active ?? true }).select('*').single();
  if (error) throw error;
  return data as CurriculumGradeRow;
}

export async function updateCurriculumGrade(id: string, input: Partial<Omit<CurriculumGradeRow, 'id'>>): Promise<CurriculumGradeRow> {
  const { data, error } = await supabase.from('curriculum_grades').update(input).eq('id', id).select('*').single();
  if (error) throw error;
  return data as CurriculumGradeRow;
}

export async function deleteCurriculumGrade(id: string): Promise<void> {
  const { error } = await supabase.from('curriculum_grades').delete().eq('id', id);
  if (error) throw error;
}

export async function updateStudentCurriculum(studentId: string, curriculumId: string, curriculumName: string): Promise<boolean> {
  const { error } = await supabase.from('students').update({ curriculum_id: curriculumId, curriculum_name: curriculumName }).eq('id', studentId);
  if (error) { console.warn('updateStudentCurriculum warning:', error.message); return false; }
  return true;
}

export async function fetchCurriculumContentTotals(): Promise<{ subjects: number; units: number; lessons: number }> {
  const count = async (table: string) => {
    const { count: rows, error } = await supabase.from(table).select('id', { count: 'exact', head: true });
    if (error) throw error;
    return rows ?? 0;
  };
  const [subjects, units, lessons] = await Promise.all([
    count('curriculum_grade_subjects'),
    count('curriculum_units'),
    count('curriculum_lessons'),
  ]);
  return { subjects, units, lessons };
}

export async function fetchCurriculumSubjects(curriculumId: string, stage?: string, gradeCode?: string): Promise<CurriculumSubjectRow[]> {
  let query = supabase.from('curriculum_grade_subjects').select('*').eq('curriculum_id', curriculumId).eq('is_active', true);
  if (stage) query = query.eq('stage', stage);
  if (gradeCode) query = query.eq('grade', gradeCode);
  const { data, error } = await query.order('sort_order');
  if (error) throw error;
  return (data || []) as CurriculumSubjectRow[];
}

export async function createCurriculumSubject(input: Omit<CurriculumSubjectRow, 'id' | 'is_active'> & { is_active?: boolean }): Promise<CurriculumSubjectRow> {
  const { data, error } = await supabase.from('curriculum_grade_subjects').insert({ ...input, is_active: input.is_active ?? true }).select('*').single();
  if (error) throw error;
  return data as CurriculumSubjectRow;
}

export async function updateCurriculumSubject(id: string, input: Partial<Omit<CurriculumSubjectRow, 'id'>>): Promise<CurriculumSubjectRow> {
  const { data, error } = await supabase.from('curriculum_grade_subjects').update(input).eq('id', id).select('*').single();
  if (error) throw error;
  return data as CurriculumSubjectRow;
}

export async function deleteCurriculumSubject(id: string): Promise<void> {
  const { error } = await supabase.from('curriculum_grade_subjects').delete().eq('id', id);
  if (error) throw error;
}

export async function fetchUnits(subjectId: string): Promise<CurriculumUnitRow[]> {
  const { data, error } = await supabase.from('curriculum_units').select('*').eq('subject_id', subjectId).order('sort_order');
  if (error) throw error;
  return (data || []) as CurriculumUnitRow[];
}

// A student's whole curriculum in one request. Reading a unit's lessons one
// unit at a time turned one page into a hundred round trips and thirty seconds
// of waiting; the lessons come back nested with their unit instead.
export async function fetchUnitsWithLessons(
  subjectIds: string[]
): Promise<Array<CurriculumUnitRow & { curriculum_lessons: CurriculumLessonRow[] }>> {
  const ids = subjectIds.filter(Boolean);
  if (ids.length === 0) return [];

  const { data, error } = await supabase
    .from('curriculum_units')
    .select('*, curriculum_lessons(*)')
    .in('subject_id', ids)
    .order('sort_order');

  if (error) throw error;

  return (data || []) as Array<CurriculumUnitRow & { curriculum_lessons: CurriculumLessonRow[] }>;
}

export async function createCurriculumUnit(input: Omit<CurriculumUnitRow, 'id' | 'created_at' | 'updated_at'>): Promise<CurriculumUnitRow> {
  const { data, error } = await supabase.from('curriculum_units').insert(input).select('*').single();
  if (error) throw error;
  return data as CurriculumUnitRow;
}

export async function updateCurriculumUnit(id: string, input: Partial<Omit<CurriculumUnitRow, 'id'>>): Promise<CurriculumUnitRow> {
  const { data, error } = await supabase.from('curriculum_units').update({ ...input, updated_at: new Date().toISOString() }).eq('id', id).select('*').single();
  if (error) throw error;
  return data as CurriculumUnitRow;
}

export async function deleteCurriculumUnit(id: string): Promise<void> {
  const { error } = await supabase.from('curriculum_units').delete().eq('id', id);
  if (error) throw error;
}

export async function fetchLessons(unitId: string): Promise<CurriculumLessonRow[]> {
  const { data, error } = await supabase.from('curriculum_lessons').select('*').eq('unit_id', unitId).order('sort_order');
  if (error) throw error;
  return (data || []) as CurriculumLessonRow[];
}

// A subject can be listed for a grade long before any of its lessons has
// approved content. This tells the tutor which subjects already carry a
// prepared board, so a student opens on a lesson that can be taught at once.
export async function fetchSubjectIdsWithPreparedBoard(
  subjectIds: string[]
): Promise<string[]> {
  const ids = subjectIds.filter(Boolean);
  if (ids.length === 0) return [];

  const { data, error } = await supabase
    .from('curriculum_lessons')
    .select('unit_id, curriculum_units!inner(subject_id)')
    .ilike('content', '%"board"%')
    .in('curriculum_units.subject_id', ids)
    .limit(300);

  if (error) {
    console.error('fetchSubjectIdsWithPreparedBoard failed:', error);
    return [];
  }

  const counts = new Map<string, number>();
  for (const row of (data || []) as Array<{
    curriculum_units?: { subject_id?: string } | { subject_id?: string }[];
  }>) {
    const unit = Array.isArray(row.curriculum_units)
      ? row.curriculum_units[0]
      : row.curriculum_units;
    const subjectId = unit?.subject_id;
    if (subjectId) counts.set(subjectId, (counts.get(subjectId) || 0) + 1);
  }

  // The subject with the most prepared lessons first: it is the one most
  // likely to keep the student learning after the first lesson.
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([subjectId]) => subjectId);
}

export async function createCurriculumLesson(input: Omit<CurriculumLessonRow, 'id' | 'created_at' | 'updated_at'>): Promise<CurriculumLessonRow> {
  const { data, error } = await supabase.from('curriculum_lessons').insert(input).select('*').single();
  if (error) throw error;
  return data as CurriculumLessonRow;
}

export async function updateCurriculumLesson(id: string, input: Partial<Omit<CurriculumLessonRow, 'id'>>): Promise<CurriculumLessonRow> {
  const { data, error } = await supabase.from('curriculum_lessons').update({ ...input, updated_at: new Date().toISOString() }).eq('id', id).select('*').single();
  if (error) throw error;
  return data as CurriculumLessonRow;
}

export async function deleteCurriculumLesson(id: string): Promise<void> {
  const { error } = await supabase.from('curriculum_lessons').delete().eq('id', id);
  if (error) throw error;
}

export async function fetchWhatsAppTemplates(): Promise<WhatsAppTemplateRow[]> {
  try {
    const { data, error } = await supabase
      .from('whatsapp_templates')
      .select('id,recipient,template,enabled,variables,company_sending_number')
      .order('recipient');

    if (error) {
      console.warn('fetchWhatsAppTemplates warning:', error.message);
      return [];
    }

    return (data || []) as WhatsAppTemplateRow[];
  } catch {
    return [];
  }
}

export async function updateWhatsAppTemplate(
  id: string,
  updates: Partial<WhatsAppTemplateRow>
): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('whatsapp_templates')
      .update(updates)
      .eq('id', id);

    if (error) {
      console.warn('updateWhatsAppTemplate warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export async function fetchWhatsAppMessages(): Promise<WhatsAppMessageRow[]> {
  try {
    const { data, error } = await supabase
      .from('whatsapp_messages')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      console.warn('fetchWhatsAppMessages warning:', error.message);
      return [];
    }

    return (data || []) as WhatsAppMessageRow[];
  } catch {
    return [];
  }
}

export async function sendWhatsAppMessage(input: {
  student_id: string | null;
  student_name: string;
  recipient: 'student' | 'parent';
  recipient_phone: string;
  recipient_name: string;
  recipient_email: string;
  content: string;
  trigger_type: string;
  company_sending_number: string;
}): Promise<boolean> {
  try {
    const { error } = await supabase.from('whatsapp_messages').insert({
      ...input,
      status: 'pending',
    });

    if (error) {
      console.warn('sendWhatsAppMessage warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export async function fetchBlockedUsers(): Promise<BlockedUserRow[]> {
  try {
    const { data, error } = await supabase
      .from('blocked_users')
      .select('*')
      .order('blocked_at', { ascending: false });

    if (error) {
      console.warn('fetchBlockedUsers warning:', error.message);
      return [];
    }

    return (data || []) as BlockedUserRow[];
  } catch {
    return [];
  }
}

export async function blockUser(input: {
  email: string;
  name: string;
  role: string;
  reason: string;
}): Promise<boolean> {
  try {
    const { error } = await supabase.from('blocked_users').insert({
      email: input.email,
      name: input.name,
      role: input.role,
      reason: input.reason,
      blocked_by: 'admin',
    });

    if (error) {
      console.warn('blockUser warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export async function unblockUser(id: string): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('blocked_users')
      .delete()
      .eq('id', id);

    if (error) {
      console.warn('unblockUser warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export interface StudentProgressRow {
  id: string;
  student_id: string;
  subject: string;
  mastery: number;
  questions_answered: number;
  sessions_completed: number;
  strengths: string[];
  weaknesses: string[];
  recent_topics: string[];
  created_at: string;
  updated_at: string;
}

export async function fetchStudentProgress(
  studentId: string
): Promise<StudentProgressRow[]> {
  try {
    const { data, error } = await supabase
      .from('student_progress')
      .select('*')
      .eq('student_id', studentId)
      .order('subject');

    if (error || !data || data.length === 0) {
      return [];
    }

    return data as StudentProgressRow[];
  } catch {
    return [];
  }
}

export async function updateStudentProgress(
  id: string,
  updates: Partial<StudentProgressRow>
): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('student_progress')
      .update({
        ...updates,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);

    if (error) {
      console.warn('updateStudentProgress warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export interface ScheduleSlotRow {
  id: string;
  student_id: string;
  day_of_week: number;
  day_name: string;
  day_name_en: string;
  scheduled_time: string;
  subject: string;
  topic: string;
  duration_minutes: number;
  slot_type: string;
  status: string;
  created_at: string;
}

export async function fetchStudentSchedule(
  studentId: string
): Promise<ScheduleSlotRow[]> {
  try {
    const { data, error } = await supabase
      .from('study_schedule')
      .select('*')
      .eq('student_id', studentId)
      .order('day_of_week')
      .order('scheduled_time');

    if (error || !data || data.length === 0) {
      return [];
    }

    return data as ScheduleSlotRow[];
  } catch {
    return [];
  }
}

const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const EN_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Builds a real weekly plan from the student's own lesson_mastery rows
 * (which come from the curriculum). Only runs when the student has no
 * schedule yet, so it never overwrites or duplicates anything.
 */
export async function generateStudentSchedule(
  studentId: string,
  allowedSubjects: Record<string, string>
): Promise<ScheduleSlotRow[]> {
  try {
    const existing = await fetchStudentSchedule(studentId);
    if (existing.length > 0) return existing;

    const mastery = await fetchLessonMastery(studentId);
    const rows: Omit<ScheduleSlotRow, 'id' | 'created_at'>[] = [];
    const subjects = Object.keys(allowedSubjects);
    const now = new Date();
    let dayOffset = 1;

    for (let i = 0; i < subjects.length && rows.length < 5; i++) {
      const subject = subjects[i];
      const next = mastery
        .filter((m) => m.subject === subject && m.unlocked && (m.mastery ?? 0) < 100)
        .sort((a, b) => a.lesson_order - b.lesson_order)[0];
      if (!next) continue;
      const date = new Date(now);
      date.setDate(now.getDate() + dayOffset);
      dayOffset += 1;
      const dow = date.getDay();
      rows.push({
        student_id: studentId,
        day_of_week: dow,
        day_name: AR_DAYS[dow],
        day_name_en: EN_DAYS[dow],
        scheduled_time: '17:00',
        subject,
        topic: next.lesson_title,
        duration_minutes: 25,
        slot_type: 'lesson',
        status: 'pending',
      });
    }

    if (rows.length === 0) return [];

    const { data, error } = await supabase
      .from('study_schedule')
      .insert(rows)
      .select('*');

    if (error || !data) {
      console.warn('generateStudentSchedule warning:', error?.message);
      return [];
    }
    return data as ScheduleSlotRow[];
  } catch {
    return [];
  }
}

export async function updateScheduleSlotStatus(
  id: string,
  status: string
): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('study_schedule')
      .update({ status })
      .eq('id', id);

    if (error) {
      console.warn('updateScheduleSlotStatus warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export async function fetchStudentById(
  id: string
): Promise<StudentRow | null> {
  try {
    const { data, error } = await supabase
      .from('students')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      console.warn('fetchStudentById warning:', error.message);
      return null;
    }

    return data as StudentRow;
  } catch {
    return null;
  }
}

export interface LessonMasteryRow {
  id: string;
  student_id: string;
  subject: string;
  lesson_id: string;
  lesson_title: string;
  lesson_order: number;
  mastery: number;
  exam_score: number | null;
  exam_passed: boolean;
  unlocked: boolean;
  created_at: string;
  updated_at: string;
}

export async function fetchLessonMastery(
  studentId: string
): Promise<LessonMasteryRow[]> {
  try {
    const { data, error } = await supabase
      .from('lesson_mastery')
      .select('*')
      .eq('student_id', studentId)
      .order('subject')
      .order('lesson_order');

    if (error || !data || data.length === 0) {
      return [];
    }

    return data as LessonMasteryRow[];
  } catch {
    return [];
  }
}

export async function fetchLessonMasteryBySubject(
  studentId: string,
  subject: string
): Promise<LessonMasteryRow[]> {
  try {
    const { data, error } = await supabase
      .from('lesson_mastery')
      .select('*')
      .eq('student_id', studentId)
      .eq('subject', subject)
      .order('lesson_order');

    if (error) {
      console.warn('fetchLessonMasteryBySubject warning:', error.message);
      return [];
    }

    return (data || []) as LessonMasteryRow[];
  } catch {
    return [];
  }
}

export async function updateLessonMastery(
  id: string,
  updates: Partial<LessonMasteryRow>
): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('lesson_mastery')
      .update({
        ...updates,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);

    if (error) {
      console.warn('updateLessonMastery warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export interface SubjectRealStats {
  masteryPercent: number;
  lessonsTotal: number;
  lessonsCompleted: number;
  examsTaken: number;
  strengths: string[];
  weaknesses: string[];
}

// Real per-subject stats derived from lesson_mastery, which is written by
// actual exam activity. Never from seeded or static rows.
export function computeSubjectRealStats(
  rows: LessonMasteryRow[],
  subject: string
): SubjectRealStats {
  const subjectRows = rows.filter((row) => row.subject === subject);

  const lessonsTotal = subjectRows.length;
  const lessonsCompleted = subjectRows.filter(
    (row) => row.mastery >= 100 && row.exam_passed
  ).length;
  const examsTaken = subjectRows.filter(
    (row) => row.exam_score !== null
  ).length;

  const masteryPercent =
    lessonsTotal > 0
      ? Math.round(
          subjectRows.reduce((sum, row) => sum + row.mastery, 0) /
            lessonsTotal
        )
      : 0;

  const strengths = subjectRows
    .filter((row) => row.exam_passed)
    .slice(0, 4)
    .map((row) => row.lesson_title);

  const weaknesses = subjectRows
    .filter((row) => row.exam_score !== null && !row.exam_passed)
    .slice(0, 4)
    .map((row) => row.lesson_title);

  return {
    masteryPercent,
    lessonsTotal,
    lessonsCompleted,
    examsTaken,
    strengths,
    weaknesses,
  };
}

export async function unlockNextLesson(
  studentId: string,
  subject: string,
  currentOrder: number
): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('lesson_mastery')
      .update({
        unlocked: true,
        updated_at: new Date().toISOString(),
      })
      .eq('student_id', studentId)
      .eq('subject', subject)
      .eq('lesson_order', currentOrder + 1);

    if (error) {
      console.warn('unlockNextLesson warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

const WHATSAPP_MIN_INTERVAL_HOURS = 6;

export async function canSendWhatsApp(
  studentId: string
): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from('students')
      .select('last_whatsapp_sent')
      .eq('id', studentId)
      .maybeSingle();

    if (error || !data || !data.last_whatsapp_sent) {
      return true;
    }

    const lastSent = new Date(data.last_whatsapp_sent).getTime();
    const now = Date.now();
    const hoursSince = (now - lastSent) / (1000 * 60 * 60);

    return hoursSince >= WHATSAPP_MIN_INTERVAL_HOURS;
  } catch {
    return true;
  }
}

export async function sendWhatsAppMessagePaced(input: {
  student_id: string | null;
  student_name: string;
  recipient: 'student' | 'parent';
  recipient_phone: string;
  recipient_name: string;
  recipient_email: string;
  content: string;
  trigger_type: string;
  company_sending_number: string;
}): Promise<{ sent: boolean; reason: string }> {
  try {
    if (input.student_id) {
      const allowed = await canSendWhatsApp(input.student_id);

      if (!allowed) {
        return { sent: false, reason: 'pacing_throttled' };
      }
    }

    const ok = await sendWhatsAppMessage(input);

    if (ok && input.student_id) {
      await supabase
        .from('students')
        .update({ last_whatsapp_sent: new Date().toISOString() })
        .eq('id', input.student_id);
    }

    return {
      sent: ok,
      reason: ok ? 'sent' : 'insert_failed',
    };
  } catch {
    return { sent: false, reason: 'error' };
  }
}

export interface SummerCourseRecommendation {
  id: string;
  student_id: string;
  student_name: string;
  courses: Array<{
    title: string;
    description: string;
    duration: string;
    reason: string;
    match_score: number;
  }>;
  ai_reasoning: string;
  evidence: Array<{
    factor: string;
    detail: string;
  }>;
  status: 'pending' | 'confirmed' | 'hidden';
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

export async function fetchAllRecommendations(): Promise<SummerCourseRecommendation[]> {
  try {
    const { data, error } = await supabase
      .from('summer_course_recommendations')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('fetchAllRecommendations warning:', error.message);
      return [];
    }

    return (data || []) as SummerCourseRecommendation[];
  } catch {
    return [];
  }
}

export async function fetchStudentRecommendations(
  studentId: string
): Promise<SummerCourseRecommendation[]> {
  try {
    const { data, error } = await supabase
      .from('summer_course_recommendations')
      .select('*')
      .eq('student_id', studentId)
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('fetchStudentRecommendations warning:', error.message);
      return [];
    }

    return (data || []) as SummerCourseRecommendation[];
  } catch {
    return [];
  }
}

export async function updateRecommendationStatus(
  id: string,
  status: 'confirmed' | 'hidden'
): Promise<boolean> {
  try {
    const updates: Record<string, unknown> = {
      status,
      updated_at: new Date().toISOString(),
    };

    if (status === 'confirmed') {
      updates.confirmed_at = new Date().toISOString();
    }

    const { error } = await supabase
      .from('summer_course_recommendations')
      .update(updates)
      .eq('id', id);

    if (error) {
      console.warn('updateRecommendationStatus warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export interface SubscriptionSettingsRow {
  id: string;
  renewal_mode: 'auto' | 'manual';
  trial_duration_days: number;
  monthly_fee: number;
  updated_at: string;
}

export async function fetchSubscriptionSettings(): Promise<SubscriptionSettingsRow | null> {
  try {
    const { data, error } = await supabase
      .from('subscription_settings')
      .select('*')
      .limit(1)
      .maybeSingle();

    if (error) {
      console.warn('fetchSubscriptionSettings warning:', error.message);
      return null;
    }

    return data as SubscriptionSettingsRow;
  } catch {
    return null;
  }
}

export async function updateSubscriptionSettings(
  id: string,
  updates: Partial<SubscriptionSettingsRow>
): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('subscription_settings')
      .update({
        ...updates,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);

    if (error) {
      console.warn('updateSubscriptionSettings warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export async function renewStudentSubscription(
  studentId: string,
  days: number = 30
): Promise<boolean> {
  try {
    const newEndDate = new Date();
    newEndDate.setDate(newEndDate.getDate() + days);

    const { error } = await supabase
      .from('students')
      .update({
        subscription_status: 'active',
        subscription_end_date: newEndDate.toISOString().split('T')[0],
      })
      .eq('id', studentId);

    if (error) {
      console.warn('renewStudentSubscription warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export async function grantTrial(
  studentId: string,
  days: number,
  subjects: string[]
): Promise<boolean> {
  try {
    const newEndDate = new Date();
    newEndDate.setDate(newEndDate.getDate() + days);

    const { error } = await supabase
      .from('students')
      .update({
        subscription_status: 'trial',
        subscription_end_date: newEndDate.toISOString().split('T')[0],
        trial_subjects: subjects,
      })
      .eq('id', studentId);

    if (error) {
      console.warn('grantTrial warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export async function extendTrial(
  studentId: string,
  additionalDays: number
): Promise<boolean> {
  try {
    const { data: student } = await supabase
      .from('students')
      .select('subscription_end_date')
      .eq('id', studentId)
      .maybeSingle();

    if (!student) return false;

    const currentEnd = student.subscription_end_date
      ? new Date(student.subscription_end_date)
      : new Date();

    const base = currentEnd > new Date() ? currentEnd : new Date();
    base.setDate(base.getDate() + additionalDays);

    const { error } = await supabase
      .from('students')
      .update({
        subscription_status: 'trial',
        subscription_end_date: base.toISOString().split('T')[0],
      })
      .eq('id', studentId);

    if (error) {
      console.warn('extendTrial warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export async function revokeTrial(studentId: string): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('students')
      .update({
        subscription_status: 'expired',
        subscription_end_date: new Date().toISOString().split('T')[0],
      })
      .eq('id', studentId);

    if (error) {
      console.warn('revokeTrial warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export async function updateTrialSubjects(
  studentId: string,
  subjects: string[]
): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('students')
      .update({ trial_subjects: subjects })
      .eq('id', studentId);

    if (error) {
      console.warn('updateTrialSubjects warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export async function activateStudent(studentId: string): Promise<boolean> {
  try {
    const newEndDate = new Date();
    newEndDate.setDate(newEndDate.getDate() + 365);

    const { error } = await supabase
      .from('students')
      .update({
        subscription_status: 'active',
        subscription_end_date: newEndDate.toISOString().split('T')[0],
      })
      .eq('id', studentId);

    if (error) {
      console.warn('activateStudent warning:', error.message);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export function isTrialExpired(student: {
  subscription_status: string;
  subscription_end_date: string | null;
}): boolean {
  if (student.subscription_status === 'expired') return true;

  if (student.subscription_end_date) {
    const end = new Date(student.subscription_end_date);

    if (end < new Date() && student.subscription_status !== 'active') {
      return true;
    }
  }

  return false;
}

export function getTrialDaysLeft(student: {
  subscription_end_date: string | null;
}): number {
  if (!student.subscription_end_date) return 0;

  const end = new Date(student.subscription_end_date);
  const now = new Date();
  const diff = Math.ceil(
    (end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
  );

  return Math.max(0, diff);
}

export interface ApiUsageLogRow {
  id: string;
  student_id: string | null;
  student_name: string;
  interaction_type: string;
  subject: string | null;
  tokens_used: number;
  cost_usd: number;
  model: string;
  content_preview: string | null;
  created_at: string;
}

export interface ApiUsageDailyRow {
  id: string;
  student_id: string | null;
  student_name: string;
  date: string;
  total_tokens: number;
  total_cost_usd: number;
  request_count: number;
}

export async function logApiUsage(input: {
  student_id: string | null;
  student_name: string;
  interaction_type: string;
  subject: string | null;
  tokens_used: number;
  cost_usd: number;
  model?: string;
  content_preview?: string;
}): Promise<void> {
  try {
    const { error } = await supabase.from('api_usage_logs').insert({
      student_id: input.student_id,
      student_name: input.student_name,
      interaction_type: input.interaction_type,
      subject: input.subject,
      tokens_used: input.tokens_used,
      cost_usd: input.cost_usd,
      model: input.model ?? 'gpt-4o-mini',
      content_preview: input.content_preview ?? null,
    });

    if (error) {
      console.warn('logApiUsage warning:', error.message);
      return;
    }

    const today = new Date().toISOString().split('T')[0];

    const { data: existing } = await supabase
      .from('api_usage_daily')
      .select('*')
      .eq('student_id', input.student_id ?? '')
      .eq('date', today)
      .maybeSingle();

    if (existing) {
      await supabase
        .from('api_usage_daily')
        .update({
          total_tokens:
            (existing as ApiUsageDailyRow).total_tokens + input.tokens_used,
          total_cost_usd:
            Number((existing as ApiUsageDailyRow).total_cost_usd) +
            input.cost_usd,
          request_count:
            (existing as ApiUsageDailyRow).request_count + 1,
        })
        .eq('id', (existing as ApiUsageDailyRow).id);
    } else {
      await supabase.from('api_usage_daily').insert({
        student_id: input.student_id,
        student_name: input.student_name,
        date: today,
        total_tokens: input.tokens_used,
        total_cost_usd: input.cost_usd,
        request_count: 1,
      });
    }
  } catch {
    // suppress
  }
}

export async function fetchApiUsageDaily(): Promise<ApiUsageDailyRow[]> {
  try {
    const { data, error } = await supabase
      .from('api_usage_daily')
      .select('*')
      .order('date', { ascending: false })
      .limit(30);

    if (error) {
      console.warn('fetchApiUsageDaily warning:', error.message);
      return [];
    }

    return (data || []) as ApiUsageDailyRow[];
  } catch {
    return [];
  }
}

export async function fetchApiUsageLogs(
  limit: number = 50
): Promise<ApiUsageLogRow[]> {
  try {
    const { data, error } = await supabase
      .from('api_usage_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.warn('fetchApiUsageLogs warning:', error.message);
      return [];
    }

    return (data || []) as ApiUsageLogRow[];
  } catch {
    return [];
  }
}

export async function fetchApiUsageSummary(): Promise<{
  totalCost: number;
  totalTokens: number;
  totalRequests: number;
  topConsumers: Array<{
    student_name: string;
    total_cost: number;
    total_tokens: number;
    request_count: number;
  }>;
  bySubject: Array<{
    subject: string;
    total_cost: number;
    total_tokens: number;
  }>;
  byType: Array<{
    interaction_type: string;
    total_cost: number;
    count: number;
  }>;
  dailyTrend: Array<{
    date: string;
    cost: number;
    tokens: number;
  }>;
}> {
  try {
    const { data: daily } = await supabase
      .from('api_usage_daily')
      .select('*')
      .order('date', { ascending: false })
      .limit(30);

    if (!daily || daily.length === 0) {
      // The rollup table is not populated on every deployment. The rows in
      // api_usage_logs are the same facts the billing page reads, so the page
      // reports those instead of a zero it would have to explain.
      const { data: fallback } = await supabase
        .from('api_usage_logs')
        .select('student_id,student_name,interaction_type,subject,tokens_used,cost_usd,created_at')
        .order('created_at', { ascending: false })
        .limit(5000);

      const logs = (fallback ?? []) as Array<{
        student_id: string | null;
        student_name: string | null;
        interaction_type: string;
        subject: string | null;
        tokens_used: number;
        cost_usd: number;
        created_at: string;
      }>;

      if (logs.length === 0) {
        return {
          totalCost: 0,
          totalTokens: 0,
          totalRequests: 0,
          topConsumers: [],
          bySubject: [],
          byType: [],
          dailyTrend: [],
        };
      }

      const consumers = new Map<string, { student_name: string; total_cost: number; total_tokens: number; request_count: number }>();
      const subjects = new Map<string, { subject: string; total_cost: number; total_tokens: number }>();
      const types = new Map<string, { interaction_type: string; total_cost: number; count: number }>();
      const days = new Map<string, { date: string; cost: number; tokens: number }>();

      for (const row of logs) {
        const key = row.student_id ?? 'unknown';
        const consumer = consumers.get(key) ?? { student_name: row.student_name || 'غير محدد', total_cost: 0, total_tokens: 0, request_count: 0 };
        consumer.total_cost += Number(row.cost_usd || 0);
        consumer.total_tokens += Number(row.tokens_used || 0);
        consumer.request_count += 1;
        consumers.set(key, consumer);

        const subjectKey = row.subject || 'غير محدد';
        const subject = subjects.get(subjectKey) ?? { subject: subjectKey, total_cost: 0, total_tokens: 0 };
        subject.total_cost += Number(row.cost_usd || 0);
        subject.total_tokens += Number(row.tokens_used || 0);
        subjects.set(subjectKey, subject);

        const typeKey = row.interaction_type || 'chat';
        const type = types.get(typeKey) ?? { interaction_type: typeKey, total_cost: 0, count: 0 };
        type.total_cost += Number(row.cost_usd || 0);
        type.count += 1;
        types.set(typeKey, type);

        const day = String(row.created_at).slice(0, 10);
        const dayRow = days.get(day) ?? { date: day, cost: 0, tokens: 0 };
        dayRow.cost += Number(row.cost_usd || 0);
        dayRow.tokens += Number(row.tokens_used || 0);
        days.set(day, dayRow);
      }

      return {
        totalCost: logs.reduce((sum, row) => sum + Number(row.cost_usd || 0), 0),
        totalTokens: logs.reduce((sum, row) => sum + Number(row.tokens_used || 0), 0),
        totalRequests: logs.length,
        topConsumers: Array.from(consumers.values()).sort((a, b) => b.total_cost - a.total_cost).slice(0, 10),
        bySubject: Array.from(subjects.values()).sort((a, b) => b.total_cost - a.total_cost),
        byType: Array.from(types.values()).sort((a, b) => b.count - a.count),
        dailyTrend: Array.from(days.values()).sort((a, b) => (a.date < b.date ? 1 : -1)),
      };
    }

    const rows = daily as ApiUsageDailyRow[];
    const totalCost = rows.reduce(
      (sum, row) => sum + Number(row.total_cost_usd),
      0
    );
    const totalTokens = rows.reduce(
      (sum, row) => sum + row.total_tokens,
      0
    );
    const totalRequests = rows.reduce(
      (sum, row) => sum + row.request_count,
      0
    );

    const consumerMap = new Map<
      string,
      {
        student_name: string;
        total_cost: number;
        total_tokens: number;
        request_count: number;
      }
    >();

    for (const row of rows) {
      const key = row.student_id ?? 'unknown';
      const existing = consumerMap.get(key);

      if (existing) {
        existing.total_cost += Number(row.total_cost_usd);
        existing.total_tokens += row.total_tokens;
        existing.request_count += row.request_count;
      } else {
        consumerMap.set(key, {
          student_name: row.student_name,
          total_cost: Number(row.total_cost_usd),
          total_tokens: row.total_tokens,
          request_count: row.request_count,
        });
      }
    }

    const topConsumers = Array.from(consumerMap.values())
      .sort((a, b) => b.total_cost - a.total_cost)
      .slice(0, 10);

    const { data: logs } = await supabase
      .from('api_usage_logs')
      .select('subject, interaction_type, cost_usd, tokens_used')
      .order('created_at', { ascending: false })
      .limit(200);

    const logRows = (logs ?? []) as Array<{
      subject: string | null;
      interaction_type: string;
      cost_usd: number;
      tokens_used: number;
    }>;

    const subjectMap = new Map<
      string,
      { total_cost: number; total_tokens: number }
    >();

    for (const log of logRows) {
      const key = log.subject ?? 'general';
      const existing = subjectMap.get(key);

      if (existing) {
        existing.total_cost += Number(log.cost_usd);
        existing.total_tokens += log.tokens_used;
      } else {
        subjectMap.set(key, {
          total_cost: Number(log.cost_usd),
          total_tokens: log.tokens_used,
        });
      }
    }

    const bySubject = Array.from(subjectMap.entries())
      .map(([subject, values]) => ({ subject, ...values }))
      .sort((a, b) => b.total_cost - a.total_cost);

    const typeMap = new Map<
      string,
      { total_cost: number; count: number }
    >();

    for (const log of logRows) {
      const existing = typeMap.get(log.interaction_type);

      if (existing) {
        existing.total_cost += Number(log.cost_usd);
        existing.count += 1;
      } else {
        typeMap.set(log.interaction_type, {
          total_cost: Number(log.cost_usd),
          count: 1,
        });
      }
    }

    const byType = Array.from(typeMap.entries())
      .map(([interaction_type, values]) => ({
        interaction_type,
        ...values,
      }))
      .sort((a, b) => b.count - a.count);

    const dailyTrend = rows.slice().reverse().map(row => ({
      date: row.date,
      cost: Number(row.total_cost_usd),
      tokens: row.total_tokens,
    }));

    return {
      totalCost,
      totalTokens,
      totalRequests,
      topConsumers,
      bySubject,
      byType,
      dailyTrend,
    };
  } catch {
    return {
      totalCost: 0,
      totalTokens: 0,
      totalRequests: 0,
      topConsumers: [],
      bySubject: [],
      byType: [],
      dailyTrend: [],
    };
  }
}
