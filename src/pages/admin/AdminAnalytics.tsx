import { useEffect, useMemo, useState } from 'react';
import { Users, Flame, Target, Activity } from 'lucide-react';
import { Card, StatCard, ProgressBar } from '@/components/ui';
import { fetchStudents } from '@/lib/db';
import type { StudentRow } from '@/lib/db';
import type { AdminPageProps } from './types';

function tally(values: string[]) {
  const map = new Map<string, number>();
  values.forEach((v) => map.set(v || 'غير محدد', (map.get(v || 'غير محدد') || 0) + 1));
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

export function AdminAnalytics(_props: AdminPageProps) {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetchStudents()
      .then((s) => alive && setStudents(s))
      .catch(() => undefined)
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const stats = useMemo(() => {
    const n = students.length;
    const avgStreak = n ? Math.round(students.reduce((a, s) => a + (s.streak_days || 0), 0) / n) : 0;
    const withGoal = students.filter((s) => s.weekly_goal > 0);
    const goalRate = withGoal.length
      ? Math.round((withGoal.reduce((a, s) => a + Math.min(1, s.weekly_progress / s.weekly_goal), 0) / withGoal.length) * 100)
      : 0;
    const weekAgo = Date.now() - 7 * 86400000;
    const activeWeek = students.filter((s) => s.last_active && new Date(s.last_active).getTime() >= weekAgo).length;
    return {
      n,
      avgStreak,
      goalRate,
      activeWeek,
      byGrade: tally(students.map((s) => s.grade)),
      bySubject: tally(students.map((s) => s.active_subject)),
      byCurriculum: tally(students.map((s) => s.curriculum_name)),
    };
  }, [students]);

  const Dist = ({ title, rows }: { title: string; rows: [string, number][] }) => (
    <Card>
      <h3 className="mb-4 font-bold text-white">{title}</h3>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-neutral-500">لا توجد بيانات بعد.</p>
      ) : (
        <div className="space-y-3">
          {rows.map(([label, count]) => (
            <div key={label}>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-white">{label}</span>
                <span className="text-neutral-400">{count} طالب</span>
              </div>
              <ProgressBar value={stats.n ? (count / stats.n) * 100 : 0} color="#dc2626" />
            </div>
          ))}
        </div>
      )}
    </Card>
  );

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-white">التحليلات</h2>

      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
        <StatCard label="إجمالي الطلاب" value={loading ? '...' : stats.n} icon={<Users size={20} />} />
        <StatCard label="نشطون آخر 7 أيام" value={loading ? '...' : stats.activeWeek} icon={<Activity size={20} />} />
        <StatCard label="متوسط الاستمرارية (يوم)" value={loading ? '...' : stats.avgStreak} icon={<Flame size={20} />} />
        <StatCard label="تحقيق الهدف الأسبوعي" value={loading ? '...' : `${stats.goalRate}%`} icon={<Target size={20} />} />
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Dist title="توزيع الطلاب حسب الصف" rows={stats.byGrade} />
        <Dist title="توزيع الطلاب حسب المادة النشطة" rows={stats.bySubject} />
      </div>
      <Dist title="توزيع الطلاب حسب المنهج" rows={stats.byCurriculum} />
    </div>
  );
}
