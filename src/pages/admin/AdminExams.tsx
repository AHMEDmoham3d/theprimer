import { ClipboardCheck } from 'lucide-react';
import { Card, EmptyState } from '@/components/ui';
import type { AdminPageProps } from './types';

export function AdminExams(_props: AdminPageProps) {
  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-white">إدارة الامتحانات</h2>
      <Card>
        <EmptyState
          icon={<ClipboardCheck size={28} />}
          title="لا توجد امتحانات مسجّلة بعد"
          description="الامتحانات تُولَّد للطالب تلقائيًا من دروس منهجه، وتظهر نتائجها هنا عندما تُحفظ نتائج الطلاب."
        />
      </Card>
    </div>
  );
}
