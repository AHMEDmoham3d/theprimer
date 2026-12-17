import { useEffect, useState } from 'react';
import { Wallet, TrendingUp, DollarSign, PiggyBank, Download } from 'lucide-react';
import { Card, StatCard, Badge } from '@/components/ui';
import { formatCurrency } from '@/lib/utils';
import { fetchSchools, fetchStudents } from '@/lib/db';
import type { SchoolRow, StudentRow } from '@/lib/db';
import type { AdminPageProps } from './types';

export function AdminFinance(_props: AdminPageProps) {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [schools, setSchools] = useState<SchoolRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    Promise.all([fetchStudents(), fetchSchools()])
      .then(([st, sc]) => {
        if (!alive) return;
        setStudents(st);
        setSchools(sc);
      })
      .catch(() => undefined)
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const active = students.filter((s) => s.subscription_status === 'active');
  const trial = students.filter((s) => s.subscription_status === 'trial');
  const expired = students.filter((s) => s.subscription_status === 'expired');
  const mrr = active.reduce((a, s) => a + (Number(s.monthly_fee) || 0), 0);
  const referralSchools = schools.filter((s) => s.monthly_referral_fee > 0);
  const totalReferral = referralSchools.reduce((a, s) => a + (Number(s.monthly_referral_fee) || 0), 0);
  const avgFee = active.length ? Math.round(mrr / active.length) : 0;

  const exportCsv = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [
      ['الاسم', 'الصف', 'الحالة', 'الرسوم الشهرية', 'بداية الاشتراك', 'نهاية الاشتراك', 'ولي الأمر', 'هاتف ولي الأمر'],
      ...students.map((s) => [s.name, s.grade, s.subscription_status, s.monthly_fee, s.subscription_start, s.subscription_end_date, s.parent_name, s.parent_phone]),
    ];
    const csv = '\uFEFF' + rows.map((r) => r.map(esc).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'subscriptions.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-white">الإدارة المالية</h2>
        <button className="btn-secondary text-xs" onClick={exportCsv} disabled={!students.length}>
          <Download size={16} /> تصدير الاشتراكات
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
        <StatCard label="إيراد متكرر شهري" value={formatCurrency(mrr)} icon={<Wallet size={20} />} change={`${active.length} مشترك فعال`} trend="up" />
        <StatCard label="عمولات المدارس" value={formatCurrency(totalReferral)} icon={<DollarSign size={20} />} change={`${referralSchools.length} مدرسة`} trend="up" />
        <StatCard label="متوسط الاشتراك" value={formatCurrency(avgFee)} icon={<PiggyBank size={20} />} change="للمشترك الفعال" />
        <StatCard label="اشتراكات منتهية" value={expired.length} icon={<TrendingUp size={20} />} change={`${trial.length} في التجربة`} trend="down" />
      </div>

      <Card>
        <h3 className="mb-4 font-bold text-white">الاشتراكات</h3>
        {loading ? (
          <p className="py-6 text-center text-sm text-neutral-500">جارٍ التحميل...</p>
        ) : students.length === 0 ? (
          <p className="py-6 text-center text-sm text-neutral-500">لا توجد اشتراكات بعد.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead>
                <tr className="border-b border-[#2a2a2a] text-xs text-neutral-500">
                  <th className="pb-3 pr-4 font-medium">الطالب</th>
                  <th className="pb-3 font-medium">الصف</th>
                  <th className="pb-3 font-medium">الحالة</th>
                  <th className="pb-3 font-medium">الرسوم</th>
                  <th className="pb-3 font-medium">ينتهي</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.id} className="border-b border-[#1c1c1c] hover:bg-[#141414] transition">
                    <td className="py-3 pr-4 text-sm font-medium text-white">{s.name}</td>
                    <td className="text-sm text-neutral-300">{s.grade}</td>
                    <td>
                      <Badge variant={s.subscription_status === 'active' ? 'success' : s.subscription_status === 'trial' ? 'warning' : 'neutral'}>
                        {s.subscription_status === 'active' ? 'فعال' : s.subscription_status === 'trial' ? 'تجربة' : 'منتهي'}
                      </Badge>
                    </td>
                    <td className="text-sm text-green-400">{formatCurrency(Number(s.monthly_fee) || 0)}</td>
                    <td className="text-sm text-neutral-400">{s.subscription_end_date ? String(s.subscription_end_date).slice(0, 10) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <h3 className="mb-4 font-bold text-white">عمولات المدارس</h3>
        {referralSchools.length === 0 ? (
          <p className="py-6 text-center text-sm text-neutral-500">لا توجد عمولات مسجّلة.</p>
        ) : (
          <div className="space-y-3">
            {referralSchools.map((school) => (
              <div key={school.id} className="flex items-center gap-3 rounded-xl bg-[#141414] p-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-neutral-800 text-white text-xs font-bold">{school.name[0]}</div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-white truncate">{school.name}</p>
                  <p className="text-xs text-neutral-500">{school.students_count} طالب × {school.referral_per_student} جنيه</p>
                </div>
                <span className="text-sm font-bold text-green-400">{formatCurrency(school.monthly_referral_fee)}</span>
              </div>
            ))}
            <div className="pt-3 border-t border-[#2a2a2a] flex justify-between text-sm">
              <span className="text-neutral-400">إجمالي العمولات الشهرية</span>
              <span className="font-bold text-white">{formatCurrency(totalReferral)}</span>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
