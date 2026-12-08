import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Send,
  Sparkles,
  Target,
  TriangleAlert,
} from 'lucide-react';
import {
  finishTrial,
  openTrial,
  resumeTrial,
  sendTrialMessage,
  type TrialLesson,
  type TrialMessage,
  type TrialReport,
  type TrialState,
} from '@/lib/trialsApi';
import { BrandMark } from '@/components/BrandMark';

type Phase = 'loading' | 'live' | 'report' | 'closed' | 'error';

export default function TrialSession() {
  const entryToken = useMemo(
    () => new URLSearchParams(window.location.search).get('t') || '',
    []
  );
  const storageKey = `yp_trial_${entryToken}`;

  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [lesson, setLesson] = useState<TrialLesson | null>(null);
  const [messages, setMessages] = useState<TrialMessage[]>([]);
  const [state, setState] = useState<TrialState>({});
  const [report, setReport] = useState<TrialReport | null>(null);
  const [sessionToken, setSessionToken] = useState('');
  const [turns, setTurns] = useState(0);
  const [maxTurns, setMaxTurns] = useState(40);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const goHome = useCallback(() => {
    window.location.href = '/';
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      if (!entryToken) {
        setError('اللينك ناقص.');
        setPhase('error');
        return;
      }

      const stored = window.localStorage.getItem(storageKey);

      try {
        if (stored) {
          const resumed = await resumeTrial(stored);
          if (cancelled) return;

          if ('finished' in resumed && resumed.finished) {
            window.localStorage.removeItem(storageKey);
            setReport(resumed.report);
            setPhase('report');
            return;
          }

          if ('lesson' in resumed) {
            setSessionToken(stored);
            setLesson(resumed.lesson);
            setMessages(resumed.messages);
            setState(resumed.state || {});
            setTurns(resumed.turns);
            setMaxTurns(resumed.max_turns);
            setPhase('live');
            return;
          }
        }

        const opened = await openTrial(entryToken);
        if (cancelled) return;

        window.localStorage.setItem(storageKey, opened.session_token);
        setSessionToken(opened.session_token);
        setLesson(opened.lesson);
        setMessages(opened.messages);
        setState(opened.state || {});
        setTurns(opened.turns);
        setMaxTurns(opened.max_turns);
        setPhase('live');
      } catch (bootError) {
        if (cancelled) return;

        if (stored) {
          window.localStorage.removeItem(storageKey);
        }

        const redirect = (bootError as Error & { redirect?: string }).redirect;
        setError(
          bootError instanceof Error ? bootError.message : 'اللينك مش شغال.'
        );
        setPhase(redirect ? 'closed' : 'error');
      }
    }

    void boot();

    return () => {
      cancelled = true;
    };
  }, [entryToken, storageKey]);

  useEffect(() => {
    if (phase === 'closed') {
      const timer = window.setTimeout(goHome, 4000);
      return () => window.clearTimeout(timer);
    }
    if (phase === 'report') {
      const timer = window.setTimeout(goHome, 45000);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [phase, goHome]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const understanding = Math.max(
    0,
    Math.min(100, Math.round(Number(state.understanding) || 0))
  );

  const send = async () => {
    const text = draft.trim();
    if (!text || sending || !sessionToken) return;

    setSending(true);
    setDraft('');
    setMessages(previous => [...previous, { role: 'user', content: text }]);

    try {
      const result = await sendTrialMessage(sessionToken, text);

      if (result.finished && result.report) {
        window.localStorage.removeItem(storageKey);
        setReport(result.report);
        setPhase('report');
        return;
      }

      if (result.reply) {
        setMessages(previous => [
          ...previous,
          { role: 'assistant', content: result.reply as string },
        ]);
      }

      if (result.state) setState(result.state);
      if (typeof result.turns === 'number') setTurns(result.turns);
      if (typeof result.max_turns === 'number') setMaxTurns(result.max_turns);

      if (result.capped) {
        setError(result.message || 'الجلسة وصلت لآخرها. اطلع التقرير.');
      }
    } catch (sendError) {
      setError(
        sendError instanceof Error ? sendError.message : 'مش قادر أبعت ردك.'
      );
      setMessages(previous => previous.slice(0, -1));
      setDraft(text);
    } finally {
      setSending(false);
    }
  };

  const finish = async () => {
    if (!sessionToken || finishing) return;
    setFinishing(true);
    setError('');
    try {
      const result = await finishTrial(sessionToken);
      window.localStorage.removeItem(storageKey);
      setReport(result.report);
      setPhase('report');
    } catch (finishError) {
      setError(
        finishError instanceof Error ? finishError.message : 'تعذّر إخراج التقرير.'
      );
    } finally {
      setFinishing(false);
    }
  };

  if (phase === 'loading') {
    return (
      <main
        dir="rtl"
        className="flex min-h-screen items-center justify-center bg-[#090909] text-white"
      >
        <div className="text-center">
          <Loader2 className="mx-auto mb-4 animate-spin text-emerald-400" size={28} />
          <p className="text-sm text-white/60">بنجهّز الدرس...</p>
        </div>
      </main>
    );
  }

  if (phase === 'closed' || phase === 'error') {
    return (
      <main
        dir="rtl"
        className="flex min-h-screen items-center justify-center bg-[#090909] px-6 text-white"
      >
        <div className="max-w-md text-center">
          <TriangleAlert className="mx-auto mb-4 text-amber-400" size={30} />
          <h1 className="mb-2 text-lg font-bold">اللينك مش متاح</h1>
          <p className="mb-6 text-sm text-white/60">{error}</p>
          <button
            type="button"
            onClick={goHome}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-black"
          >
            رجوع للموقع
          </button>
        </div>
      </main>
    );
  }

  if (phase === 'report' && report) {
    return (
      <main
        dir="rtl"
        className="min-h-screen bg-[#090909] px-4 py-10 text-white"
      >
        <div className="mx-auto max-w-2xl">
          <div className="mb-6 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BrandMark size={28} />
              <span className="text-sm font-bold">Your prime</span>
            </div>
            <span className="text-xs text-white/40">تقرير الجلسة</span>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#111] p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs text-white/40">نسبة الفهم</div>
                <div className="text-4xl font-bold text-emerald-400">
                  {report.understanding_percent}%
                </div>
              </div>
              <div className="text-left">
                <div className="text-xs text-white/40">التقدير</div>
                <div className="text-lg font-bold">{report.level}</div>
              </div>
            </div>

            <div className="mt-6 grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
                <div className="mb-2 flex items-center gap-2 text-sm font-bold text-emerald-300">
                  <CheckCircle2 size={16} />
                  فهمه كويس
                </div>
                <ul className="space-y-1 text-sm text-white/70">
                  {(report.mastered.length ? report.mastered : ['—']).map(item => (
                    <li key={item}>• {item}</li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
                <div className="mb-2 flex items-center gap-2 text-sm font-bold text-amber-300">
                  <Target size={16} />
                  محتاج يراجعه
                </div>
                <ul className="space-y-1 text-sm text-white/70">
                  {(report.needs_review.length
                    ? report.needs_review
                    : ['مفيش نقط ضعف واضحة']
                  ).map(item => (
                    <li key={item}>• {item}</li>
                  ))}
                </ul>
              </div>
            </div>

            {report.advice && (
              <p className="mt-5 rounded-xl bg-white/5 p-4 text-sm leading-relaxed text-white/70">
                {report.advice}
              </p>
            )}

            {report.next_lesson && (
              <p className="mt-3 text-xs text-white/40">
                الدرس اللي بعده: {report.next_lesson}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={goHome}
            className="mt-6 inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-black"
          >
            <ArrowLeft size={16} />
            رجوع للموقع
          </button>
        </div>
      </main>
    );
  }

  return (
    <main dir="rtl" className="min-h-screen bg-[#090909] text-white">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 px-4 py-3">
        <div className="flex items-center gap-2">
          <BrandMark size={26} />
          <span className="text-sm font-bold">Your prime</span>
          <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
            جلسة تجربة
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs text-white/40">
          <span>{lesson?.students_count} طالب</span>
          <span>
            {turns} / {maxTurns} خطوة
          </span>
          <button
            type="button"
            onClick={() => void finish()}
            disabled={finishing}
            className="rounded-lg border border-white/15 px-3 py-1.5 text-white/70 disabled:opacity-50"
          >
            {finishing ? 'بيطلع التقرير...' : 'اطلع التقرير'}
          </button>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-4 px-4 py-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="flex min-h-[70vh] flex-col rounded-2xl border border-white/10 bg-[#0f0f0f]">
          <div className="border-b border-white/5 px-4 py-3">
            <div className="text-sm font-bold">
              {lesson?.title || lesson?.lesson_name}
            </div>
            <div className="mt-0.5 text-[11px] text-white/40">
              {[lesson?.curriculum, lesson?.stage].filter(Boolean).join(' · ')}
            </div>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {messages.map((message, index) => (
              <div
                key={`${index}-${message.role}`}
                className={
                  message.role === 'user'
                    ? 'flex justify-start'
                    : 'flex justify-end'
                }
              >
                <div
                  className={
                    message.role === 'user'
                      ? 'max-w-[85%] rounded-2xl rounded-ss-sm bg-white/10 px-4 py-2.5 text-sm leading-relaxed text-white/85'
                      : 'max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-se-sm border border-emerald-500/20 bg-emerald-500/[0.07] px-4 py-2.5 text-sm leading-relaxed text-white/90'
                  }
                >
                  {message.content}
                </div>
              </div>
            ))}
            {sending && (
              <div className="flex justify-end">
                <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.07] px-4 py-2.5 text-sm text-white/60">
                  <Loader2 size={14} className="animate-spin" />
                  بيفكر...
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {error && (
            <div className="mx-4 mb-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              {error}
            </div>
          )}

          <form
            className="flex items-end gap-2 border-t border-white/5 p-3"
            onSubmit={event => {
              event.preventDefault();
              void send();
            }}
          >
            <textarea
              value={draft}
              onChange={event => setDraft(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void send();
                }
              }}
              rows={2}
              placeholder="اكتب إجابتك أو سؤالك..."
              className="flex-1 resize-none rounded-xl border border-white/10 bg-[#1a1a1a] px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-emerald-500/60 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-black disabled:opacity-40"
            >
              <Send size={16} />
              ابعت
            </button>
          </form>
        </section>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-white/10 bg-[#0f0f0f] p-4">
            <div className="mb-2 flex items-center gap-2 text-xs text-white/40">
              <Sparkles size={14} />
              مستوى الفهم الحالي
            </div>
            <div className="flex items-end gap-2">
              <span className="text-2xl font-bold text-emerald-400">
                {understanding}%
              </span>
              <span className="pb-1 text-[11px] text-white/40">
                {state.engagement === 'drifting'
                  ? 'مركز؟ رجّع انتباهك'
                  : state.engagement === 'lazy'
                    ? 'محتاج تحاول بنفسك'
                    : 'متابع'}
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${understanding}%` }}
              />
            </div>
          </div>

          {Array.isArray(state.mastered) && state.mastered.length > 0 && (
            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4">
              <div className="mb-2 text-xs text-emerald-300">اتقنته</div>
              <ul className="space-y-1 text-xs text-white/70">
                {state.mastered.map(item => (
                  <li key={item}>• {item}</li>
                ))}
              </ul>
            </div>
          )}

          {Array.isArray(state.needs_review) && state.needs_review.length > 0 && (
            <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-4">
              <div className="mb-2 text-xs text-amber-300">محتاج مراجعة</div>
              <ul className="space-y-1 text-xs text-white/70">
                {state.needs_review.map(item => (
                  <li key={item}>• {item}</li>
                ))}
              </ul>
            </div>
          )}

          {lesson && lesson.objectives.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-[#0f0f0f] p-4">
              <div className="mb-2 text-xs text-white/40">أهداف الدرس</div>
              <ul className="space-y-1 text-xs text-white/70">
                {lesson.objectives.slice(0, 6).map(item => (
                  <li key={item}>• {item}</li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}
