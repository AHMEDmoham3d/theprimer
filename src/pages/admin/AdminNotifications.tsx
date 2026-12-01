import { Bell } from 'lucide-react';
import { Card, EmptyState } from '@/components/ui';
import type { AdminPageProps } from './types';

export function AdminNotifications(_props: AdminPageProps) {
  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-white">الإشعارات</h2>
      <Card>
        <EmptyState
          icon={<Bell size={28} />}
          title="لا توجد إشعارات"
          description="ستظهر هنا إشعارات النظام عند تسجيلها. الرسائل الموجهة لأولياء الأمور تُدار من صفحة واتساب."
        />
      </Card>
    </div>
  );
}
