import { CheckCircle2, CreditCard, Sun, Clock } from 'lucide-react';
import { Card, Badge } from '@/components/ui';
import { PLAN_TIERS } from '@/data/mockData';
import { formatCurrency } from '@/lib/utils';

export function ParentBilling() {
  const monthlyPlan = PLAN_TIERS.find((p) => p.id === 'monthly')!;
  const summerPlan = PLAN_TIERS.find((p) => p.id === 'summer')!;

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-white">إدارة الاشتراك</h2>

      {/* Trial status */}
      <Card className="border-amber-500/20 bg-gradient-to-br from-amber-500/5 to-[#141414]">
        <div className="flex items-start gap-3">
          <Clock size={20} className="mt-0.5 text-amber-300 shrink-0" />
          <div>
            <Badge variant="warning">فترة تجريبية</Badge>
            <h3 className="mt-3 text-lg font-bold text-white">أنت دلوقتي في الفترة التجريبية المجانية</h3>
            <p className="mt-1 text-sm text-neutral-400">
              أول أسبوعين مجانيين بالكامل ومن غير أي التزام. مفيش أي مبلغ بيتخصم منك دلوقتي.
            </p>
          </div>
        </div>
      </Card>

      {/* Plan after trial */}
      <Card className="border-white/20 bg-gradient-to-br from-[#1a1a1a] to-[#141414]">
        <Badge variant="success">بعد الفترة التجريبية</Badge>
        <h3 className="text-2xl font-bold text-white mt-3">{monthlyPlan.name}</h3>
        <p className="text-sm text-neutral-400 mt-1">{formatCurrency(monthlyPlan.price)} / {monthlyPlan.period}</p>
        <ul className="mt-4 space-y-2">
          {monthlyPlan.features.map((f) => (
            <li key={f} className="flex items-center gap-2 text-sm text-neutral-300">
              <CheckCircle2 size={16} className="text-green-400 shrink-0" /> {f}
            </li>
          ))}
        </ul>
      </Card>

      {/* Payment */}
      <Card>
        <div className="flex items-center gap-2 mb-2">
          <CreditCard size={18} className="text-neutral-400" />
          <h3 className="font-bold text-white">طريقة الدفع</h3>
        </div>
        <p className="text-sm text-neutral-400">
          الدفع الإلكتروني لسه مش متفعّل. هنبلغك قبل نهاية الفترة التجريبية بوقت كافي وبطرق الدفع المتاحة، ومش هيتم خصم أي مبلغ من غير موافقتك.
        </p>
      </Card>

      {/* Summer course */}
      <Card className="border-amber-500/20 bg-gradient-to-br from-amber-500/5 to-[#141414]">
        <div className="flex items-center gap-3">
          <Sun size={20} className="text-amber-300 shrink-0" />
          <div>
            <h3 className="font-bold text-white">{summerPlan.name}</h3>
            <p className="text-sm text-neutral-400 mt-1">
              8 أسابيع مخصصة لكل طالب حسب نتائج الترم — {formatCurrency(summerPlan.price)}. هيتفتح التسجيل فيه بعد نهاية الترم.
            </p>
          </div>
        </div>
      </Card>

      {/* Invoices */}
      <Card>
        <h3 className="mb-2 font-bold text-white">سجل الفواتير</h3>
        <p className="text-sm text-neutral-500">مفيش فواتير لسه. هتظهر هنا أول ما يبدأ الاشتراك المدفوع.</p>
      </Card>
    </div>
  );
}
