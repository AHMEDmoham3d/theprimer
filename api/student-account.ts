import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHash, randomInt } from 'node:crypto';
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
    // Parent portal: a parent links to a child with a one-time code the student
    // generates, plus the parent phone saved at signup. Data is read only here,
    // with the service role, and only for students linked to this session.
    const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-10);
    if (action === 'parent_link') {
      const code = typeof data.code === 'string' ? data.code.trim().toUpperCase() : '';
      if (!/^[A-Z2-9]{8}$/.test(code) || digits(data.phone).length < 10) return res.status(400).json({ error: 'اكتب كود الربط ورقم هاتفك صح.' });
      const hash = createHash('sha256').update(code).digest('hex');
      const found = await db.from('parent_link_codes').select('id,student_id,expires_at,used_at').eq('code_hash', hash).maybeSingle();
      if (found.error) throw found.error;
      const row = found.data;
      const bad = { error: 'الكود أو رقم الهاتف غير صحيح، أو الكود انتهت صلاحيته. اطلب من ابنك كود جديد.' };
      if (!row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) return res.status(400).json(bad);
      const st = await db.from('students').select('id,name,parent_phone').eq('id', row.student_id).maybeSingle();
      if (st.error) throw st.error;
      if (!st.data || digits(st.data.parent_phone) !== digits(data.phone)) return res.status(400).json(bad);
      const link = await db.from('parent_links').upsert({ parent_auth_user_id: auth.user.id, student_id: st.data.id }, { onConflict: 'parent_auth_user_id,student_id' });
      if (link.error) throw link.error;
      await db.from('parent_link_codes').update({ used_at: new Date().toISOString() }).eq('id', row.id);
      return res.json({ data: { student_name: st.data.name } });
    }
    if (action === 'parent_overview') {
      const links = await db.from('parent_links').select('student_id').eq('parent_auth_user_id', auth.user.id);
      if (links.error) throw links.error;
      const ids = (links.data || []).map(l => l.student_id);
      if (ids.length === 0) return res.json({ data: { children: [] } });
      const students = await db.from('students').select('id,name,grade,curriculum_name,avatar,last_active,streak_days,weekly_goal,weekly_progress,subscription_status,subscription_end_date').in('id', ids);
      if (students.error) throw students.error;
      const mastery = await db.from('lesson_mastery').select('student_id,subject,lesson_title,mastery,exam_score,exam_passed').in('student_id', ids);
      if (mastery.error) throw mastery.error;
      const sched = await db.from('study_schedule').select('student_id,day_of_week,day_name,scheduled_time,subject,topic,duration_minutes,slot_type,status').in('student_id', ids).order('day_of_week').order('scheduled_time');
      if (sched.error) throw sched.error;
      // A parent reads the subject's own Arabic name, never the internal key.
      // The key stays what it is in the database; this only adds the label.
      const subjectRows = await db
        .from('curriculum_grade_subjects')
        .select('subject_key,subject_name_ar,subject_name');
      const subjectNames: Record<string, string> = {};
      for (const row of (subjectRows.data || []) as Array<{ subject_key?: string; subject_name_ar?: string; subject_name?: string }>) {
        const key = String(row.subject_key || '').trim();
        if (!key || subjectNames[key]) continue;
        subjectNames[key] = row.subject_name_ar || row.subject_name || key;
      }
      const label = (key?: string) => subjectNames[String(key || '').trim()] || String(key || '');
      const children = (students.data || []).map(s => ({
        ...s,
        mastery: (mastery.data || []).filter(m => m.student_id === s.id).map(m => ({ ...m, subject_name_ar: label(m.subject) })),
        schedule: (sched.data || []).filter(m => m.student_id === s.id).map(m => ({ ...m, subject_name_ar: label(m.subject) })),
      }));
      return res.json({ data: { children } });
    }
    const own = await db.from('students').select('*').eq('auth_user_id', auth.user.id).maybeSingle();
    if (own.error) throw own.error;
    if (action === 'current') return res.json({ data: own.data });
    if (action === 'parent_code') {
      if (!own.data) return res.status(403).json({ error: 'ادخل بحساب الطالب الأول.' });
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const code = Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('');
      const hash = createHash('sha256').update(code).digest('hex');
      await db.from('parent_link_codes').delete().eq('student_id', own.data.id).is('used_at', null);
      const ins = await db.from('parent_link_codes').insert({ student_id: own.data.id, code_hash: hash, expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString() });
      if (ins.error) throw ins.error;
      return res.json({ data: { code, expires_in_hours: 24 } });
    }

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
    // Abuse brake: anonymous sign-ins have no captcha, so cap new self-registrations per hour.
    const hourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
    const recent = await db.from('students').select('id', { count: 'exact', head: true }).gte('created_at', hourAgo);
    if (!recent.error && (recent.count ?? 0) >= 60) return res.status(429).json({ error: 'في ضغط تسجيل كبير دلوقتي. حاول تاني بعد ساعة.' });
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
