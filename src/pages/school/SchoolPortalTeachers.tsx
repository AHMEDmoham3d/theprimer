import { useEffect, useState } from 'react';
import { Card, Badge, Avatar, StatCard, EmptyState } from '@/components/ui';
import { SUBJECT_META } from '@/data/subjects';
import { BookOpen, Users } from 'lucide-react';
import { fetchStudents, fetchTeachers, type StudentRow, type TeacherRow } from '@/lib/db';
import type { SchoolPortalPageProps } from './types';

// The school's teachers, from the teachers table. A teacher with no login yet
// says so, because that is the state that stops him seeing his students.
export function SchoolPortalTeachers({ schoolId }: SchoolPortalPageProps) {
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [allTeachers, allStudents] = await Promise.all([fetchTeachers(), fetchStudents()]);
      if (cancelled) return;
      setTeachers(allTeachers.filter(t => t.school_id === schoolId));
      setStudents(allStudents.filter(s => s.school_id === schoolId));
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [schoolId]);

  if (loading) return <div className="py-16 text-center text-sm text-neutral-500">جاري التحميل...</div>;

  const linked = teachers.filter(t => t.auth_user_id).length;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="مدرّسون" value={teachers.length} icon={<BookOpen size={20} />} />
        <StatCard label="مربوطين بحساب" value={linked} icon={<Users size={20} />} change={`${teachers.length - linked} لسه مادخلوش`} />
        <StatCard label="طلاب المدرسة" value={students.length} icon={<Users size={20} />} />
      </div>

      {teachers.length === 0 ? (
        <EmptyState
          icon={<BookOpen size={28} />}
          title="مفيش مدرّسين مضافين"
          description="الإدارة بتضيف صف المدرّس بإيميل المدرسة، وأول ما يدخل بالإيميل ده بيتربط بحسابه."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {teachers.map((t) => {
            const meta = SUBJECT_META[t.subject] || SUBJECT_META.math;
            return (
              <Card key={t.id}>
                <div className="flex items-center gap-3">
                  <Avatar initials={t.avatar || t.name.slice(0, 2)} size="lg" />
                  <div className="flex-1 min-w-0">
                    <h3 className="truncate font-bold text-white">{t.name}</h3>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <div className="h-4 w-4 rounded flex items-center justify-center" style={{ background: meta.accentSoft, color: meta.accent }}>
                        <meta.icon size={10} />
                      </div>
                      <span className="text-xs text-neutral-500">{meta.labelAr}</span>
                    </div>
                    {t.email && <p className="mt-1 truncate text-[11px] text-neutral-600">{t.email}</p>}
                  </div>
                  <Badge variant={t.auth_user_id ? 'success' : 'neutral'}>
                    {t.auth_user_id ? 'مربوط بحساب' : 'لسه مادخلش'}
                  </Badge>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
