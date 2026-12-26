
import { supabase } from '@/lib/supabase';

import type {
  CurriculumRow,
  CurriculumGradeRow,
  CurriculumSubjectRow,
  CurriculumUnitRow,
  CurriculumLessonRow,
} from '@/lib/db';

type Resource =
  | 'curricula'
  | 'curriculum_grades'
  | 'curriculum_grade_subjects'
  | 'curriculum_units'
  | 'curriculum_lessons';

type Action =
  | 'create'
  | 'update'
  | 'delete'
  | 'update_publication_settings'
  | 'issue_claim_code'
  | 'list_students'
  | 'update_student_content_access'
  | 'delete_student'
  | 'summer_list'
  | 'summer_generate'
  | 'summer_set_status'
  | 'subscription_requests_list'
  | 'subscription_request_decide'
  | 'audit_log'
  | 'bulk_source_text';

export interface AdminStudentRow {
  id: string;
  name: string;
  grade: string;
  stage: string | null;
  grade_code: string | null;
  school_name: string | null;
  email: string | null;
  student_email: string | null;
  parent_name: string | null;
  subscription_status: string | null;
  content_access_enabled: boolean;
  created_at: string;
}

export type PublicationTerm = 'first' | 'second';

export interface PublicationSettings {
  id: 'global';
  current_term: PublicationTerm;
  updated_at: string;
}

async function adminRequest<T>(payload: {
  action: Action;
  resource?: Resource;
  id?: string;
  data?: object;
  student_id?: string;
  content_access_enabled?: boolean;
  status?: string;
  rows?: BulkSourceTextRow[];
  dry?: boolean;
  grade_code?: string;
  subject_key?: string;
}): Promise<T> {
  const {
    data: sessionData,
    error: sessionError,
  } = await supabase.auth.getSession();

  if (sessionError) {
    throw sessionError;
  }

  const accessToken =
    sessionData.session?.access_token;

  if (!accessToken) {
    throw new Error(
      'انتهت جلسة دخول الأدمن. سجّل الدخول مرة أخرى.'
    );
  }

  const response = await fetch(
    '/api/admin-curriculum',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    }
  );

  const result = await response
    .json()
    .catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401) {
      await supabase.auth.signOut();

      throw new Error(
        'جلسة الأدمن غير صالحة أو انتهت. سجّل الدخول مرة أخرى.'
      );
    }

    throw new Error(
      typeof result.error === 'string'
        ? result.error
        : 'فشل تنفيذ العملية الإدارية.'
    );
  }

  return result.data as T;
}

// --------------------------------------------------
// Student Management
// --------------------------------------------------

/**
 * Fetch real students from the database.
 * Only authorized admins can call this endpoint.
 */
export const adminFetchStudents = () =>
  adminRequest<AdminStudentRow[]>({
    action: 'list_students',
  });

/**
 * Enable or disable educational content access
 * for a specific student.
 */
export const adminUpdateStudentContentAccess = (
  studentId: string,
  enabled: boolean
) => {
  if (!studentId) {
    throw new Error('معرّف الطالب غير موجود.');
  }

  return adminRequest<AdminStudentRow>({
    action: 'update_student_content_access',
    student_id: studentId,
    content_access_enabled: enabled,
  });
};

/**
 * Delete a student and the login behind them. This cannot be undone:
 * the student's lessons, exams and progress go with the account.
 */
export const adminDeleteStudent = (studentId: string) => {  if (!studentId) {
    throw new Error('معرّف الطالب غير موجود.');
  }

  return adminRequest<{
    id: string;
    name: string;
    auth_user_deleted: boolean;
    auth_user_error: string | null;
  }>({
    action: 'delete_student',
    student_id: studentId,
  });
};

// --------------------------------------------------
// Curricula
// --------------------------------------------------

export const adminCreateCurriculum = (
  data:
    Pick<CurriculumRow, 'name'> &
    Partial<
      Omit<
        CurriculumRow,
        'id' | 'created_at' | 'name'
      >
    >
) =>
  adminRequest<CurriculumRow>({
    action: 'create',
    resource: 'curricula',
    data,
  });

export const adminUpdateCurriculum = (
  id: string,
  data: Partial<
    Omit<CurriculumRow, 'id' | 'created_at'>
  >
) =>
  adminRequest<CurriculumRow>({
    action: 'update',
    resource: 'curricula',
    id,
    data,
  });

export const adminDeleteCurriculum = (
  id: string
) =>
  adminRequest<void>({
    action: 'delete',
    resource: 'curricula',
    id,
  });

// --------------------------------------------------
// Grades
// --------------------------------------------------

export const adminCreateGrade = (
  data:
    Omit<CurriculumGradeRow, 'id' | 'is_active'> &
    { is_active?: boolean }
) =>
  adminRequest<CurriculumGradeRow>({
    action: 'create',
    resource: 'curriculum_grades',
    data,
  });

export const adminUpdateGrade = (
  id: string,
  data: Partial<
    Omit<CurriculumGradeRow, 'id'>
  >
) =>
  adminRequest<CurriculumGradeRow>({
    action: 'update',
    resource: 'curriculum_grades',
    id,
    data,
  });

export const adminDeleteGrade = (
  id: string
) =>
  adminRequest<void>({
    action: 'delete',
    resource: 'curriculum_grades',
    id,
  });

// --------------------------------------------------
// Subjects
// --------------------------------------------------

export const adminCreateSubject = (
  data:
    Omit<CurriculumSubjectRow, 'id' | 'is_active'> &
    { is_active?: boolean }
) =>
  adminRequest<CurriculumSubjectRow>({
    action: 'create',
    resource: 'curriculum_grade_subjects',
    data,
  });

export const adminUpdateSubject = (
  id: string,
  data: Partial<
    Omit<CurriculumSubjectRow, 'id'>
  >
) =>
  adminRequest<CurriculumSubjectRow>({
    action: 'update',
    resource: 'curriculum_grade_subjects',
    id,
    data,
  });

export const adminDeleteSubject = (
  id: string
) =>
  adminRequest<void>({
    action: 'delete',
    resource: 'curriculum_grade_subjects',
    id,
  });

// --------------------------------------------------
// Units
// --------------------------------------------------

export const adminCreateUnit = (
  data: Omit<
    CurriculumUnitRow,
    'id' | 'created_at' | 'updated_at'
  >
) =>
  adminRequest<CurriculumUnitRow>({
    action: 'create',
    resource: 'curriculum_units',
    data,
  });

export const adminUpdateUnit = (
  id: string,
  data: Partial<
    Omit<CurriculumUnitRow, 'id'>
  >
) =>
  adminRequest<CurriculumUnitRow>({
    action: 'update',
    resource: 'curriculum_units',
    id,
    data,
  });

export const adminDeleteUnit = (
  id: string
) =>
  adminRequest<void>({
    action: 'delete',
    resource: 'curriculum_units',
    id,
  });

// --------------------------------------------------
// Lessons
// --------------------------------------------------

export const adminCreateLesson = (
  data: Omit<
    CurriculumLessonRow,
    'id' | 'created_at' | 'updated_at'
  >
) =>
  adminRequest<CurriculumLessonRow>({
    action: 'create',
    resource: 'curriculum_lessons',
    data,
  });

export const adminUpdateLesson = (
  id: string,
  data: Partial<
    Omit<CurriculumLessonRow, 'id'>
  >
) =>
  adminRequest<CurriculumLessonRow>({
    action: 'update',
    resource: 'curriculum_lessons',
    id,
    data,
  });

export type LessonAuditEntry = {
  id: string;
  lesson_id: string;
  editor_name: string | null;
  editor_email: string | null;
  field: string;
  old_value: string | null;
  new_value: string | null;
  created_at: string;
  lesson: {
    id: string;
    name: string | null;
    name_ar: string | null;
    unit: {
      id: string;
      name: string | null;
      name_ar: string | null;
    } | null;
  } | null;
};

// Who changed which lesson field, from what to what. The admin page shows it
// so "you will know who changed what" is a screen, not a log nobody reads.
export const adminLessonAuditLog = () =>
  adminRequest<LessonAuditEntry[]>({
    action: 'audit_log',
  });

export const adminDeleteLesson = (
  id: string
) =>
  adminRequest<void>({
    action: 'delete',
    resource: 'curriculum_lessons',
    id,
  });

// --------------------------------------------------
// Global Publication Settings
// --------------------------------------------------

export const adminUpdatePublicationSettings = (
  currentTerm: PublicationTerm
) =>
  adminRequest<PublicationSettings>({
    action: 'update_publication_settings',
    data: {
      current_term: currentTerm,
    },
  });

// --------------------------------------------------
// Verify Admin Session
// --------------------------------------------------

export async function verifyAdminSession(
  accessToken: string
): Promise<{ ok: true; email: string }> {
  const response = await fetch(
    '/api/admin-curriculum',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        action: 'verify',
      }),
    }
  );

  const result = await response
    .json()
    .catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      typeof result.error === 'string'
        ? result.error
        : 'تعذر التحقق من صلاحية الأدمن.'
    );
  }

  return result as {
    ok: true;
    email: string;
  };
}

export const adminIssueClaimCode = (studentId: string) =>
  adminRequest<{code: string; expiresAt: string}>({ action: 'issue_claim_code', student_id: studentId });


// --------------------------------------------------
// Summer courses
// --------------------------------------------------

export const adminListSummerRecommendations = <T>() =>
  adminRequest<T[]>({ action: 'summer_list' });

export const adminGenerateSummerRecommendations = (studentId?: string) =>
  adminRequest<{ generated: number; skipped: number; kept: number; total: number }>({
    action: 'summer_generate',
    ...(studentId ? { student_id: studentId } : {}),
  });

export const adminSetSummerStatus = <T>(id: string, status: 'confirmed' | 'hidden' | 'pending') =>
  adminRequest<T>({ action: 'summer_set_status', id, status });

// --------------------------------------------------
// Subscription requests (from the landing page)
// --------------------------------------------------

export interface SubscriptionRequestRow {
  id: string;
  reference: string;
  plan: 'monthly' | 'summer';
  plan_price: number;
  student_id: string | null;
  student_name: string;
  grade: string | null;
  parent_name: string | null;
  parent_phone: string;
  parent_email: string | null;
  note: string | null;
  status: 'pending' | 'contacted' | 'activated' | 'cancelled';
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
}

export const adminListSubscriptionRequests = () =>
  adminRequest<SubscriptionRequestRow[]>({ action: 'subscription_requests_list' });

export const adminDecideSubscriptionRequest = (
  id: string,
  status: 'contacted' | 'activated' | 'cancelled'
) =>
  adminRequest<SubscriptionRequestRow>({ action: 'subscription_request_decide', id, status });

// Bulk import of lesson text a person pasted from a book. The same call runs
// twice: once with dry to show the plan, once to write it.
export interface BulkSourceTextRow {
  lesson_id?: string;
  name?: string;
  text: string;
}

export interface BulkSourceTextResult {
  dry: boolean;
  rows: number;
  toSave?: number;
  saved?: number;
  verified?: number;
  rejected: Array<{ row: number; name: string; reason: string }>;
  truncated: Array<{ row: number; name: string; chars: number }>;
  failed?: Array<{ row: string; name: string; reason: string }>;
  lessons?: Array<{ id: string; name: string; chars: number; previousChars: number }>;
}

export async function adminBulkSourceText(payload: {
  rows: BulkSourceTextRow[];
  dry: boolean;
  grade_code?: string;
  subject_key?: string;
}): Promise<BulkSourceTextResult> {
  return adminRequest<BulkSourceTextResult>({
    action: 'bulk_source_text',
    rows: payload.rows,
    dry: payload.dry,
    grade_code: payload.grade_code,
    subject_key: payload.subject_key,
  });
}
