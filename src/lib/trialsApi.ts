import { supabase } from './supabase';

export type TrialSection = {
  title?: string;
  explanation?: string;
  example?: string;
};

export type TrialQuestion = {
  prompt?: string;
  answer?: string;
  hint?: string;
};

export type TrialLesson = {
  id: string;
  entry_token?: string;
  lesson_name: string;
  curriculum: string | null;
  stage: string | null;
  term: 'term1' | 'term2' | 'full';
  language: 'ar' | 'en';
  students_count: number;
  status: 'live' | 'active' | 'used' | 'revoked' | 'failed';
  tokens_used: number;
  cost_usd: number;
  created_at: string;
  used_at: string | null;
  completed_at: string | null;
  title: string;
  objectives: string[];
  sections: TrialSection[];
  questions: TrialQuestion[];
  prerequisites: string[];
  estimated_minutes?: number | null;
};

export type TrialMessage = { role: 'assistant' | 'user'; content: string };

export type TrialState = {
  engagement?: string;
  understanding?: number;
  mastered?: string[];
  needs_review?: string[];
  asked_question?: boolean;
  ready_to_finish?: boolean;
};

export type TrialReport = {
  understanding_percent: number;
  level: string;
  mastered: string[];
  needs_review: string[];
  advice: string;
  next_lesson: string;
};

async function adminCall<T>(payload: Record<string, unknown>): Promise<T> {
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError) throw sessionError;

  const accessToken = sessionData.session?.access_token;

  if (!accessToken) {
    throw new Error('انتهت جلسة دخول الأدمن. سجّل الدخول مرة أخرى.');
  }

  const response = await fetch('/api/trials', {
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
    throw new Error(result.error || 'حصل خطأ في الاتصال بالخادم. جرّب تاني.');
  }

  return result as T;
}

export async function publicCall<T>(
  payload: Record<string, unknown>
): Promise<T> {
  const response = await fetch('/api/trials', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const result = (await response.json().catch(() => ({}))) as {
    error?: string;
    redirect?: string;
  } & Record<string, unknown>;

  if (!response.ok) {
    const error = new Error(result.error || 'حصل خطأ. جرّب تاني.');
    (error as Error & { redirect?: string }).redirect = result.redirect;
    throw error;
  }

  return result as T;
}

export function createTrialLesson(input: {
  lesson_name: string;
  curriculum: string;
  stage: string;
  term: 'term1' | 'term2' | 'full';
  language: 'ar' | 'en';
  students_count: number;
}) {
  return adminCall<{ lesson: TrialLesson; entry_token: string; link: string }>({
    action: 'create_lesson',
    ...input,
  });
}

export function listTrialLessons() {
  return adminCall<{ lessons: TrialLesson[] }>({ action: 'list_lessons' });
}

export function revokeTrialLesson(lessonId: string) {
  return adminCall<{ revoked: boolean }>({
    action: 'revoke_lesson',
    lesson_id: lessonId,
  });
}

export type OpenTrialResult = {
  session_token: string;
  lesson: TrialLesson;
  messages: TrialMessage[];
  state: TrialState;
  turns: number;
  max_turns: number;
  token_cap: number;
  tokens_used: number;
};

export function openTrial(entryToken: string) {
  return publicCall<OpenTrialResult>({
    action: 'open',
    entry_token: entryToken,
  });
}

export function resumeTrial(sessionToken: string) {
  return publicCall<
    | { finished: true; report: TrialReport; redirect: string }
    | (OpenTrialResult & { finished: false })
  >({ action: 'resume', session_token: sessionToken });
}

export function sendTrialMessage(sessionToken: string, message: string) {
  return publicCall<{
    reply?: string;
    state?: TrialState;
    turns?: number;
    max_turns?: number;
    tokens_used?: number;
    token_cap?: number;
    capped?: boolean;
    message?: string;
    finished?: boolean;
    report?: TrialReport;
    redirect?: string;
  }>({ action: 'chat', session_token: sessionToken, message });
}

export function finishTrial(sessionToken: string) {
  return publicCall<{
    finished: true;
    report: TrialReport;
    tokens_used?: number;
    redirect: string;
  }>({ action: 'finish', session_token: sessionToken });
}
