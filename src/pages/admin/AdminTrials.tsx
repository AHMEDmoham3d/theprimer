import { humanError } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  FlaskConical,
  Link2,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Badge, Card, EmptyState } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import type { AdminPageProps } from './types';
import {
  createTrialLesson,
  listTrialLessons,
  revokeTrialLesson,
  type TrialLesson,
} from '@/lib/trialsApi';

const INPUT_CLASS =
  'w-full rounded-lg border border-white/10 bg-[#1c1c1c] px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-emerald-500/60 focus:outline-none';

const STAGES = [
  'الأول الابتدائي',
  'الثاني الابتدائي',
  'الثالث الابتدائي',
  'الرابع الابتدائي',
  'الخامس الابتدائي',
  'السادس الابتدائي',
  'الأول الإعدادي',
  'الثاني الإعدادي',
  'الثالث الإعدادي',
  'الأول الثانوي',
  'الثاني الثانوي',
  'الثالث الثانوي',
];

const CURRICULA = ['المنهج المصري', 'منهج اللغات', 'الأزهر', 'IB', 'أمريكي'];

const STATUS_META: Record<
  TrialLesson['status'],
  { label: string; variant: 'default' | 'success' | 'warning' | 'error' | 'info' | 'neutral' }
> = {
  live: { label: 'لينك جاهز', variant: 'success' },
  active: { label: 'اتفتح وبدأ', variant: 'info' },
  used: { label: 'خلص', variant: 'neutral' },
  revoked: { label: 'ملغي', variant: 'error' },
  failed: { label: 'فشل', variant: 'error' },
};

const TERM_LABEL: Record<TrialLesson['term'], string> = {
  term1: 'الترم الأول',
  term2: 'الترم التاني',
  full: 'السنة كاملة',
};

function money(value: number) {
  if (!value) return '$0';
  return `$${value.toFixed(4)}`;
}

export default function AdminTrials(_props: AdminPageProps) {
  const [lessons, setLessons] = useState<TrialLesson[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [lessonName, setLessonName] = useState('');
  const [lessonContent, setLessonContent] = useState('');
  const [lessonLink, setLessonLink] = useState('');
  const [progress, setProgress] = useState('');
  const [curriculum, setCurriculum] = useState(CURRICULA[0]);
  const [stage, setStage] = useState(STAGES[9]);
  const [term, setTerm] = useState<TrialLesson['term']>('term1');
  const [language, setLanguage] = useState<TrialLesson['language']>('ar');
  const [studentsCount, setStudentsCount] = useState(1);
  const [mode, setMode] = useState<'trial' | 'board'>('trial');
  const [generating, setGenerating] = useState(false);
  const [createdLink, setCreatedLink] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const result = await listTrialLessons();
      setLessons(result.lessons || []);
    } catch (loadError) {
      setError(
        humanError(loadError, 'تعذّر تحميل دروس الترايل.')
      );
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const totalCost = useMemo(
    () => lessons.reduce((sum, lesson) => sum + Number(lesson.cost_usd || 0), 0),
    [lessons]
  );

  const totalTokens = useMemo(
    () => lessons.reduce((sum, lesson) => sum + Number(lesson.tokens_used || 0), 0),
    [lessons]
  );

  const generate = async () => {
    if (!lessonName.trim()) {
      setError('اكتب اسم الدرس الأول.');
      return;
    }

    setGenerating(true);
    setError('');
    setProgress('');
    setNotice('');
    setCreatedLink('');

    try {
      // The board is a delivery mode of the same trial: same single-use link,
      // same spend metering, but the lesson arrives drawn and spoken.
      if (mode === 'board') {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;

        const base = {
          topic: lessonName.trim(),
          // The lesson's own content, when the admin has it: the generator
          // builds on this text instead of guessing from the title.
          lesson_content: lessonContent.trim(),
          lesson_url: lessonLink.trim(),
          students_count: studentsCount,
          // The subject the lesson belongs to travels with it: the generator
          // reads it, and the row keeps it so the lesson can be audited.
          curriculum,
          stage,
          term,
          language,
          audience: `${curriculum} — ${stage} — ${term} — ${language === 'en' ? 'إنجليزي' : 'عربي'}`,
          deliver: true,
        };
        const call = async (body: Record<string, unknown>) => {
          const response = await fetch('/api/board-lesson', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify(body),
          });
          const payload = await response.json().catch(() => null);
          return { ok: response.ok, payload };
        };

        // One part per request: the state under the form says which part is
        // being written and how much has actually arrived, so nobody watches a
        // silent spinner or mistakes a half lesson for a whole one.
        let lessonId = '';
        const done: string[] = [];
        for (let part = 1; part <= 6; part += 1) {
          setProgress(`بنكتب الجزء ${part} من ٦… ${done.length ? `خلص ${done.join('، ')}` : ''}`);
          let attempt = 0;
          let partDone = false;
          while (!partDone && attempt < 4) {
            attempt += 1;
            const { ok, payload } = await call({ ...base, action: 'part', lesson_id: lessonId, part_index: part });
            if (ok && payload?.lesson_id) {
              lessonId = payload.lesson_id;
              done.push(`الجزء ${part}: ${payload.segments} فقرة، ${payload.chars} حرف`);
              setProgress(`خلص الجزء ${part} من ٦ (${payload.segments} فقرة). ${done.join(' | ')}`);
              partDone = true;
            } else if (payload?.retry_after) {
              setProgress(`المزوّد طلب استنى ${payload.retry_after} ثانية قبل الجزء ${part}. محاولة ${attempt} من ٤.`);
              await new Promise(resolve => setTimeout(resolve, Number(payload.retry_after) * 1000));
            } else {
              throw new Error(payload?.error || payload?.detail || 'مش قادر أكتب الجزء.');
            }
          }
          if (!partDone) throw new Error(`الجزء ${part} مكملش بعد ٤ محاولات. جرّب تاني.`);
        }

        setProgress('بنولّد الصوت…');
        const { ok, payload } = await call({ ...base, action: 'finish', lesson_id: lessonId });
        if (!ok || !payload?.link) {
          throw new Error(payload?.error || payload?.detail || 'مش قادر أجهّز اللينك.');
        }

        // A long lesson is voiced in batches, never in one request: keep asking
        // until every line has a voice, and say how far it got. Handing over a
        // half-silent lesson is exactly the bug this replaced.
        let pending = Number(payload.pending) || 0;
        let total = Number(payload.total) || 0;
        const voicedCount = () => `${Math.max(0, total - pending)}/${total}`;

        for (let round = 0; round < 12 && pending > 0; round += 1) {
          setProgress(`بنكمّل الصوت… ${voicedCount()}`);
          const next = await call({ ...base, action: 'voice', lesson_id: payload.lesson_id });
          if (!next.ok || !next.payload) break;
          pending = Number(next.payload.pending) || 0;
          total = Number(next.payload.total) || total;
        }

        setCreatedLink(`${window.location.origin}${payload.link}`);
        setNotice(
          pending > 0
            ? `اللينك جاهز، بس الصوت لسه ناقص: ${voicedCount()}. افتح الدرس وكمّل الصوت قبل ما تبعته.`
            : 'السبورة اتولّدت واللينك جاهز. اللينك بيفتح مرة واحدة بس — انسخه وابعته للطالب.'
        );
        setProgress('');
        setLessonName('');
        return;
      }

      const result = await createTrialLesson({
        lesson_name: lessonName.trim(),
        curriculum,
        stage,
        term,
        language,
        students_count: studentsCount,
      });

      const absolute = `${window.location.origin}${result.link}`;
      setCreatedLink(absolute);
      setNotice(
        'الدرس اتولّد واللينك جاهز. اللينك بيفتح مرة واحدة بس — انسخه وابعته للطالب.'
      );
      setLessonName('');
      await load(true);
    } catch (generateError) {
      setError(
        humanError(generateError, 'تعذّر توليد الدرس.')
      );
    } finally {
      setGenerating(false);
    }
  };

  const copyLink = async (lesson: TrialLesson) => {
    if (!lesson.entry_token) {
      setError('اللينك مش متاح للدرس ده.');
      return;
    }
    const absolute = `${window.location.origin}/trial?t=${lesson.entry_token}`;
    try {
      await navigator.clipboard.writeText(absolute);
      setNotice('اللينك اتنسخ.');
      setCreatedLink(absolute);
    } catch {
      setCreatedLink(absolute);
      setNotice('انسخ اللينك من الصندوق تحت.');
    }
  };

  const revoke = async (lesson: TrialLesson) => {
    if (!window.confirm('تلغي اللينك ده؟ اللي مفتوحش هيتقفل خلاص.')) return;
    try {
      await revokeTrialLesson(lesson.id);
      setNotice('اللينك اتلغى.');
      await load(true);
    } catch (revokeError) {
      setError(
        humanError(revokeError, 'تعذّر إلغاء اللينك.')
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white">ترايل</h2>
          <p className="mt-1 max-w-2xl text-sm text-white/50">
            تولّد درس واحد بمحتوى المنهج، ويطلع لينك بيفتح مرة واحدة بس. الطالب
            بيدخل يلاقي الدرس بيتشرح بالذكاء الاصطناعي بشكل تفاعلي، وفي الآخر
            تقرير بفهمه وإيه اللي محتاج يراجعه. كل التوكنز بتتحسب وتظهر في
            «الفواتير والتكاليف».
          </p>
        </div>
        <div className="flex gap-2">
          <Badge variant="neutral">{lessons.length} درس</Badge>
          <Badge variant="info">{totalTokens.toLocaleString('en-US')} توكن</Badge>
          <Badge variant="warning">{money(totalCost)}</Badge>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
          <CheckCircle2 size={16} />
          {notice}
        </div>
      )}

      {progress && !error && (
        <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-sm text-blue-200">
          {progress}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      <Card>
        <div className="mb-4 flex items-center gap-2 text-sm font-bold text-white">
          <FlaskConical size={16} />
          درس جديد
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="block text-sm text-white/60">
            طريقة التوصيل
            <select
              className={`mt-1 ${INPUT_CLASS}`}
              value={mode}
              onChange={event => setMode(event.target.value as 'trial' | 'board')}
            >
              <option value="trial">درس تفاعلي (أسئلة وتقرير)</option>
              <option value="board">سبورة بصوت ورسم</option>
            </select>
          </label>

          <label className="block text-sm text-white/60">
            اسم الدرس
            <input
              className={`mt-1 ${INPUT_CLASS}`}
              value={lessonName}
              onChange={event => setLessonName(event.target.value)}
              placeholder="مثال: حل المعادلات من الدرجة الأولى"
            />
          </label>

          {mode === 'board' && (
            <>
              <label className="block text-sm text-white/60">
                محتوى الدرس (اختياري) — نص الدرس نفسه
                <textarea
                  className={`mt-1 ${INPUT_CLASS} h-28`}
                  value={lessonContent}
                  onChange={event => setLessonContent(event.target.value)}
                  placeholder="الصق نص الدرس من الكتاب: الحروف المستهدفة، القصة، الأمثلة، التدريبات."
                />
              </label>
              <label className="block text-sm text-white/60">
                أو لينك صفحة الدرس (اختياري)
                <input
                  className={`mt-1 ${INPUT_CLASS}`}
                  value={lessonLink}
                  onChange={event => setLessonLink(event.target.value)}
                  placeholder="https://..."
                />
              </label>
              <p className="text-xs leading-6 text-white/40">
                لو سبقت الخانتين فاضيين، النظام بيدوّر على الدرس في المنهج المسجل. لو مش لاقيه، بيرفض التوليد بدل ما يخترع محتوى.
              </p>
            </>
          )}

          <label className="block text-sm text-white/60">
            المنهج
            <select
              className={`mt-1 ${INPUT_CLASS}`}
              value={curriculum}
              onChange={event => setCurriculum(event.target.value)}
            >
              {CURRICULA.map(item => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm text-white/60">
            المرحلة السنّية
            <select
              className={`mt-1 ${INPUT_CLASS}`}
              value={stage}
              onChange={event => setStage(event.target.value)}
            >
              {STAGES.map(item => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm text-white/60">
            الترم
            <select
              className={`mt-1 ${INPUT_CLASS}`}
              value={term}
              onChange={event => setTerm(event.target.value as TrialLesson['term'])}
            >
              <option value="term1">الترم الأول</option>
              <option value="term2">الترم التاني</option>
              <option value="full">السنة كاملة</option>
            </select>
          </label>

          <label className="block text-sm text-white/60">
            لغة الشرح
            <select
              className={`mt-1 ${INPUT_CLASS}`}
              value={language}
              onChange={event =>
                setLanguage(event.target.value as TrialLesson['language'])
              }
            >
              <option value="ar">عربي</option>
              <option value="en">لغات (إنجليزي)</option>
            </select>
          </label>

          <label className="block text-sm text-white/60">
            الشرح هيتعرض على كام طالب؟
            <select
              className={`mt-1 ${INPUT_CLASS}`}
              value={String(studentsCount)}
              onChange={event => setStudentsCount(Number(event.target.value))}
            >
              <option value="1">طالب واحد</option>
              <option value="2">طالبين</option>
              <option value="3">تلاتة</option>
              <option value="4">أربعة</option>
              <option value="5">خمسة</option>
              <option value="8">أكتر من ٥ — عرض قدام فصل</option>
            </select>
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-white/35">
            التوليد بيستهلك توكنز من موديل الشات، والتكلفة بتتسجل على الدرس.
          </p>
          <button
            type="button"
            onClick={() => void generate()}
            disabled={generating}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-black disabled:opacity-50"
          >
            {generating ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Sparkles size={16} />
            )}
            {generating ? 'بيولّد الدرس...' : 'ولّد الدرس واللينك'}
          </button>
        </div>

        {createdLink && (
          <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
            <div className="mb-1 flex items-center gap-2 text-xs text-emerald-300">
              <Link2 size={14} />
              لينك مرة واحدة
            </div>
            <input
              readOnly
              value={createdLink}
              onFocus={event => event.currentTarget.select()}
              className={`${INPUT_CLASS} font-mono text-xs`}
            />
          </div>
        )}
      </Card>

      <div>
        <div className="mb-2 text-sm font-bold text-white">دروس الترايل</div>
        {loading ? (
          <Card>
            <div className="flex items-center gap-2 text-sm text-white/50">
              <Loader2 size={16} className="animate-spin" />
              بيحمّل...
            </div>
          </Card>
        ) : lessons.length === 0 ? (
          <EmptyState
            icon={<FlaskConical size={28} />}
            title="مفيش دروس ترايل لسه"
            description="ولّد أول درس من الفورم فوق، وهيطلع لك لينك بيفتح مرة واحدة."
          />
        ) : (
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[820px] text-right text-xs">
              <thead className="text-white/40">
                <tr>
                  <th className="px-3 py-3 font-normal">الدرس</th>
                  <th className="px-3 py-3 font-normal">المنهج / المرحلة</th>
                  <th className="px-3 py-3 font-normal">الترم</th>
                  <th className="px-3 py-3 font-normal">طلاب</th>
                  <th className="px-3 py-3 font-normal">مدة</th>
                  <th className="px-3 py-3 font-normal">الحالة</th>
                  <th className="px-3 py-3 font-normal">توكنز</th>
                  <th className="px-3 py-3 font-normal">تكلفة</th>
                  <th className="px-3 py-3 font-normal">لينك</th>
                  <th className="px-3 py-3 font-normal">إلغاء</th>
                </tr>
              </thead>
              <tbody>
                {lessons.map(lesson => {
                  const meta = STATUS_META[lesson.status] || STATUS_META.live;
                  return (
                    <tr key={lesson.id} className="border-t border-white/5">
                      <td className="px-3 py-3 text-white/80">
                        {lesson.lesson_name}
                        {lesson.language === 'en' ? ' (لغات)' : ''}
                      </td>
                      <td className="px-3 py-3 text-white/50">
                        {[lesson.curriculum, lesson.stage].filter(Boolean).join(' · ')}
                      </td>
                      <td className="px-3 py-3 text-white/50">
                        {TERM_LABEL[lesson.term]}
                      </td>
                      <td className="px-3 py-3 text-white/50">
                        {lesson.students_count}
                      </td>
                      <td className="px-3 py-3 text-white/50">
                        {lesson.estimated_minutes ? `${lesson.estimated_minutes} د` : '—'}
                      </td>
                      <td className="px-3 py-3">
                        <Badge variant={meta.variant}>{meta.label}</Badge>
                      </td>
                      <td className="px-3 py-3 text-white/50">
                        {Number(lesson.tokens_used || 0).toLocaleString('en-US')}
                      </td>
                      <td className="px-3 py-3 text-white/50">
                        {money(Number(lesson.cost_usd || 0))}
                      </td>
                      <td className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => void copyLink(lesson)}
                          disabled={!lesson.entry_token || lesson.status === 'revoked'}
                          className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-white/60 disabled:opacity-40"
                        >
                          <Copy size={12} />
                          نسخ
                        </button>
                      </td>
                      <td className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => void revoke(lesson)}
                          disabled={
                            lesson.status === 'revoked' || lesson.status === 'used'
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-red-500/20 px-2 py-1 text-red-300 disabled:opacity-30"
                        >
                          <Trash2 size={12} />
                          إلغاء
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        )}
      </div>
    </div>
  );
}
