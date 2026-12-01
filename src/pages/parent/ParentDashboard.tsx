import { Card, Badge } from '@/components/ui';
import { ShieldCheck } from 'lucide-react';

export function ParentComingSoon({ title, text }: { title: string; text: string }) {
  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-white">{title}</h2>
      <Card className="border-white/20 bg-gradient-to-br from-[#1a1a1a] to-[#141414]">
        <div className="flex items-start gap-3">
          <ShieldCheck size={20} className="mt-0.5 text-emerald-300 shrink-0" />
          <div>
            <Badge variant="info">قريباً</Badge>
            <p className="mt-3 text-sm text-neutral-300 leading-7">{text}</p>
            <p className="mt-2 text-xs text-neutral-500">
              بنربط حساب ولي الأمر بالطالب بشكل آمن الأول، عشان بيانات ابنك ماتتعرضش لأي حد غيرك.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}


export function ParentDashboard() {
  return (
    <ParentComingSoon
      title="لوحة ولي الأمر"
      text="هنا هتشوف تقدم ابنك في المواد، وجلساته، ومواعيد مذاكرته الحقيقية. اللوحة دي لسه بتتجهز ومش هنعرض فيها أي بيانات تجريبية."
    />
  );
}
