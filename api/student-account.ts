import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHash } from 'node:crypto';
import { serverDb } from './_guard.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const db = serverDb();
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return res.status(401).json({ error: 'جلسة الدخول مطلوبة.' });
    const { data: auth, error: authError } = await db.auth.getUser(header.slice(7));
    if (authError || !auth.user) return res.status(401).json({ error: 'جلسة الدخول غير صالحة.' });
    const { action, data = {} } = req.body || {};
    const trialFields = async () => {
      const s = await db.from('subscription_settings').select('trial_duration_days').limit(1).maybeSingle();
      const days = typeof s.data?.trial_duration_days === 'number' && s.data.trial_duration_days > 0 ? s.data.trial_duration_days : 14;
      const end = new Date();
      end.setDate(end.getDate() + days);
      return { subscription_status: 'trial', subscription_end_date: end.toISOString().split('T')[0] };
    };
    const adminEmails = (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim().toLowerCase());
    const isAdmin = !!auth.user.email_confirmed_at && !!auth.user.email && adminEmails.includes(auth.user.email.toLowerCase());
    if (action === 'register' && isAdmin) {
      const fields = ['name','grade','stage','grade_code','curriculum_id','curriculum_name','parent_name','parent_phone','parent_email','student_phone','student_email'];
      const clean: Record<string, string | null> = {};
      for (const key of fields) if (typeof data[key] === 'string' || data[key] === null) clean[key] = typeof data[key] === 'string' ? data[key].trim().slice(0,200) : null;
      if (!clean.name || !clean.parent_phone) return res.status(400).json({ error: 'اسم الطالب ورقم ولي الأمر مطلوبين.' });
      const result = await db.from('students').insert({ ...clean, ...(await trialFields()) }).select('*').single();
      if (result.error) throw result.error;
      return res.json({ data: result.data });
    }
    const own = await db.from('students').select('*').eq('auth_user_id', auth.user.id).maybeSingle();
    if (own.error) throw own.error;
    if (action === 'current') return res.json({ data: own.data });
    if (own.data) return res.status(409).json({ error: 'جلسة الدخول مرتبطة بطالب بالفعل.' });
    if (action === 'claim') {
      if (typeof data.code !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(data.code.trim())) return res.status(400).json({ error: 'كود الدخول غير صحيح.' });
      const hash = createHash('sha256').update(data.code.trim()).digest('hex');
      const result = await db.rpc('stage0_claim_student', { p_hash: hash, p_user: auth.user.id });
      if (result.error) throw result.error;
      if (!result.data) return res.status(400).json({ error: 'الكود غير صحيح أو انتهت صلاحيته. اطلب كود جديد من الإدارة.' });
      return res.json({ data: { id: result.data } });
    }
    if (action !== 'register') return res.status(400).json({ error: 'Invalid action' });
    const fields = ['name','grade','stage','grade_code','curriculum_id','curriculum_name','parent_name','parent_phone','parent_email','student_phone','student_email'];
    const clean: Record<string, string> = {};
    for (const key of fields) if (typeof data[key] === 'string') clean[key] = data[key].trim().slice(0, 200);
    if (!clean.name || !clean.parent_phone || data.guardianConsent !== true) return res.status(400).json({ error: 'اسم الطالب ورقم ولي الأمر وموافقته مطلوبين.' });
    const grade = await db.from('curriculum_grades').select('grade_code').eq('curriculum_id', clean.curriculum_id).eq('stage', clean.stage).eq('grade_code', clean.grade_code).eq('is_active', true).maybeSingle();
    if (grade.error || !grade.data) return res.status(400).json({ error: 'اختار منهج وصف متاحين.' });
    const result = await db.from('students').insert({ ...clean, auth_user_id: auth.user.id, avatar: clean.name.slice(0,2), school_id: null, school_name: '', active_subject: '', ...(await trialFields()) }).select('*').single();
    if (result.error) throw result.error;
    return res.json({ data: result.data });
  } catch (e) {
    console.error('Student account operation failed', e instanceof Error ? e.message : 'unknown');
    return res.status(503).json({ error: 'تعذّر إكمال العملية دلوقتي. حاول تاني بعد شوية.' });
  }
}
