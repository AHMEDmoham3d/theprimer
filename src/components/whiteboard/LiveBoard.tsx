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


// A lesson that is only words on a board is not a lesson. This module draws the
// figure for a step: real shapes with colour and coordinates, revealed a piece
// at a time so the student watches it being drawn instead of it appearing whole.
//
// Every figure is drawn inside the box it is given, so the same figure works on
// a phone and on a wide screen.

type FigureKind = 'landscape' | 'equation' | 'map' | 'diagram';

type Box = { x: number; y: number; w: number; h: number };

type Pen = {
  shapes: ShapeInstruction[];
  step: number;
  box: Box;
  part: number;
};

const ink = BOARD_THEME.ink;
const accent = BOARD_THEME.accent;

const at = (pen: Pen, fx: number, fy: number) => ({
  x: Math.round(pen.box.x + pen.box.w * fx),
  y: Math.round(pen.box.y + pen.box.h * fy),
});

// Each shape belongs to a part of the drawing. The lesson advances part by
// part, so the board fills in with the story instead of showing it all at once.
const push = (pen: Pen, shape: Omit<ShapeInstruction, 'delayMs' | 'id'>) => {
  pen.shapes.push({
    ...shape,
    id: `p${pen.part}-${pen.step}`,
    delayMs: pen.step * 240,
  });
  pen.step += 1;
};

const partOf = (shape: ShapeInstruction) => {
  const match = /^p(\d+)-/.exec(shape.id || '');
  return match ? Number(match[1]) : 0;
};

function label(pen: Pen, fx: number, fy: number, text: string, color = ink, fontSize = 20) {
  const point = at(pen, fx, fy);
  push(pen, {
    kind: 'text',
    color,
    x1: point.x,
    y1: point.y,
    text,
    fontSize,
    textAnchor: 'middle',
    fontWeight: 700,
  });
}

function arrow(pen: Pen, from: [number, number], to: [number, number], color = accent) {
  const a = at(pen, from[0], from[1]);
  const b = at(pen, to[0], to[1]);
  push(pen, { kind: 'arrow', color, x1: a.x, y1: a.y, x2: b.x, y2: b.y, strokeWidth: 4 });
}

function line(pen: Pen, from: [number, number], to: [number, number], color = ink, width = 3) {
  const a = at(pen, from[0], from[1]);
  const b = at(pen, to[0], to[1]);
  push(pen, { kind: 'line', color, x1: a.x, y1: a.y, x2: b.x, y2: b.y, strokeWidth: width });
}

function peak(pen: Pen, fx: number, peakY: number, halfWidth: number, color = '#0f766e') {
  const base = 0.74;
  const left = at(pen, Math.max(0.02, fx - halfWidth), base);
  const top = at(pen, fx, peakY);
  const right = at(pen, Math.min(0.98, fx + halfWidth), base);

  push(pen, {
    kind: 'polygon',
    color,
    fill: color,
    fillOpacity: 0.14,
    strokeWidth: 4,
    points: [
      { x: left.x, y: left.y },
      { x: top.x, y: top.y },
      { x: right.x, y: right.y },
    ],
  });
}

// A landscape built in four parts: the ground and one peak, the rest of the
// range, water and sun, then weathering with its labels. Labels sit in the
// empty corners so nothing is written on top of the drawing.
function landscape(pen: Pen) {
  pen.part = 0;
  line(pen, [0.02, 0.74], [0.98, 0.74], '#334155', 4);
  peak(pen, 0.26, 0.30, 0.16);
  label(pen, 0.26, 0.14, 'جبال', '#0f766e');

  pen.part = 1;
  peak(pen, 0.52, 0.18, 0.22);
  peak(pen, 0.76, 0.40, 0.14);
  line(pen, [0.47, 0.24], [0.57, 0.24], '#ffffff', 5);
  label(pen, 0.76, 0.26, 'قمم', '#0f766e');

  pen.part = 2;
  push(pen, {
    kind: 'path',
    color: '#0284c7',
    strokeWidth: 6,
    pathData: [
      `M ${at(pen, 0.18, 0.74).x} ${at(pen, 0.18, 0.74).y}`,
      `Q ${at(pen, 0.34, 0.90).x} ${at(pen, 0.34, 0.90).y},`,
      `${at(pen, 0.52, 0.80).x} ${at(pen, 0.52, 0.80).y}`,
      `T ${at(pen, 0.84, 0.92).x} ${at(pen, 0.84, 0.92).y}`,
    ].join(' '),
  });
  label(pen, 0.30, 0.98, 'نهر', '#0284c7');
  push(pen, {
    kind: 'circle',
    color: '#f59e0b',
    fill: '#fbbf24',
    fillOpacity: 0.3,
    strokeWidth: 4,
    x1: at(pen, 0.90, 0.10).x,
    y1: at(pen, 0.10, 0.10).y,
    radius: Math.round(pen.box.w * 0.035),
  });
  label(pen, 0.90, 0.02, 'شمس', '#b45309', 18);

  pen.part = 3;
  arrow(pen, [0.84, 0.18], [0.74, 0.34], '#ea580c');
  arrow(pen, [0.64, 0.58], [0.56, 0.48], '#0284c7');
  label(pen, 0.58, 0.26, 'تعرية', '#ea580c');

  pen.part = 4;
  push(pen, {
    kind: 'rect',
    color: '#7c3aed',
    fill: '#ede9fe',
    fillOpacity: 0.9,
    strokeWidth: 3,
    x1: at(pen, 0.09, 0.50).x,
    y1: at(pen, 0.50, 0.50).y,
    x2: at(pen, 0.19, 0.72).x,
    y2: at(pen, 0.72, 0.72).y,
    radius: 4,
  });
  label(pen, 0.14, 0.42, 'نشاط الإنسان', '#7c3aed', 16);
}

function equation(pen: Pen) {
  const rows: Array<[string, number, number]> = [
    ['س + ٣ = ٧', 0.18, 0],
    ['س = ٧ − ٣', 0.42, 1],
    ['س = ٤', 0.66, 2],
  ];

  rows.forEach(([text, fy, part]) => {
    pen.part = part;
    label(pen, 0.5, fy, text, accent, 34);
  });

  pen.part = 3;
  line(pen, [0.24, 0.78], [0.76, 0.78], accent, 4);
  label(pen, 0.5, 0.90, 'الطرفين متساويان دايمًا', ink, 20);
}

function map(pen: Pen) {
  pen.part = 0;
  push(pen, {
    kind: 'rect',
    color: '#0f766e',
    fill: '#ecfdf5',
    fillOpacity: 0.6,
    strokeWidth: 4,
    x1: at(pen, 0.10, 0.12).x,
    y1: at(pen, 0.12, 0.12).y,
    x2: at(pen, 0.90, 0.86).x,
    y2: at(pen, 0.86, 0.86).y,
    radius: 12,
  });

  pen.part = 1;
  line(pen, [0.24, 0.58], [0.52, 0.34], '#0369a1', 5);
  line(pen, [0.52, 0.34], [0.78, 0.60], '#0369a1', 5);

  pen.part = 2;
  line(pen, [0.78, 0.60], [0.40, 0.74], '#0369a1', 5);

  pen.part = 3;
  push(pen, {
    kind: 'map-pin',
    color: '#dc2626',
    x1: at(pen, 0.52, 0.34).x,
    y1: at(pen, 0.34, 0.34).y,
    radius: 10,
  });
  label(pen, 0.52, 0.22, 'الموقع', '#dc2626');
  label(pen, 0.30, 0.94, 'الحدود', '#0369a1');
}

function diagram(pen: Pen) {
  pen.part = 0;
  push(pen, {
    kind: 'rect',
    color: accent,
    fill: '#eff6ff',
    fillOpacity: 0.8,
    strokeWidth: 3,
    x1: at(pen, 0.10, 0.18).x,
    y1: at(pen, 0.18, 0.18).y,
    x2: at(pen, 0.40, 0.44).x,
    y2: at(pen, 0.44, 0.44).y,
    radius: 10,
  });

  pen.part = 1;
  push(pen, {
    kind: 'rect',
    color: accent,
    fill: '#eff6ff',
    fillOpacity: 0.8,
    strokeWidth: 3,
    x1: at(pen, 0.60, 0.18).x,
    y1: at(pen, 0.18, 0.18).y,
    x2: at(pen, 0.90, 0.44).x,
    y2: at(pen, 0.44, 0.44).y,
    radius: 10,
  });

  pen.part = 2;
  arrow(pen, [0.40, 0.31], [0.60, 0.31]);

  pen.part = 3;
  label(pen, 0.25, 0.31, 'سبب', ink, 18);
  label(pen, 0.75, 0.31, 'نتيجة', ink, 18);
  label(pen, 0.5, 0.60, 'العلاقة بينهم', ink, 20);
}

// Which part of the drawing a sentence is about. The tutor draws the peaks
// when it talks about mountains, the river when it talks about water, and the
// human mark when it talks about people.
function partForNarration(text: string): number {
  const value = text.toLowerCase();

  if (/إنسان|بشري|مدن|طرق|زراعة|بناء|population|human/.test(value)) return 4;
  if (/تعرية|رياح|حرارة|تجوية|erosion|weather/.test(value)) return 3;
  if (/نهر|مياه|ماء|مطر|river|water|rain/.test(value)) return 2;
  if (/قمم|قمّة|جبال|جبل|مرتفع|mountain|peak|range/.test(value)) return 1;

  return 0;
}

// The figure a step draws. An unknown or missing kind draws nothing.
function figureForStep(kind: string | undefined, box: Box): ShapeInstruction[] {
  if (!kind) return [];

  const pen: Pen = { shapes: [], step: 0, box, part: 0 };

  switch (kind as FigureKind) {
    case 'landscape':
      landscape(pen);
      break;
    case 'equation':
      equation(pen);
      break;
    case 'map':
      map(pen);
      break;
    case 'diagram':
      diagram(pen);
      break;
    default:
      return [];
  }

  return pen.shapes;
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
  // The board shows the writing of the moment, not the whole lesson: the last
  // few lines stay large and readable next to the figure, and the whole thing
  // fits the frame without panning.
  const recent = useMemo(() => entries.slice(-3), [entries]);

  // The writing is laid out for the width of the frame with a short height, so
  // the canvas stays close to its content and the type stays large on screen.
  const layout = useMemo(
    () => layoutBoard(recent, { w: viewSize.w, h: 190 }),
    [recent, viewSize.w]
  );

  // The figure for the step being explained right now: real shapes, drawn in the
  // space under the writing, revealed one piece at a time.
  const figureShapes = useMemo(() => {
    const upto = Math.max(0, Math.min(stepIndex, steps.length - 1));
    const step = steps[upto] as (typeof steps)[number] & { figure?: string };

    if (!step?.figure) return [];

    // The figure owns the top of the board and the writing starts under it, so
    // the drawing stays in view for the whole lesson instead of scrolling away.
    const box = {
      x: Math.round(layout.width * 0.06),
      y: 36,
      w: Math.round(layout.width * 0.88),
      h: 250,
    };

    // The figure fills in as the lesson goes: each step adds the next pieces.
    // The part of the drawing that belongs to what this step actually says:
    // the words decide, not the position of the step in the lesson.
    const narration = String(step.narration || '') + ' ' + String(step.label || '');
    const all = figureForStep(step.figure, box);

    // The landscape follows the words: mountains when it talks about mountains,
    // water when it talks about water. The other figures build up with the
    // lesson instead, because their parts are not named in the sentence.
    const revealed =
      step.figure === 'landscape'
        ? partForNarration(narration)
        : Math.min(3, Math.floor((upto * 4) / Math.max(1, steps.length)));

    return all.filter((shape) => partOf(shape) <= revealed);
  }, [layout.width, layout.height, layout.items, stepIndex, steps]);

  // The canvas grows when a figure is drawn below the writing, so nothing is
  // ever clipped by the edge of the board.
  const canvasHeight = useMemo(() => {
    const lowest = figureShapes.reduce(
      (max, shape) => Math.max(max, (shape.y1 ?? 0) + (shape.radius ?? 0), shape.y2 ?? 0),
      0
    );

    return Math.max(
      layout.height + (figureShapes.length > 0 ? 300 : 0),
      Math.round(lowest + 60)
    );
  }, [figureShapes, layout.height]);

  // Where the tutor is pointing: the last line written for this step.
  const pointer = useMemo(() => {
    const upto = Math.max(0, Math.min(stepIndex, steps.length - 1));
    const current = layout.items.filter((item) => item.step === upto);
    const target = current[current.length - 1];

    if (!target) return null;

    return {
      x: target.x + target.w / 2 + 26,
      y: target.y,
      tip: target.x + target.w / 2 + 8,
    };
  }, [layout.items, stepIndex, steps.length]);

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
            width: '100%',
            height: '100%',
          }}
        >
          <svg
            viewBox={`0 0 ${layout.width} ${canvasHeight}`}
            width="100%"
            height="100%"
            preserveAspectRatio="xMidYMin meet"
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

            {pointer && !hidden.has(`pointer-${pointer.y}`) && (
              <g className="wb-fade" style={{ animationDelay: '120ms' }}>
                <circle cx={pointer.x} cy={pointer.y + (figureShapes.length > 0 ? 300 : 0)} r={7} fill={BOARD_THEME.accent} opacity={0.85} />
                <line
                  x1={pointer.x - 4}
                  y1={pointer.y + (figureShapes.length > 0 ? 300 : 0)}
                  x2={pointer.tip}
                  y2={pointer.y + (figureShapes.length > 0 ? 300 : 0)}
                  stroke={BOARD_THEME.accent}
                  strokeWidth={4}
                  strokeLinecap="round"
                />
              </g>
            )}

            {figureShapes.map((shape, index) => (
              <g key={`figure-${index}`} className="wb-fade" style={{ animationDelay: `${shape.delayMs ?? 0}ms` }}>
                <BoardShape shape={shape} />
              </g>
            ))}

            <g transform={`translate(0, ${figureShapes.length > 0 ? 300 : 0})`}>
              {layout.shapes.map((shape, index) =>
                shape.id && hidden.has(shape.id) ? null : (
                  <g key={index} className="wb-fade" style={{ animationDelay: `${shape.delayMs ?? 0}ms` }}>
                    <BoardShape shape={shape} />
                  </g>
                )
              )}
            </g>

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
