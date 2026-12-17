import { supabase } from '@/lib/supabase';

// Starting a student session is the one place a session is created: whoever
// was signed in on this device is signed out first, so a student never runs on
// an admin's or a parent's session. Everything else requires the student's own.
export async function startStudentSession() {
  await supabase.auth.signOut();
  const signed = await supabase.auth.signInAnonymously();
  if (signed.error || !signed.data.session) throw signed.error || new Error('تعذّر بدء جلسة آمنة.');
  return signed.data.session;
}

export async function ensureStudentSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (data.session) return data.session;
  throw new Error('مش مسجل دخول. ادخل بكود الطالب من بوابة الدخول.');
}

// A parent's own actions get a session when the device has none, but never
// take one over: signing out a student to link a parent would lose the student.
export async function ensureAnonymousSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (data.session) return data.session;
  const signed = await supabase.auth.signInAnonymously();
  if (signed.error || !signed.data.session) throw signed.error || new Error('تعذّر بدء جلسة آمنة.');
  return signed.data.session;
}

// 'claim' and 'register' establish the student's session; every other student
// action runs on the session those two created.
const STUDENT_ESTABLISHING = new Set(['claim', 'register']);
const PARENT_ACTIONS = new Set(['parent_link', 'parent_overview']);

export async function studentAccountRequest(action: string, data: unknown = {}) {
  const session = STUDENT_ESTABLISHING.has(action)
    ? await startStudentSession()
    : PARENT_ACTIONS.has(action)
      ? await ensureAnonymousSession()
      : await ensureStudentSession();
  const r = await fetch('/api/student-account', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ action, data }),
  });
  const result = await r.json();
  if (!r.ok) throw new Error(result.error || 'تعذّر فتح حساب الطالب.');
  return result.data;
}

export async function aiSessionHeaders() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('سجّل الدخول الأول.');
  return { Authorization: `Bearer ${data.session.access_token}` };
}
