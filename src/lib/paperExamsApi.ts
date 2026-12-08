import { supabase } from './supabase';

export type PaperAnswerKeyItem = {
  no: number;
  question?: string;
  answer: string;
  max: number;
};

export type PaperProposedAnswer = {
  no: number;
  student_answer: string | null;
  awarded: number | null;
  max: number;
  confidence: number;
  note?: string;
};

export type PaperProposed = {
  answers: PaperProposedAnswer[];
  total: number;
  max: number;
  needs_review: number;
};

export type PaperExam = {
  id: string;
  title: string;
  subject: string | null;
  grade: string | null;
  lesson: string | null;
  total_marks: number;
  input_mode: 'scan' | 'photo' | 'both';
  answer_key: PaperAnswerKeyItem[];
  created_at: string;
  submissions_count: number;
  confirmed_count: number;
  pending_count: number;
};

export type PaperSubmission = {
  id: string;
  exam_id: string;
  student_name: string | null;
  status: 'uploaded' | 'grading' | 'graded' | 'confirmed' | 'failed';
  proposed: PaperProposed | null;
  final: {
    answers: { no: number; awarded: number; max: number; note?: string }[];
    total: number;
    max: number;
  } | null;
  score: number | null;
  total_marks: number | null;
  model: string | null;
  error: string | null;
  graded_at: string | null;
  confirmed_at: string | null;
  created_at: string;
  pages: { page_no: number; url: string | null }[];
};

export type PaperExamDetail = {
  exam: Omit<PaperExam, 'submissions_count' | 'confirmed_count' | 'pending_count'>;
  submissions: PaperSubmission[];
};

async function call<T>(payload: Record<string, unknown>): Promise<T> {
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError) throw sessionError;

  const accessToken = sessionData.session?.access_token;

  if (!accessToken) {
    throw new Error('انتهت جلسة دخول الأدمن. سجّل الدخول مرة أخرى.');
  }

  const response = await fetch('/api/paper-exams', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });

  const result = (await response.json().catch(() => ({}))) as {
    error?: string;
  } & Record<string, unknown>;

  if (!response.ok) {
    throw new Error(
      result.error || 'حصل خطأ في الاتصال بالخادم. جرّب تاني.'
    );
  }

  return result as T;
}

export function listPaperExams() {
  return call<{ exams: PaperExam[] }>({ action: 'list_exams' });
}

export function createPaperExam(input: {
  title: string;
  subject?: string;
  grade?: string;
  lesson?: string;
  input_mode: 'scan' | 'photo' | 'both';
  answer_key: PaperAnswerKeyItem[];
}) {
  return call<{ exam_id: string }>({ action: 'create_exam', ...input });
}

export function getPaperExam(examId: string) {
  return call<PaperExamDetail>({ action: 'get_exam', exam_id: examId });
}

export function addPaperSubmission(input: {
  exam_id: string;
  student_name?: string;
  student_id?: string;
  pages: { mime: string; data: string }[];
}) {
  return call<{ submission_id: string }>({
    action: 'add_submission',
    ...input,
  });
}

export function gradePaperSubmission(submissionId: string) {
  return call<{ submission_id: string; proposed: PaperProposed; model: string }>(
    { action: 'grade_submission', submission_id: submissionId }
  );
}

export function confirmPaperSubmission(
  submissionId: string,
  answers: { no: number; awarded: number; max: number; note?: string }[]
) {
  return call<{ score: number; max: number }>({
    action: 'confirm_submission',
    submission_id: submissionId,
    final: { answers },
  });
}

export function deletePaperSubmission(submissionId: string) {
  return call<{ deleted: boolean }>({
    action: 'delete_submission',
    submission_id: submissionId,
  });
}

export function deletePaperExam(examId: string) {
  return call<{ deleted: boolean }>({
    action: 'delete_exam',
    exam_id: examId,
  });
}

// Phone photos are 3-6MB each and the API body limit is well under that, so
// every image is resized in the browser before it is uploaded. 1600px on the
// long side keeps handwriting readable for the model.
export async function prepareImage(file: File): Promise<{
  mime: string;
  data: string;
  preview: string;
}> {
  const bitmap = await createImageBitmap(file);
  const maxSide = 1600;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('المتصفح مش قادر يقرأ الصورة دي.');

  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  const data = dataUrl.split(',')[1] || '';

  if (!data) throw new Error('الصورة فاضية. صوّرها تاني.');

  return { mime: 'image/jpeg', data, preview: dataUrl };
}
