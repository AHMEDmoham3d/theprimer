import { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, ShieldCheck, AlertCircle } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { PLAN_TIERS } from '@/data/mockData';
import { PLAN_PRICES, COMPANY, type PaidPlan } from '@/lib/legal';
import { supabase } from '@/lib/supabase';
import { studentAccountRequest } from '@/lib/studentAuth';

type Props = { plan: PaidPlan };

function planFromUrl(): PaidPlan {
  const q = new URLSearchParams(window.location.search).get('plan');
  return q === 'summer' ? 'summer' : 'monthly';
}

export function SubscribePage({ plan }: Props) {
  const tier = PLAN_TIERS.find((p) => p.id === plan);
  const price = PLAN_PRICES[plan];

  const [studentName, setStudentName] = useState('');
  const [grade, setGrade] = useState('');
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [note, setNote] = useState('');
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ reference: string; price: number } | null>(null);

  // A signed-in student gets their own details filled in, so the request lands
  // on the account that will actually be activated.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!data.session) return;
        const own = await studentAccountRequest('current');
        if (cancelled || !own) return;
        setStudentName((v) => v || String(own.name ?? ''));
        setGrade((v) => v || String(own.grade ?? ''));
        setParentName((v) => v || String(own.parent_name ?? ''));
        setParentPhone((v) => v || String(own.parent_phone ?? ''));
        setParentEmail((v) => v || String(own.parent_email ?? ''));
      } catch {
        // Not signed in, or the session is for a parent account: the visitor
        // fills the form by hand.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const submit = async () => {
    setError(null);
    if (!studentName.trim()) return setError('اكتب اسم الطالب.');
    if (!/^01[0125]\d{8}$/.test(parentPhone.replace(/\D/g, ''))) {
      return setError('اكتب رقم موبايل ولي الأمر صح (مثال: 01012345678).');
    }
    if (!consent) return setError('محتاجين موافقة ولي الأمر على طلب الاشتراك.');

    setSending(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      const response = await fetch('/api/subscription-request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          plan,
          student_name: studentName,
          grade,
          parent_name: parentName,
          parent_phone: parentPhone,
          parent_email: parentEmail,
          note,
          guardian_consent: consent,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'تعذّر تسجيل الطلب.');
      setDone({ reference: payload.data.reference, price: payload.data.price });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تسجيل الطلب.');
    } finally {
      setSending(false);
    }
  };

  const field =
    'w-full rounded-xl border border-[#2a2a2a] bg-[#141414] px-4 py-3 text-sm text-white placeholder:text-neutral-600 focus:border-neutral-500 focus:outline-none';

  return (
    <div dir="rtl" className="min-h-screen bg-[#0a0a0a] text-white">
      <div className="mx-auto max-w-5xl px-4 py-10">
        <a href="/" className="mb-8 flex items-center gap-2.5">
          <Logo size={32} />
          <span className="font-bold">{COMPANY.productName}</span>
        </a>

        {done ? (
          <div className="mx-auto max-w-xl rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-7">
            <CheckCircle2 size={40} className="mb-4 text-emerald-400" />
            <h1 className="mb-3 text-2xl font-bold">طلب الاشتراك اتسجل</h1>
            <p className="mb-4 leading-relaxed text-neutral-300">
              سجلنا طلبك على باقة «{tier?.name ?? plan}» بسعر {done.price} جنيه. الإدارة هتتواصل معاك على رقم ولي الأمر
              اللي كتبته خلال 24 ساعة عشان تتفقوا على الدفع وتفعيل الحساب.
            </p>
            <ul className="mb-6 space-y-2 text-sm text-neutral-300">
              <li>رقم الطلب: <span className="font-bold text-white">{done.reference}</span> — احتفظ بالرقم ده عشان تقدر تسأل عنه.</li>
              <li>مفيش أي مبلغ اتخصم منك لحد دلوقتي.</li>
              <li>الدفع أونلاين لسه مش مفعّل، فالدفع والتفعيل بيتم بالاتفاق مع الإدارة.</li>
            </ul>
            <div className="flex flex-wrap gap-3">
              <a href="/" className="btn-primary">ارجع للصفحة الرئيسية</a>
              <a href="/privacy" className="btn-secondary">سياسة الخصوصية</a>
            </div>
          </div>
        ) : (
          <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_360px]">
            <div>
              <h1 className="mb-2 text-3xl font-bold">طلب اشتراك</h1>
              <p className="mb-6 leading-relaxed text-neutral-400">
                املأ البيانات، والإدارة هتتواصل معاك على رقم ولي الأمر لتفعيل الاشتراك. مفيش دفع أونلاين لسه، ومفيش أي
                مبلغ بيتخصم منك وانت بتسجل الطلب.
              </p>

              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-sm font-medium">اسم الطالب</label>
                  <input className={field} value={studentName} onChange={(e) => setStudentName(e.target.value)} placeholder="اسم الطالب بالكامل" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium">الصف الدراسي</label>
                    <input className={field} value={grade} onChange={(e) => setGrade(e.target.value)} placeholder="مثال: الصف الثالث الإعدادي" />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium">اسم ولي الأمر</label>
                    <input className={field} value={parentName} onChange={(e) => setParentName(e.target.value)} placeholder="اسم ولي الأمر" />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium">موبايل ولي الأمر</label>
                    <input
                      className={field}
                      value={parentPhone}
                      onChange={(e) => setParentPhone(e.target.value)}
                      placeholder="01xxxxxxxxx"
                      inputMode="tel"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium">إيميل ولي الأمر (اختياري)</label>
                    <input className={field} value={parentEmail} onChange={(e) => setParentEmail(e.target.value)} placeholder="name@example.com" dir="ltr" />
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium">أي ملاحظة (اختياري)</label>
                  <textarea className={`${field} min-h-[90px]`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: عايزين نبدأ بعد الامتحانات" />
                </div>

                <label className="flex items-start gap-3 rounded-xl border border-[#2a2a2a] bg-[#141414] p-4 text-sm leading-relaxed text-neutral-300">
                  <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
                  <span>
                    أنا ولي أمر الطالب، وموافق على طلب الاشتراك وعلى معالجة بيانات الطالب لغرض تقديم الخدمة، حسب{' '}
                    <a href="/privacy" className="text-emerald-400 hover:underline">سياسة الخصوصية</a> و
                    {' '}<a href="/terms" className="text-emerald-400 hover:underline">شروط الاستخدام</a>.
                  </span>
                </label>

                {error && (
                  <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-300">
                    <AlertCircle size={18} className="mt-0.5 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <button onClick={submit} disabled={sending} className="btn-primary w-full disabled:opacity-60">
                  {sending ? <Loader2 size={18} className="animate-spin" /> : <ArrowLeft size={18} />}
                  {sending ? 'بنبعت الطلب...' : 'ابعت طلب الاشتراك'}
                </button>

                <p className="flex items-center gap-1.5 text-xs text-neutral-500">
                  <ShieldCheck size={14} />
                  بياناتك بتستخدم لتسجيل الطلب والتواصل معاك بس.
                </p>
              </div>
            </div>

            <aside className="h-fit rounded-2xl border border-emerald-500/30 bg-[#1a1a1a] p-6 ring-1 ring-emerald-500/20">
              <h2 className="text-lg font-bold">{tier?.name ?? 'الاشتراك'}</h2>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-4xl font-bold">{price.price}</span>
                <span className="text-sm text-neutral-400">{price.currency} / {price.period}</span>
              </div>
              <ul className="mt-5 space-y-3">
                {(tier?.features ?? []).map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm text-neutral-300">
                    <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-500" />
                    {f}
                  </li>
                ))}
              </ul>
              <div className="mt-6 border-t border-[#2a2a2a] pt-4 text-xs leading-relaxed text-neutral-400">
                التفعيل بيتم بعد التواصل مع ولي الأمر. لو عندك حساب بالفعل، الطلب بيتربط بحسابك تلقائيًا.
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}

export function SubscribeRoute() {
  return <SubscribePage plan={planFromUrl()} />;
}
