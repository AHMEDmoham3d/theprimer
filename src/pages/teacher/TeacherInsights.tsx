import { useEffect, useState } from 'react';
import { Lightbulb, Sparkles, TrendingUp } from 'lucide-react';
import { Card, EmptyState } from '@/components/ui';
import { fetchMyTeacher, fetchStudents, type StudentRow, type TeacherRow } from '@/lib/db';

// No insight is invented here. Until the platform records what a student got
// right and wrong, this page says exactly that instead of showing percentages.
export function TeacherInsights() {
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
      <Card className="border-white/10 bg-gradient-to-br from-[#181818] to-[#141414]">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-black">
            <Lightbulb size={22} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white">الرؤى التعليمية</h2>
            <p className="text-sm text-neutral-400 mt-0.5">
              {teacher ? `من جلسات طلاب ${teacher.school_name}` : 'تحليل أداء الطلاب من جلساتهم'}
            </p>
          </div>
        </div>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <div className="mb-4 flex items-center gap-2">
            <TrendingUp size={18} className="text-white" />
            <h3 className="font-bold text-white">فهم الطلاب</h3>
          </div>
          <EmptyState
            icon={<TrendingUp size={26} />}
            title="مفيش جلسات متسجلة لسه"
            description={students.length === 0 ? 'مفيش طلبة مسجلين من المدرسة لحد دلوقتي.' : 'أول ما جلسات الطلاب تتسجل، هتلاقي هنا نسبة الفهم لكل طالب.'}
          />
        </Card>

        <Card>
          <div className="mb-4 flex items-center gap-2">
            <Sparkles size={18} className="text-white" />
            <h3 className="font-bold text-white">اكتشاف المهارات</h3>
          </div>
          <EmptyState
            icon={<Sparkles size={26} />}
            title="لسه مفيش بيانات كفاية"
            description="المهارات بتتحدد من إجابات الطالب الفعلية على مدار جلسات. مفيش أرقام هنا قبل ما تبقى فيه."
          />
        </Card>
      </div>
    </div>
  );
}
