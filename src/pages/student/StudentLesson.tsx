import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen, ChevronDown, ChevronLeft, Loader2, MessageCircleQuestion, Pause, Play, RotateCcw,
  AlertTriangle, CheckCircle2, Languages, Sparkles,
} from 'lucide-react';

import { supabase } from '@/lib/supabase';
import { BoardCanvas, type BoardItem, type BoardStroke } from '@/components/board/BoardCanvas';
import { AskCallout, AskDock, type AskAnswer } from '@/components/board/AskBoard';
import { LessonPlayer } from '@/lib/lessonPlayer';
import { blobToBase64, createPushToTalk, type PushToTalk } from '@/lib/pushToTalk';
import { LessonListener } from '@/lib/lessonListener';
import { fetchStudentCurriculum } from '@/lib/studentCurriculum';
import { readLessonDetails, lessonIsTeachable, lessonGaps, subjectLanguage, TERM_LABELS } from '@/lib/lessonDetails';
import type { CurriculumSubjectRow } from '@/lib/db';

// The student's lesson.
//
// A lesson opens with the details the school wrote: what it talks about, its
// key points, and what to slow down on. Those details are what the tutor
// teaches from — the lesson is taught in the language of its subject, with the
// teacher's own talk around it in Egyptian Arabic.
//
// A lesson that still carries only a name says so, and is not taught. Nothing
// here invents content.

type Segment = { say: string; shapes: BoardStroke[] };

type Prepared = {
  title: string;
  segments: Segment[];
  audio: (string | null)[];
  sampleRate: number;
  voice: string;
  pending: number;
  total: number;
  part: number;
  total_parts?: number | null;
};

type LessonContext = {
  lesson: {
    id: string;
    name: string;
    name_ar: string | null;
    content: string | null;
    source_text: string | null;
    summary: string | null;
    key_points: string | null;
    focus_note: string | null;
    details_updated_at: string | null;
  };
  unit: { id: string; name: string; name_ar: string | null; term: string } | null;
  subject: { id: string; subject_name: string; subject_name_ar: string; language: string } | null;
};

type UnitWithLessons = {
  id: string;
  name: string;
  name_ar: string | null;
  term: string;
  sort_order: number;
  curriculum_lessons: {
    id: string;
    name: string;
    name_ar: string | null;
    summary: string | null;
    key_points: string | null;
    details_updated_at: string | null;
    sort_order: number;
  }[];
};

// The player owns audio decoding and the silence estimate; the page only
// decides what a stop or a question means.

export default function StudentLesson() {
  const [studentId] = useState(() => localStorage.getItem('current_student_id') || '');
  const [lessonId, setLessonId] = useState(() => new URLSearchParams(window.location.search).get('id') || '');

  const [context, setContext] = useState<LessonContext | null>(null);
  const [subjects, setSubjects] = useState<CurriculumSubjectRow[]>([]);
  const [openSubjectId, setOpenSubjectId] = useState('');
  const [units, setUnits] = useState<UnitWithLessons[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [phase, setPhase] = useState<'idle' | 'preparing' | 'playing' | 'paused' | 'done'>('idle');
  const [status, setStatus] = useState('');
  const [visible, setVisible] = useState<Set<number>>(() => new Set());
  const [caption, setCaption] = useState('');
  const [spoken, setSpoken] = useState(0);
  const [part, setPart] = useState(1);

  // Stop and ask: the student's question, the answer written on the board, and
  // the state of the mic.
  const [askOpen, setAskOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState('');
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [answerOpen, setAnswerOpen] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  // The lesson listens while it teaches: 'listening' means the microphone is
  // open, 'denied' means the student said no and the lesson still works.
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

  const flat = useMemo<BoardItem[]>(() => {
    if (!prepared) return [];
    const rows: BoardItem[] = [];
    prepared.segments.forEach((segment, segmentIndex) => {
      segment.shapes.forEach((stroke, offset) => {
        rows.push({ stroke, segment: segmentIndex, offset, index: rows.length });
      });
    });
    return rows;
  }, [prepared]);

  // The subject list: the student's own curriculum, subject by subject.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!studentId) {
        setError('افتح الدرس من حساب الطالب.');
        setLoading(false);
        return;
      }
      try {
        const data = await fetchStudentCurriculum(studentId);
        if (cancelled) return;
        if (!data) {
          setError('مش لاقي حساب الطالب ده.');
        } else {
          setSubjects(data.subjects || []);
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [studentId]);

  // The lesson itself, with its unit and subject read in one request.
  useEffect(() => {
    let cancelled = false;
    if (!lessonId) {
      setContext(null);
      return;
    }
    setLoading(true);
    (async () => {
      const { data, error: readError } = await supabase
        .from('curriculum_lessons')
        .select('id,name,name_ar,content,source_text,summary,key_points,focus_note,details_updated_at,unit_id')
        .eq('id', lessonId)
        .maybeSingle();

      if (cancelled) return;
      if (readError || !data) {
        setError(readError?.message || 'الدرس مش موجود.');
        setLoading(false);
        return;
      }

      const { data: unitRow } = await supabase
        .from('curriculum_units')
        .select('id,name,name_ar,term,subject_id')
        .eq('id', data.unit_id)
        .maybeSingle();

      const { data: subjectRow } = unitRow?.subject_id
        ? await supabase
          .from('curriculum_grade_subjects')
          .select('id,subject_name,subject_name_ar,language')
          .eq('id', unitRow.subject_id)
          .maybeSingle()
        : { data: null };

      if (cancelled) return;
      setContext({ lesson: data, unit: unitRow || null, subject: subjectRow || null });
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [lessonId]);

  // One subject opened: its units and their lessons.
  useEffect(() => {
    let cancelled = false;
    if (!openSubjectId) {
      setUnits([]);
      return;
    }
    (async () => {
      const { data, error: readError } = await supabase
        .from('curriculum_units')
        .select('id,name,name_ar,term,sort_order,curriculum_lessons(id,name,name_ar,summary,key_points,details_updated_at,sort_order)')
        .eq('subject_id', openSubjectId)
        .order('sort_order');
      if (cancelled) return;
      if (readError) {
        setError(readError.message);
        return;
      }
      setUnits((data || []) as unknown as UnitWithLessons[]);
    })();
    return () => { cancelled = true; };
  }, [openSubjectId]);

  // One player per prepared part. It keeps its place across a pause, so a
  // question never sends the student back to the start of the part.
  useEffect(() => {
    if (!prepared) {
      playerRef.current?.destroy();
      playerRef.current = null;
      return undefined;
    }

    const player = new LessonPlayer(prepared.segments, prepared.audio, prepared.sampleRate, {
      onState: state => {
        setPhase(current => {
          if (state === 'playing') return 'playing';
          if (state === 'paused') return 'paused';
          if (state === 'done') return 'done';
          return current === 'preparing' ? current : 'idle';
        });
        if (state === 'idle') {
          setVisible(new Set());
          setCaption('');
          setSpoken(0);
        }
        if (state === 'done') {
          setVisible(new Set(prepared.segments.flatMap((segment, segmentIndex) => {
            const base = prepared.segments
              .slice(0, segmentIndex)
              .reduce((total, item) => total + item.shapes.length, 0);
            return segment.shapes.map((_, offset) => base + offset);
          })));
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
  }, [prepared]);

  useEffect(() => () => {
    talkRef.current?.cancel();
  }, []);

  const details = readLessonDetails(context?.lesson || null);
  const teachable = lessonIsTeachable(details);
  const gaps = lessonGaps(details);
  const language = subjectLanguage(context?.subject?.language);
  const lessonTitle = context?.lesson.name_ar || context?.lesson.name || '';

  const ask = useCallback(async (body: Record<string, unknown>) => {
    const response = await fetch('/api/board-lesson', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, student_id: studentId }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const failure = new Error(payload?.error || 'مش قادر أحضّر الدرس.') as Error & { retry?: number };
      failure.retry = Number(payload?.retry_after) || 0;
      throw failure;
    }
    return payload as Prepared & { pending?: number; total?: number };
  }, [studentId]);

  const prepare = useCallback(async (partIndex: number) => {
    if (!lessonId) return;
    setPhase('preparing');
    setError('');
    setStatus(partIndex > 1 ? `بحضّر الجزء ${partIndex}…` : 'بحضّر الدرس والصوت…');

    try {
      let payload = await ask({ action: 'teach', lesson_id: lessonId, part: partIndex });

      // The whole part is written first, then voiced a batch at a time, so a
      // long part never becomes one request the platform cuts in half.
      for (let round = 0; round < 6 && Number(payload.pending) > 0; round += 1) {
        setStatus(`بسجّل الصوت… ${Number(payload.total) - Number(payload.pending)}/${Number(payload.total)}`);
        const filled = await ask({ action: 'teach_fill', lesson_id: lessonId, part: partIndex });
        payload = { ...payload, ...filled } as Prepared;
      }

      setStatus('');
      setPrepared(payload);
      setPart(partIndex);
      setVisible(new Set());
      setCaption('');
      setSpoken(0);
      setAnswer(null);
      setAnswerOpen(false);
      setAskOpen(false);
      setAskError('');
      setPhase('idle');
    } catch (e) {
      setStatus('');
      setError((e as Error).message);
      setPhase('idle');
    }
  }, [ask, lessonId]);

  const logPause = useCallback((position: { segment: number; elapsedMs: number }) => {
    if (!lessonId) return;
    // Fire and forget: where a student stops is worth keeping, but a lost log
    // must never hold up the lesson in front of them.
    void fetch('/api/board-lesson', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        action: 'pause',
        lesson_id: lessonId,
        part,
        segment: position.segment,
        position_ms: Math.round(position.elapsedMs),
        student_id: studentId,
      }),
    }).catch(() => undefined);
  }, [lessonId, part, studentId]);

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

    // The first play is the gesture that lets the browser open the microphone.
    if (listenerRef.current && !voiceDeniedRef.current) {
      void listenerRef.current.start().then(ok => {
        setVoiceState(ok ? 'listening' : 'denied');
      });
    }

    await player.play();
  }, [logPause, phase]);

  const logReplay = useCallback((position: { segment: number; elapsedMs: number }) => {
    if (!lessonId) return;
    // Asking for the part again is a signal of its own: the first pass did not
    // land. Same record as a stop, a different kind.
    void fetch('/api/board-lesson', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        action: 'replay',
        lesson_id: lessonId,
        part,
        segment: position.segment,
        position_ms: Math.round(position.elapsedMs),
        student_id: studentId,
      }),
    }).catch(() => undefined);
  }, [lessonId, part, studentId]);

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
      // A silent answer is still a written answer on the board.
    }
  }, []);

  const askQuestion = useCallback(async (questionText: string) => {
    const player = playerRef.current;
    // One stop is one row: a question asked while the lesson is already paused
    // is the same stop, not a second one.
    const wasPlaying = player ? player.currentState === 'playing' : false;
    const position = player ? player.pause() : { segment: spoken, elapsedMs: 0 };
    if (wasPlaying) logPause(position);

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
      part,
      latencyMs: 0,
      voiceMs: null,
    });

    try {
      const response = await fetch('/api/board-lesson', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ask',
          lesson_id: lessonId,
          part,
          segment: position.segment,
          position_ms: Math.round(position.elapsedMs),
          question: questionText,
          student_id: studentId,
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
        part,
        latencyMs: Number(payload.latency_ms) || 0,
        voiceMs: null,
      });

      void speakAnswer(String(payload.answer || ''));
    } catch (e) {
      setAskError((e as Error).message);
    } finally {
      setAsking(false);
    }
  }, [lessonId, logPause, part, speakAnswer, spoken, studentId]);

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

  // One listener for the open lesson. It is created once per prepared part and
  // closed when the part is left; the page only tells it when to open the mic
  // and when to stop hearing (while the tutor's own answer is playing).
  useEffect(() => {
    if (!prepared || voiceDeniedRef.current) return undefined;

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
        // "استنى" on its own is a stop, not a question: the lesson waits, and
        // the student says what they want next.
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
  }, [prepared]);

  function goToLesson(id: string) {
    setLessonId(id);
    setPrepared(null);
    setAnswer(null);
    setAnswerOpen(false);
    setAskOpen(false);
    setAskError('');
    setPhase('idle');
    setError('');
    window.history.replaceState(null, '', `/lesson?id=${id}`);
    window.scrollTo({ top: 0 });
  }

  // ---------------------------------------------------------------- the lesson
  if (lessonId) {
    return (
      <div className="min-h-screen bg-[#fbfaf6]" dir="rtl">
        <header className="border-b border-neutral-200 bg-white/80 px-4 py-3">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <a href="/lesson" className="flex items-center gap-1.5 text-xs font-medium text-neutral-600">
              <ChevronLeft className="h-4 w-4 rotate-180" /> كل الدروس
            </a>
            <p className="text-[11px] text-neutral-500">Your prime · درس</p>
          </div>
        </header>

        <main className="mx-auto max-w-5xl space-y-4 px-4 py-5">
          {loading && (
            <div className="flex items-center gap-2 text-sm text-neutral-500">
              <Loader2 className="h-4 w-4 animate-spin" /> بجيب الدرس...
            </div>
          )}

          {!loading && context && (
            <>
              <div className="rounded-2xl border border-neutral-200 bg-white p-5">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="rounded-lg bg-neutral-900 px-2 py-1 font-medium text-white">
                    {language.labelAr}
                  </span>
                  <span className="rounded-lg border border-neutral-300 px-2 py-1 text-neutral-600">
                    {context.subject?.subject_name_ar || context.subject?.subject_name || 'مادة'}
                  </span>
                  {context.unit && (
                    <span className="rounded-lg border border-neutral-300 px-2 py-1 text-neutral-600">
                      {context.unit.name_ar || context.unit.name} · {TERM_LABELS[context.unit.term] || context.unit.term}
                    </span>
                  )}
                </div>

                <h1 className="mt-3 text-xl font-bold text-neutral-900">{lessonTitle}</h1>

                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3">
                    <p className="mb-1 flex items-center gap-1 text-[10px] font-medium text-neutral-500">
                      <BookOpen className="h-3 w-3" /> الدرس بيتكلم عن
                    </p>
                    <p className="text-[13px] leading-6 text-neutral-800">{details.summary || '—'}</p>
                  </div>
                  <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3">
                    <p className="mb-1 flex items-center gap-1 text-[10px] font-medium text-neutral-500">
                      <CheckCircle2 className="h-3 w-3" /> النقط المهمة
                    </p>
                    <p className="whitespace-pre-line text-[13px] leading-6 text-neutral-800">{details.keyPoints || '—'}</p>
                  </div>
                  <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3">
                    <p className="mb-1 flex items-center gap-1 text-[10px] font-medium text-neutral-500">
                      <AlertTriangle className="h-3 w-3" /> ركّز على ده لو صعب
                    </p>
                    <p className="text-[13px] leading-6 text-neutral-800">{details.focusNote || '—'}</p>
                  </div>
                </div>

                <p className="mt-3 flex items-center gap-1.5 text-[11px] text-neutral-500">
                  <Languages className="h-3.5 w-3.5" />
                  {language.code === 'ar'
                    ? 'الدرس بيتشرح بالعربي المصري.'
                    : `المحتوى بيتشرح ${language.labelNative}، والمدرّس بيتكلم حواليه بالمصري.`}
                </p>

                {!teachable && (
                  <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[12px] leading-6 text-amber-900">
                    الدرس ده لسه عليه اسمه بس — ناقص: {gaps.join(' و ')}. مش هيتشرح لحد ما المدرسة أو الأدمن
                    يكتبوا تفاصيله، لأن المدرّس مش هيألّف محتوى من عنوان.
                  </div>
                )}

                {error && (
                  <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">
                    {error}
                  </p>
                )}

                {teachable && !prepared && (
                  <button
                    onClick={() => void prepare(part)}
                    disabled={phase === 'preparing'}
                    className="mt-4 inline-flex items-center gap-2 rounded-xl bg-neutral-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {phase === 'preparing' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    {phase === 'preparing' ? status || 'بحضّر…' : part > 1 ? `حضّر الجزء ${part}` : 'اشرحلي الدرس'}
                  </button>
                )}

                {prepared && (
                  <div className="mt-4 rounded-xl border border-neutral-200 bg-white px-3 py-2">
                    <p className="text-[12px] font-medium text-neutral-800">
                      الدرس بيتقسم أجزاء — إنت في الجزء {prepared.part}
                      {prepared.total_parts && prepared.total_parts > 1
                        ? ` من ${prepared.total_parts}`
                        : ''}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-5 text-neutral-500">
                      {prepared.total_parts && prepared.part >= prepared.total_parts
                        ? 'ده آخر جزء في الدرس.'
                        : 'فيه باقي بعد الجزء ده — دوس «كمّل الدرس» عشان تخلصه كله.'}
                    </p>
                  </div>
                )}

                {prepared && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {phase === 'playing' ? (
                      <button
                        onClick={() => void togglePlay()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 px-4 py-2 text-sm font-semibold text-white"
                      >
                        <Pause className="h-4 w-4" /> وقّف
                      </button>
                    ) : phase === 'paused' ? (
                      <button
                        onClick={() => void togglePlay()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 px-4 py-2 text-sm font-semibold text-white"
                      >
                        <Play className="h-4 w-4" /> كمّل من نفس المكان
                      </button>
                    ) : (
                      <button
                        onClick={() => (phase === 'done' ? restart() : void togglePlay())}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 px-4 py-2 text-sm font-semibold text-white"
                      >
                        {phase === 'done' ? <RotateCcw className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                        {phase === 'done' ? 'من الأول' : `شغّل الجزء ${prepared.part}`}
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
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-900"
                    >
                      <MessageCircleQuestion className="h-4 w-4" />
                      وقّف واسأل
                    </button>

                    <button
                      onClick={restart}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-800"
                    >
                      <RotateCcw className="h-4 w-4" />
                      أعد الجزء ده
                    </button>

                    {phase !== 'playing' && (
                      <button
                        onClick={() => void prepare(prepared.part + 1)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-800"
                      >
                        <Sparkles className="h-4 w-4" />
                        {prepared.total_parts && prepared.part >= prepared.total_parts
                          ? 'أعد الجزء الأخير'
                          : `كمّل الدرس — الجزء ${prepared.part + 1}`}
                      </button>
                    )}

                    <span className="text-[11px] text-neutral-500">
                      {prepared.segments.length} جملة · صوت {prepared.voice} · جزء {prepared.part}
                      {prepared.total_parts ? ` من ${prepared.total_parts}` : ''}
                    </span>

                    <span className="text-[11px] text-neutral-500">
                      {voiceState === 'listening'
                        ? '🎙️ بيسمعك — اتكلم في أي وقت والدرس هيوقف'
                        : voiceState === 'denied'
                          ? 'الميكروفون مقفول — اسأل بالكتابة'
                          : 'دوس «شغّل» وهيسمعك'}
                    </span>
                  </div>
                )}
              </div>

              {prepared && (
                <div className="relative overflow-hidden rounded-2xl border border-neutral-200 bg-[#fbfaf6]">
                  <div className="flex items-center justify-center px-2 py-3">
                    <BoardCanvas items={flat} visible={visible} />
                  </div>

                  {answer && answerOpen && (
                    <AskCallout
                      answer={answer}
                      busy={asking}
                      error={askError}
                      speaking={speaking}
                      onResume={resumeAfterAnswer}
                      onClose={() => setAnswerOpen(false)}
                    />
                  )}

                  {answer && !answerOpen && (
                    <button
                      onClick={() => setAnswerOpen(true)}
                      className="absolute bottom-3 left-3 z-10 rounded-full border border-amber-400 bg-[#fffdf5] px-3 py-1.5 text-[11px] font-semibold text-amber-900 shadow-sm"
                    >
                      الرد على سؤالك
                    </button>
                  )}

                  <div className="border-t border-neutral-200 px-4 py-3">
                    {voiceHint && (
                      <p className="mx-auto mb-1 max-w-3xl text-center text-[11px] text-amber-700">{voiceHint}</p>
                    )}
                    <p className="mx-auto min-h-[3rem] max-w-3xl text-center text-[15px] leading-relaxed text-neutral-800">
                      {phase === 'paused'
                        ? 'الشرح واقف — اسأل براحتك، و«كمّل الشرح» يرجّعك لنفس المكان.'
                        : caption || 'دوس «شغّل» والسبورة هتترسم مع الكلام.'}
                    </p>
                    <p className="mt-1 text-center text-[10px] text-neutral-400">
                      {phase === 'playing' || phase === 'paused'
                        ? `${spoken + 1} / ${prepared.segments.length}`
                        : ' '}
                    </p>
                  </div>
                </div>
              )}

              {prepared && askOpen && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/40 px-3 py-3">
                  <AskDock
                    draft={draft}
                    onDraft={setDraft}
                    onSend={() => void askQuestion(draft.trim())}
                    busy={asking || transcribing}
                    recording={recording}
                    onStartRecording={() => void startRecording()}
                    onStopRecording={() => void stopRecording()}
                    placeholder={
                      transcribing ? 'بسمع سؤالك…' : 'اسأل عن أي حاجة في الجزء ده — بصوتك أو بكتابتك'
                    }
                  />
                  <p className="mt-1.5 text-center text-[10px] text-neutral-500">
                    الإجابة بتتكتب على السبورة من محتوى الدرس ده بس.
                  </p>
                </div>
              )}
            </>
          )}

          {!loading && !context && !error && (
            <p className="text-sm text-neutral-500">الدرس مش موجود.</p>
          )}
        </main>
      </div>
    );
  }

  // ------------------------------------------------------------------ the list
  return (
    <div className="min-h-screen bg-[#0b0b0b]" dir="rtl">
      <header className="border-b border-[#1c1c1c] px-4 py-4">
        <div className="mx-auto max-w-4xl">
          <h1 className="text-lg font-bold text-white">دروسي</h1>
          <p className="mt-1 text-xs text-neutral-400">
            اختار مادة، وبعدين الوحدة، وافتح الدرس — هيتشرح من التفاصيل اللي المدرسة كتبتها.
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-3 px-4 py-4">
        {loading && (
          <p className="flex items-center gap-2 text-sm text-neutral-400">
            <Loader2 className="h-4 w-4 animate-spin" /> بجيب مناهجك...
          </p>
        )}

        {error && (
          <p className="rounded-xl border border-red-500/30 bg-red-500/5 px-3 py-2 text-xs text-red-300">{error}</p>
        )}

        {!loading && !error && subjects.length === 0 && (
          <p className="text-sm text-neutral-400">
            مفيش مواد مسجلة على منهجك لسه. اختار منهجك من الرئيسية، أو كلّم المدرسة.
          </p>
        )}

        {subjects.map(row => {
          const language = subjectLanguage(row.language);
          const open = openSubjectId === row.id;
          return (
            <div key={row.id} className="overflow-hidden rounded-xl border border-[#232323] bg-[#111]">
              <button
                onClick={() => setOpenSubjectId(open ? '' : row.id)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-right"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-white">
                    {row.subject_name_ar || row.subject_name}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-neutral-500">
                    بيتشرح {language.labelAr} · {row.term_model === 'full_year' ? 'سنة كاملة' : 'ترمين'}
                  </span>
                </span>
                <ChevronDown className={`h-4 w-4 shrink-0 text-neutral-500 transition ${open ? 'rotate-180' : ''}`} />
              </button>

              {open && (
                <div className="border-t border-[#232323] px-3 py-2">
                  {units.length === 0 && (
                    <p className="px-1 py-2 text-[11px] text-neutral-500">مفيش وحدات في المادة دي لسه.</p>
                  )}
                  {units.map(unitRow => (
                    <div key={unitRow.id} className="mb-2">
                      <p className="px-1 py-1 text-[11px] font-medium text-neutral-400">
                        {unitRow.name_ar || unitRow.name} · {TERM_LABELS[unitRow.term] || unitRow.term}
                      </p>
                      <div className="space-y-1">
                        {(unitRow.curriculum_lessons || [])
                          .slice()
                          .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
                          .map(lessonRow => {
                            const ready = Boolean(lessonRow.summary && lessonRow.key_points);
                            return (
                              <button
                                key={lessonRow.id}
                                onClick={() => goToLesson(lessonRow.id)}
                                className="flex w-full items-center justify-between gap-2 rounded-lg bg-[#161616] px-3 py-2 text-right hover:bg-[#1c1c1c]"
                              >
                                <span className="min-w-0 truncate text-[12px] text-neutral-200">
                                  {lessonRow.name_ar || lessonRow.name}
                                </span>
                                <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] ${ready ? 'bg-green-500/10 text-green-400' : 'bg-neutral-800 text-neutral-500'}`}>
                                  {ready ? 'فيه تفاصيل' : 'اسم بس'}
                                </span>
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </main>
    </div>
  );
}
