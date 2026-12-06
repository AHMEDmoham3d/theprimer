import { useEffect, useMemo, useRef, useState } from 'react';
import { PenTool } from 'lucide-react';

import type { ShapeInstruction, StepAnimation } from '@/types';
import { ShapeRenderer } from '@/components/whiteboard/Whiteboard';
import { BOARD_FONT, BOARD_PAPER, blocksToShapes } from '@/lib/boardLayout';
import { cn } from '@/lib/utils';

// Handwriting look for the tutor's board. Falls back to the site font when the
// web font has not loaded, so the board never waits on it.
const HANDWRITING_FONT = BOARD_FONT;

interface LiveBoardProps {
  steps: StepAnimation[];
  stepIndex: number;
  className?: string;
  // Space kept clear at the bottom for the floating follow-up pill and caption.
  reserveBottom?: number;
}

function withHandwriting(shape: ShapeInstruction): ShapeInstruction {
  const next: ShapeInstruction = { ...shape };

  if (next.kind === 'text') {
    if (!next.fontFamily) {
      next.fontFamily = HANDWRITING_FONT;
    }

    // Arabic runs read right to left. The wrapper below sets direction: rtl,
    // which makes "start" the right edge, so the words begin where the lesson
    // asked for and run leftwards across the board.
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

const BOX_PADDING_X = 14;
const BOX_PADDING_Y = 9;

function boxOf(shape: ShapeInstruction) {
  return {
    x: ((shape.x1 ?? 0) + (shape.x2 ?? 0)) / 2,
    y: ((shape.y1 ?? 0) + (shape.y2 ?? 0)) / 2,
    w: Math.abs((shape.x2 ?? 0) - (shape.x1 ?? 0)),
    h: Math.abs((shape.y2 ?? 0) - (shape.y1 ?? 0)),
  };
}

function pointOf(shape: ShapeInstruction) {
  return { x: shape.x1 ?? 0, y: shape.y1 ?? 0 };
}

function textWidth(text: string, fontSize: number) {
  return Math.max(1, text.trim().length) * fontSize * 0.5;
}

// Where a ray from the box centre towards a point leaves the box.
function edgePoint(box: { x: number; y: number; w: number; h: number }, towards: { x: number; y: number }) {
  const dx = towards.x - box.x;
  const dy = towards.y - box.y;

  if (dx === 0 && dy === 0) {
    return { x: box.x, y: box.y };
  }

  const halfW = Math.max(box.w / 2, 1);
  const halfH = Math.max(box.h / 2, 1);
  const scale = Math.min(
    dx === 0 ? Infinity : halfW / Math.abs(dx),
    dy === 0 ? Infinity : halfH / Math.abs(dy)
  );

  return { x: box.x + dx * scale, y: box.y + dy * scale };
}

function clampItem(item: BoxedItem) {
  const box = boxOf(item.box);
  const x = Math.min(Math.max(box.x, box.w / 2 + 6), 494 - box.w / 2);
  const y = Math.min(Math.max(box.y, box.h / 2 + 6), 314 - box.h / 2);

  item.box = {
    ...item.box,
    x1: x - box.w / 2,
    y1: y - box.h / 2,
    x2: x + box.w / 2,
    y2: y + box.h / 2,
  };
  item.text = { ...item.text, x1: x, y1: y + (item.text.fontSize ?? 22) * 0.34 };
}

function moveItem(item: BoxedItem, dy: number) {
  const box = boxOf(item.box);

  item.box = {
    ...item.box,
    y1: box.y - box.h / 2 + dy,
    y2: box.y + box.h / 2 + dy,
  };
  item.text = {
    ...item.text,
    y1: box.y + dy + (item.text.fontSize ?? 22) * 0.34,
  };
}

// Boxes never overlap and never hang off the board. Items that share a column
// are stacked with even spacing, and a column that is too tall slides up.
function settleBoxes(items: BoxedItem[]) {
  items.forEach(clampItem);

  const columns: BoxedItem[][] = [];

  items.forEach((item) => {
    const centre = boxOf(item.box);
    const column = columns.find((group) => {
      const other = boxOf(group[0].box);
      return Math.abs(other.x - centre.x) < 45;
    });

    if (column) {
      column.push(item);
    } else {
      columns.push([item]);
    }
  });

  columns.forEach((column) => {
    column.sort((a, b) => boxOf(a.box).y - boxOf(b.box).y);

    let gap = 10;
    let total = column.reduce((sum, item) => sum + boxOf(item.box).h, 0) + gap * (column.length - 1);

    if (total > 300 && column.length > 1) {
      gap = 4;
      total = column.reduce((sum, item) => sum + boxOf(item.box).h, 0) + gap * (column.length - 1);
    }

    // A column that still does not fit is written smaller, the way a teacher
    // squeezes the last line onto a full board.
    if (total > 300) {
      const scale = 300 / total;

      column.forEach((item) => {
        const box = boxOf(item.box);
        const fontSize = Math.max(11, Math.round((item.text.fontSize ?? 22) * scale));
        const value = (item.text.text || '').trim();
        const height = fontSize * 1.85 + 14;
        const width = Math.max(textWidth(value, fontSize) + BOX_PADDING_X * 2, fontSize * 1.9);

        item.text = { ...item.text, fontSize };
        item.box = {
          ...item.box,
          x1: box.x - width / 2,
          y1: box.y - height / 2,
          x2: box.x + width / 2,
          y2: box.y + height / 2,
        };
      });

      total = column.reduce((sum, item) => sum + boxOf(item.box).h, 0) + gap * (column.length - 1);
    }

    let cursor = Math.max(6, boxOf(column[0].box).y - boxOf(column[0].box).h / 2);

    if (cursor + total > 314) {
      cursor = Math.max(6, 314 - total);
    }

    column.forEach((item) => {
      const box = boxOf(item.box);
      const centreY = cursor + box.h / 2;
      const centreX = Math.min(Math.max(box.x, box.w / 2 + 6), 494 - box.w / 2);

      item.box = {
        ...item.box,
        x1: centreX - box.w / 2,
        y1: centreY - box.h / 2,
        x2: centreX + box.w / 2,
        y2: centreY + box.h / 2,
      };
      item.text = {
        ...item.text,
        x1: centreX,
        y1: centreY + (item.text.fontSize ?? 22) * 0.34,
      };

      cursor = centreY + box.h / 2 + gap;
    });
  });
}

// The lesson plan comes from the model, so the board tidies it before drawing:
// duplicate boxes collapse, every box fits the words it holds, words sit
// centred inside their box, and connectors meet the box edge with a real head.
type BoxedItem = { box: ShapeInstruction; text: ShapeInstruction };

function makeBox(
  colour: string,
  centre: { x: number; y: number },
  value: string,
  fontSize: number,
  auto: boolean
): BoxedItem {
  const width = Math.max(
    textWidth(value, fontSize) + BOX_PADDING_X * 2,
    fontSize * 1.9
  );
  const height = fontSize * 1.85 + 14;

  return {
    box: {
      kind: 'rect',
      color: auto ? '#1d4ed8' : colour,
      strokeWidth: 3,
      fill: auto ? '#ffffff' : colour,
      fillOpacity: auto ? 1 : 0.1,
      radius: 12,
      x1: centre.x - width / 2,
      y1: centre.y - height / 2,
      x2: centre.x + width / 2,
      y2: centre.y + height / 2,
    },
    text: {
      kind: 'text',
      color: colour,
      textAnchor: 'middle',
      fontWeight: '700',
      fontSize,
      x1: centre.x,
      y1: centre.y + fontSize * 0.34,
      text: value,
    },
  };
}

// The lesson plan comes from the model, so the board tidies it before drawing:
// duplicate boxes collapse, every box fits the words it holds, words sit
// centred inside their box, boxes never overlap, and connectors meet the box
// edge with a real head.
function layoutStep(shapes: ShapeInstruction[]): ShapeInstruction[] {
  const texts = shapes.filter(
    (shape) => shape.kind === 'text' && (shape.text || '').trim().length > 0
  );
  const rects = shapes.filter((shape) => shape.kind === 'rect');
  const rest = shapes.filter(
    (shape) => shape.kind !== 'text' && shape.kind !== 'rect'
  );

  const uniqueBoxes: ShapeInstruction[] = [];

  rects.forEach((rect) => {
    const centre = boxOf(rect);
    const twin = uniqueBoxes.some((other) => {
      const otherCentre = boxOf(other);
      return Math.hypot(otherCentre.x - centre.x, otherCentre.y - centre.y) < 26;
    });

    if (!twin) {
      uniqueBoxes.push(rect);
    }
  });

  const items: BoxedItem[] = [];
  const looseTexts: ShapeInstruction[] = [];
  const usedTexts = new Set<ShapeInstruction>();

  uniqueBoxes.forEach((box) => {
    const centre = boxOf(box);
    let label: ShapeInstruction | null = null;
    let closest = Infinity;

    texts.forEach((text) => {
      if (usedTexts.has(text)) return;

      const point = pointOf(text);
      const distance = Math.hypot(point.x - centre.x, point.y - centre.y);

      if (distance < closest) {
        closest = distance;
        label = text;
      }
    });

    // A box with nothing to say is never drawn.
    if (!label || closest > 150) return;

    const text = label as ShapeInstruction;
    usedTexts.add(text);

    const fontSize = text.fontSize ?? 22;
    const fitted = makeBox(
      text.color || box.color,
      centre,
      (text.text || '').trim(),
      fontSize,
      false
    );

    items.push({
      box: { ...box, ...fitted.box, color: box.color, fill: '#ffffff', fillOpacity: 1 },
      text: { ...text, ...fitted.text, color: text.color, fontWeight: text.fontWeight ?? '700' },
    });
  });

  texts.forEach((text) => {
    if (usedTexts.has(text)) return;

    const fontSize = text.fontSize ?? 22;
    const value = (text.text || '').trim();
    const isHeading = fontSize >= 26 || value.length > 20;

    // Short words are the tutor's worked items, so they always get their own
    // box even when the lesson plan forgot to draw one. A word alone in the
    // middle of the board reads as a mistake.
    if (isHeading) {
      looseTexts.push(text);
      return;
    }

    items.push(makeBox(text.color, pointOf(text), value, fontSize, true));
  });

  settleBoxes(items);

  const laid: ShapeInstruction[] = [...rest];
  const placed = items.map((item) => item.box);

  items.forEach((item) => {
    laid.push(item.box, item.text);
  });
  looseTexts.forEach((text) => laid.push(text));

  // Connectors: start and end on the edge of the boxes they join, and carry a
  // visible head so the direction of the idea is obvious.
  const finished: ShapeInstruction[] = [];

  laid.forEach((shape) => {
    if (shape.kind !== 'line' || placed.length === 0) {
      finished.push(shape);
      return;
    }

    const start = { x: shape.x1 ?? 0, y: shape.y1 ?? 0 };
    const end = { x: shape.x2 ?? 0, y: shape.y2 ?? 0 };

    const nearest = (point: { x: number; y: number }) =>
      placed.reduce<{ box: ShapeInstruction; distance: number } | null>((best, box) => {
        const centre = boxOf(box);
        const distance = Math.hypot(centre.x - point.x, centre.y - point.y);

        if (distance > 150) return best;
        if (!best || distance < best.distance) return { box, distance };
        return best;
      }, null);

    const fromBox = nearest(start);
    const toBox = nearest(end);

    const from = fromBox ? edgePoint(boxOf(fromBox.box), end) : start;
    const to = toBox ? edgePoint(boxOf(toBox.box), from) : end;

    finished.push({ ...shape, x1: from.x, y1: from.y, x2: to.x, y2: to.y });

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);

    if (length < 12) return;

    const angle = Math.atan2(dy, dx);
    const head = 12;

    [angle + 2.6, angle - 2.6].forEach((wing) => {
      finished.push({
        kind: 'line',
        color: shape.color,
        strokeWidth: shape.strokeWidth ?? 3,
        lineCap: 'round',
        x1: to.x,
        y1: to.y,
        x2: to.x + Math.cos(wing) * head,
        y2: to.y + Math.sin(wing) * head,
      });
    });
  });

  return finished;
}

export function LiveBoard({ steps, stepIndex, className, reserveBottom = 0 }: LiveBoardProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [board, setBoard] = useState({ w: 1000, h: 620 });

  // The board is measured, not assumed: it fills whatever space the stage gives
  // it, and every size on it is worked out from that height.
  useEffect(() => {
    const element = hostRef.current;

    if (!element) return;

    const measure = () => {
      const rect = element.getBoundingClientRect();

      if (rect.width > 0 && rect.height > 0) {
        setBoard({
          w: Math.round(rect.width),
          h: Math.round(rect.height),
        });
      }
    };

    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  const usesBlocks = useMemo(
    () => steps.some((step) => (step.blocks?.length ?? 0) > 0),
    [steps]
  );

  const laidOutSteps = useMemo(
    () =>
      steps.map((step) => ({
        ...step,
        // Steps that arrive as blocks already own a clean layout; only older
        // coordinate-based steps are tidied here.
        shapes:
          step.blocks && step.blocks.length > 0
            ? step.shapes ?? []
            : layoutStep(step.shapes ?? []),
      })),
    [steps]
  );

  const blockShapes = useMemo(() => {
    if (!usesBlocks) return null;

    const upto = Math.max(0, Math.min(stepIndex, steps.length - 1));
    const blocks = steps
      .slice(0, upto + 1)
      .flatMap((step) => step.blocks ?? []);

    // The writing lives above the floating controls, so the lesson never hides
    // behind the pill.
    const layout = {
      w: board.w,
      h: Math.max(260, board.h - reserveBottom),
    };

    return blocksToShapes(blocks, layout);
  }, [steps, stepIndex, usesBlocks, board, reserveBottom]);

  const hasSteps = laidOutSteps.length > 0;
  const activeIndex = hasSteps
    ? Math.max(0, Math.min(stepIndex, laidOutSteps.length - 1))
    : 0;
  const visibleSteps = hasSteps ? laidOutSteps.slice(0, activeIndex + 1) : [];
  const currentStep = hasSteps ? laidOutSteps[activeIndex] : null;

  const dotSize = Math.max(16, Math.round(board.h * 0.042));

  return (
    <div
      ref={hostRef}
      className={cn('relative h-full w-full overflow-hidden', className)}
      style={{
        backgroundColor: BOARD_PAPER,
        backgroundImage: 'radial-gradient(circle, #d8d3c6 1.15px, transparent 1.2px)',
        backgroundSize: `${dotSize}px ${dotSize}px`,
        backgroundPosition: `${dotSize / 2}px ${dotSize / 2}px`,
      }}
    >
      <svg
        viewBox={`0 0 ${board.w} ${board.h}`}
        className="h-full w-full"
        preserveAspectRatio="none"
        role="img"
        aria-label="سبورة المدرس"
      >
        <style>
          {`
            @import url('https://fonts.googleapis.com/css2?family=Lalezar&family=Aref+Ruqaa:wght@400;700&display=swap');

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

        {blockShapes ? (
          blockShapes.map((shape, shapePosition) => (
            <BoardShape key={`block-${shapePosition}`} shape={shape} />
          ))
        ) : (
          <g transform={`scale(${board.w / 500} ${board.h / 320})`}>
            {visibleSteps.map((step, stepPosition) =>
              (step.shapes ?? []).map((shape, shapePosition) => (
                <BoardShape
                  key={`${stepPosition}-${shapePosition}`}
                  shape={shape}
                />
              ))
            )}
          </g>
        )}
      </svg>

      {hasSteps && (
        <div className="pointer-events-none absolute right-3 top-12 flex gap-1.5 rounded-full bg-white/55 px-2 py-1.5 backdrop-blur-sm">
          {laidOutSteps.map((step, index) => (
            <div
              key={step.id || index}
              className={cn(
                'h-1.5 rounded-full transition-all duration-300',
                index <= activeIndex ? 'w-6 bg-neutral-700/80' : 'w-1.5 bg-neutral-400/50'
              )}
            />
          ))}
        </div>
      )}

      {currentStep?.label && (
        <div className="pointer-events-none absolute bottom-2 right-3 max-w-[40%] truncate text-[11px] font-medium text-neutral-500/80">
          {currentStep.label}
        </div>
      )}

      {!hasSteps && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-neutral-500">
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-neutral-300/70 bg-white/60">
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
  );
}
