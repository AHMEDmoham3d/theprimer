import { useEffect, useState } from 'react';
import { Activity, Clock, Users } from 'lucide-react';
import { Card, StatCard, Avatar, EmptyState } from '@/components/ui';
import { fetchStudents, type StudentRow } from '@/lib/db';
import type { SchoolPortalPageProps } from './types';

// There is no sessions table yet, so this page reports the one thing it can
// know for sure: who is registered, and that nothing has been recorded.
export function SchoolPortalActivity({ schoolId }: SchoolPortalPageProps) {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const all = await fetchStudents();
      if (cancelled) return;
      setStudents(all.filter(s => s.school_id === schoolId));
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [schoolId]);

  if (loading) return <div className="py-16 text-center text-sm text-neutral-500">جاري التحميل...</div>;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
        <StatCard label="طلاب مسجلين" value={students.length} icon={<Users size={20} />} />
        <StatCard label="جلسات اليوم" value="—" icon={<Activity size={20} />} change="لسه مفيش جلسات متسجلة" />
        <StatCard label="إجمالي وقت المذاكرة" value="—" icon={<Clock size={20} />} change="لسه مفيش بيانات" />
        <StatCard label="معدل النشاط" value="—" icon={<Activity size={20} />} change="لسه مفيش بيانات" />
      </div>

      <Card>
        <h3 className="mb-4 font-bold text-white">الطلاب المسجلين</h3>
        {students.length === 0 ? (
          <EmptyState
            icon={<Activity size={28} />}
            title="مفيش نشاط لسه"
            description="النشاط بيتسجل لما الطالب يفتح درس أو يذاكر. مفيش طلبة مسجلين من المدرسة لحد دلوقتي."
          />
        ) : (
          <div className="space-y-2">
            {students.map(s => (
              <div key={s.id} className="flex items-center gap-3 rounded-xl bg-[#141414] p-3">
                <Avatar initials={s.avatar || s.name.slice(0, 2)} size="sm" />
                <div className="flex-1 min-w-0">
                  <p className="truncate text-sm text-white">{s.name}</p>
                  <p className="text-xs text-neutral-500">{s.grade}</p>
                </div>
                <span className="text-xs text-neutral-600">مفيش جلسات متسجلة</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
