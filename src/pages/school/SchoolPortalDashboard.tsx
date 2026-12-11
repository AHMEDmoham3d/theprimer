import { useEffect, useState } from 'react';
import { Users, BookOpen, Activity, CheckCircle2 } from 'lucide-react';
import { Card, StatCard, Badge, Avatar, EmptyState } from '@/components/ui';
import { fetchSchools, fetchStudents, fetchTeachers, type SchoolRow, type StudentRow, type TeacherRow } from '@/lib/db';
import type { SchoolPortalPageProps } from './types';

// The school's own rows, from the database. Sessions and live activity have no
// table yet, so they are shown as what they are: nothing recorded.
export function SchoolPortalDashboard({ schoolId, onNavigate }: SchoolPortalPageProps) {
  const [school, setSchool] = useState<SchoolRow | null>(null);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [schools, allStudents, allTeachers] = await Promise.all([fetchSchools(), fetchStudents(), fetchTeachers()]);
      if (cancelled) return;
      setSchool(schools.find(s => s.id === schoolId) || null);
      setStudents(allStudents.filter(s => s.school_id === schoolId));
      setTeachers(allTeachers.filter(t => t.school_id === schoolId));
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [schoolId]);

  if (loading) return <div className="py-16 text-center text-sm text-neutral-500">جاري التحميل...</div>;

  const active = students.filter(s => s.subscription_status === 'active').length;
  const trial = students.filter(s => s.subscription_status === 'trial').length;

  return (
    <div className="space-y-6">
      <Card className="bg-gradient-to-br from-[#181818] to-[#141414]">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-black font-bold text-xl">
            {school?.name?.[0] ?? 'م'}
          </div>
          <div>
            <h2 className="text-xl font-bold text-white">{school?.name ?? 'المدرسة'}</h2>
            <p className="text-sm text-neutral-400 mt-1">بوابة إدارة المدرسة — نظرة شاملة</p>
          </div>
          <Badge variant={school?.contract_status === 'active' ? 'success' : 'warning'} className="mr-auto">
            {school?.contract_status === 'active' ? 'فعال' : school?.contract_status === 'trial' ? 'تجربة' : 'مش فعال'}
          </Badge>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
        <StatCard label="طلاب مسجلين" value={students.length} icon={<Users size={20} />} change={`${active} مشترك — ${trial} تجربة`} trend="up" />
        <StatCard label="مدرّسون" value={teachers.length} icon={<BookOpen size={20} />} />
        <StatCard label="جلسات مكتملة" value="—" icon={<CheckCircle2 size={20} />} change="لسه مفيش جلسات متسجلة" />
        <StatCard label="بيدرسون الآن" value="—" icon={<Activity size={20} />} change="لسه مفيش نشاط مباشر" />
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-bold text-white">الطلاب</h3>
            <button onClick={() => onNavigate('portal-students')} className="text-xs text-neutral-400 hover:text-white">عرض الكل</button>
          </div>
          {students.length === 0 ? (
            <EmptyState icon={<Users size={26} />} title="مفيش طلبة مسجلين لسه" description="أول ما طالب من المدرسة يسجل، هيظهر هنا." />
          ) : (
            <div className="space-y-2">
              {students.slice(0, 5).map(s => (
                <div key={s.id} className="flex items-center gap-3 rounded-xl bg-[#141414] p-3">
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

        <Card>
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-bold text-white">المدرّسون</h3>
            <button onClick={() => onNavigate('portal-teachers')} className="text-xs text-neutral-400 hover:text-white">عرض الكل</button>
          </div>
          {teachers.length === 0 ? (
            <EmptyState icon={<BookOpen size={26} />} title="مفيش مدرّسين مضافين" description="الإدارة بتضيف مدرّسي المدرسة، وبعدها بيدخلوا بحسابهم." />
          ) : (
            <div className="space-y-2">
              {teachers.slice(0, 5).map(t => (
                <div key={t.id} className="flex items-center gap-3 rounded-xl bg-[#141414] p-3">
                  <Avatar initials={t.avatar || t.name.slice(0, 2)} size="sm" />
                  <div className="flex-1 min-w-0">
                    <p className="truncate text-sm text-white">{t.name}</p>
                    <p className="text-xs text-neutral-500">{t.subject}</p>
                  </div>
                  <Badge variant={t.auth_user_id ? 'success' : 'neutral'}>
                    {t.auth_user_id ? 'مربوط بحساب' : 'لسه مادخلش'}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
