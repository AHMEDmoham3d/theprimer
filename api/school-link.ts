import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

// A school admin's first sign-in links their login to the school row the
// platform owner created. Same rules as the teacher door: the row comes first,
// the login claims it, and no login can create a school row for itself.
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

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const body = (req.body || {}) as { action?: string; email?: string };
  if (body.action === 'check') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email || !email.includes('@')) return res.status(400).json({ registered: false });
    const { data: row } = await db.from('schools').select('id').ilike('email', email).maybeSingle();
    return res.status(200).json({ registered: !!row });
  }

  const header = req.headers.authorization;
  const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return res.status(401).json({ error: 'سجّل دخول الأول.' });

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: who, error: whoError } = await authClient.auth.getUser(token);
  const user = who?.user;

  if (whoError || !user?.email) {
    return res.status(401).json({ error: 'الجلسة انتهت. سجّل دخول تاني.' });
  }

  const { data: row, error: rowError } = await db
    .from('schools')
    .select('id, name:name_ar, name_en, slug, auth_user_id')
    .ilike('email', String(user.email).trim())
    .maybeSingle();

  if (rowError) return res.status(500).json({ error: 'مش قادر أقرأ بيانات المدرسة.' });

  if (!row) {
    const created = user.created_at ? Date.now() - new Date(user.created_at).getTime() : Infinity;
    if (created < 10 * 60 * 1000) {
      await db.auth.admin.deleteUser(user.id).catch(() => undefined);
    }
    return res.status(404).json({
      error: 'الإيميل ده مش مسجل عند الإدارة. كلّم الشركة تتأكد من الإيميل اللي سجّلته للمدرسة.',
    });
  }

  if (row.auth_user_id && row.auth_user_id !== user.id) {
    return res.status(409).json({ error: 'حساب المدرسة ده مربوط بحساب تاني. كلّم الشركة.' });
  }

  if (!row.auth_user_id) {
    const { data: linked, error: linkError } = await db
      .from('schools')
      .update({ auth_user_id: user.id })
      .eq('id', row.id)
      .is('auth_user_id', null)
      .select('id, name:name_ar, name_en, slug')
      .maybeSingle();
    if (linkError) return res.status(500).json({ error: 'مش قادر أربط الحساب.' });
    if (!linked) return res.status(409).json({ error: 'حد تاني ربط الحساب ده دلوقتي. جرّب تاني.' });
    return res.status(200).json({ linked: true, school: linked });
  }

  return res.status(200).json({
    linked: false,
    school: { id: row.id, name: row.name, name_en: row.name_en, slug: row.slug },
  });
}
