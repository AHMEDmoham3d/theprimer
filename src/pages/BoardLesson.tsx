import { humanError } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Pause, Play, RotateCcw } from 'lucide-react';

import { supabase } from '@/lib/supabase';
import { studentAccountRequest } from '@/lib/studentAuth';
import { verifyAdminSession } from '@/lib/adminCurriculumApi';
import { BoardCanvas, type BoardItem, type BoardStroke } from '@/components/board/BoardCanvas';

type Stroke = BoardStroke;
type Segment = { say: string; shapes: Stroke[] };

type Lesson = {
  title: string;
  segments: Segment[];
  audio: (string | null)[];
  sampleRate: number;
  voice: string;
  source: 'model' | 'fallback';
  model: string;
  silent?: number[];
  // What the server voiced and what it still owes: a lesson stored before the
  // whole lesson could be spoken fills the rest on the first open.
  pending?: number;
  total?: number;
};


const BOARD = '#fbfaf6';

// Every stroke of the lesson, in the order a teacher would put them on the
// board, each remembering which spoken line it belongs to.
type Flat = BoardItem;

function decodeAudio(base64: string, sampleRate: number, context: AudioContext) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  const samples = new Float32Array(Math.floor(bytes.length / 2));
  const view = new DataView(bytes.buffer);

  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = view.getInt16(index * 2, true) / 32768;
  }

  const buffer = context.createBuffer(1, samples.length, sampleRate);
  buffer.copyToChannel(samples, 0);

  return buffer;
}

function spokenSeconds(text: string) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(words / 2.4, 1.2);
}

export default function BoardLesson() {
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [phase, setPhase] = useState<'loading' | 'idle' | 'playing' | 'done' | 'error'>('loading');
  const [error, setError] = useState('');
  const [visible, setVisible] = useState<Set<number>>(() => new Set());
  const [caption, setCaption] = useState('');
  const [spoken, setSpoken] = useState(0);

  const timers = useRef<number[]>([]);
  const contextRef = useRef<AudioContext | null>(null);
  const stopRef = useRef(false);

  const flat = useMemo<Flat[]>(() => {
    if (!lesson) return [];

    const rows: Flat[] = [];

    lesson.segments.forEach((segment, segmentIndex) => {
      segment.shapes.forEach((stroke, offset) => {
        rows.push({ stroke, segment: segmentIndex, offset, index: rows.length });
      });
    });

    return rows;
  }, [lesson]);

  const offsets = useMemo(() => {
    if (!lesson) return [0];

    const result: number[] = [];
    let running = 0;

    lesson.segments.forEach(segment => {
      result.push(running);
      running += segment.shapes.length;
    });

    return result;
  }, [lesson]);

  const askLesson = useCallback(async (body: Record<string, unknown>) => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;

    const response = await fetch('/api/board-lesson', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });

    const payload = await response.json().catch(() => null);

    if (!response.ok || !payload?.segments) {
      throw new Error(payload?.error || 'مش قادر أحضّر الدرس.');
    }

    return payload as Lesson & { link?: string };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      try {
        const entryToken = new URLSearchParams(window.location.search).get('t');

        // Public trial lessons still use their one-time token. The internal
        // board requires a verified student session or an authorized admin.
        if (!entryToken) {
          const { data: sessionData } = await supabase.auth.getSession();
          const accessToken = sessionData.session?.access_token;
          let authorized = false;

          if (accessToken) {
            try {
              await verifyAdminSession(accessToken);
              authorized = true;
            } catch {
              try {
                const student = await studentAccountRequest('current');
                authorized = Boolean(student?.id);
              } catch {
                authorized = false;
              }
            }
          }

          if (!authorized) {
            window.location.replace('/?portal=1');
            return;
          }
        }

        // The single-use link a student was sent: one open, then it is dead.
        if (entryToken) {
          const resumeKey = window.localStorage.getItem(`board:${entryToken}`) || '';

          // The admin who made the lesson opens it with his own session: the
          // link stays unspent, and the board does not throw him out to the
          // home page the way it does a stranger holding a used link.
          const { data: sessionData } = await supabase.auth.getSession();
          const adminToken = sessionData.session?.access_token;

          const response = await fetch('/api/board-lesson', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
            },
            body: JSON.stringify({ entry: entryToken, ...(resumeKey ? { session: resumeKey } : {}) }),
          });
          const payload = await response.json().catch(() => null);

          if (!response.ok) {
            window.location.replace(payload?.redirect || '/');
            return;
          }

          // The first open hands out the resume key; a refresh in this browser
          // uses it, a different browser does not have it and is turned away.
          if (payload?.session) window.localStorage.setItem(`board:${entryToken}`, String(payload.session));

          let lessonPayload = payload as Lesson;
          const resumeKeyStored = payload?.session ? String(payload.session) : resumeKey;
          let pending = Number(payload?.pending) || 0;
          const total = Number(payload?.total) || 0;

          // Lines this lesson was stored without are voiced now, a batch at a
          // time, so the student hears the lesson instead of the gaps in it.
          for (let round = 0; round < 8 && pending > 0 && resumeKeyStored && !cancelled; round += 1) {
            setCaption(`بنجهّز الصوت… ${Math.max(0, total - pending)}/${total}`);

            const more = await fetch('/api/board-lesson', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'fill', entry: entryToken, session: resumeKeyStored }),
            });
            const next = await more.json().catch(() => null);
            if (!more.ok || !next) break;
            pending = Number(next.pending) || 0;
          }

          if (pending === 0 && total > 0 && !cancelled) {
            // The clips that just landed are read back with the same key: the
            // board plays what the lesson now has, not what it had on open.
            const again = await fetch('/api/board-lesson', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ entry: entryToken, session: resumeKeyStored }),
            });
            const refreshed = await again.json().catch(() => null);
            if (again.ok && refreshed?.segments) lessonPayload = refreshed as Lesson;
          }

          if (!cancelled) {
            setCaption('');
            setLesson(lessonPayload);
            setPhase('idle');
          }
          return;
        }

        // A lesson link is the only way in with content; without one the board
        // shows the fixed triangle demo, replayed from cache.
        const payload = await askLesson({ topic: 'المثلث: الرؤوس والأضلاع ومجموع الزوايا' });

        if (!cancelled) {
          setLesson(payload);
          setPhase('idle');
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(humanError(loadError, 'حصل خطأ.'));
          setPhase('error');
        }
      }
    }

    void boot();

    return () => {
      cancelled = true;
    };
  }, [askLesson]);

  const clearTimers = useCallback(() => {
    timers.current.forEach(timer => window.clearTimeout(timer));
    timers.current = [];
  }, []);

  useEffect(() => () => {
    stopRef.current = true;
    clearTimers();
    contextRef.current?.close().catch(() => undefined);
  }, [clearTimers]);

  const start = useCallback(async () => {
    if (!lesson) return;

    stopRef.current = false;
    clearTimers();
    setVisible(new Set());
    setCaption('');
    setSpoken(0);
    setPhase('playing');

    const context = contextRef.current ?? new AudioContext({ sampleRate: lesson.sampleRate });
    contextRef.current = context;
    await context.resume();

    for (let segmentIndex = 0; segmentIndex < lesson.segments.length; segmentIndex += 1) {
      if (stopRef.current) return;

      const segment = lesson.segments[segmentIndex];
      const base = offsets[segmentIndex] ?? 0;
      const count = segment.shapes.length;
      const encoded = lesson.audio?.[segmentIndex] ?? null;

      let buffer: AudioBuffer | null = null;

      if (encoded) {
        try {
          buffer = decodeAudio(encoded, lesson.sampleRate, context);
        } catch {
          buffer = null;
        }
      }

      const durationMs = buffer ? buffer.duration * 1000 : spokenSeconds(segment.say) * 1000;

      setCaption(segment.say);
      setSpoken(segmentIndex);

      // A stroke with its own delayMs lands on the clause that talks about it;
      // without one, the line's strokes are spread across the time it takes to
      // say. Nothing is ever drawn ahead of the sentence that explains it.
      const reveal = (index: number) => {
        setVisible(current => {
          if (current.has(index)) return current;
          const next = new Set(current);
          next.add(index);
          return next;
        });
      };

      for (let step = 0; step < count; step += 1) {
        const stroke = segment.shapes[step];
        const scheduled =
          typeof stroke.delayMs === 'number'
            ? Math.min(stroke.delayMs, Math.max(durationMs - 220, 0))
            : (durationMs * step) / count;

        if (scheduled <= 0) {
          reveal(base + step);
          continue;
        }

        timers.current.push(window.setTimeout(() => reveal(base + step), scheduled));
      }

      await new Promise<void>(resolve => {
        if (!buffer) {
          const timer = window.setTimeout(resolve, durationMs);
          timers.current.push(timer);
          return;
        }

        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        source.onended = () => resolve();
        source.start();
      });
    }

    if (!stopRef.current) {
      setVisible(new Set(flat.map(item => item.index)));
      setPhase('done');
    }
  }, [clearTimers, flat.length, lesson, offsets]);

  const stop = useCallback(() => {
    stopRef.current = true;
    clearTimers();
    contextRef.current?.close().catch(() => undefined);
    contextRef.current = null;
    setPhase('idle');
    setVisible(new Set());
    setCaption('');
    setSpoken(0);
  }, [clearTimers]);

  const silentLines = lesson?.silent ?? [];
  const currentSilent = phase === 'playing' && silentLines.includes(spoken + 1);
  void currentSilent; // a silent line is logged, never drawn on the board

  useEffect(() => {
    if (silentLines.length > 0) {
      console.warn('board: segments without audio', silentLines);
    }
  }, [silentLines.join(',')]);

  const progress = flat.length > 0 ? Math.min(visible.size / flat.length, 1) : 0;

  return (
    <div className="flex min-h-screen flex-col" style={{ background: BOARD }}>
      <header className="flex items-center justify-between gap-4 border-b border-neutral-200/80 px-5 py-3">
        <div className="min-w-0">
          <p className="text-[10px] font-medium tracking-wide text-neutral-500">Your prime · سبورة</p>
          <h1 className="truncate text-sm font-bold text-neutral-900">
            {lesson?.title || 'بحضّر السبورة...'}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {phase === 'playing' ? (
            <button
              onClick={stop}
              className="flex items-center gap-1.5 rounded-full bg-neutral-900 px-3.5 py-2 text-[11px] font-semibold text-white"
            >
              <Pause className="h-3.5 w-3.5" /> وقّف
            </button>
          ) : (
            <button
              onClick={() => void start()}
              disabled={!lesson}
              className="flex items-center gap-1.5 rounded-full bg-neutral-900 px-3.5 py-2 text-[11px] font-semibold text-white disabled:opacity-40"
            >
              {phase === 'done' ? <RotateCcw className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {phase === 'done' ? 'من الأول' : 'ابدأ الدرس'}
            </button>
          )}
        </div>
      </header>

      <div className="h-[2px] w-full bg-neutral-200/70">
        <div
          className="h-full bg-neutral-900 transition-all duration-500"
          style={{ width: `${Math.round(progress * 100)}%` }}
        />
      </div>

      <main className="relative flex min-h-0 flex-1 items-center justify-center px-3 py-4">
        {phase === 'loading' && (
          <div className="flex items-center gap-2 text-sm text-neutral-500">
            <Loader2 className="h-4 w-4 animate-spin" /> بحضّر السبورة والصوت...
          </div>
        )}

        {phase === 'error' && (
          <p className="max-w-sm text-center text-sm text-red-600">{error}</p>
        )}

        {lesson && phase !== 'error' && (
          <BoardCanvas items={flat} visible={visible} />
        )}
      </main>

      <footer className="border-t border-neutral-200/80 px-5 py-4">
        {/* A segment without audio is the board's business, not the student's.
            It is reported in the API response and logged below, never drawn. */}
        <p
          className="mx-auto min-h-[3rem] max-w-3xl text-center text-[15px] leading-relaxed text-neutral-800"
        >
          {caption || (lesson ? 'دوس «ابدأ الدرس» والسبورة هتترسم مع الكلام.' : ' ')}
        </p>
        <div className="mx-auto mt-1 flex max-w-3xl items-center justify-between text-[10px] text-neutral-400">
          <span>
            {lesson ? `${lesson.segments.length} جملة · صوت ${lesson.voice} · ${lesson.source === 'model' ? 'الموديل اختار الرسم' : 'رسم ثابت'}` : ' '}
          </span>
          <span>{phase === 'playing' ? `${spoken + 1} / ${lesson?.segments.length ?? 0}` : ' '}</span>
        </div>
      </footer>
    </div>
  );
}
