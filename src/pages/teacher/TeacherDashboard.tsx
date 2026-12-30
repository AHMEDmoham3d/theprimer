import { useEffect, useState } from 'react';
import { Users, TrendingUp, AlertTriangle, CheckCircle2, Lightbulb, CalendarDays } from 'lucide-react';
import { Card, StatCard, Badge, Avatar, EmptyState } from '@/components/ui';
import { SUBJECT_META } from '@/data/subjects';
import { fetchMyTeacher, fetchStudents, type StudentRow, type TeacherRow } from '@/lib/db';

// Everything on this page is a real row or an honest empty state. The weekly
// session counts, the "understood / struggling" lists and the top questions
// used to be sample data with a random number beside each one; none of that is
// shown until the sessions themselves are recorded.
export function TeacherDashboard() {
  const [teacher, setTeacher] = useState<TeacherRow | null>(null);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const me = await fetchMyTeacher();
      const all = me ? await fetchStudents() : [];
      if (cancelled) return;
      setTeacher(me);
      setStudents(me ? all.filter(s => s.school_id && s.school_id === me.school_id) : []);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, []);

  if (loading) {
    return <div className="py-16 text-center text-sm text-neutral-500">جارٍ التحميل...</div>;
  }

  if (!teacher) {
    return (
      <EmptyState
        icon={<Users size={28} />}
        title="مفيش حساب مدرّس مربوط بالدخول ده"
        description="الإدارة هي اللي بتربط حساب المدرّس بمدرسته."
      />
    );
  }

  const active = students.filter(s => s.subscription_status === 'active').length;
  const trialling = students.filter(s => s.subscription_status === 'trial').length;
  const meta = SUBJECT_META[teacher.subject] || SUBJECT_META.math;

  return (
    <div className="space-y-6">
      <Card className="bg-gradient-to-br from-[#181818] to-[#141414]">
        <div className="flex items-center gap-4">
          <Avatar initials={teacher.avatar || teacher.name.slice(0, 2)} size="lg" />
          <div>
            <h2 className="text-xl font-bold text-white">{teacher.name}</h2>
            <p className="text-sm text-neutral-400 mt-1">{teacher.school_name} — {meta.labelAr}</p>
          </div>
          <Badge variant="info" className="mr-auto">{students.length} طالب</Badge>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
        <StatCard label="طلاب المدرسة" value={students.length} icon={<Users size={20} />} change="مسجلين على المنصة" trend="up" />
        <StatCard label="اشتراك فعّال" value={active} icon={<CheckCircle2 size={20} />} change="بيذاكروا دلوقتي" trend="up" />
        <StatCard label="في التجربة" value={trialling} icon={<TrendingUp size={20} />} change="لسه بيجربوا" trend="up" />
        <StatCard label="جلسات هذا الأسبوع" value="—" icon={<CalendarDays size={20} />} change="بتتحسب لما الجلسات تتسجل" trend="up" />
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <h3 className="mb-4 font-bold text-white">الطلاب</h3>
          {students.length === 0 ? (
            <EmptyState
              icon={<Users size={26} />}
              title="مفيش طلبة مسجلين لسه"
              description={`لما طالب من ${(teacher.school_name || '').trim() || 'مدرستك'} يسجل، هيظهر هنا.`}
            />
          ) : (
            <div className="space-y-2">
              {students.slice(0, 6).map(s => (
                <div key={s.id} className="flex items-center gap-3 rounded-lg bg-[#141414] p-3">
                  <Avatar initials={s.avatar || s.name.slice(0, 2)} size="sm" />
                  <div className="flex-1 min-w-0">
                    <p className="truncate text-sm text-white">{s.name}</p>
                    <p className="text-xs text-neutral-500">{s.grade}</p>
                  </div>
                  <Badge variant={s.subscription_status === 'active' ? 'success' : 'warning'}>
                    {s.subscription_status === 'active' ? 'مشترك' : s.subscription_status === 'trial' ? 'تجربة' : 'منتهي'}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="border-white/10 bg-gradient-to-br from-[#181818] to-[#141414]">
          <div className="mb-4 flex items-center gap-2">
            <Lightbulb size={18} className="text-white" />
            <h3 className="font-bold text-white">رؤى هذا الأسبوع</h3>
          </div>
          <EmptyState
            icon={<AlertTriangle size={26} />}
            title="مفيش جلسات متسجلة لسه"
            description="الرؤى بتتحسب من جلسات الطلاب الحقيقية. أول ما تبدأ الجلسات، هتلاقي هنا مين فهم ومين محتاج تركيز."
          />
        </Card>
      </div>
    </div>
  );
}
