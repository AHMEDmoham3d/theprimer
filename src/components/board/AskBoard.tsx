import { useEffect, useRef } from 'react';
import { ArrowLeft, Loader2, Mic, Send, Square, X } from 'lucide-react';

import { BoardBlockPreview, type BoardStroke } from '@/components/board/BoardCanvas';

// The two pieces of "stop and ask":
//
//   AskDock      the row under the board where the student types a question or
//                holds the mic and says it.
//   AskCallout   the answer, written on the board itself in the board's own
//                handwriting, beside the part it answers.
//
// Neither of them knows where the answer came from. The page asks the lesson's
// own endpoint, which answers from the lesson's own content.

export type AskAnswer = {
  answer: string;
  scope: 'lesson' | 'outside' | 'no_content';
  board: BoardStroke[];
  question: string;
  part: number;
  latencyMs: number;
  voiceMs: number | null;
};

type DockProps = {
  draft: string;
  onDraft: (value: string) => void;
  onSend: () => void;
  busy: boolean;
  recording: boolean;
  onStartRecording: () => void;
  onStopRecording: () => void;
  disabled?: boolean;
  placeholder?: string;
};

export function AskDock({
  draft,
  onDraft,
  onSend,
  busy,
  recording,
  onStartRecording,
  onStopRecording,
  disabled,
  placeholder,
}: DockProps) {
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  return (
    <form
      dir="rtl"
      className="mx-auto flex w-full max-w-3xl items-end gap-2"
      onSubmit={event => {
        event.preventDefault();
        if (!busy && draft.trim()) onSend();
      }}
    >
      <button
        type="button"
        onPointerDown={event => {
          event.preventDefault();
          if (!disabled && !busy) onStartRecording();
        }}
        onPointerUp={event => {
          event.preventDefault();
          onStopRecording();
        }}
        onPointerLeave={() => {
          if (recording) onStopRecording();
        }}
        onPointerCancel={() => {
          if (recording) onStopRecording();
        }}
        disabled={disabled || busy}
        aria-label="اسأل بصوتك"
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition ${
          recording
            ? 'border-red-300 bg-red-50 text-red-600'
            : 'border-neutral-300 bg-white text-neutral-700 hover:border-neutral-400'
        } disabled:opacity-40`}
      >
        {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
      </button>

      <textarea
        ref={inputRef}
        value={draft}
        onChange={event => onDraft(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            if (!busy && draft.trim()) onSend();
          }
        }}
        rows={1}
        disabled={disabled}
        placeholder={recording ? 'اتكلم… سيب الزرار لما تخلص' : placeholder || 'اسأل عن أي حاجة في الجزء ده…'}
        className="min-h-[44px] flex-1 resize-none rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-[13px] leading-6 text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-500 focus:outline-none disabled:bg-neutral-50"
      />

      <button
        type="submit"
        disabled={disabled || busy || !draft.trim()}
        className="flex h-11 items-center gap-1.5 rounded-xl bg-neutral-900 px-4 text-[12px] font-semibold text-white disabled:opacity-40"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        اسأل
      </button>
    </form>
  );
}

type CalloutProps = {
  answer: AskAnswer;
  busy: boolean;
  error: string;
  speaking: boolean;
  onResume: () => void;
  onClose: () => void;
};

// Written on the board, not in a side chat: same paper, same ink, a marker to
// show it belongs to the question that was asked at this point in the lesson.
export function AskCallout({ answer, busy, error, speaking, onResume, onClose }: CalloutProps) {
  useEffect(() => {
    // Nothing to focus: the callout is read, not edited.
  }, []);

  return (
    <div
      dir="rtl"
      className="pointer-events-auto absolute inset-x-2 bottom-2 z-20 rounded-2xl border-2 border-amber-400/70 bg-[#fffdf5]/97 p-3 shadow-[0_10px_30px_rgba(0,0,0,0.12)] backdrop-blur-[1px] sm:inset-x-4 sm:bottom-4 sm:p-4"
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold text-amber-700">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-[10px] text-white">؟</span>
            سؤالك · الجزء {answer.part}
            {speaking && <span className="font-normal text-neutral-400">· بيتكلم…</span>}
          </p>
          <p className="mt-1 line-clamp-2 text-[12px] leading-5 text-neutral-500">{answer.question}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="اقفل الرد"
          className="shrink-0 rounded-lg p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {busy && (
        <p className="flex items-center gap-2 py-2 text-[13px] text-neutral-500">
          <Loader2 className="h-4 w-4 animate-spin" /> بفكر…
        </p>
      )}

      {error && <p className="rounded-lg bg-red-50 px-2 py-1.5 text-[12px] text-red-700">{error}</p>}

      {!busy && !error && (
        <>
          {answer.board.length > 0 ? (
            <div className="space-y-1.5">
              {answer.board.map((stroke, index) => (
                <BoardBlockPreview key={index} stroke={stroke} />
              ))}
            </div>
          ) : (
            <p className="text-[14px] font-semibold leading-7 text-neutral-900">{answer.answer}</p>
          )}

          {answer.board.length > 0 && (
            <p className="mt-2 border-t border-amber-200/70 pt-2 text-[13px] leading-6 text-neutral-700">
              {answer.answer}
            </p>
          )}

          {answer.scope === 'outside' && (
            <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">
              السؤال ده مش من الدرس ده — الإجابة محدودة بمحتوى الدرس.
            </p>
          )}
          {answer.scope === 'no_content' && (
            <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">
              الدرس ده لسه مالوش شرح مكتوب، فمفيش حاجة أجاوب منها.
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onResume}
              className="inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 px-3 py-1.5 text-[12px] font-semibold text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              كمّل الشرح
            </button>
            <span className="text-[10px] text-neutral-400">
              الرد في {Math.max(1, Math.round(answer.latencyMs / 100) / 10)} ثانية
              {answer.voiceMs
                ? ` · الصوت في ${Math.max(1, Math.round(answer.voiceMs / 100) / 10)} ثانية`
                : ''}
            </span>
            {!answer.voiceMs && !busy && (
              <span className="rounded-lg bg-neutral-100 px-2 py-1 text-[10px] text-neutral-600">
                الصوت مش متاح دلوقتي — الرد مكتوب على السبورة
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
