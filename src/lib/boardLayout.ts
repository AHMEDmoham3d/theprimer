import type { BoardBlock, ShapeInstruction } from '@/types';

// The tutor's lesson arrives as typed blocks in order, with no coordinates.
// This module owns every position on the board: a canvas wider and taller than
// the screen, laid out top to bottom, painted by the board's own look.
//
// The look is ours, not borrowed: it is built from the app's own type and colour
// logic. There is one board, and it is an index card.

export type BoardTheme = {
  paper: string;
  rule: string;
  ink: string;
  accent: string;
  accentSoft: string;
  panel: string;
  panelStroke: string;
  band: string;
  arrow: string;
};

// An index card: warm paper, ink type, one blue rule per idea, numbered like a
// lesson plan. The ruled lines carry enough weight to read as a deliberate
// surface on a bright screen, and the ink stays the loudest thing on the board.
export const BOARD_THEME: BoardTheme = {
  paper: '#faf8f3',
  rule: 'rgba(23, 42, 84, 0.18)',
  ink: '#14181f',
  accent: '#2563eb',
  accentSoft: 'rgba(37, 99, 235, 0.08)',
  panel: '#ffffff',
  panelStroke: '#c9c1b1',
  band: 'rgba(37, 99, 235, 0.1)',
  arrow: '#1d4ed8',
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

// Type is sized from the width of the board the student is actually looking at,
// not from a fixed canvas: the writing has to sit on the board at a readable
// size and fill it, so a phone and a laptop get the same proportion of the page.
function metrics(size: { w: number; h: number }): Metrics {
  const unit = Math.min(1.3, Math.max(0.82, size.w / 430));
  const line = 19 * unit;

  return {
    w: size.w,
    h: size.h,
    margin: Math.round(size.w * 0.065),
    title: 33 * unit,
    line,
    term: 22 * unit,
    lineHeight: line * 1.62,
    gap: line * 1.05,
    stroke: Math.max(2, 1.9 * unit),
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
        lines: wrapText(text, charsFor(fullWidth, m.title)).slice(0, 2),
        step,
      });
      return;
    }

    rows.push({ kind: 'line', lines: wrapText(text, charsFor(fullWidth, m.line)).slice(0, 4), step });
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
  const w = Math.max(m.line * 2.4, Math.min(m.w * 0.6, width));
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

  if (length < m.line * 0.8) return [];

  const cx = (from.x + to.x) / 2 - dy * bend;
  const cy = (from.y + to.y) / 2 + dx * bend;
  const angle = Math.atan2(to.y - cy, to.x - cx);
  const stop = m.stroke * 2;
  const end = { x: to.x - Math.cos(angle) * stop, y: to.y - Math.sin(angle) * stop };

  const head = Math.max(m.line * 0.42, Math.min(m.line * 0.66, length * 0.4));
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

// The whole lesson, laid out on the board the student is looking at.
export function layoutBoard(
  entries: { block: BoardBlock; step: number }[],
  viewport?: { w: number; h: number }
): BoardLayout {
  const theme = BOARD_THEME;
  const size = {
    w: Math.max(280, Math.round(viewport?.w || BOARD_CANVAS.w)),
    h: Math.max(320, Math.round(viewport?.h || BOARD_CANVAS.h)),
  };
  const m = metrics(size);
  const rows = buildRows(entries.filter((entry) => entry.block && entry.block.kind), m);

  if (rows.length === 0) {
    return { shapes: [], items: [], width: m.w, height: size.h };
  }

  const gaps = Math.max(1, rows.length - 1);
  const heights = rows.map((row) => rowHeight(row, m));
  const content = heights.reduce((sum, height) => sum + height, 0);

  // The board is exactly as wide as the student's screen, so the writing spans
  // it instead of spilling past both edges, and it only grows downwards as the
  // lesson is written: what is already on the board never moves.
  const height = Math.max(
    Math.round(size.h * 1.08),
    Math.round(m.margin * 2 + content + m.gap * gaps)
  );

  const pen = makePen();
  let cursor = m.margin;

  rows.forEach((row, rowIndex) => {
    const height = heights[rowIndex];

    if (row.kind === 'title') {
      const fontSize = m.title;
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
      const fontSize = m.line;
      const widest = Math.max(...row.lines.map((line) => textWidth(line, fontSize)));

      pen.group = `line-${rowIndex}`;

      row.lines.forEach((line, index) => {
        pen.draw(
          inkText(line, m.w / 2, cursor + m.lineHeight * index + fontSize * 1.1, fontSize, theme.ink, 600),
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
      const fontSize = m.term;
      const labels = row.blocks.map((entry) => (entry.block.text || '').trim());
      const widths = labels.map((label) => textWidth(label, fontSize));
      const spread = Math.max(m.line * 2.4, m.w * 0.08);
      const room = m.w - m.margin * 2;
      // A card is the word plus its padding, so the pair is measured with the
      // cards on, not just the words.
      const total =
        widths.reduce((sum, width) => sum + width + fontSize * 1.1, 0) + spread * (labels.length - 1);
      const shrink = total > room ? room / total : 1;
      const size = fontSize * shrink;
      const finalWidths = labels.map((label) => textWidth(label, size));
      const padX = size * 0.55;
      const finalTotal =
        finalWidths.reduce((sum, width) => sum + width + padX * 2, 0) + spread * (labels.length - 1);

      const centreY = cursor + height / 2;
      const baseline = centreY + size * 0.34;
      let rightEdge = m.w / 2 + finalTotal / 2;

      const placed = labels.map((label, index) => {
        const width = finalWidths[index];
        const boxW = width + padX * 2;
        const centreX = rightEdge - boxW / 2;
        rightEdge -= boxW + spread;

        return { label, width, boxW, centreX, entry: row.blocks[index] };
      });

      placed.forEach((piece) => {
        const strong = Boolean(piece.entry.block.highlight);

        pen.group = `term-${rowIndex}-${piece.entry.step}`;
        const boxH = size * 1.7;
        const boxW = piece.boxW;

        // An index card: a tinted band and a rule, no frame.
          pen.draw(
            {
              kind: 'rect',
              color: theme.band,
              fill: strong ? theme.band : 'rgba(0,0,0,0)',
              fillOpacity: 1,
              strokeWidth: 0,
              radius: Math.round(m.line * 0.22),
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

        // The arrow runs from the edge of one card to the edge of the next, with
        // a small gap either side so it never sits on the writing.
        const from = { x: letter.centreX + towards * (letter.boxW / 2 + size * 0.3), y: centreY };
        const to = { x: word.centreX - towards * (word.boxW / 2 + size * 0.3), y: centreY };

        connector(from, to, theme, m, 0.12).forEach((shape) => pen.draw(shape, 70));
      }
    }

    cursor += height + m.gap;
  });

  return { shapes: pen.shapes, items: pen.items, width: m.w, height };
}

// Kept for callers that only need the drawing (the lesson cache in ai.ts).
export function blocksToShapes(blocks: BoardBlock[]): ShapeInstruction[] {
  return layoutBoard(
    (blocks || []).filter(Boolean).map((block) => ({ block, step: 0 }))
  ).shapes;
}
