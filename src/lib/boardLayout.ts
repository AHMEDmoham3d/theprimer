import type { BoardBlock, ShapeInstruction } from '@/types';

// The tutor's lesson arrives as typed blocks in order, with no coordinates.
// This module owns every position on the board: a canvas wider and taller than
// the screen, laid out top to bottom, painted by one of the board's looks.
//
// The look is ours, not borrowed: it is built from the app's own type and colour
// logic, in two treatments the student can switch between.

export type BoardLook = 'grid' | 'panel';

export type BoardTheme = {
  paper: string;
  ink: string;
  accent: string;
  accentSoft: string;
  panel: string;
  panelStroke: string;
  band: string;
  arrow: string;
};

export const BOARD_THEMES: Record<BoardLook, BoardTheme> = {
  // A teacher's instrument panel: deep slate, a fine engineering grid, emerald
  // marks, white type. Reads from the back of a room.
  grid: {
    paper: '#0b1220',
    ink: '#f4f7fb',
    accent: '#34d399',
    accentSoft: 'rgba(52, 211, 153, 0.14)',
    panel: '#122033',
    panelStroke: '#24405c',
    band: 'rgba(52, 211, 153, 0.16)',
    arrow: '#34d399',
  },
  // An index card: warm paper, ink type, one blue rule per idea, numbered like a
  // lesson plan. Quiet and legible.
  panel: {
    paper: '#faf8f3',
    ink: '#14181f',
    accent: '#2563eb',
    accentSoft: 'rgba(37, 99, 235, 0.08)',
    panel: '#ffffff',
    panelStroke: '#d8d2c6',
    band: 'rgba(37, 99, 235, 0.1)',
    arrow: '#1d4ed8',
  },
};

export const BOARD_FONT = "'Cairo', 'Aref Ruqaa', sans-serif";

// The canvas is bigger than the screen on purpose: the student pans it.
export const BOARD_CANVAS = { w: 1680, h: 1180 };

export type BoardItem = {
  id: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  step: number;
};

export type BoardLayout = {
  shapes: ShapeInstruction[];
  items: BoardItem[];
  width: number;
  height: number;
};

const round = (value: number) => Math.round(value * 10) / 10;

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  words.forEach((word) => {
    if (!current) {
      current = word;
      return;
    }

    if ((current + ' ' + word).length <= maxChars) {
      current += ' ' + word;
      return;
    }

    lines.push(current);
    current = word;
  });

  if (current) lines.push(current);

  return lines;
}

function charsFor(width: number, fontSize: number) {
  return Math.max(12, Math.floor(width / Math.max(1, fontSize * 0.58)));
}

function textWidth(text: string, fontSize: number) {
  return Math.max(fontSize * 0.9, text.trim().length * fontSize * 0.56);
}

type Metrics = {
  w: number;
  h: number;
  margin: number;
  title: number;
  line: number;
  term: number;
  lineHeight: number;
  gap: number;
  stroke: number;
};

function metrics(size: { w: number; h: number }): Metrics {
  const line = size.h * 0.05;

  return {
    w: size.w,
    h: size.h,
    margin: size.h * 0.06,
    title: size.h * 0.105,
    line,
    term: size.h * 0.068,
    lineHeight: line * 1.5,
    gap: size.h * 0.03,
    stroke: Math.max(2, size.h * 0.0035),
  };
}

type Row =
  | { kind: 'title'; lines: string[]; step: number }
  | { kind: 'line'; lines: string[]; step: number }
  | { kind: 'terms'; blocks: { block: BoardBlock; step: number }[] };

function buildRows(blocks: { block: BoardBlock; step: number }[], m: Metrics): Row[] {
  const rows: Row[] = [];
  let pending: { block: BoardBlock; step: number }[] = [];
  const fullWidth = m.w - m.margin * 2;

  const flush = () => {
    while (pending.length > 0) {
      rows.push({ kind: 'terms', blocks: pending.slice(0, 2) });
      pending = pending.slice(2);
    }
  };

  blocks.forEach((entry) => {
    const { block, step } = entry;

    if (!block || !block.kind) return;
    if (block.kind === 'arrow') return;

    const text = (block.text || '').trim();

    if (!text) return;

    if (block.kind === 'box') {
      pending.push({ block, step });
      return;
    }

    flush();

    if (block.kind === 'title') {
      rows.push({
        kind: 'title',
        lines: wrapText(text, charsFor(fullWidth * 0.8, m.title)).slice(0, 2),
        step,
      });
      return;
    }

    rows.push({ kind: 'line', lines: wrapText(text, charsFor(fullWidth, m.line)).slice(0, 3), step });
  });

  flush();

  return rows;
}

function rowHeight(row: Row, m: Metrics) {
  if (row.kind === 'title') return m.title * 1.45 * row.lines.length;
  if (row.kind === 'line') return m.lineHeight * row.lines.length;

  return m.term * 2.2;
}

type Pen = {
  shapes: ShapeInstruction[];
  items: BoardItem[];
  delay: number;
  group: string;
  draw: (shape: ShapeInstruction, stepMs?: number) => void;
  item: (item: BoardItem) => void;
};

function makePen(): Pen {
  const shapes: ShapeInstruction[] = [];
  const items: BoardItem[] = [];
  let delay = 0;
  let group = '';

  return {
    shapes,
    items,
    get group() {
      return group;
    },
    set group(value: string) {
      group = value;
    },
    get delay() {
      return delay;
    },
    set delay(value: number) {
      delay = value;
    },
    draw(shape, stepMs = 110) {
      shapes.push({ ...shape, id: group, delayMs: delay, fontFamily: BOARD_FONT });
      delay += stepMs;
    },
    item(next) {
      items.push(next);
    },
  };
}

function inkText(
  text: string,
  x: number,
  baseline: number,
  fontSize: number,
  color: string,
  weight: string | number = 700
): ShapeInstruction {
  return {
    kind: 'text',
    color,
    text,
    fontSize: Math.round(fontSize),
    fontWeight: weight,
    textAnchor: 'middle',
    x1: round(x),
    y1: round(baseline),
  };
}

// The mark under a title: a short accent rule, not a swoosh.
function titleRule(centreX: number, y: number, width: number, theme: BoardTheme, m: Metrics): ShapeInstruction {
  const w = Math.max(m.h * 0.14, Math.min(m.w * 0.5, width));
  const x1 = centreX - w / 2;

  return {
    kind: 'line',
    color: theme.accent,
    strokeWidth: m.stroke * 2.2,
    lineCap: 'round',
    x1: round(x1),
    y1: round(y),
    x2: round(x1 + w),
    y2: round(y),
  };
}

// A connector: thin accent curve with a small chevron head.
function connector(
  from: { x: number; y: number },
  to: { x: number; y: number },
  theme: BoardTheme,
  m: Metrics,
  bend = 0.18
): ShapeInstruction[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);

  if (length < m.h * 0.03) return [];

  const cx = (from.x + to.x) / 2 - dy * bend;
  const cy = (from.y + to.y) / 2 + dx * bend;
  const angle = Math.atan2(to.y - cy, to.x - cx);
  const stop = m.stroke * 2;
  const end = { x: to.x - Math.cos(angle) * stop, y: to.y - Math.sin(angle) * stop };

  const head = Math.max(m.h * 0.016, Math.min(m.h * 0.024, length * 0.4));
  const wing = 0.5;

  const shapes: ShapeInstruction[] = [
    {
      kind: 'path',
      color: theme.arrow,
      strokeWidth: m.stroke,
      fill: 'none',
      lineCap: 'round',
      pathData: `M ${round(from.x)} ${round(from.y)} Q ${round(cx)} ${round(cy)} ${round(end.x)} ${round(end.y)}`,
    },
  ];

  [wing, -wing].forEach((offset) => {
    shapes.push({
      kind: 'line',
      color: theme.arrow,
      strokeWidth: m.stroke,
      lineCap: 'round',
      x1: round(to.x - Math.cos(angle + offset) * head),
      y1: round(to.y - Math.sin(angle + offset) * head),
      x2: round(to.x),
      y2: round(to.y),
    });
  });

  return shapes;
}

// The whole lesson, laid out on the big canvas. Geometry is the same for both
// looks; only the paint changes.
export function layoutBoard(
  entries: { block: BoardBlock; step: number }[],
  look: BoardLook
): BoardLayout {
  const theme = BOARD_THEMES[look];
  const m = metrics(BOARD_CANVAS);
  const rows = buildRows(entries.filter((entry) => entry.block && entry.block.kind), m);

  if (rows.length === 0) {
    return { shapes: [], items: [], width: BOARD_CANVAS.w, height: BOARD_CANVAS.h };
  }

  const available = m.h - m.margin * 2;
  const gaps = Math.max(1, rows.length - 1);
  const rawHeight = rows.reduce((sum, row) => sum + rowHeight(row, m), 0);

  const fit = (available - m.gap * gaps) / Math.max(1, rawHeight);
  const scale = Math.min(1.5, Math.max(0.62, fit));

  const heights = rows.map((row) => rowHeight(row, m) * scale);
  const content = heights.reduce((sum, height) => sum + height, 0);
  const leftover = Math.max(0, available - content - m.gap * gaps);
  const gap = Math.min(m.gap + leftover / gaps, m.gap * 2.6);
  const used = content + gap * gaps;

  const pen = makePen();
  let cursor = m.margin + Math.max(0, (available - used) / 2);

  rows.forEach((row, rowIndex) => {
    const height = heights[rowIndex];

    if (row.kind === 'title') {
      const fontSize = m.title * scale;
      let baseline = cursor + fontSize * 0.92;

      pen.group = `title-${rowIndex}`;

      row.lines.forEach((line) => {
        pen.draw(inkText(line, m.w / 2, baseline, fontSize, theme.ink, 800));
        baseline += fontSize * 1.1;
      });

      const lastLine = row.lines[row.lines.length - 1] ?? '';
      // Clear of the last line and its descenders, wherever the title wraps.
      const ruleY = baseline - fontSize * 0.62;
      pen.draw(titleRule(m.w / 2, ruleY, textWidth(lastLine, fontSize) * 0.9, theme, m), 70);

      pen.item({
        id: `title-${rowIndex}`,
        text: row.lines.join(' '),
        x: m.w / 2,
        y: cursor + height / 2,
        w: Math.max(...row.lines.map((line) => textWidth(line, fontSize))) + fontSize,
        h: height,
        step: row.step,
      });
    }

    if (row.kind === 'line') {
      const fontSize = m.line * scale;
      const widest = Math.max(...row.lines.map((line) => textWidth(line, fontSize)));

      pen.group = `line-${rowIndex}`;

      row.lines.forEach((line, index) => {
        pen.draw(
          inkText(line, m.w / 2, cursor + m.lineHeight * scale * index + fontSize * 1.1, fontSize, theme.ink, 600),
          80
        );
      });

      pen.item({
        id: `line-${rowIndex}`,
        text: row.lines.join(' '),
        x: m.w / 2,
        y: cursor + height / 2,
        w: widest + fontSize,
        h: height,
        step: row.step,
      });
    }

    if (row.kind === 'terms') {
      const fontSize = m.term * scale;
      const labels = row.blocks.map((entry) => (entry.block.text || '').trim());
      const widths = labels.map((label) => textWidth(label, fontSize));
      const spread = m.w * 0.1;
      const total = widths.reduce((sum, width) => sum + width, 0) + spread * (labels.length - 1);
      const room = m.w - m.margin * 2;
      const shrink = total > room ? room / total : 1;
      const size = fontSize * shrink;
      const finalWidths = labels.map((label) => textWidth(label, size));
      const finalTotal = finalWidths.reduce((sum, width) => sum + width, 0) + spread * (labels.length - 1);

      const centreY = cursor + height / 2;
      const baseline = centreY + size * 0.34;
      let rightEdge = m.w / 2 + finalTotal / 2;

      const placed = labels.map((label, index) => {
        const width = finalWidths[index];
        const centreX = rightEdge - width / 2;
        rightEdge -= width + spread;

        return { label, width, centreX, entry: row.blocks[index] };
      });

      placed.forEach((piece) => {
        const strong = Boolean(piece.entry.block.highlight);

        pen.group = `term-${rowIndex}-${piece.entry.step}`;
        const padX = size * 0.55;
        const boxH = size * 1.7;
        const boxW = piece.width + padX * 2;

        if (look === 'grid') {
          pen.draw(
            {
              kind: 'rect',
              color: strong ? theme.accent : theme.panelStroke,
              strokeWidth: strong ? m.stroke * 1.6 : m.stroke,
              fill: strong ? theme.accentSoft : theme.panel,
              fillOpacity: 1,
              radius: Math.round(m.h * 0.018),
              x1: round(piece.centreX - boxW / 2),
              y1: round(centreY - boxH / 2),
              x2: round(piece.centreX + boxW / 2),
              y2: round(centreY + boxH / 2),
            },
            90
          );
        } else {
          // An index card: a tinted band and a rule, no frame.
          pen.draw(
            {
              kind: 'rect',
              color: theme.band,
              fill: strong ? theme.band : 'rgba(0,0,0,0)',
              fillOpacity: 1,
              strokeWidth: 0,
              radius: Math.round(m.h * 0.008),
              x1: round(piece.centreX - boxW / 2),
              y1: round(centreY - boxH / 2),
              x2: round(piece.centreX + boxW / 2),
              y2: round(centreY + boxH / 2),
            },
            60
          );
          pen.draw(
            {
              kind: 'line',
              color: strong ? theme.accent : theme.panelStroke,
              strokeWidth: strong ? m.stroke * 1.8 : m.stroke,
              lineCap: 'round',
              x1: round(piece.centreX - boxW / 2),
              y1: round(centreY + boxH / 2),
              x2: round(piece.centreX + boxW / 2),
              y2: round(centreY + boxH / 2),
            },
            60
          );
        }

        pen.draw(inkText(piece.label, piece.centreX, baseline, size, theme.ink, 700), 100);

        pen.item({
          id: `term-${rowIndex}-${piece.entry.step}`,
          text: piece.label,
          x: piece.centreX,
          y: centreY,
          w: boxW,
          h: boxH,
          step: piece.entry.step,
        });
      });

      // A connector runs from the letter to the word it appears in.
      if (placed.length === 2) {
        const firstIsLetter = placed[0].label.length <= placed[1].label.length;
        const letter = firstIsLetter ? placed[0] : placed[1];
        const word = firstIsLetter ? placed[1] : placed[0];
        const towards = word.centreX < letter.centreX ? -1 : 1;

        pen.group = `terms-${rowIndex}`;

        const from = { x: letter.centreX + towards * (letter.width / 2 + size * 0.75), y: centreY };
        const to = { x: word.centreX - towards * (word.width / 2 + size * 0.75), y: centreY };

        connector(from, to, theme, m, 0.12).forEach((shape) => pen.draw(shape, 70));
      }
    }

    cursor += height + gap;
  });

  return { shapes: pen.shapes, items: pen.items, width: m.w, height: m.h };
}

// Kept for callers that only need the drawing (the lesson cache in ai.ts).
export function blocksToShapes(blocks: BoardBlock[]): ShapeInstruction[] {
  return layoutBoard(
    (blocks || []).filter(Boolean).map((block) => ({ block, step: 0 })),
    'panel'
  ).shapes;
}
