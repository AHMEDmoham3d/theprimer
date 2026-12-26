import { humanError } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, MessageCircleQuestion, Pause, Play, RotateCcw } from 'lucide-react';

import { supabase } from '@/lib/supabase';
import { studentAccountRequest } from '@/lib/studentAuth';
import { verifyAdminSession } from '@/lib/adminCurriculumApi';
import { BoardCanvas, type BoardItem, type BoardStroke } from '@/components/board/BoardCanvas';
import { AskCallout, AskDock, type AskAnswer } from '@/components/board/AskBoard';
import { LessonPlayer } from '@/lib/lessonPlayer';
import { blobToBase64, createPushToTalk, type PushToTalk } from '@/lib/pushToTalk';
import { LessonListener } from '@/lib/lessonListener';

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

export default function BoardLesson() {
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [phase, setPhase] = useState<'loading' | 'idle' | 'playing' | 'paused' | 'done' | 'error'>('loading');
  const [error, setError] = useState('');
  const [visible, setVisible] = useState<Set<number>>(() => new Set());
  const [caption, setCaption] = useState('');
  const [spoken, setSpoken] = useState(0);

  const [askOpen, setAskOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState('');
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [answerOpen, setAnswerOpen] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceState, setVoiceState] = useState<'off' | 'listening' | 'denied'>('off');
  // A refusal must not rebuild the listener; the effect that owns it reads this.
  const voiceDeniedRef = useRef(false);
  const [voiceHint, setVoiceHint] = useState('');

  const playerRef = useRef<LessonPlayer | null>(null);
  const talkRef = useRef<PushToTalk | null>(null);
  const listenerRef = useRef<LessonListener | null>(null);
  // The listener is created once per lesson; the handlers it calls change on
  // every render, so it reads them through a ref instead of being rebuilt.
  const handlersRef = useRef<{ ask: (text: string) => void; logPause: (position: { segment: number; elapsedMs: number }) => void }>({
    ask: () => undefined,
    logPause: () => undefined,
  });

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

  // The player keeps the lesson's place: a question pauses it where it stands
  // and resuming continues from the same word.
  useEffect(() => {
    if (!lesson) {
      playerRef.current?.destroy();
      playerRef.current = null;
      return undefined;
    }

    const player = new LessonPlayer(lesson.segments, lesson.audio, lesson.sampleRate, {
      onState: state => {
        setPhase(current => {
          if (current === 'loading' || current === 'error') return current;
          if (state === 'playing') return 'playing';
          if (state === 'paused') return 'paused';
          if (state === 'done') return 'done';
          return 'idle';
        });
        if (state === 'idle') {
          setVisible(new Set());
          setCaption('');
          setSpoken(0);
        }
      },
      onSegment: index => setSpoken(index),
      onCaption: text => setCaption(text),
      onReveal: index => setVisible(current => {
        if (current.has(index)) return current;
        const next = new Set(current);
        next.add(index);
        return next;
      }),
    });

    playerRef.current = player;

    return () => {
      player.destroy();
      if (playerRef.current === player) playerRef.current = null;
    };
  }, [lesson]);

  useEffect(() => () => {
    talkRef.current?.cancel();
  }, []);

  const entryTokenValue = useMemo(
    () => new URLSearchParams(window.location.search).get('t') || '',
    []
  );

  const logPause = useCallback((position: { segment: number; elapsedMs: number }) => {
    void fetch('/api/board-lesson', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        action: 'pause',
        entry: entryTokenValue || undefined,
        part: 1,
        segment: position.segment,
        position_ms: Math.round(position.elapsedMs),
      }),
    }).catch(() => undefined);
  }, [entryTokenValue]);

  const togglePlay = useCallback(async () => {
    const player = playerRef.current;
    if (!player) return;

    if (phase === 'playing') {
      const position = player.pause();
      logPause(position);
      return;
    }

    if (phase === 'done') {
      player.reset();
      setVisible(new Set());
      setCaption('');
      setSpoken(0);
    }

    if (listenerRef.current && !voiceDeniedRef.current) {
      void listenerRef.current.start().then(ok => {
        setVoiceState(ok ? 'listening' : 'denied');
      });
    }

    await player.play();
  }, [logPause, phase]);

  const logReplay = useCallback((position: { segment: number; elapsedMs: number }) => {
    void fetch('/api/board-lesson', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        action: 'replay',
        entry: entryTokenValue || undefined,
        part: 1,
        segment: position.segment,
        position_ms: Math.round(position.elapsedMs),
      }),
    }).catch(() => undefined);
  }, [entryTokenValue]);

  const restart = useCallback(() => {
    const player = playerRef.current;
    if (!player) return;
    logReplay({ segment: spoken, elapsedMs: 0 });
    player.reset();
    setVisible(new Set());
    setCaption('');
    setSpoken(0);
    void player.play();
  }, [logReplay, spoken]);

  const speakAnswer = useCallback(async (text: string) => {
    const startedAt = performance.now();
    try {
      const response = await fetch('/api/board-lesson', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ask_voice', answer: text }),
      });
      const payload = await response.json().catch(() => null);
      if (!payload?.audio) return;

      const readyMs = performance.now() - startedAt;
      setSpeaking(true);
      setAnswer(current => (current ? { ...current, voiceMs: readyMs } : current));

      const playedMs = (await playerRef.current?.playClip(String(payload.audio))) ?? 0;
      window.setTimeout(() => setSpeaking(false), Math.max(playedMs, 800));
    } catch {
      // A silent answer is still a written answer.
    }
  }, []);

  const askQuestion = useCallback(async (questionText: string) => {
    const player = playerRef.current;
    // A question asked while the lesson is already paused is the same stop.
    const wasPlaying = player ? player.currentState === 'playing' : false;
    const position = player ? player.pause() : { segment: spoken, elapsedMs: 0 };
    if (wasPlaying) logPause(position);

    const sessionKey = entryTokenValue
      ? window.localStorage.getItem(`board:${entryTokenValue}`) || ''
      : '';

    listenerRef.current?.suspend();
    setDraft('');
    setAskError('');
    setAnswerOpen(true);
    setAsking(true);
    setAnswer({
      answer: '',
      scope: 'lesson',
      board: [],
      question: questionText,
      part: 1,
      latencyMs: 0,
      voiceMs: null,
    });

    try {
      const response = await fetch('/api/board-lesson', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ask',
          entry: entryTokenValue || undefined,
          session: sessionKey || undefined,
          part: 1,
          segment: position.segment,
          position_ms: Math.round(position.elapsedMs),
          question: questionText,
        }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(payload?.error || 'مش قادر أجاوب دلوقتي. جرّب تاني.');
      }

      setAnswer({
        answer: String(payload.answer || ''),
        scope: payload.scope === 'outside' ? 'outside' : payload.scope === 'no_content' ? 'no_content' : 'lesson',
        board: Array.isArray(payload.board) ? payload.board : [],
        question: questionText,
        part: 1,
        latencyMs: Number(payload.latency_ms) || 0,
        voiceMs: null,
      });

      void speakAnswer(String(payload.answer || ''));
    } catch (e) {
      setAskError((e as Error).message);
    } finally {
      setAsking(false);
    }
  }, [entryTokenValue, logPause, speakAnswer, spoken]);

  const startRecording = useCallback(async () => {
    setAskError('');
    try {
      talkRef.current = talkRef.current ?? createPushToTalk();
      await talkRef.current.start();
      setRecording(true);
    } catch (e) {
      setAskError((e as Error).message);
      setRecording(false);
    }
  }, []);

  const stopRecording = useCallback(async () => {
    if (!recording) return;
    setRecording(false);
    setTranscribing(true);

    try {
      const blob = await talkRef.current?.stop();
      if (!blob || blob.size < 1200) {
        throw new Error('مسجلتش حاجة. دوس على الميكروفون واتكلم، وسيبه لما تخلص.');
      }

      const audioBase64 = await blobToBase64(blob);
      const response = await fetch('/api/board-lesson', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ask_audio', audioBase64, mimeType: blob.type }),
      });
      const payload = await response.json().catch(() => null);
      const text = String(payload?.text || '').trim();

      if (!response.ok || !text) {
        throw new Error(payload?.error || 'مسعتش السؤال. جرّب تكتبه.');
      }

      setDraft(text);
      await askQuestion(text);
    } catch (e) {
      setAskError((e as Error).message);
    } finally {
      setTranscribing(false);
    }
  }, [askQuestion, recording]);

  const resumeAfterAnswer = useCallback(() => {
    setAnswerOpen(false);
    listenerRef.current?.resume();
    void playerRef.current?.play();
  }, []);

  handlersRef.current = { ask: text => void askQuestion(text), logPause };

  // The board listens while it teaches: the student talks, the narration stops.
  useEffect(() => {
    if (!lesson || voiceDeniedRef.current) return undefined;

    const listener = new LessonListener({
      onSpeechStart: () => {
        const player = playerRef.current;
        if (player?.currentState === 'playing') {
          const position = player.pause();
          handlersRef.current.logPause(position);
        }
        setVoiceHint('سامعك…');
      },
      onTranscript: text => {
        setVoiceHint('');
        const clean = text.trim();
        if (/^(استنى|استني|استنوا|وقف|وقفي|لحظة|لحظه|معلش|ثانية|ثانيه|stop|wait)[\s.!،؟]*$/i.test(clean)) {
          setVoiceHint('الدرس واقف — اسأل سؤالك، أو دوس «كمّل».');
          setAskOpen(true);
          return;
        }
        if (clean.length < 3) return;
        setAskOpen(true);
        handlersRef.current.ask(clean);
      },
      onError: message => setVoiceHint(message),
      onDenied: () => {
        voiceDeniedRef.current = true;
        setVoiceState('denied');
        setVoiceHint('الميكروفون مقفول — تقدر تسأل بالكتابة أو تدوس المايك.');
      },
      transcribe: async ({ base64, mimeType }) => {
        const response = await fetch('/api/board-lesson', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'ask_audio', audioBase64: base64, mimeType }),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.error || 'مسعتش السؤال. جرّب تكتبه.');
        return String(payload?.text || '');
      },
    });

    listenerRef.current = listener;

    return () => {
      listener.stop();
      if (listenerRef.current === listener) listenerRef.current = null;
    };
  }, [lesson]);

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
              onClick={() => void togglePlay()}
              className="flex items-center gap-1.5 rounded-full bg-neutral-900 px-3.5 py-2 text-[11px] font-semibold text-white"
            >
              <Pause className="h-3.5 w-3.5" /> وقّف
            </button>
          ) : phase === 'paused' ? (
            <button
              onClick={() => void togglePlay()}
              className="flex items-center gap-1.5 rounded-full bg-neutral-900 px-3.5 py-2 text-[11px] font-semibold text-white"
            >
              <Play className="h-3.5 w-3.5" /> كمّل
            </button>
          ) : (
            <button
              onClick={() => (phase === 'done' ? restart() : void togglePlay())}
              disabled={!lesson}
              className="flex items-center gap-1.5 rounded-full bg-neutral-900 px-3.5 py-2 text-[11px] font-semibold text-white disabled:opacity-40"
            >
              {phase === 'done' ? <RotateCcw className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {phase === 'done' ? 'من الأول' : 'ابدأ الدرس'}
            </button>
          )}

          <button
            onClick={() => {
              if (playerRef.current?.currentState === 'playing') {
                const position = playerRef.current.pause();
                logPause(position);
              }
              setAskOpen(open => !open);
              setAnswerOpen(Boolean(answer));
            }}
            disabled={!lesson}
            className="flex items-center gap-1.5 rounded-full border border-amber-400 bg-amber-50 px-3.5 py-2 text-[11px] font-semibold text-amber-900 disabled:opacity-40"
          >
            <MessageCircleQuestion className="h-3.5 w-3.5" /> وقّف واسأل
          </button>

          <button
            onClick={restart}
            disabled={!lesson}
            className="flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-2 text-[11px] font-semibold text-neutral-800 disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" /> أعد الجزء
          </button>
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

        {lesson && answer && answerOpen && (
          <AskCallout
            answer={answer}
            busy={asking}
            error={askError}
            speaking={speaking}
            onResume={resumeAfterAnswer}
            onClose={() => setAnswerOpen(false)}
          />
        )}

        {lesson && answer && !answerOpen && (
          <button
            onClick={() => setAnswerOpen(true)}
            className="absolute bottom-3 left-3 z-10 rounded-full border border-amber-400 bg-[#fffdf5] px-3 py-1.5 text-[11px] font-semibold text-amber-900 shadow-sm"
          >
            الرد على سؤالك
          </button>
        )}
      </main>

      {lesson && askOpen && (
        <div className="border-t border-amber-200 bg-amber-50/40 px-3 py-2">
          <AskDock
            draft={draft}
            onDraft={setDraft}
            onSend={() => void askQuestion(draft.trim())}
            busy={asking || transcribing}
            recording={recording}
            onStartRecording={() => void startRecording()}
            onStopRecording={() => void stopRecording()}
            placeholder={transcribing ? 'بسمع سؤالك…' : 'اسأل عن أي حاجة في الدرس ده — بصوتك أو بكتابتك'}
          />
        </div>
      )}

      <footer className="border-t border-neutral-200/80 px-5 py-4">
        {voiceHint && <p className="mb-1 text-center text-[11px] text-amber-700">{voiceHint}</p>}
        {/* A segment without audio is the board's business, not the student's.
            It is reported in the API response and logged below, never drawn. */}
        <p
          className="mx-auto min-h-[3rem] max-w-3xl text-center text-[15px] leading-relaxed text-neutral-800"
        >
          {phase === 'paused'
            ? 'الشرح واقف — اسأل براحتك، و«كمّل» يرجّعك لنفس المكان.'
            : caption || (lesson ? 'دوس «ابدأ الدرس» والسبورة هتترسم مع الكلام.' : ' ')}
        </p>
        <div className="mx-auto mt-1 flex max-w-3xl items-center justify-between text-[10px] text-neutral-400">
          <span>
            {lesson ? `${lesson.segments.length} جملة · صوت ${lesson.voice} · ${lesson.source === 'model' ? 'الموديل اختار الرسم' : 'رسم ثابت'}` : ' '}
          </span>
          <span>
            {voiceState === 'listening'
              ? '🎙️ بيسمعك — اتكلم والدرس هيوقف'
              : voiceState === 'denied'
                ? 'الميكروفون مقفول — اسأل بالكتابة'
                : ''}
          </span>
          <span>{phase === 'playing' || phase === 'paused' ? `${spoken + 1} / ${lesson?.segments.length ?? 0}` : ' '}</span>
        </div>
      </footer>
    </div>
  );
}
