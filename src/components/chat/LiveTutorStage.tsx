import { useState } from 'react';
import { Mic, MicOff, MessageSquare, Send, Volume2, X } from 'lucide-react';

import type { StepAnimation } from '@/types';
import { LiveBoard } from '@/components/whiteboard/LiveBoard';
import type { BoardItem, BoardLook } from '@/lib/boardLayout';
import { cn } from '@/lib/utils';

interface LiveTutorStageProps {
  steps: StepAnimation[];
  stepIndex: number;
  status: string;
  soundPrompt?: boolean;
  isListening: boolean;
  micMuted: boolean;
  followUp: string;
  onFollowUpChange: (value: string) => void;
  onSend: () => void;
  onToggleMic: () => void;
  onOpenChat: () => void;
  look: BoardLook;
  onToggleLook: () => void;
  selected: BoardItem | null;
  onSelect: (item: BoardItem | null) => void;
  onRecentre: () => void;
  disabled?: boolean;
  speechDraft?: string;
  className?: string;
}

// The tutor's live board: a canvas the student can drag and point at, with the
// lesson written on it while the tutor speaks.
export function LiveTutorStage({
  steps,
  stepIndex,
  status,
  soundPrompt = false,
  isListening,
  micMuted,
  followUp,
  onFollowUpChange,
  onSend,
  onToggleMic,
  onOpenChat,
  look,
  onToggleLook,
  selected,
  onSelect,
  onRecentre,
  disabled = false,
  speechDraft = '',
  className,
}: LiveTutorStageProps) {
  const hasSteps = steps.length > 0;
  const activeIndex = hasSteps ? Math.max(0, Math.min(stepIndex, steps.length - 1)) : 0;
  const narration = hasSteps ? steps[activeIndex]?.narration : '';
  const dark = look === 'grid';
  const [recentre, setRecentre] = useState(0);

  return (
    <div className={cn('relative min-h-0 flex-1 overflow-hidden', className)}>
      <LiveBoard
        steps={steps}
        stepIndex={activeIndex}
        look={look}
        selected={selected}
        onSelect={onSelect}
        recentreSignal={recentre}
        bandHeight={210}
        className="absolute inset-0"
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={onOpenChat}
            className={cn(
              'flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium backdrop-blur transition',
              dark
                ? 'bg-white/10 text-white hover:bg-white/20'
                : 'bg-black/5 text-neutral-700 hover:bg-black/10'
            )}
            aria-label="عرض المحادثة المكتوبة"
          >
            <MessageSquare size={13} />
            المحادثة
          </button>

          <button
            onClick={() => {
              setRecentre((value) => value + 1);
              onRecentre();
            }}
            className={cn(
              'rounded-full px-3 py-1.5 text-[11px] font-medium backdrop-blur transition',
              dark
                ? 'bg-white/10 text-white hover:bg-white/20'
                : 'bg-black/5 text-neutral-700 hover:bg-black/10'
            )}
          >
            رجّعني للبداية
          </button>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={onToggleLook}
            className={cn(
              'rounded-full px-3 py-1.5 text-[11px] font-medium backdrop-blur transition',
              dark
                ? 'bg-white/10 text-white hover:bg-white/20'
                : 'bg-black/5 text-neutral-700 hover:bg-black/10'
            )}
            aria-label="تغيير شكل السبورة"
          >
            {look === 'grid' ? 'شكل ١' : 'شكل ٢'}
          </button>

          <div
            className={cn(
              'flex items-center gap-2 rounded-full px-3 py-1.5 text-[11px] backdrop-blur',
              dark ? 'bg-white/10 text-white' : 'bg-black/5 text-neutral-700'
            )}
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
            <span>{status}</span>

            {hasSteps && (
              <span className="tabular-nums opacity-60">
                خطوة {activeIndex + 1} من {steps.length}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-3 flex flex-col items-center gap-2 px-4">
        {soundPrompt && (
          <div
            className={cn(
              'pointer-events-none flex items-center gap-2 rounded-full px-3 py-1.5 text-[11px] backdrop-blur',
              dark ? 'bg-emerald-500/25 text-white' : 'bg-emerald-50 text-emerald-900'
            )}
          >
            <Volume2 size={13} className="animate-pulse" />
            <span>دوس في أي حتة عشان تسمع الشرح</span>
          </div>
        )}

        {narration && (
          <div
            className={cn(
              'flex w-full max-w-2xl items-start gap-2 rounded-2xl px-4 py-2 backdrop-blur-sm',
              dark ? 'bg-black/40 text-white' : 'bg-white/85 text-neutral-800'
            )}
          >
            <Volume2 size={15} className="mt-1 shrink-0 opacity-70" />
            <p dir="rtl" className="min-w-0 whitespace-pre-wrap break-words text-[13px] leading-6">
              {narration}
            </p>
          </div>
        )}

        {selected && (
          <div
            className={cn(
              'flex w-full max-w-2xl items-center gap-2 rounded-full px-3 py-1.5 text-[11px] backdrop-blur',
              dark ? 'bg-white/10 text-white' : 'bg-white/85 text-neutral-800'
            )}
          >
            <span className="opacity-60">اسأل عن:</span>
            <span className="min-w-0 flex-1 truncate font-semibold">{selected.text}</span>
            <button
              onClick={() => onSelect(null)}
              className="rounded-full p-1 opacity-70 transition hover:opacity-100"
              aria-label="إلغاء التحديد"
            >
              <X size={12} />
            </button>
          </div>
        )}

        {speechDraft && (
          <div
            dir="auto"
            className={cn(
              'w-full max-w-2xl rounded-xl px-3 py-2 text-right text-xs leading-6 backdrop-blur',
              dark ? 'bg-white/10 text-white' : 'bg-white/85 text-neutral-700'
            )}
          >
            {speechDraft}
          </div>
        )}

        <div
          className={cn(
            'flex w-full max-w-2xl items-center gap-2 rounded-full border px-2 py-1.5 shadow-lg backdrop-blur',
            dark ? 'border-white/15 bg-black/50' : 'border-black/10 bg-white/95'
          )}
        >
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
            placeholder={selected ? `اسأل عن "${selected.text.slice(0, 24)}"...` : 'اسأل سؤال متابعة...'}
            disabled={disabled}
            className={cn(
              'min-w-0 flex-1 bg-transparent px-2 text-sm focus:outline-none disabled:opacity-50',
              dark ? 'text-white placeholder:text-white/45' : 'text-neutral-900 placeholder:text-neutral-400'
            )}
          />

          <button
            type="button"
            onClick={onSend}
            disabled={disabled || !followUp.trim()}
            className={cn(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition disabled:opacity-30',
              dark ? 'bg-white text-neutral-900 hover:bg-white/85' : 'bg-neutral-900 text-white hover:bg-neutral-700'
            )}
            aria-label="إرسال السؤال"
          >
            <Send size={17} />
          </button>
        </div>
      </div>
    </div>
  );
}
