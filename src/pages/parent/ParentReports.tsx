import { Loader2 } from 'lucide-react';
import { Card, ProgressBar } from '@/components/ui';
import { ParentComingSoon, ParentLinkGate, useParentChildren } from './ParentDashboard';

export function ParentReports() {
  const { children, reload } = useParentChildren();
  if (children === null) return <div className="flex justify-center py-20 text-neutral-400"><Loader2 className="animate-spin" /></div>;
  if (children.length === 0) return <ParentLinkGate onLinked={() => void reload()} />;

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-white">التقارير</h2>
      {children.map((child) => (
        <Card key={child.id}>
          <h3 className="mb-4 font-bold text-white">{child.name}: نتائج الدروس</h3>
          {child.mastery.length === 0 ? (
            <p className="text-sm text-neutral-500">لسه مفيش نتائج. هتظهر هنا بعد أول درس وامتحان.</p>
          ) : (
            <div className="space-y-3">
              {child.mastery.map((m, i) => (
                <div key={i} className="rounded-xl bg-[#141414] p-3">
                  <div className="mb-2 flex items-center justify-between text-sm">
                    <span className="text-white">{m.subject}: {m.lesson_title}</span>
                    <span className="text-neutral-400">{m.exam_score != null ? `امتحان ${m.exam_score}%` : 'لسه ما امتحنش'}</span>
                  </div>
                  <ProgressBar value={m.mastery || 0} />
                </div>
              ))}
            </div>
          )}
        </Card>
      ))}
      <ParentComingSoon title="" text="التقرير الأسبوعي الكامل وتقرير نهاية الترم هيتضافوا بعد ما يتجمع بيانات كفاية." />
    </div>
  );
}
