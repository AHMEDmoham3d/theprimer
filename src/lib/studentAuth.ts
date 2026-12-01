import { supabase } from '@/lib/supabase';

export async function ensureStudentSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (data.session) return data.session;
  const signed = await supabase.auth.signInAnonymously();
  if (signed.error || !signed.data.session) throw signed.error || new Error('تعذّر بدء جلسة آمنة.');
  return signed.data.session;
}

export async function studentAccountRequest(action: string, data: unknown = {}) {
  const session = await ensureStudentSession();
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
