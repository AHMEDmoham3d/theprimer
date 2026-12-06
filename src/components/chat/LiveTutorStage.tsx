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

// The tutor's live board: it writes the lesson while it speaks, and the student
// can interrupt with a follow-up question at any moment.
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
    <div className={cn('flex min-h-0 flex-col gap-2', className)}>
      <div className="flex flex-wrap items-center gap-2 px-1">
        <span className="flex items-center gap-1.5 text-xs text-emerald-400">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
          {status}
        </span>

        {hasSteps && (
          <span className="text-[10px] tabular-nums text-neutral-500">
            خطوة {activeIndex + 1} من {steps.length}
          </span>
        )}

        <button
          onClick={onOpenChat}
          className="mr-auto flex items-center gap-1.5 rounded-lg bg-neutral-800 px-3 py-1.5 text-xs font-medium text-neutral-300 transition hover:text-white"
          aria-label="عرض المحادثة المكتوبة"
        >
          <MessageSquare size={14} />
          المحادثة
        </button>
      </div>

      <LiveBoard
        steps={steps}
        stepIndex={activeIndex}
        className="min-h-0 flex-1"
      />

      {narration && (
        <div className="flex items-start gap-2 rounded-xl border border-[#2a2a2a] bg-[#141414] px-3 py-2">
          <Volume2 size={16} className="mt-0.5 shrink-0 text-blue-400" />
          <p dir="rtl" className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm leading-7 text-neutral-200">{narration}</p>
        </div>
      )}

      <div className="rounded-2xl border border-[#2a2a2a] bg-[#111111] p-2">
        {speechDraft && (
          <div
            dir="auto"
            className="mb-2 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-right text-xs leading-6 text-neutral-300"
          >
            {speechDraft}
          </div>
        )}

        <div className="flex items-center gap-2">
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
            className="min-w-0 flex-1 rounded-xl border border-[#2a2a2a] bg-[#0f0f0f] px-4 py-2.5 text-sm text-white placeholder:text-neutral-600 focus:outline-none disabled:opacity-50"
          />

          <button
            type="button"
            onClick={onSend}
            disabled={disabled || !followUp.trim()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-800 text-white transition hover:bg-neutral-700 disabled:opacity-30"
            aria-label="إرسال السؤال"
          >
            <Send size={17} />
          </button>
        </div>
      </div>
    </div>
  );
}
