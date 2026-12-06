import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PenTool } from 'lucide-react';

import type { ShapeInstruction, StepAnimation } from '@/types';
import { ShapeRenderer } from '@/components/whiteboard/Whiteboard';
import { BOARD_CANVAS, BOARD_FONT, BOARD_THEMES, layoutBoard, type BoardItem, type BoardLook } from '@/lib/boardLayout';
import { cn } from '@/lib/utils';

interface LiveBoardProps {
  steps: StepAnimation[];
  stepIndex: number;
  look: BoardLook;
  selected: BoardItem | null;
  onSelect: (item: BoardItem | null) => void;
  recentreSignal: number;
  className?: string;
}

function BoardShape({ shape }: { shape: ShapeInstruction }) {
  return <ShapeRenderer shape={{ ...shape, fontFamily: shape.fontFamily ?? BOARD_FONT }} />;
}

// The tutor's board: a canvas bigger than the screen. The student drags it in
// any direction, taps a piece to ask about it, and the current step is always
// brought back into view as the lesson advances.
export function LiveBoard({ steps, stepIndex, look, selected, onSelect, recentreSignal, className }: LiveBoardProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ id: number; startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);

  const theme = BOARD_THEMES[look];

  const entries = useMemo(() => {
    const upto = Math.max(0, Math.min(stepIndex, steps.length - 1));

    return steps
      .slice(0, upto + 1)
      .flatMap((step, index) => (step.blocks ?? []).map((block) => ({ block, step: index })));
  }, [steps, stepIndex]);

  const layout = useMemo(() => layoutBoard(entries, look), [entries, look]);

  const clamp = useCallback((next: { x: number; y: number }) => {
    const host = hostRef.current;

    if (!host) return next;

    const rect = host.getBoundingClientRect();
    const maxX = Math.max(0, (BOARD_CANVAS.w - rect.width) / 2) + rect.width * 0.25;
    const maxY = Math.max(0, (BOARD_CANVAS.h - rect.height) / 2) + rect.height * 0.25;

    return {
      x: Math.min(Math.max(next.x, -maxX), maxX),
      y: Math.min(Math.max(next.y, -maxY), maxY),
    };
  }, []);

  // Keep the newest thing the tutor wrote in the middle of the screen.
  const centreOnLatest = useCallback(() => {
    const host = hostRef.current;
    const latest = layout.items[layout.items.length - 1];

    if (!host || !latest) return;

    const rect = host.getBoundingClientRect();

    setPan(
      clamp({
        x: rect.width / 2 - latest.x,
        y: rect.height / 2 - latest.y,
      })
    );
  }, [layout.items, clamp]);

  useEffect(() => {
    centreOnLatest();
  }, [stepIndex, look, centreOnLatest]);

  useEffect(() => {
    if (recentreSignal > 0) centreOnLatest();
  }, [recentreSignal, centreOnLatest]);

  const pointToCanvas = (clientX: number, clientY: number) => {
    const host = hostRef.current;

    if (!host) return null;

    const rect = host.getBoundingClientRect();

    return { x: clientX - rect.left - pan.x, y: clientY - rect.top - pan.y };
  };

  const hitTest = (point: { x: number; y: number } | null) => {
    if (!point) return null;

    const hits = layout.items.filter(
      (item) =>
        Math.abs(point.x - item.x) <= item.w / 2 &&
        Math.abs(point.y - item.y) <= item.h / 2
    );

    if (hits.length === 0) return null;

    // The smallest piece under the finger is the one the student meant.
    return hits.sort((a, b) => a.w * a.h - b.w * b.h)[0];
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;

    drag.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: pan.x,
      originY: pan.y,
      moved: false,
    };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;

    if (!state || state.id !== event.pointerId) return;

    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;

    if (!state.moved && Math.hypot(dx, dy) > 6) state.moved = true;

    if (state.moved) {
      setPan(clamp({ x: state.originX + dx, y: state.originY + dy }));
    }
  };

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;

    drag.current = null;
    setDragging(false);

    if (!state || state.id !== event.pointerId) return;

    // A tap, not a drag: the student is pointing at a piece of the board.
    if (!state.moved) {
      onSelect(hitTest(pointToCanvas(event.clientX, event.clientY)));
    }
  };

  const hasSteps = steps.length > 0;
  const dotSize = look === 'grid' ? 44 : 0;

  return (
    <div
      ref={hostRef}
      className={cn('absolute inset-0 overflow-hidden', dragging ? 'cursor-grabbing' : 'cursor-grab', className)}
      style={{
        backgroundColor: theme.paper,
        backgroundImage:
          look === 'grid'
            ? `linear-gradient(to right, rgba(56,189,248,0.10) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,189,248,0.10) 1px, transparent 1px)`
            : 'linear-gradient(to bottom, rgba(20,24,31,0.05) 1px, transparent 1px)',
        backgroundSize: look === 'grid' ? `${dotSize}px ${dotSize}px` : `100% ${Math.round(34)}px`,
        touchAction: 'none',
        userSelect: 'none',
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div
        className="absolute left-0 top-0"
        style={{
          width: layout.width,
          height: layout.height,
          transform: `translate3d(${Math.round(pan.x)}px, ${Math.round(pan.y)}px, 0)`,
        }}
      >
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
          height={layout.height}
          role="img"
          aria-label="سبورة المدرس"
        >
          <style>
            {`
              @keyframes wb-fade {
                from { opacity: 0; }
                to { opacity: 1; }
              }

              .wb-fade {
                opacity: 0;
                animation: wb-fade 420ms ease forwards;
              }

              @keyframes wb-draw {
                from { stroke-dashoffset: 100; }
                to { stroke-dashoffset: 0; }
              }

              .wb-draw {
                stroke-dasharray: 100;
                stroke-dashoffset: 100;
                animation: wb-draw 520ms ease-in-out forwards;
              }
            `}
          </style>

          {layout.shapes.map((shape, index) => (
            <g key={index} className="wb-fade" style={{ animationDelay: `${shape.delayMs ?? 0}ms` }}>
              <BoardShape shape={shape} />
            </g>
          ))}

          {selected && (
            <rect
              x={selected.x - selected.w / 2 - 10}
              y={selected.y - selected.h / 2 - 10}
              width={selected.w + 20}
              height={selected.h + 20}
              rx={14}
              fill="none"
              stroke={theme.accent}
              strokeWidth={3}
              strokeDasharray="10 8"
              opacity={0.9}
            />
          )}
        </svg>
      </div>

      {!hasSteps && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3">
          <div
            className="flex h-14 w-14 items-center justify-center rounded-full border"
            style={{ borderColor: theme.panelStroke, color: theme.accent }}
          >
            <PenTool size={22} className="animate-pulse" />
          </div>

          <p className="text-base font-semibold" style={{ color: theme.ink }}>
            السبورة جاهزة
          </p>

          <p className="text-sm opacity-60" style={{ color: theme.ink }}>
            المدرس هيكتب الدرس هنا خطوة بخطوة
          </p>
        </div>
      )}
    </div>
  );
}
