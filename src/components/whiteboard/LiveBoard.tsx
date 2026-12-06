import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PenTool } from 'lucide-react';

import type { ShapeInstruction, StepAnimation } from '@/types';
import { ShapeRenderer } from '@/components/whiteboard/Whiteboard';
import { BOARD_CANVAS, BOARD_FONT, BOARD_THEME, layoutBoard, type BoardItem } from '@/lib/boardLayout';
import { cn } from '@/lib/utils';

interface LiveBoardProps {
  steps: StepAnimation[];
  stepIndex: number;
  selected: BoardItem | null;
  onSelect: (item: BoardItem | null) => void;
  recentreSignal: number;
  // Height kept clear at the bottom for the narration caption, the pill and the
  // mic. The writing is clipped above it, so nothing is ever covered.
  bandHeight: number;
  // Height kept clear at the top so the floating chips never sit on the writing.
  topInset?: number;
  className?: string;
}

function BoardShape({ shape }: { shape: ShapeInstruction }) {
  return <ShapeRenderer shape={{ ...shape, fontFamily: shape.fontFamily ?? BOARD_FONT }} />;
}

// The tutor's board: a canvas bigger than the screen. The student drags it in
// any direction, taps a piece to ask about it, and new writing is brought into
// view as the lesson advances.
export function LiveBoard({
  steps,
  stepIndex,
  selected,
  onSelect,
  recentreSignal,
  bandHeight,
  topInset = 0,
  className,
}: LiveBoardProps) {
  const viewRef = useRef<HTMLDivElement | null>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ id: number; startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const started = useRef(false);
  const lastStep = useRef(-1);
  const [viewSize, setViewSize] = useState({ w: 0, h: 0 });

  const theme = BOARD_THEME;

  const entries = useMemo(() => {
    const upto = Math.max(0, Math.min(stepIndex, steps.length - 1));

    return steps
      .slice(0, upto + 1)
      .flatMap((step, index) => (step.blocks ?? []).map((block) => ({ block, step: index })));
  }, [steps, stepIndex]);

  // The board is laid out for the size of the window the student is holding, so
  // the writing fills the width of the board and stays at a readable size.
  const layout = useMemo(() => layoutBoard(entries, viewSize), [entries, viewSize]);

  useEffect(() => {
    const host = viewRef.current;

    if (!host) return;

    const measure = () => {
      const rect = host.getBoundingClientRect();

      setViewSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
    };

    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(host);

    return () => observer.disconnect();
  }, []);

  // A block is either wholly on the board or not drawn at all: nothing is ever
  // sliced in half by the edge of the visible area.
  const hidden = useMemo(() => {
    const hiddenIds = new Set<string>();

    if (viewSize.h <= 0) return hiddenIds;

    const top = -pan.y;
    const bottom = top + viewSize.h;

    layout.items.forEach((item) => {
      if (item.y - item.h / 2 < top - 1 || item.y + item.h / 2 > bottom + 1) {
        hiddenIds.add(item.id);
      }
    });

    return hiddenIds;
  }, [layout.items, pan.y, viewSize.h]);

  // The board can never be dragged past its own edges: panning stops when an
  // edge of the canvas reaches an edge of the screen.
  const clampTo = useCallback(
    (next: { x: number; y: number }) => {
      const host = viewRef.current;

      if (!host) return next;

      const rect = host.getBoundingClientRect();
      const maxX = Math.max(0, (layout.width - rect.width) / 2);
      const maxY = Math.max(0, (layout.height - rect.height) / 2);

      return {
        x: Math.min(Math.max(next.x, -maxX), maxX),
        y: Math.min(Math.max(next.y, -maxY), maxY),
      };
    },
    [layout.width, layout.height]
  );

  // The first view lines the top of the lesson up with the top of the screen,
  // so arriving at a lesson shows its beginning.
  const topOfBoard = useCallback(() => {
    const host = viewRef.current;
    const first = layout.items[0];

    if (!host || !first) return { x: 0, y: 0 };

    const rect = host.getBoundingClientRect();
    const margin = Math.round(rect.height * 0.06);

    return clampTo({ x: rect.width / 2 - first.x, y: margin - (first.y - first.h / 2) });
  }, [layout.items, clampTo]);

  const centreOnLatest = useCallback(() => {
    const host = viewRef.current;
    const latest = layout.items[layout.items.length - 1];

    if (!host || !latest) return;

    const rect = host.getBoundingClientRect();

    setPan(clampTo({ x: rect.width / 2 - latest.x, y: rect.height / 2 - latest.y }));
  }, [layout.items, clampTo]);

  // Arriving at a lesson shows its beginning, not the middle.
  useEffect(() => {
    if (started.current || layout.items.length === 0) return;

    const host = viewRef.current;

    if (!host || viewSize.w <= 0) return;

    started.current = true;
    // The step we arrived on is already in view; only later steps move the board.
    lastStep.current = stepIndex;
    setPan(topOfBoard());
  }, [layout.items.length, topOfBoard, stepIndex, viewSize.w]);

  // After that, new writing is followed as the lesson advances.
  useEffect(() => {
    if (!started.current) return;
    if (lastStep.current === stepIndex) return;

    lastStep.current = stepIndex;
    centreOnLatest();
  }, [stepIndex, centreOnLatest]);

  useEffect(() => {
    if (recentreSignal > 0) centreOnLatest();
  }, [recentreSignal, centreOnLatest]);

  const pointToCanvas = (clientX: number, clientY: number) => {
    const host = viewRef.current;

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
      setPan(clampTo({ x: state.originX + dx, y: state.originY + dy }));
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

  return (
    <div
      className={cn('absolute inset-0 overflow-hidden', className)}
      style={{
        backgroundColor: theme.paper,
        backgroundImage: `linear-gradient(to bottom, ${theme.rule} 1px, transparent 1px)`,
        backgroundSize: '100% 34px',
      }}
    >
      <div
        ref={viewRef}
        className={cn('absolute inset-x-0 top-0 overflow-hidden', dragging ? 'cursor-grabbing' : 'cursor-grab')}
        style={{ top: topInset, bottom: bandHeight, touchAction: 'none', userSelect: 'none' }}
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
              `}
            </style>

            {layout.shapes.map((shape, index) =>
              shape.id && hidden.has(shape.id) ? null : (
                <g key={index} className="wb-fade" style={{ animationDelay: `${shape.delayMs ?? 0}ms` }}>
                  <BoardShape shape={shape} />
                </g>
              )
            )}

            {selected && !hidden.has(selected.id) && (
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
    </div>
  );
}
