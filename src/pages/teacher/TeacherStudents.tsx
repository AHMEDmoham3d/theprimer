import { useEffect, useState } from 'react';
import { Search, Filter, Flame, TrendingUp, Users } from 'lucide-react';
import { Card, Badge, ProgressBar, Avatar, EmptyState } from '@/components/ui';
import { SUBJECT_META } from '@/data/subjects';
import { fetchMyTeacher, fetchStudents, type StudentRow, type TeacherRow } from '@/lib/db';

// The teacher's own students, from the real students table: the students of the
// teacher's school. No sample rows: if the school has nobody yet, the page says
// so instead of showing invented names and progress.
export function TeacherStudents() {
  const [search, setSearch] = useState('');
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

  const filtered = students.filter(s => s.name.includes(search) || (s.grade || '').includes(search));

  if (loading) {
    return <div className="py-16 text-center text-sm text-neutral-500">جارٍ التحميل...</div>;
  }

  if (!teacher) {
    return (
      <EmptyState
        icon={<Users size={28} />}
        title="مفيش حساب مدرّس مربوط بالدخول ده"
        description="الإدارة هي اللي بتربط حساب المدرّس بمدرسته. كلّم الإدارة عشان يفتحوا لك الصفحة."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">طلابي</h2>
        <p className="mt-1 text-sm text-neutral-500">{teacher.school_name} — {teacher.name}</p>
      </div>

      <div className="flex items-center gap-3">
        <div className="flex flex-1 items-center gap-2 rounded-xl border border-[#2a2a2a] bg-[#141414] px-4 py-3">
          <Search size={18} className="text-neutral-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث عن طالب..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-neutral-600 focus:outline-none"
          />
        </div>
        <button className="btn-secondary">
          <Filter size={16} /> تصفية
        </button>
      </div>

      {students.length === 0 ? (
        <EmptyState
          icon={<Users size={28} />}
          title="مفيش طلبة مسجلين لسه"
          description={`لما طالب من ${(teacher.school_name || '').trim() || 'مدرستك'} يسجل، هيظهر هنا بتقدمه الحقيقي.`}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
          {filtered.map((s) => {
            const meta = SUBJECT_META[s.active_subject as keyof typeof SUBJECT_META] || SUBJECT_META.math;
            const goal = Math.max(1, s.weekly_goal || 1);
            return (
              <Card key={s.id} hover>
                <div className="flex items-center gap-3 mb-4">
                  <Avatar initials={s.avatar || s.name.slice(0, 2)} size="md" />
                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-semibold text-white truncate">{s.name}</h3>
                    <p className="text-xs text-neutral-500">{s.grade}</p>
                  </div>
                  <Badge variant={s.subscription_status === 'active' ? 'success' : 'warning'}>
                    {s.subscription_status === 'active' ? 'مشترك' : s.subscription_status === 'trial' ? 'تجربة' : 'منتهي'}
                  </Badge>
                </div>
                <div className="space-y-3">
                  <div>
                    <div className="flex justify-between text-xs text-neutral-400 mb-1.5">
                      <span>الهدف الأسبوعي</span>
                      <span>{s.weekly_progress || 0}/{goal}</span>
                    </div>
                    <ProgressBar value={Math.min(100, ((s.weekly_progress || 0) / goal) * 100)} />
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#2a2a2a]">
                    <div className="flex items-center gap-1.5 text-xs text-neutral-400">
                      <Flame size={12} className="text-amber-400" /> {s.streak_days || 0} يوم
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-neutral-400">
                      <div className="h-6 w-6 rounded flex items-center justify-center" style={{ background: meta.accentSoft, color: meta.accent }}>
                        <meta.icon size={12} />
                      </div>
                      {meta.labelAr}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-neutral-400">
                      <TrendingUp size={12} /> {s.last_active || '—'}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {students.length > 0 && filtered.length === 0 && (
        <EmptyState icon={<Search size={28} />} title="مفيش نتائج" description="جرب كلمة بحث تانية" />
      )}
    </div>
  );
}
