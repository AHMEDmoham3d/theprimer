import { Bot } from 'lucide-react';
import { Card, EmptyState } from '@/components/ui';
import type { AdminPageProps } from './types';

export function AdminAITemplates({ onNavigate }: AdminPageProps) {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-black">
          <Bot size={22} />
        </div>
        <div>
          <h2 className="text-xl font-bold text-white">ردود الذكاء الاصطناعي</h2>
          <p className="text-sm text-neutral-400">التحكم في طريقة شرح المدرّس الذكي</p>
        </div>
      </div>
      <Card>
        <EmptyState
          icon={<Bot size={28} />}
          title="المدرّس الذكي يتعلّم من محتوى الدروس"
          description="شرح الدرس وأمثلته وملاحظات «المدرس الذكي» اللي بتضيفها في صفحة المحتوى هي اللي بيستخدمها المدرّس في ردوده على الطلاب."
          action={
            <button className="btn-primary text-xs" onClick={() => onNavigate('content')}>
              فتح صفحة المحتوى
            </button>
          }
        />
      </Card>
    </div>
  );
}
