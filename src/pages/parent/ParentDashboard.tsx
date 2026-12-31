import { humanError } from '@/lib/errors';
import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Flame, Link2, Loader2, ShieldCheck, Target, Calendar } from 'lucide-react';
import { Card, StatCard, Badge, Avatar, ProgressBar } from '@/components/ui';
import { studentAccountRequest } from '@/lib/studentAuth';

export interface ParentChild {
  id: string;
  name: string;
  grade: string;
  curriculum_name: string;
  avatar: string;
  last_active: string;
  streak_days: number;
  weekly_goal: number;
  weekly_progress: number;
  subscription_status: 'active' | 'trial' | 'expired';
  subscription_end_date: string | null;
  mastery: { subject: string; subject_name_ar?: string; lesson_title: string; mastery: number; exam_score: number | null; exam_passed: boolean }[];
  schedule: { day_of_week: number; day_name: string; scheduled_time: string; subject: string; subject_name_ar?: string; topic: string; duration_minutes: number; slot_type: string; status: string }[];
}

export function useParentChildren() {
  const [children, setChildren] = useState<ParentChild[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      const result = await studentAccountRequest('parent_overview');
      setChildren((result?.children ?? []) as ParentChild[]);
    } catch (e) {
      setError(humanError(e, 'تعذّر تحميل البيانات.'));
      setChildren([]);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return { children, error, reload: load };
}

export function ParentLinkGate({ onLinked }: { onLinked: () => void }) {
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    setBusy(true);
    setError('');
    try {
      await studentAccountRequest('parent_link', { code: code.trim(), phone: phone.trim() });
      onLinked();
    } catch (e) {
      setError(humanError(e, 'تعذّر الربط.'));
    } finally {
      setBusy(false);
    }
  }

  const input = 'w-full rounded-xl border border-[#2a2a2a] bg-[#0f0f0f] px-4 py-3 text-sm text-white';
  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-white">ربط حساب ولي الأمر</h2>
      <Card className="border-white/20 bg-gradient-to-br from-[#1a1a1a] to-[#141414]">
        <div className="flex items-start gap-3">
          <ShieldCheck size={20} className="mt-0.5 text-emerald-300 shrink-0" />
          <p className="text-sm text-neutral-300 leading-7">
            عشان بيانات ابنك تفضل خاصة، لازم تربط حسابك بيه. اطلب من ابنك يفتح صفحته الرئيسية ويدوس على "كود ولي الأمر"، وبعدين اكتب الكود هنا مع رقم هاتفك المسجل عندنا.
          </p>
        </div>
        <div className="mt-5 space-y-3">
          <input aria-label="كود الربط" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={8} placeholder="كود الربط (8 حروف)" className={input} dir="ltr" />
          <input aria-label="رقم هاتف ولي الأمر" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="رقم هاتفك (010xxxxxxxx)" className={input} dir="ltr" />
          {error && <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}
          <button disabled={busy || code.trim().length < 8 || phone.trim().length < 10} onClick={() => void submit()} className="btn-primary w-full text-xs">
            {busy ? 'جارٍ الربط...' : 'اربط حسابي'}
          </button>
        </div>
      </Card>
    </div>
  );
}

export function ParentComingSoon({ title, text }: { title: string; text: string }) {
  return (
    <div className="space-y-6">
      {title && <h2 className="text-xl font-bold text-white">{title}</h2>}
      <Card>
        <p className="text-sm text-neutral-300 leading-7">{text}</p>
      </Card>
    </div>
  );
}

export function ParentDashboard() {
  const { children, error, reload } = useParentChildren();
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (children !== null) {
      setTimedOut(false);
      return undefined;
    }
    const guard = setTimeout(() => setTimedOut(true), 10000);
    return () => clearTimeout(guard);
  }, [children]);

  if (children === null && !timedOut) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20 text-neutral-400">
        <Loader2 className="animate-spin" />
        <p className="text-xs">بنجهّز بيانات ابنك…</p>
      </div>
    );
  }

  if (children === null && timedOut) {
    return (
      <Card>
        <div className="py-10 text-center">
          <p className="font-bold text-white">تحميل بيانات ابنك بياخد وقت أطول من المعتاد</p>
          <p className="mt-2 text-sm text-neutral-400">جرّب تاني، ولو المشكلة كررت كلّم الإدارة.</p>
          <button
            onClick={() => { setTimedOut(false); void reload(); }}
            className="mt-4 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black"
          >
            جرّب تاني
          </button>
        </div>
      </Card>
    );
  }
  if (!children) return null;
  if (children.length === 0) return <ParentLinkGate onLinked={() => void reload()} />;

  return (
    <div className="space-y-6">
      {error && <p className="text-sm text-red-300">{error}</p>}
      {children.map((child) => {
        // "Started" is a lesson the child actually opened: a mastery row exists
        // for every lesson in the curriculum, so counting rows claims work the
        // child never did.
        const total = child.mastery.filter(
          (m) => (m.mastery || 0) > 0 || m.exam_passed || m.exam_score !== null
        ).length;
        const passed = child.mastery.filter((m) => m.exam_passed).length;
        const avg = total ? Math.round(child.mastery.reduce((a, m) => a + (m.mastery || 0), 0) / total) : 0;
        const subjectName = (row: { subject: string; subject_name_ar?: string }) =>
          row.subject_name_ar || row.subject;
        const subjects = Array.from(new Set(child.mastery.map((m) => m.subject)));
        const upcoming = child.schedule.filter((s) => s.status !== 'completed').slice(0, 6);
        return (
          <div key={child.id} className="space-y-6">
            <Card className="bg-gradient-to-br from-[#181818] to-[#141414]">
              <div className="flex items-center gap-4">
                <Avatar initials={child.avatar || child.name.slice(0, 2)} size="lg" />
                <div>
                  <h2 className="text-xl font-bold text-white">{child.name}</h2>
                  <p className="text-sm text-neutral-400 mt-1">{child.grade}{child.curriculum_name ? ` — ${child.curriculum_name}` : ''}</p>
                </div>
                <div className="mr-auto flex flex-col items-end gap-2">
                  <Badge variant={child.subscription_status === 'active' ? 'success' : 'warning'}>
                    {child.subscription_status === 'active' ? 'مشترك' : child.subscription_status === 'trial' ? 'فترة تجريبية' : 'انتهى الاشتراك'}
                  </Badge>
                  {child.subscription_end_date && <span className="text-xs text-neutral-500">حتى {String(child.subscription_end_date).slice(0, 10)}</span>}
                </div>
              </div>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
              <StatCard label="دروس بدأها" value={total} icon={<CheckCircle2 size={20} />} />
              <StatCard label="دروس اجتازها" value={passed} icon={<Target size={20} />} />
              <StatCard label="متوسط الإتقان" value={`${avg}%`} icon={<Flame size={20} />} />
              <StatCard label="أيام متتالية" value={child.streak_days || 0} icon={<Flame size={20} />} />
            </div>

            <Card>
              <h3 className="mb-4 font-bold text-white">تقدم {child.name.split(' ')[0]} في المواد</h3>
              {subjects.length === 0 ? (
                <p className="text-sm text-neutral-500">لسه ما بدأش أي درس. هيظهر التقدم هنا أول ما يبدأ يذاكر.</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {subjects.map((subject) => {
                    const rows = child.mastery.filter((m) => m.subject === subject);
                    const sAvg = Math.round(rows.reduce((a, m) => a + (m.mastery || 0), 0) / rows.length);
                    return (
                      <div key={subject} className="rounded-xl border border-[#2a2a2a] bg-[#141414] p-4">
                        <div className="mb-3 flex items-center justify-between">
                          <h4 className="text-sm font-semibold text-white">
                            {subjectName({ subject, subject_name_ar: rows[0]?.subject_name_ar })}
                          </h4>
                          <span className="text-xl font-bold text-white">{sAvg}%</span>
                        </div>
                        <ProgressBar value={sAvg} />
                        <p className="mt-2 text-xs text-neutral-500">{rows.length} درس</p>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card>
              <div className="mb-4 flex items-center gap-2">
                <Calendar size={18} className="text-neutral-400" />
                <h3 className="font-bold text-white">جدول المذاكرة</h3>
              </div>
              {upcoming.length === 0 ? (
                <p className="text-sm text-neutral-500">مفيش جدول مذاكرة لسه.</p>
              ) : (
                <div className="space-y-2">
                  {upcoming.map((s, i) => (
                    <div key={i} className="flex items-center justify-between rounded-xl bg-[#141414] px-4 py-3 text-sm">
                      <span className="text-white">{s.day_name} — {String(s.scheduled_time).slice(0, 5)}</span>
                      <span className="text-neutral-400">{subjectName(s)}{s.topic ? `: ${s.topic}` : ''}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        );
      })}
      <p className="flex items-center gap-1 text-xs text-neutral-600"><Link2 size={12} /> بيانات حقيقية من حساب ابنك.</p>
    </div>
  );
}
