import { useMemo } from 'react';
import { PenTool } from 'lucide-react';

import type { ShapeInstruction, StepAnimation } from '@/types';
import { ShapeRenderer } from '@/components/whiteboard/Whiteboard';
import { cn } from '@/lib/utils';

// Handwriting look for the tutor's board. Falls back to the site font when the
// web font has not loaded, so the board never waits on it.
const HANDWRITING_FONT = "'Aref Ruqaa', 'Cairo', sans-serif";

interface LiveBoardProps {
  steps: StepAnimation[];
  stepIndex: number;
  className?: string;
}

function withHandwriting(shape: ShapeInstruction): ShapeInstruction {
  const next: ShapeInstruction = { ...shape };

  if (next.kind === 'text') {
    if (!next.fontFamily) {
      next.fontFamily = HANDWRITING_FONT;
    }

    // Arabic runs read right to left, so a shape anchored at its start would
    // run off the left edge of the board. Anchor it at its end instead: the
    // words still begin at the x the lesson asked for and run to the right.
    const isArabic = ARABIC_TEXT.test(next.text || '');

    if (isArabic && (next.textAnchor ?? 'start') === 'start') {
      next.textAnchor = 'end';
    }
  }

  if (next.children && next.children.length > 0) {
    next.children = next.children.map(withHandwriting);
  }

  return next;
}

const ARABIC_TEXT = /[\u0600-\u06FF\u0750-\u077F]/;

function writeDuration(text?: string) {
  return Math.min(1800, Math.max(400, (text || '').length * 70));
}

function BoardShape({ shape }: { shape: ShapeInstruction }) {
  const prepared = useMemo(() => withHandwriting(shape), [shape]);

  // Written words are revealed left-to-right (right-to-left for Arabic) so the
  // board reads like someone writing, not like a label appearing.
  if (prepared.kind === 'text') {
    return (
      <g
        className="wb-write"
        style={{
          direction: ARABIC_TEXT.test(prepared.text || '') ? 'rtl' : 'ltr',
          animationDuration: `${writeDuration(prepared.text)}ms`,
          animationDelay: `${Math.max(0, prepared.delayMs ?? 0)}ms`,
        }}
      >
        <ShapeRenderer shape={prepared} />
      </g>
    );
  }

  return <ShapeRenderer shape={prepared} />;
}

export function LiveBoard({ steps, stepIndex, className }: LiveBoardProps) {
  const hasSteps = steps.length > 0;
  const activeIndex = hasSteps
    ? Math.max(0, Math.min(stepIndex, steps.length - 1))
    : 0;
  const visibleSteps = hasSteps ? steps.slice(0, activeIndex + 1) : [];
  const currentStep = hasSteps ? steps[activeIndex] : null;

  return (
    <div
      className={cn(
        'relative flex min-h-0 flex-col overflow-hidden rounded-2xl border border-neutral-300 bg-white shadow-lg',
        className
      )}
    >
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center bg-[#fbfcfe]"
        style={{
          backgroundImage:
            'linear-gradient(to right, #e8edf3 1px, transparent 1px), linear-gradient(to bottom, #e8edf3 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      >
        <div
          className="relative w-full max-w-full"
          style={{ aspectRatio: '500 / 320', maxHeight: '100%' }}
        >
        <svg
          viewBox="0 0 500 320"
          className="h-full w-full"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="سبورة المدرس"
        >
          <defs>
            <pattern
              id="live-board-grid"
              width="25"
              height="25"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 25 0 L 0 0 0 25"
                fill="none"
                stroke="#e8edf3"
                strokeWidth="0.8"
              />
            </pattern>
          </defs>

          <style>
            {`
              @import url('https://fonts.googleapis.com/css2?family=Aref+Ruqaa:wght@400;700&display=swap');

              @keyframes wb-draw {
                from {
                  stroke-dashoffset: 100;
                }
                to {
                  stroke-dashoffset: 0;
                }
              }

              @keyframes wb-fade {
                from {
                  opacity: 0;
                }
                to {
                  opacity: 1;
                }
              }

              @keyframes wb-appear {
                from {
                  opacity: 0;
                  transform: scale(0.65);
                }
                to {
                  opacity: 1;
                  transform: scale(1);
                }
              }

              @keyframes wb-write {
                from {
                  clip-path: inset(0 0 0 100%);
                }
                to {
                  clip-path: inset(0 0 0 0);
                }
              }

              .wb-draw {
                stroke-dasharray: 100;
                stroke-dashoffset: 100;
                animation-name: wb-draw;
                animation-timing-function: ease-in-out;
                animation-fill-mode: forwards;
              }

              .wb-fade {
                opacity: 0;
                animation: wb-fade 450ms ease forwards;
              }

              .wb-appear {
                opacity: 0;
                transform-box: fill-box;
                transform-origin: center;
                animation: wb-appear 500ms ease forwards;
              }

              .wb-write {
                animation-name: wb-write;
                animation-timing-function: linear;
                animation-fill-mode: both;
              }
            `}
          </style>


          {visibleSteps.map((step, stepPosition) =>
            (step.shapes ?? []).map((shape, shapePosition) => (
              <BoardShape
                key={`${stepPosition}-${shapePosition}`}
                shape={shape}
              />
            ))
          )}
        </svg>
        </div>

        {hasSteps && (
          <div className="absolute left-3 top-3 flex gap-1.5 rounded-full bg-white/90 px-2 py-2 shadow-sm">
            {steps.map((step, index) => (
              <div
                key={step.id || index}
                className={cn(
                  'h-2 rounded-full transition-all duration-300',
                  index <= activeIndex ? 'w-7 bg-blue-600' : 'w-2 bg-neutral-300'
                )}
              />
            ))}
          </div>
        )}

        {currentStep?.label && (
          <div className="absolute bottom-3 right-3 max-w-[80%] rounded-lg border border-neutral-200 bg-white/95 px-3 py-2 text-sm font-semibold text-neutral-800 shadow-sm">
            {currentStep.label}
          </div>
        )}

        {!hasSteps && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-neutral-500">
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-neutral-300 bg-white shadow-sm">
              <PenTool size={22} className="animate-pulse text-blue-600" />
            </div>

            <p className="text-base font-semibold text-neutral-600">
              السبورة جاهزة
            </p>

            <p className="text-sm text-neutral-400">
              المدرس هيكتب الدرس هنا خطوة بخطوة
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
