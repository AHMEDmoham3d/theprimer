import { Mic, MicOff, MessageSquare, Send, Volume2 } from 'lucide-react';

import type { StepAnimation } from '@/types';
import { LiveBoard } from '@/components/whiteboard/LiveBoard';
import { cn } from '@/lib/utils';

interface LiveTutorStageProps {
  steps: StepAnimation[];
  stepIndex: number;
  status: string;
  isListening: boolean;
  micMuted: boolean;
  followUp: string;
  onFollowUpChange: (value: string) => void;
  onSend: () => void;
  onToggleMic: () => void;
  onOpenChat: () => void;
  disabled?: boolean;
  speechDraft?: string;
  className?: string;
}

// The tutor's live board: the dotted paper is the screen, the tutor writes the
// lesson on it while it speaks, and only the small controls float on top.
export function LiveTutorStage({
  steps,
  stepIndex,
  status,
  isListening,
  micMuted,
  followUp,
  onFollowUpChange,
  onSend,
  onToggleMic,
  onOpenChat,
  disabled = false,
  speechDraft = '',
  className,
}: LiveTutorStageProps) {
  const hasSteps = steps.length > 0;
  const activeIndex = hasSteps
    ? Math.max(0, Math.min(stepIndex, steps.length - 1))
    : 0;
  const narration = hasSteps ? steps[activeIndex]?.narration : '';

  return (
    <div className={cn('relative min-h-0 flex-1 overflow-hidden', className)}>
      <LiveBoard
        steps={steps}
        stepIndex={activeIndex}
        className="absolute inset-0"
        reserveBottom={164}
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-white/65 px-3 py-1.5 text-[11px] text-neutral-700 backdrop-blur-sm">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
          <span>{status}</span>

          {hasSteps && (
            <span className="tabular-nums text-neutral-500">
              خطوة {activeIndex + 1} من {steps.length}
            </span>
          )}
        </div>

        <button
          onClick={onOpenChat}
          className="pointer-events-auto flex items-center gap-1.5 rounded-full bg-white/65 px-3 py-1.5 text-[11px] font-medium text-neutral-700 backdrop-blur-sm transition hover:bg-white/90"
          aria-label="عرض المحادثة المكتوبة"
        >
          <MessageSquare size={13} />
          المحادثة
        </button>
      </div>

      {narration && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[4.75rem] flex justify-center px-4">
          <div className="flex max-w-3xl items-start gap-2 rounded-2xl bg-white/70 px-4 py-2 backdrop-blur-sm">
            <Volume2 size={15} className="mt-1 shrink-0 text-neutral-500" />
            <p dir="rtl" className="min-w-0 whitespace-pre-wrap break-words text-[13px] leading-6 text-neutral-800">
              {narration}
            </p>
          </div>
        </div>
      )}

      <div className="absolute inset-x-0 bottom-3 flex flex-col items-center gap-2 px-4">
        {speechDraft && (
          <div
            dir="auto"
            className="w-full max-w-2xl rounded-xl bg-white/70 px-3 py-2 text-right text-xs leading-6 text-neutral-700 backdrop-blur-sm"
          >
            {speechDraft}
          </div>
        )}

        <div className="flex w-full max-w-2xl items-center gap-2 rounded-full border border-black/10 bg-[#141414]/95 px-2 py-1.5 shadow-lg backdrop-blur">
          <button
            type="button"
            onClick={onToggleMic}
            disabled={disabled}
            className={cn(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40',
              isListening
                ? 'animate-pulse border-red-400 bg-red-500 text-white'
                : 'border-emerald-400/40 bg-emerald-500 text-white hover:bg-emerald-400'
            )}
            aria-label={micMuted ? 'تشغيل الميكروفون' : 'كتم الميكروفون'}
            title={micMuted ? 'تشغيل الميكروفون' : 'كتم الميكروفون'}
          >
            {micMuted ? <MicOff size={18} /> : <Mic size={18} />}
          </button>

          <input
            value={followUp}
            onChange={(event) => onFollowUpChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                onSend();
              }
            }}
            placeholder="اسأل سؤال متابعة..."
            disabled={disabled}
            className="min-w-0 flex-1 bg-transparent px-2 text-sm text-white placeholder:text-neutral-500 focus:outline-none disabled:opacity-50"
          />

          <button
            type="button"
            onClick={onSend}
            disabled={disabled || !followUp.trim()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral-800 text-white transition hover:bg-neutral-700 disabled:opacity-30"
            aria-label="إرسال السؤال"
          >
            <Send size={17} />
          </button>
        </div>
      </div>
    </div>
  );
}
