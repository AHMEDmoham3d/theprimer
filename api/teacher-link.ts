import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

// A teacher's first sign-in links their login to the teacher row the admin
// created for them.
//
// The rule, decided by Ahmed: the admin creates the teacher row with the school
// email, and the first sign-in with that email claims it. A login can never
// create a teacher row for itself, and a row already claimed by someone else
// cannot be taken.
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
  const body = (req.body || {}) as { action?: string; email?: string };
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
