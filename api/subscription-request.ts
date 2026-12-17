import type { VercelRequest, VercelResponse } from '@vercel/node';

import { serverDb } from './_guard.js';

// Prices live on the server. A request never carries a price the browser made
// up, so the admin always sees what the product actually sells the plan for.
const PLANS = {
  monthly: { price: 299, days: 30 },
  summer: { price: 399, days: 56 },
} as const;

type PlanId = keyof typeof PLANS;

const isPlan = (v: unknown): v is PlanId =>
  v === 'monthly' || v === 'summer';

// Egyptian mobile numbers, with or without +20 / 0020 and spaces or dashes.
const egyptianMobile = (value: unknown): string | null => {
  const raw = String(value ?? '').replace(/[^\d+]/g, '');
  const digits = raw.replace(/^\+?20/, '0').replace(/^0020/, '0');
  return /^01[0125]\d{8}$/.test(digits) ? digits : null;
};

const text = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  const clean = value.trim().replace(/\s+/g, ' ');
  return clean ? clean.slice(0, max) : null;
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const db = serverDb();
    const body = (req.body || {}) as Record<string, unknown>;

    if (!isPlan(body.plan)) {
      return res.status(400).json({ error: 'اختار الباقة الأول.' });
    }

    const studentName = text(body.student_name, 80);
    const parentPhone = egyptianMobile(body.parent_phone);
    const parentName = text(body.parent_name, 80);
    const parentEmail = text(body.parent_email, 120);
    const grade = text(body.grade, 60);
    const note = text(body.note, 300);

    if (!studentName || studentName.length < 2) {
      return res.status(400).json({ error: 'اكتب اسم الطالب.' });
    }
    if (!parentPhone) {
      return res.status(400).json({ error: 'اكتب رقم موبايل ولي الأمر صح (مثال: 01012345678).' });
    }
    if (body.guardian_consent !== true) {
      return res.status(400).json({ error: 'محتاجين موافقة ولي الأمر على طلب الاشتراك.' });
    }
    if (parentEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parentEmail)) {
      return res.status(400).json({ error: 'الإيميل مش مكتوب صح.' });
    }

    // Same phone asking over and over is a duplicate, not three customers.
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const recent = await db
      .from('subscription_requests')
      .select('id', { count: 'exact', head: true })
      .eq('parent_phone', parentPhone)
      .gte('created_at', since);
    if (!recent.error && (recent.count ?? 0) >= 3) {
      return res.status(429).json({
        error: 'عندنا طلب مسجل بنفس الرقم. الإدارة هتتواصل معاك، ولو محتاج تعديل اتصل بينا.',
      });
    }

    // If the visitor is signed in as a student, tie the request to that row so
    // activation flips the right account.
    let studentId: string | null = null;
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) {
      const { data: auth } = await db.auth.getUser(header.slice(7));
      if (auth?.user) {
        const own = await db
          .from('students')
          .select('id')
          .eq('auth_user_id', auth.user.id)
          .maybeSingle();
        if (!own.error && own.data) studentId = own.data.id as string;
      }
    }

    const plan = PLANS[body.plan];
    const inserted = await db
      .from('subscription_requests')
      .insert({
        plan: body.plan,
        plan_price: plan.price,
        student_id: studentId,
        student_name: studentName,
        grade,
        parent_name: parentName,
        parent_phone: parentPhone,
        parent_email: parentEmail,
        note,
        source: 'landing',
      })
      .select('id, reference, plan, plan_price, created_at')
      .single();

    if (inserted.error) throw inserted.error;

    return res.status(201).json({
      data: {
        reference: inserted.data.reference,
        plan: inserted.data.plan,
        price: inserted.data.plan_price,
        created_at: inserted.data.created_at,
        activation_days: plan.days,
      },
    });
  } catch (error) {
    console.error(
      'Subscription request failed',
      error instanceof Error ? error.message : 'unknown'
    );
    return res.status(503).json({
      error: 'تعذّر تسجيل الطلب دلوقتي. حاول تاني بعد شوية، أو كلمنا على رقم التواصل.',
    });
  }
}
