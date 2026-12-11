import { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { Card, EmptyState } from '@/components/ui';
import { fetchMyTeacher, fetchStudents, type StudentRow, type TeacherRow } from '@/lib/db';

// A report is written from recorded sessions. There are none yet, so the page
// says that instead of showing a finished-looking report nobody earned.
export function TeacherReports() {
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

  if (loading) return <div className="py-16 text-center text-sm text-neutral-500">جاري التحميل...</div>;

  return (
    <div className="space-y-6">
      <Card className="bg-gradient-to-br from-[#181818] to-[#141414]">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-black">
            <FileText size={22} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white">التقارير</h2>
            <p className="text-sm text-neutral-400 mt-0.5">تقارير نهاية الترم واكتشاف المهارات</p>
          </div>
        </div>
      </Card>

      <Card>
        <EmptyState
          icon={<FileText size={28} />}
          title="مفيش تقارير جاهزة لسه"
          description={
            !teacher
              ? 'مفيش حساب مدرّس مربوط بالدخول ده.'
              : students.length === 0
                ? 'مفيش طلبة مسجلين من المدرسة، فمفيش تقارير تتحسب.'
                : 'التقرير بيتكتب من جلسات الطالب الفعلية. أول ما تبقى فيه جلسات، التقارير هتظهر هنا.'
          }
        />
      </Card>
    </div>
  );
}
