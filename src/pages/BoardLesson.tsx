import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Pause, Play, RotateCcw } from 'lucide-react';

import { supabase } from '@/lib/supabase';

type Stroke = {
  kind: 'line' | 'text' | 'circle' | 'rect' | 'arrow';
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  x?: number;
  y?: number;
  r?: number;
  w?: number;
  h?: number;
  text?: string;
  size?: number;
  color?: string;
};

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
};

type Student = { id: string; name: string };

const INK = '#1f2937';
const ACCENT = '#1a3f8f';
const BOARD = '#fbfaf6';

// Every stroke of the lesson, in the order a teacher would put them on the
// board, each remembering which spoken line it belongs to.
type Flat = { stroke: Stroke; segment: number; offset: number; total: number };

function toPath(stroke: Stroke): string {
  if (stroke.kind === 'line' || stroke.kind === 'arrow') {
    return `M ${stroke.x1 ?? 0} ${stroke.y1 ?? 0} L ${stroke.x2 ?? 0} ${stroke.y2 ?? 0}`;
  }
  if (stroke.kind === 'circle') {
    const r = stroke.r ?? 20;
    const cx = stroke.x ?? 0;
    const cy = stroke.y ?? 0;
    return `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0`;
  }
  if (stroke.kind === 'rect') {
    const x = stroke.x ?? 0;
    const y = stroke.y ?? 0;
    const w = stroke.w ?? 100;
    const h = stroke.h ?? 60;
    return `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`;
  }
  return '';
}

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
  const [phase, setPhase] = useState<'loading' | 'setup' | 'idle' | 'playing' | 'done' | 'error'>('loading');
  const [students, setStudents] = useState<Student[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [topic, setTopic] = useState('المثلث: الرؤوس والأضلاع ومجموع الزوايا');
  const [newName, setNewName] = useState('');
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupNote, setSetupNote] = useState('');
  const [link, setLink] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [error, setError] = useState('');
  const [visible, setVisible] = useState(0);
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
        rows.push({ stroke, segment: segmentIndex, offset, total: segment.shapes.length });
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

        // The single-use link a student was sent: one open, then it is dead.
        if (entryToken) {
          const response = await fetch('/api/board-lesson', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ entry: entryToken }),
          });
          const payload = await response.json().catch(() => null);

          if (!response.ok) {
            window.location.replace(payload?.redirect || '/');
            return;
          }

          if (!cancelled) {
            setLesson(payload as Lesson);
            setPhase('idle');
          }
          return;
        }

        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;

        // An admin gets the entry step: what to teach, and who it is for.
        // Anyone else gets the fixed triangle, replayed from cache.
        if (token) {
          const probe = await fetch('/api/board-lesson', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ probe: true }),
          });
          const who = await probe.json().catch(() => null);

          if (probe.ok && who?.admin) {
            const { data: rows } = await supabase.from('students').select('id,name').order('name');
            if (cancelled) return;
            setAdminEmail(String(who.email || ''));
            setStudents((rows || []) as Student[]);
            setPhase('setup');
            return;
          }
        }

        const payload = await askLesson({ topic: 'المثلث: الرؤوس والأضلاع ومجموع الزوايا' });

        if (!cancelled) {
          setLesson(payload);
          setPhase('idle');
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'حصل خطأ.');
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
    setVisible(0);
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

      // The first stroke of a line lands with the first word, then the rest of
      // the line's strokes are spread across the time the line takes to say.
      if (count > 0) setVisible(base + 1);

      for (let step = 1; step < count; step += 1) {
        timers.current.push(
          window.setTimeout(() => {
            setVisible(base + step + 1);
          }, (durationMs * step) / count)
        );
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
      setVisible(flat.length);
      setPhase('done');
    }
  }, [clearTimers, flat.length, lesson, offsets]);

  const stop = useCallback(() => {
    stopRef.current = true;
    clearTimers();
    contextRef.current?.close().catch(() => undefined);
    contextRef.current = null;
    setPhase('idle');
    setVisible(0);
    setCaption('');
    setSpoken(0);
  }, [clearTimers]);

  const toggleStudent = (id: string) => {
    setPicked(current => (current.includes(id) ? current.filter(item => item !== id) : [...current, id]));
  };

  const addStudent = async () => {
    const name = newName.trim();
    if (!name) return;

    const { data, error: insertError } = await supabase
      .from('students')
      .insert({ name })
      .select('id,name')
      .single();

    if (insertError || !data) {
      setSetupNote(insertError?.message || 'مش قادر أضيف الطالب.');
      return;
    }

    const added = data as Student;
    setStudents(current => [...current, added].sort((a, b) => a.name.localeCompare(b.name)));
    setPicked(current => [...current, added.id]);
    setNewName('');
    setSetupNote('');
  };

  const buildLesson = async (deliver = false) => {
    setSetupBusy(true);
    setSetupNote('');

    try {
      const names = students.filter(student => picked.includes(student.id)).map(student => student.name);
      const payload = await askLesson({
        topic: topic.trim() || 'المثلث',
        students: names,
        ...(deliver ? { deliver: true } : {}),
      });
      setLesson(payload);
      setLink(payload.link ? `${window.location.origin}${payload.link}` : '');
      setPhase('idle');
    } catch (lessonError) {
      setSetupNote(lessonError instanceof Error ? lessonError.message : 'حصل خطأ.');
    } finally {
      setSetupBusy(false);
    }
  };

  const silentLines = lesson?.silent ?? [];
  const currentSilent = phase === 'playing' && silentLines.includes(spoken + 1);

  const progress = flat.length > 0 ? Math.min(visible / flat.length, 1) : 0;

  return (
    <div className="flex min-h-screen flex-col" style={{ background: BOARD }}>
      <header className="flex items-center justify-between gap-4 border-b border-neutral-200/80 px-5 py-3">
        <div className="min-w-0">
          <p className="text-[10px] font-medium tracking-wide text-neutral-500">Your prime · سبورة</p>
          <h1 className="truncate text-sm font-bold text-neutral-900">
            {phase === 'setup' ? 'سبورة الأدمن' : lesson?.title || 'بحضّر السبورة...'}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {phase === 'setup' ? (
            <span className="max-w-[180px] truncate text-[10px] text-neutral-500">{adminEmail}</span>
          ) : phase === 'playing' ? (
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

      {link && (
        <div className="border-b border-neutral-200/80 bg-amber-50 px-5 py-2">
          <p className="mx-auto max-w-3xl break-all text-center text-[11px] font-semibold text-neutral-800">
            لينك الطالب (يتفتح مرة واحدة بس): <span className="font-mono">{link}</span>
          </p>
        </div>
      )}

      {phase === 'setup' ? (
        <main className="mx-auto w-full max-w-xl flex-1 px-5 py-6">
          <h2 className="text-base font-bold text-neutral-900">إيه اللي نعمله على السبورة النهاردة؟</h2>
          <p className="mt-1 text-[11px] leading-relaxed text-neutral-500">
            اكتب الموضوع، واختار الطالب أو الطلبة. السبورة بتترسم مع الكلام، خطوة خطوة.
          </p>

          <label className="mt-5 block text-[11px] font-semibold text-neutral-600">الموضوع</label>
          <input
            value={topic}
            onChange={event => setTopic(event.target.value)}
            className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-500"
          />

          <label className="mt-5 block text-[11px] font-semibold text-neutral-600">لمين؟</label>
          <div className="mt-1 max-h-52 divide-y divide-neutral-100 overflow-auto rounded-xl border border-neutral-300 bg-white">
            {students.length === 0 && (
              <p className="px-3 py-2 text-xs text-neutral-500">مفيش طلبة في النظام لسه. ضيف واحد من تحت.</p>
            )}
            {students.map(student => (
              <label key={student.id} className="flex items-center gap-2 px-3 py-2 text-sm text-neutral-800">
                <input
                  type="checkbox"
                  checked={picked.includes(student.id)}
                  onChange={() => toggleStudent(student.id)}
                />
                <span className="truncate">{student.name}</span>
              </label>
            ))}
          </div>

          <div className="mt-2 flex gap-2">
            <input
              value={newName}
              onChange={event => setNewName(event.target.value)}
              placeholder="اسم طالب جديد"
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-neutral-500"
            />
            <button
              onClick={() => void addStudent()}
              className="shrink-0 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-[11px] font-semibold text-neutral-800"
            >
              ضيف
            </button>
          </div>

          <p className="mt-3 text-[11px] text-neutral-500">
            {picked.length === 0 ? 'من غير اختيار، الدرس هيتسجل من غير اسم طالب.' : `${picked.length} مختار`}
          </p>

          {setupNote && <p className="mt-2 text-[11px] font-semibold text-red-600">{setupNote}</p>}

          <button
            onClick={() => void buildLesson(true)}
            disabled={setupBusy}
            className="mt-5 w-full rounded-full bg-neutral-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
          >
            {setupBusy ? 'بحضّر الدرس والصوت...' : 'حضّر واعمل لينك للطالب'}
          </button>
          <button
            onClick={() => void buildLesson(false)}
            disabled={setupBusy}
            className="mt-2 w-full rounded-full border border-neutral-300 bg-white px-4 py-2 text-[11px] font-semibold text-neutral-800 disabled:opacity-40"
          >
            حضّر للمعاينة بس (من غير لينك)
          </button>
        </main>
      ) : (
      <>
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
          <svg
            viewBox="60 140 900 1020"
            className="h-full max-h-[calc(100vh-160px)] w-auto"
            style={{ direction: 'ltr' }}
          >
            <style>{`
              .ink { stroke-dasharray: 1; stroke-dashoffset: 1; animation: draw 620ms cubic-bezier(.4,.1,.3,1) forwards; }
              .inkText { opacity: 0; animation: fadeIn 420ms ease-out forwards; }
              @keyframes draw { to { stroke-dashoffset: 0; } }
              @keyframes fadeIn { to { opacity: 1; } }
            `}</style>

            {flat.map((row, index) => {
              if (index >= visible) return null;

              const { stroke } = row;
              const color = stroke.color || INK;

              if (stroke.kind === 'text') {
                return (
                  <text
                    key={`${row.segment}-${row.offset}`}
                    className="inkText"
                    x={stroke.x ?? 0}
                    y={stroke.y ?? 0}
                    fill={color}
                    fontSize={stroke.size ?? 34}
                    fontWeight={700}
                    fontFamily="'Noto Naskh Arabic', 'Segoe UI', sans-serif"
                    textAnchor="middle"
                  >
                    {stroke.text}
                  </text>
                );
              }

              return (
                <path
                  key={`${row.segment}-${row.offset}`}
                  className="ink"
                  d={toPath(stroke)}
                  pathLength={1}
                  fill="none"
                  stroke={color}
                  strokeWidth={stroke.kind === 'circle' ? 2.5 : 5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })}
          </svg>
        )}
      </main>

      <footer className="border-t border-neutral-200/80 px-5 py-4">
        {silentLines.length > 0 && (
          <p className="mx-auto mb-1 max-w-3xl text-center text-[11px] font-semibold text-red-600">
            الصوت مش جاهز في السطور: {silentLines.join('، ')} — السبورة بتترسم فيها من غير كلام.
          </p>
        )}
        <p
          className={`mx-auto min-h-[3rem] max-w-3xl text-center text-[15px] leading-relaxed ${currentSilent ? 'text-red-600' : 'text-neutral-800'}`}
        >
          {currentSilent && <span className="font-semibold">(السطر ده من غير صوت) </span>}
          {caption || (lesson ? 'دوس «ابدأ الدرس» والسبورة هتترسم مع الكلام.' : ' ')}
        </p>
        <div className="mx-auto mt-1 flex max-w-3xl items-center justify-between text-[10px] text-neutral-400">
          <span>
            {lesson ? `${lesson.segments.length} جملة · صوت ${lesson.voice} · ${lesson.source === 'model' ? 'الموديل اختار الرسم' : 'رسم ثابت'}` : ' '}
          </span>
          <span>{phase === 'playing' ? `${spoken + 1} / ${lesson?.segments.length ?? 0}` : ' '}</span>
        </div>
      </footer>
      </>
      )}
    </div>
  );
}
