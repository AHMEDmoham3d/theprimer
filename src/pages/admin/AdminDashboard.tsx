import { useEffect, useState } from 'react';
import { Users, School, GraduationCap, Wallet, TrendingUp, Activity, DollarSign, UserCheck, ArrowLeft } from 'lucide-react';
import { Card, StatCard, Badge } from '@/components/ui';
import { formatCurrency } from '@/lib/utils';
import { fetchSchools, fetchStudents, fetchTeachers } from '@/lib/db';
import type { SchoolRow, StudentRow, TeacherRow } from '@/lib/db';
import type { AdminPageProps } from './types';

export function AdminDashboard({ onNavigate }: AdminPageProps) {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [schools, setSchools] = useState<SchoolRow[]>([]);
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    Promise.all([fetchStudents(), fetchSchools(), fetchTeachers()])
      .then(([st, sc, te]) => {
        if (!alive) return;
        setStudents(st);
        setSchools(sc);
        setTeachers(te);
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
  const monthlyRecurring = active.reduce((a, s) => a + (Number(s.monthly_fee) || 0), 0);
  const referral = schools.reduce((a, s) => a + (Number(s.monthly_referral_fee) || 0), 0);
  const today = new Date().toISOString().slice(0, 10);
  const activeToday = students.filter((s) => (s.last_active || '').slice(0, 10) === today).length;
  const monthLabel = new Intl.DateTimeFormat('ar-EG', { month: 'long', year: 'numeric' }).format(new Date());
  const recent = [...students]
    .filter((s) => s.last_active)
    .sort((a, b) => String(b.last_active).localeCompare(String(a.last_active)))
    .slice(0, 8);

  return (
    <div className="space-y-6">
      <Card className="bg-gradient-to-br from-[#181818] to-[#141414]">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-white">لوحة تحكم المدير</h2>
            <p className="text-sm text-neutral-400 mt-1">نظرة شاملة على The Primer — {monthLabel}</p>
          </div>
          <Badge variant="success">{loading ? 'جاري التحميل...' : 'النظام يعمل'}</Badge>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
        <StatCard label="الإيراد الشهري المتكرر" value={formatCurrency(monthlyRecurring)} icon={<DollarSign size={20} />} change={`من ${active.length} اشتراك فعال`} trend="up" />
        <StatCard label="عمولات المدارس" value={formatCurrency(referral)} icon={<Wallet size={20} />} change="شهريًا" trend="up" />
        <StatCard label="إجمالي الطلاب" value={students.length} icon={<Users size={20} />} change={`${active.length} مشترك — ${trial.length} تجربة`} trend="up" />
        <StatCard label="مدارس" value={schools.length} icon={<School size={20} />} change={`${schools.filter((s) => s.contract_status === 'active').length} فعالة`} trend="up" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
        <StatCard label="مدرّسين" value={teachers.length} icon={<GraduationCap size={20} />} />
        <StatCard label="نشطون اليوم" value={activeToday} icon={<Activity size={20} />} />
        <StatCard label="اشتراكات منتهية" value={expired.length} icon={<UserCheck size={20} />} />
        <StatCard label="في فترة تجربة" value={trial.length} icon={<TrendingUp size={20} />} />
      </div>

      <Card>
        <h3 className="mb-4 font-bold text-white">آخر نشاط للطلاب</h3>
        {recent.length === 0 ? (
          <p className="py-6 text-center text-sm text-neutral-500">لا يوجد نشاط مسجّل بعد.</p>
        ) : (
          <div className="space-y-2">
            {recent.map((s) => (
              <div key={s.id} className="flex items-center justify-between rounded-lg bg-[#141414] p-3 text-xs">
                <span className="font-semibold text-white truncate">{s.name}</span>
                <span className="text-neutral-500">{s.grade}</span>
                <span className="text-neutral-500">{String(s.last_active).slice(0, 10)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-bold text-white">المدارس</h3>
          <button onClick={() => onNavigate('schools')} className="text-xs text-neutral-400 hover:text-white">إدارة المدارس</button>
        </div>
        {schools.length === 0 ? (
          <p className="py-6 text-center text-sm text-neutral-500">لم تتم إضافة مدارس بعد.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
            {schools.map((school) => (
              <div key={school.id} className="rounded-xl border border-[#2a2a2a] bg-[#141414] p-4">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-sm font-semibold text-white truncate">{school.name}</h4>
                  <Badge variant={school.contract_status === 'active' ? 'success' : school.contract_status === 'trial' ? 'warning' : 'neutral'}>
                    {school.contract_status === 'active' ? 'فعال' : school.contract_status === 'trial' ? 'تجربة' : 'معلق'}
                  </Badge>
                </div>
                <p className="text-xs text-neutral-500 mb-3">{school.location}</p>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-neutral-400">{school.students_count} طالب</span>
                  <span className="text-neutral-400">{school.teachers_count} مدرّس</span>
                  {school.monthly_referral_fee > 0 && <span className="text-green-400">{formatCurrency(school.monthly_referral_fee)}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
        {[
          { label: 'المستخدمين', icon: Users, page: 'users' },
          { label: 'المدارس', icon: School, page: 'schools' },
          { label: 'التحليلات', icon: TrendingUp, page: 'analytics' },
          { label: 'المالية', icon: Wallet, page: 'finance' },
        ].map((link) => (
          <Card key={link.label} hover onClick={() => onNavigate(link.page)} className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-800 text-white">
              <link.icon size={18} />
            </div>
            <span className="text-sm font-medium text-white">{link.label}</span>
            <ArrowLeft size={16} className="mr-auto text-neutral-500" />
          </Card>
        ))}
      </div>
    </div>
  );
}
