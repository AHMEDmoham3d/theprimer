import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, DollarSign, Download, Loader2, Printer, Receipt, Volume2, Zap } from 'lucide-react';

import { supabase } from '@/lib/supabase';
import {
  CHAT_RATE,
  TTS_RATE,
  VERDICT_LABEL,
  byDay,
  bySubject,
  byStudent,
  byType,
  inMonth,
  money,
  monthLabel,
  monthsIn,
  monthOf,
  toBillingRow,
  toCsv,
  tokensText,
  totalsOf,
  whenText,
  type BillingRow,
  type PublishedRate,
  type UsageLog,
} from '@/lib/billing';
import type { AdminPageProps } from './types';
import { humanError } from '@/lib/errors';

// What the app actually recorded. The page reports and calculates; it does not
// charge anything and has no payment step.
type CacheFacts =
  | { state: 'ready'; lines: number; bytes: number; lastAt: string | null }
  | { state: 'unavailable'; reason: string };

type Load = {
  rows: UsageLog[];
  cache: CacheFacts;
};

const LOG_LIMIT = 2000;

async function loadUsage(): Promise<Load> {
  const { data, error } = await supabase
    .from('api_usage_logs')
    .select('id,student_id,student_name,interaction_type,subject,tokens_used,cost_usd,model,created_at')
    .order('created_at', { ascending: false })
    .limit(LOG_LIMIT);

  if (error) throw new Error(error.message);

  const rows = (data ?? []) as UsageLog[];

  // The audio cache is locked to the service role, so the browser may be told
  // "no". That is a fact about the page, not a zero, and it is shown as such.
  let cache: CacheFacts;

  try {
    const { data: cached, error: cacheError } = await supabase
      .from('tts_audio_cache')
      .select('id,byte_size,created_at')
      .limit(5000);

    if (cacheError) {
      cache = { state: 'unavailable', reason: cacheError.message };
    } else {
      const list = (cached ?? []) as { id: string; byte_size: number; created_at: string }[];

      // Row-level security gives the browser an empty list whether the table is
      // empty or closed to it, and those mean opposite things. A zero here would
      // read as "the cache is empty" when it may be full, so it is reported as
      // unavailable instead.
      cache =
        list.length === 0
          ? { state: 'unavailable', reason: 'الجدول مقفول للقراءة من المتصفح' }
          : {
              state: 'ready',
              lines: list.length,
              bytes: list.reduce((sum, row) => sum + (Number(row.byte_size) || 0), 0),
              lastAt: list.map((row) => row.created_at).sort().pop() ?? null,
            };
    }
  } catch (err) {
    cache = { state: 'unavailable', reason: humanError(err, 'القراءة فشلت') };
  }

  return { rows, cache };
}

function RateBlock({ rate }: { rate: PublishedRate }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <p className="text-sm font-bold text-white">{rate.label}</p>
      <p className="mt-0.5 font-mono text-[11px] text-neutral-500">{rate.model}</p>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <p className="text-[11px] text-neutral-400">إدخال / مليون توكن</p>
          <p className="font-mono text-lg font-bold text-emerald-400">${rate.inputPerM.toFixed(2)}</p>
        </div>
        <div>
          <p className="text-[11px] text-neutral-400">إخراج / مليون توكن</p>
          <p className="font-mono text-lg font-bold text-emerald-400">${rate.outputPerM.toFixed(2)}</p>
        </div>
      </div>

      <a
        href={rate.source}
        target="_blank"
        rel="noreferrer"
        className="mt-3 block truncate font-mono text-[11px] text-sky-400 underline decoration-dotted"
      >
        المصدر: {rate.source}
      </a>

      {rate.note && <p className="mt-1 text-[11px] text-amber-300/80">{rate.note}</p>}
    </div>
  );
}

function Unavailable({ reason }: { reason: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-amber-300/80">
      <AlertTriangle size={11} />
      غير متاح
      <span className="text-neutral-500">({reason})</span>
    </span>
  );
}

export function AdminBilling(_props: AdminPageProps) {
  const [data, setData] = useState<Load | null>(null);
  const [error, setError] = useState('');
  const [month, setMonth] = useState('');
  const [loading, setLoading] = useState(true);

  const reload = useCallback(() => {
    setLoading(true);
    setError('');
    loadUsage()
      .then((load) => {
        setData(load);
        const months = monthsIn(load.rows);
        setMonth((current) => current || months[0] || monthOf(new Date().toISOString()));
      })
      .catch((err: unknown) => setError(humanError(err, 'مش قادر أقرا سجل الاستخدام')))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const months = useMemo(() => (data ? monthsIn(data.rows) : []), [data]);

  const rows = useMemo<BillingRow[]>(() => {
    if (!data) return [];
    return inMonth(data.rows, month).map((log) => toBillingRow(log));
  }, [data, month]);

  const totals = useMemo(() => totalsOf(rows), [rows]);
  const subjects = useMemo(() => bySubject(rows), [rows]);
  const students = useMemo(() => byStudent(rows), [rows]);
  const days = useMemo(() => byDay(rows), [rows]);
  const types = useMemo(() => byType(rows), [rows]);

  const exportCsv = () => {
    const csv = toCsv(rows);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `theprimer-usage-${month || 'all'}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const peakDay = days.reduce((max, day) => Math.max(max, day.recorded), 0);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 size={24} className="animate-spin text-neutral-500" />
      </div>
    );
  }

  return (
    <div className="billing-page space-y-5">
      <style>{`
        @media print {
          /* The app around the page is dark; a printed invoice has to be white,
             and the table has to fit the paper instead of running off it. */
          html, body, body div, body main, body header, body nav, body aside {
            background: #fff !important;
          }
          /* Chrome drops background paint in print by default, which emptied the
             daily bars and flattened the verdict chips. */
          .billing-page,
          .billing-page * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print { display: none !important; }
          .billing-page { color: #111 !important; }
          .billing-page .print-surface { background: #fff !important; border-color: #d4d4d4 !important; }
          .billing-page .print-ink { color: #111 !important; }
          .billing-page .print-muted { color: #555 !important; }
          .billing-page .print-accent { color: #1d4ed8 !important; }
          .billing-page .overflow-x-auto { overflow: visible !important; }
          .billing-page table { min-width: 0 !important; width: 100% !important; font-size: 8px !important; }
          .billing-page table th, .billing-page table td { padding: 2px 3px !important; }
          .billing-page .truncate {
            white-space: normal !important;
            overflow: visible !important;
            text-overflow: clip !important;
          }
          /* A long unbreakable name overflowed its cell into the next column. */
          .billing-page table th,
          .billing-page table td { overflow-wrap: anywhere; word-break: break-word; }
          .billing-page thead { display: table-header-group; }
          .billing-page tr { page-break-inside: avoid; }
          @page { size: A4; margin: 10mm; }
        }
      `}</style>

      {/* Header */}
      <div className="print-surface rounded-2xl border border-white/10 bg-gradient-to-br from-[#181818] to-[#141414] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/10">
              <Receipt size={24} className="text-emerald-400" />
            </div>
            <div>
              <h2 className="print-ink text-xl font-bold text-white">الفواتير والتكاليف</h2>
              <p className="print-muted mt-1 text-sm text-neutral-400">
                تكلفة تشغيل المدرس الذكي على حسابه — الصفحة بتحسب وبتعرض، مش بتحصّل ولا بتخصم.
              </p>
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <select
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              className="rounded-lg border border-white/10 bg-[#1c1c1c] px-3 py-2 text-sm text-white"
            >
              {(months.length > 0 ? months : [month]).map((value) => (
                <option key={value} value={value}>
                  {monthLabel(value)}
                </option>
              ))}
            </select>

            <button
              onClick={exportCsv}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white transition hover:bg-white/10"
            >
              <Download size={15} />
              تنزيل CSV
            </button>

            <button
              onClick={() => window.print()}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white transition hover:bg-white/10"
            >
              <Printer size={15} />
              طباعة / PDF
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          مش قادر أقرا سجل الاستخدام: {error}
        </div>
      )}

      {/* Rates */}
      <div className="print-surface rounded-2xl border border-white/10 bg-[#141414] p-5">
        <h3 className="print-ink mb-1 font-bold text-white">الأسعار المطبقة ومصدرها</h3>
        <p className="print-muted mb-4 text-xs text-neutral-400">
          كل رقم في الصفحة محسوب من السجلات الفعلية بالسعر المنشور اللي تحت، واللينك جنبه عشان تراجعه بنفسك.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <RateBlock rate={CHAT_RATE} />
          <RateBlock rate={TTS_RATE} />
        </div>
      </div>

      {/* Totals */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'المسجل في الشهر', value: money(totals.recorded), hint: `${totals.count} طلب`, icon: DollarSign },
          {
            label: 'المحسوب بالسعر المنشور',
            value: `<ltr>${money(totals.floor, 4)} – ${money(totals.ceiling, 4)}</ltr>`,
            hint: 'النطاق بين إدخال كامل وإخراج كامل',
            icon: Zap,
          },
          { label: 'إجمالي التوكنز', value: tokensText(totals.tokens), hint: 'إدخال + إخراج', icon: Receipt },
          {
            label: 'متوسط الطلب',
            value: totals.count > 0 ? tokensText(totals.tokens / totals.count) : '—',
            hint: 'توكن للطلب',
            icon: Receipt,
          },
        ].map((stat) => (
          <div key={stat.label} className="print-surface rounded-2xl border border-white/10 bg-[#141414] p-4">
            <div className="flex items-center justify-between">
              <p className="print-muted text-xs text-neutral-400">{stat.label}</p>
              <stat.icon size={16} className="print-muted text-neutral-500" />
            </div>
            <p className="print-ink mt-2 font-mono text-lg font-bold text-white">
              {stat.value.startsWith('<ltr>') ? (
                <span dir="ltr" className="inline-block">
                  {stat.value.replace('<ltr>', '').replace('</ltr>', '')}
                </span>
              ) : (
                stat.value
              )}
            </p>
            <p className="print-muted mt-1 text-[11px] text-neutral-500">{stat.hint}</p>
          </div>
        ))}
      </div>

      {totals.belowFloor > 0 && (
        <div className="print-surface rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
          <p className="print-ink flex items-center gap-2 text-sm font-bold text-amber-300">
            <AlertTriangle size={16} />
            {totals.belowFloor} طلب مسجل بسعر أقدم من السعر المنشور
          </p>
          <p className="print-muted mt-1 text-xs leading-6 text-amber-200/80">
            السجل ده اتحسب قبل تصحيح السعر في الكود (كان $0.15/$0.75 للمليون بدل $0.33/$0.71)، فتكلفته المسجلة أقل من
            حقيقته. الأرقام القديمة متسابة زي ما اتسجلت ومش بتعاد تسعيرها من غير علمك، والفرق ظاهر في عمود «النطاق
            المنشور» جنب كل سطر.
          </p>
        </div>
      )}

      {/* Per call */}
      <div className="print-surface overflow-hidden rounded-2xl border border-white/10 bg-[#141414]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-5 py-3">
          <h3 className="print-ink font-bold text-white">حساب كل طلب</h3>
          <p className="print-muted text-[11px] text-neutral-500">
            السجل بيحفظ إجمالي التوكنز بس، مش تقسيم إدخال/إخراج، عشان كده السعر المنشور بيطلع نطاق مش رقم واحد.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-right text-xs">
            <thead className="bg-white/[0.03] text-neutral-400">
              <tr>
                <th className="px-3 py-2 font-medium">الوقت</th>
                <th className="px-3 py-2 font-medium">الطالب</th>
                <th className="px-3 py-2 font-medium">المادة</th>
                <th className="px-3 py-2 font-medium">توكنز إدخال</th>
                <th className="px-3 py-2 font-medium">توكنز إخراج</th>
                <th className="px-3 py-2 font-medium">إجمالي التوكنز</th>
                <th className="px-3 py-2 font-medium">السعر المطبق / مليون</th>
                <th className="px-3 py-2 font-medium">المسجل</th>
                <th className="px-3 py-2 font-medium">النطاق المنشور</th>
                <th className="px-3 py-2 font-medium">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {rows.map((row) => (
                <tr key={row.id} className="print-ink text-white/90">
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-neutral-400">
                    {whenText(row.created_at)}
                  </td>
                  <td className="px-3 py-2">{row.student_name || '—'}</td>
                  <td className="max-w-[160px] truncate px-3 py-2 text-neutral-300">{row.subject || 'بدون مادة'}</td>
                  <td className="px-3 py-2 text-[11px] text-neutral-500">غير متاح</td>
                  <td className="px-3 py-2 text-[11px] text-neutral-500">غير متاح</td>
                  <td className="px-3 py-2 font-mono">{tokensText(row.tokens)}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-neutral-300">
                    ${row.perMillion.toFixed(3)}
                  </td>
                  <td className="px-3 py-2 font-mono text-emerald-400">{row.recorded.toFixed(5)}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-neutral-400">
                    <span dir="ltr" className="inline-block">
                      {row.floor.toFixed(5)} – {row.ceiling.toFixed(5)}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={
                        row.verdict === 'in_range'
                          ? 'rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-400'
                          : 'rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300'
                      }
                    >
                      {VERDICT_LABEL[row.verdict]}
                    </span>
                  </td>
                </tr>
              ))}

              {rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-3 py-8 text-center text-neutral-500">
                    مفيش استهلاك مسجل في {month ? monthLabel(month) : 'الشهر ده'}
                  </td>
                </tr>
              )}
            </tbody>

            {rows.length > 0 && (
              <tfoot className="bg-white/[0.03] font-bold">
                <tr className="print-ink text-white">
                  <td className="px-3 py-2" colSpan={5}>
                    الإجمالي ({totals.count} طلب)
                  </td>
                  <td className="px-3 py-2 font-mono">{tokensText(totals.tokens)}</td>
                  <td className="px-3 py-2" />
                  <td className="px-3 py-2 font-mono text-emerald-400">{totals.recorded.toFixed(5)}</td>
                  <td className="px-3 py-2 font-mono text-[11px]">
                    <span dir="ltr" className="inline-block">
                      {totals.floor.toFixed(5)} – {totals.ceiling.toFixed(5)}
                    </span>
                  </td>
                  <td className="px-3 py-2" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Breakdowns */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="print-surface rounded-2xl border border-white/10 bg-[#141414] p-5">
          <h3 className="print-ink mb-3 font-bold text-white">تكلفة كل مادة</h3>
          <p className="print-muted mb-3 text-[11px] leading-5 text-neutral-500">
            السجل بيحفظ المادة بس، مش اسم الدرس. تكلفة الدرس الواحد: <Unavailable reason="السجل مافيهوش معرّف الدرس" />
          </p>
          {subjects.length === 0 ? (
            <p className="text-xs text-neutral-500">مفيش بيانات</p>
          ) : (
            <table className="w-full text-right text-xs">
              <thead className="text-neutral-500">
                <tr>
                  <th className="pb-2 font-medium">المادة</th>
                  <th className="pb-2 font-medium">طلبات</th>
                  <th className="pb-2 font-medium">توكنز</th>
                  <th className="pb-2 font-medium">المسجل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {subjects.map((group) => (
                  <tr key={group.key} className="print-ink text-white/90">
                    <td className="max-w-[180px] truncate py-2">{group.label}</td>
                    <td className="py-2 font-mono text-neutral-400">{group.count}</td>
                    <td className="py-2 font-mono text-neutral-400">{tokensText(group.tokens)}</td>
                    <td className="py-2 font-mono text-emerald-400">{group.recorded.toFixed(5)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="print-surface rounded-2xl border border-white/10 bg-[#141414] p-5">
          <h3 className="print-ink mb-3 font-bold text-white">تكلفة كل طالب</h3>
          {students.length === 0 ? (
            <p className="text-xs text-neutral-500">مفيش بيانات</p>
          ) : (
            <table className="w-full text-right text-xs">
              <thead className="text-neutral-500">
                <tr>
                  <th className="pb-2 font-medium">الطالب</th>
                  <th className="pb-2 font-medium">طلبات</th>
                  <th className="pb-2 font-medium">توكنز</th>
                  <th className="pb-2 font-medium">المسجل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {students.map((group) => (
                  <tr key={group.key} className="print-ink text-white/90">
                    <td className="max-w-[180px] truncate py-2">{group.label}</td>
                    <td className="py-2 font-mono text-neutral-400">{group.count}</td>
                    <td className="py-2 font-mono text-neutral-400">{tokensText(group.tokens)}</td>
                    <td className="py-2 font-mono text-emerald-400">{group.recorded.toFixed(5)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Days + types */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="print-surface rounded-2xl border border-white/10 bg-[#141414] p-5">
          <h3 className="print-ink mb-4 font-bold text-white">الاستهلاك اليومي</h3>
          {days.length === 0 ? (
            <p className="text-xs text-neutral-500">مفيش بيانات</p>
          ) : (
            <div className="flex h-36 items-end gap-2">
              {days.map((day) => (
                <div key={day.key} className="flex flex-1 flex-col items-center gap-1">
                  <div className="flex w-full items-end justify-center" style={{ height: '110px' }}>
                    <svg
                      width="34"
                      height="110"
                      viewBox="0 0 34 110"
                      role="img"
                      aria-label={`${day.label}: ${money(day.recorded)}`}
                      className="w-full max-w-[34px]"
                    >
                      <rect
                        x="0"
                        y={110 - Math.max((peakDay > 0 ? day.recorded / peakDay : 0) * 110, 3)}
                        width="34"
                        height={Math.max((peakDay > 0 ? day.recorded / peakDay : 0) * 110, 3)}
                        rx="3"
                        fill="#10b981"
                      >
                        <title>{`${day.label}: ${money(day.recorded)} — ${day.count} طلب`}</title>
                      </rect>
                    </svg>
                  </div>
                  <span className="font-mono text-[9px] text-neutral-500">{day.key.slice(5)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="print-surface rounded-2xl border border-white/10 bg-[#141414] p-5">
          <h3 className="print-ink mb-3 font-bold text-white">حسب نوع الطلب</h3>
          <table className="w-full text-right text-xs">
            <thead className="text-neutral-500">
              <tr>
                <th className="pb-2 font-medium">النوع</th>
                <th className="pb-2 font-medium">طلبات</th>
                <th className="pb-2 font-medium">المسجل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {types.map((group) => (
                <tr key={group.key} className="print-ink text-white/90">
                  <td className="py-2 font-mono text-[11px]">{group.label}</td>
                  <td className="py-2 font-mono text-neutral-400">{group.count}</td>
                  <td className="py-2 font-mono text-emerald-400">{group.recorded.toFixed(5)}</td>
                </tr>
              ))}
              {types.length === 0 && (
                <tr>
                  <td colSpan={3} className="py-4 text-center text-neutral-500">
                    مفيش بيانات
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audio cache */}
      <div className="print-surface rounded-2xl border border-white/10 bg-[#141414] p-5">
        <div className="mb-2 flex items-center gap-2">
          <Volume2 size={16} className="text-sky-400" />
          <h3 className="print-ink font-bold text-white">كاش الصوت</h3>
        </div>

        {data?.cache.state === 'ready' ? (
          <div className="space-y-2 text-xs">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <p className="print-muted text-neutral-400">جمل محفوظة</p>
                <p className="print-ink font-mono text-lg font-bold text-white">{tokensText(data.cache.lines)}</p>
              </div>
              <div>
                <p className="print-muted text-neutral-400">حجم الصوت المحفوظ</p>
                <p className="print-ink font-mono text-lg font-bold text-white">
                  {(data.cache.bytes / 1024 / 1024).toFixed(2)} MB
                </p>
              </div>
              <div>
                <p className="print-muted text-neutral-400">آخر جملة اتخزنت</p>
                <p className="print-ink font-mono text-sm text-white">
                  {data.cache.lastAt ? whenText(data.cache.lastAt) : '—'}
                </p>
              </div>
            </div>

            <p className="print-muted leading-6 text-neutral-400">
              التوفير من الكاش: <Unavailable reason="الجدول بيحفظ كل جملة مرة واحدة، ومفيش عدّاد لعدد مرات التشغيل" /> —
              عشان نحسب التوفير الحقيقي محتاجين عدّاد مرات لكل جملة، ولما يتسجل هيتحسب هنا.
            </p>
          </div>
        ) : (
          <div className="text-xs">
            <p className="print-ink text-white/80">
              جمل الصوت المحفوظة: <Unavailable reason={data?.cache.state === 'unavailable' ? data.cache.reason : 'مش متاح'} />
            </p>
            <p className="print-muted mt-2 leading-6 text-neutral-400">
              جدول كاش الصوت مقفول للقراءة من المتصفح بالتصميم (الـ API بس اللي بيقراه)، فالصفحة بتقول «غير متاح» بدل ما
              تعرض صفر. لو عايز الرقم هنا، الطريق هو endpoint صغير بيرجّع الإحصائية دي.
            </p>
          </div>
        )}
      </div>

      <p className="print-muted px-1 text-[11px] leading-6 text-neutral-500">
        الأرقام دي كلها من سجلات الاستخدام الفعلية في قاعدة البيانات. الصفحة بتحسب وبتعرض وبتطبع وتنزّل CSV؛ مفيش دفع ولا
        شحن ولا خصم من أي حد. أي رقم مش ممكن استخراجه من السجلات مكتوب جنبه «غير متاح».
      </p>
    </div>
  );
}
