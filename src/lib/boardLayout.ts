import type { BoardBlock, ShapeInstruction } from '@/types';

// The tutor's lesson arrives as typed blocks in order, with no coordinates.
// This module owns every position on the board, so a lesson can never overlap,
// never leave the canvas, and always reads from the top down.
//
// The board is a page of dotted paper that fills the screen: one ink pen, a
// single yellow highlighter for the important words, thin curved arrows between
// ideas, and writing sized off the board height so it stays readable at any
// window size. Nothing here draws a UI panel: no heavy borders, no shadows.

export type BoardSize = { w: number; h: number };

// The paper the board is drawn on. LiveBoard paints the dots on top of it.
export const BOARD_PAPER = '#fdfcf7';

// A heavy, clear Arabic hand for the board; the app's own chrome keeps the
// normal face.
export const BOARD_FONT = "'Lalezar', 'Aref Ruqaa', 'Cairo', sans-serif";

export const DEFAULT_BOARD: BoardSize = { w: 1000, h: 620 };

const INK = '#2f2b3a';
const HIGHLIGHTER = '#ffdf6b';

type Metrics = {
  w: number;
  h: number;
  title: number;
  line: number;
  term: number;
  lineHeight: number;
  margin: number;
  gap: number;
  inkWidth: number;
  head: number;
};

// Every size on the board is a fraction of the board height, so the writing
// grows with the screen instead of staying miniature.
function metrics({ w, h }: BoardSize): Metrics {
  const line = h * 0.052;

  return {
    w,
    h,
    title: h * 0.105,
    line,
    term: h * 0.064,
    lineHeight: line * 1.42,
    margin: h * 0.05,
    gap: h * 0.022,
    inkWidth: Math.max(1.2, h * 0.0028),
    head: Math.max(9, h * 0.019),
  };
}

function round(value: number) {
  return Math.round(value * 10) / 10;
}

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
  return Math.max(12, Math.floor(width / Math.max(1, fontSize * 0.6)));
}

// A generous estimate on purpose: a real highlighter overshoots the word it
// marks, so a band that is a little wide reads as ink, never as a cut word.
function textWidth(text: string, fontSize: number, factor = 0.6) {
  return Math.max(fontSize * 0.9, text.trim().length * fontSize * factor);
}

function inkText(
  text: string,
  x: number,
  baseline: number,
  fontSize: number,
  weight: string | number = 400
): ShapeInstruction {
  return {
    kind: 'text',
    color: INK,
    text,
    fontSize: Math.round(fontSize),
    fontWeight: weight,
    textAnchor: 'middle',
    x1: round(x),
    y1: round(baseline),
  };
}

// The yellow marker stroke behind a key word: a swash, not a chip. The ends are
// ragged and the band leans a couple of degrees, the way a real highlighter
// drags across paper.
function markerSwash(
  centreX: number,
  baseline: number,
  width: number,
  fontSize: number,
  strong = false
): ShapeInstruction {
  const w = width + fontSize * 1.4;
  const h = fontSize * 1.02;
  const x1 = centreX - w / 2;
  const x2 = centreX + w / 2;
  const top = baseline - h * 0.8;
  const bottom = baseline + h * 0.26;
  const lean = fontSize * 0.11;

  return {
    kind: 'path',
    color: HIGHLIGHTER,
    fill: HIGHLIGHTER,
    fillOpacity: strong ? 0.85 : 0.7,
    strokeWidth: 0,
    pathData: [
      `M ${round(x1)} ${round(top + lean)}`,
      `Q ${round(centreX)} ${round(top - lean)} ${round(x2)} ${round(top - lean * 0.3)}`,
      `L ${round(x2 + lean)} ${round(bottom - lean)}`,
      `Q ${round(centreX)} ${round(bottom + lean * 1.4)} ${round(x1 - lean * 0.4)} ${round(bottom + lean * 0.4)}`,
      'Z',
    ].join(' '),
  };
}

// The hand-drawn line under the lesson title.
function titleSwoosh(centreX: number, baseline: number, width: number, m: Metrics): ShapeInstruction {
  const w = Math.max(m.h * 0.16, Math.min(m.w * 0.8, width));
  const x1 = centreX - w / 2;
  const x2 = centreX + w / 2;
  const y = baseline + m.h * 0.018;
  const lift = m.h * 0.012;

  return {
    kind: 'path',
    color: INK,
    strokeWidth: m.inkWidth * 1.5,
    fill: 'none',
    lineCap: 'round',
    lineJoin: 'round',
    pathData: `M ${round(x1)} ${round(y + lift)} C ${round(x1 + w * 0.28)} ${round(y - lift)} ${round(
      x1 + w * 0.64
    )} ${round(y + lift * 1.5)} ${round(x2)} ${round(y - lift * 0.4)}`,
  };
}

// A thin connector that curves the way a hand would draw it, ending in an open
// chevron: two short strokes, never a filled triangle.
function curvedArrow(
  from: { x: number; y: number },
  to: { x: number; y: number },
  m: Metrics,
  bend = 0.22
): ShapeInstruction[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);

  if (length < m.h * 0.03) return [];

  const controlX = (from.x + to.x) / 2 - dy * bend;
  const controlY = (from.y + to.y) / 2 + dx * bend;
  const angle = Math.atan2(to.y - controlY, to.x - controlX);

  // The shaft stops just short of the tip so the head reads as an open chevron
  // instead of a filled triangle.
  const stop = m.head * 0.35;
  const shaftEnd = {
    x: to.x - Math.cos(angle) * stop,
    y: to.y - Math.sin(angle) * stop,
  };

  const shapes: ShapeInstruction[] = [
    {
      kind: 'path',
      color: INK,
      strokeWidth: m.inkWidth,
      fill: 'none',
      lineCap: 'round',
      lineJoin: 'round',
      pathData: `M ${round(from.x)} ${round(from.y)} Q ${round(controlX)} ${round(
        controlY
      )} ${round(shaftEnd.x)} ${round(shaftEnd.y)}`,
    },
  ];

  const head = Math.max(m.head, Math.min(m.head * 1.5, length * 0.45));
  const wingAngle = 0.52;

  [wingAngle, -wingAngle].forEach((wing) => {
    shapes.push({
      kind: 'line',
      color: INK,
      strokeWidth: m.inkWidth,
      lineCap: 'round',
      x1: round(to.x - Math.cos(angle + wing) * head),
      y1: round(to.y - Math.sin(angle + wing) * head),
      x2: round(to.x),
      y2: round(to.y),
    });
  });

  return shapes;
}

type Rect = { x: number; y: number; w: number; h: number };

// Where a ray from the middle of a box leaves it, so an arrow starts at the
// edge of the words instead of on top of them.
function edgeOf(rect: Rect, towards: { x: number; y: number }) {
  const dx = towards.x - rect.x;
  const dy = towards.y - rect.y;

  if (dx === 0 && dy === 0) return { x: rect.x, y: rect.y };

  const halfW = Math.max(rect.w / 2, 1);
  const halfH = Math.max(rect.h / 2, 1);
  const scale = Math.min(
    dx === 0 ? Infinity : halfW / Math.abs(dx),
    dy === 0 ? Infinity : halfH / Math.abs(dy)
  );

  return { x: rect.x + dx * scale, y: rect.y + dy * scale };
}

type Row =
  | { kind: 'title'; lines: string[] }
  | { kind: 'line'; lines: string[] }
  | { kind: 'terms'; blocks: BoardBlock[] };

function buildRows(blocks: BoardBlock[], m: Metrics): Row[] {
  const rows: Row[] = [];
  let pending: BoardBlock[] = [];
  const fullWidth = m.w - m.margin * 2;

  const flush = () => {
    while (pending.length > 0) {
      rows.push({ kind: 'terms', blocks: pending.slice(0, 2) });
      pending = pending.slice(2);
    }
  };

  blocks.forEach((block) => {
    if (!block || !block.kind) return;
    if (block.kind === 'arrow') return;

    const text = (block.text || '').trim();

    if (!text) return;

    if (block.kind === 'box') {
      pending.push(block);
      return;
    }

    flush();

    if (block.kind === 'title') {
      rows.push({ kind: 'title', lines: wrapText(text, charsFor(fullWidth * 0.8, m.title)).slice(0, 2) });
      return;
    }

    rows.push({ kind: 'line', lines: wrapText(text, charsFor(fullWidth, m.line)).slice(0, 3) });
  });

  flush();

  return rows;
}

function rowHeight(row: Row, m: Metrics) {
  if (row.kind === 'title') return m.title * 1.5 * row.lines.length;
  if (row.kind === 'line') return m.lineHeight * row.lines.length;

  return m.term * 2.1;
}

type Pen = {
  shapes: ShapeInstruction[];
  delay: number;
  draw: (shape: ShapeInstruction, step?: number) => void;
};

function makePen(): Pen {
  const shapes: ShapeInstruction[] = [];
  let delay = 0;

  return {
    shapes,
    get delay() {
      return delay;
    },
    set delay(value: number) {
      delay = value;
    },
    draw(shape, step = 110) {
      shapes.push({ ...shape, delayMs: delay, fontFamily: BOARD_FONT });
      delay += step;
    },
  };
}

// A lesson that is one idea: the highlighted centre with its branches around it,
// joined by curved arrows, the way a teacher sketches a concept on paper.
function conceptBoard(blocks: BoardBlock[], m: Metrics): ShapeInstruction[] | null {
  const title = blocks.find((block) => block.kind === 'title' && (block.text || '').trim());
  const boxes = blocks.filter(
    (block) => block.kind === 'box' && (block.text || '').trim().length > 0
  );
  const lines = blocks.filter(
    (block) => block.kind === 'line' && (block.text || '').trim().length > 0
  );

  if (boxes.length < 2 || boxes.length > 5) return null;
  if (lines.length > 2) return null;
  if (lines.length > 0 && boxes.length > 3) return null;

  const pen = makePen();

  // The title, written first, with its underline.
  if (title) {
    const text = (title.text || '').trim();
    const titleLines = wrapText(text, charsFor(m.w * 0.8, m.title)).slice(0, 2);
    const fontSize = titleLines.length > 1 ? m.title * 0.82 : m.title;
    let baseline = m.margin + fontSize * 1.05;

    titleLines.forEach((line) => {
      pen.draw(inkText(line, m.w / 2, baseline, fontSize, 700));
      baseline += fontSize * 1.12;
    });

    const lastLine = titleLines[titleLines.length - 1];
    pen.draw(
      titleSwoosh(m.w / 2, baseline - fontSize * 1.12 + fontSize * 0.24, textWidth(lastLine, fontSize, 0.45), m),
      60
    );
  }

  const notes = lines.map((line) => (line.text || '').trim()).slice(0, 2);
  const centreBlock = boxes.find((block) => block.highlight) ?? boxes[0];
  const branches = boxes.filter((block) => block !== centreBlock);

  const centre = { x: m.w / 2, y: m.h * (notes.length > 0 ? 0.55 : 0.6) };
  const centreText = (centreBlock.text || '').trim();
  const centreFont = m.term * 1.5;
  const centreWidth = textWidth(centreText, centreFont);
  const centreRect: Rect = {
    x: centre.x,
    y: centre.y,
    w: centreWidth + centreFont,
    h: centreFont * 1.3,
  };

  const dx = m.w * 0.33;
  const dy = m.h * 0.27;
  const slots =
    branches.length <= 1
      ? [{ x: 0, y: -dy * 1.15 }]
      : branches.length === 2
        ? [
            { x: -dx, y: -dy },
            { x: dx, y: -dy },
          ]
        : branches.length === 3
          ? [
              { x: -dx, y: -dy },
              { x: dx, y: -dy },
              { x: 0, y: dy },
            ]
          : [
              { x: -dx, y: -dy },
              { x: dx, y: -dy },
              { x: -dx, y: dy },
              { x: dx, y: dy },
            ];

  const branchRects = branches.map((block, index) => {
    const raw = (block.text || '').trim();
    const slot = slots[index] ?? { x: 0, y: 0 };
    const fontSize = m.term * 0.86;
    const maxWidth = m.w * 0.36;
    const wrapped = wrapText(raw, charsFor(maxWidth, fontSize)).slice(0, 2);
    const width = Math.min(
      maxWidth,
      Math.max(
        fontSize * 3.4,
        Math.max(...wrapped.map((line) => textWidth(line, fontSize, 0.63))) + fontSize * 2
      )
    );
    const height = fontSize * (wrapped.length > 1 ? 2.35 : 1.65);
    const cx = Math.min(Math.max(centre.x + slot.x, m.margin + width / 2), m.w - m.margin - width / 2);
    const cy = Math.min(
      Math.max(centre.y + slot.y, m.margin + m.title * 1.9 + height / 2),
      m.h - m.margin - height / 2 - (notes.length > 0 ? m.line * 2 : 0)
    );

    return { text: wrapped, fontSize, rect: { x: cx, y: cy, w: width, h: height } };
  });

  // Arrows first so the ink never crosses a word.
  branchRects.forEach((branch) => {
    const from = edgeOf(centreRect, { x: branch.rect.x, y: branch.rect.y });
    const to = edgeOf(branch.rect, { x: centre.x, y: centre.y });
    const bend = branch.rect.x < centre.x ? -0.16 : 0.16;

    curvedArrow(from, to, m, bend).forEach((shape) => pen.draw(shape, 90));
  });

  branchRects.forEach((branch) => {
    pen.draw(
      {
        kind: 'rect',
        color: INK,
        strokeWidth: m.inkWidth * 0.85,
        fill: BOARD_PAPER,
        fillOpacity: 0,
        radius: Math.round(m.h * 0.03),
        x1: round(branch.rect.x - branch.rect.w / 2),
        y1: round(branch.rect.y - branch.rect.h / 2),
        x2: round(branch.rect.x + branch.rect.w / 2),
        y2: round(branch.rect.y + branch.rect.h / 2),
      },
      90
    );

    branch.text.forEach((line, index) => {
      const offset =
        branch.text.length > 1
          ? index === 0
            ? -0.45
            : 0.75
          : 0.35;

      pen.draw(
        inkText(line, branch.rect.x, branch.rect.y + branch.fontSize * offset, branch.fontSize, 400),
        90
      );
    });
  });

  // The idea itself, marked with the highlighter last, as the point of it all.
  pen.draw(
    markerSwash(centre.x, centre.y + centreFont * 0.35, centreWidth, centreFont, Boolean(centreBlock.highlight)),
    120
  );
  pen.draw(inkText(centreText, centre.x, centre.y + centreFont * 0.35, centreFont, 700), 120);

  if (notes.length > 0) {
    const fontSize = m.line * 0.9;
    let baseline = m.h - m.margin - (notes.length - 1) * m.lineHeight;

    notes.forEach((note) => {
      wrapText(note, charsFor(m.w * 0.9, fontSize)).slice(0, 2).forEach((line) => {
        pen.draw(inkText(line, m.w / 2, baseline, fontSize, 400), 70);
        baseline += m.lineHeight;
      });
    });
  }

  return pen.shapes;
}

function sequentialBoard(blocks: BoardBlock[], m: Metrics): ShapeInstruction[] {
  const rows = buildRows(blocks.filter(Boolean), m);

  if (rows.length === 0) return [];

  const available = m.h - m.margin * 2;
  const gaps = Math.max(1, rows.length - 1);
  const rawHeight = rows.reduce((sum, row) => sum + rowHeight(row, m), 0);

  // The lesson fills the page: written larger when there is room, smaller when
  // the board is crowded, and the leftover space is spread between the rows so
  // the writing never piles up at the top.
  const fit = (available - m.gap * gaps) / Math.max(1, rawHeight);
  const scale = Math.min(1.4, Math.max(0.6, fit));

  const heights = rows.map((row) => rowHeight(row, m) * scale);
  const content = heights.reduce((sum, height) => sum + height, 0);
  const leftover = Math.max(0, available - content - m.gap * gaps);
  const gap = Math.min(m.gap + leftover / gaps, m.gap * 3);
  const used = content + gap * gaps;

  const pen = makePen();
  let cursor = m.margin + Math.max(0, (available - used) / 2);

  rows.forEach((row, rowIndex) => {
    const height = heights[rowIndex];

    if (row.kind === 'title') {
      const fontSize = m.title * scale;
      let baseline = cursor + fontSize * 0.95;

      row.lines.forEach((line) => {
        pen.draw(inkText(line, m.w / 2, baseline, fontSize, 700));
        baseline += fontSize * 1.12;
      });

      const lastLine = row.lines[row.lines.length - 1] ?? '';
      pen.draw(
        titleSwoosh(m.w / 2, baseline - fontSize * 1.12 + fontSize * 0.24, textWidth(lastLine, fontSize, 0.45), m),
        70
      );
    }

    if (row.kind === 'line') {
      const fontSize = m.line * scale;

      row.lines.forEach((line, index) => {
        pen.draw(
          inkText(line, m.w / 2, cursor + m.lineHeight * scale * index + fontSize * 1.15, fontSize, 400),
          90
        );
      });
    }

    if (row.kind === 'terms') {
      const fontSize = m.term * scale;
      const labels = row.blocks.map((block) => (block.text || '').trim());
      const widths = labels.map((label) => textWidth(label, fontSize));
      const spread = m.w * 0.09;
      const total = widths.reduce((sum, width) => sum + width, 0) + spread * (labels.length - 1);
      const room = m.w - m.margin * 2;

      // Two long words are written smaller rather than pushed off the page.
      const shrink = total > room ? room / total : 1;
      const size = fontSize * shrink;
      const finalWidths = labels.map((label) => textWidth(label, size));
      const finalTotal =
        finalWidths.reduce((sum, width) => sum + width, 0) + spread * (labels.length - 1);

      const centreY = cursor + height / 2;
      const baseline = centreY + size * 0.35;
      let rightEdge = m.w / 2 + finalTotal / 2;

      const placed = labels.map((label, index) => {
        const width = finalWidths[index];
        const centreX = rightEdge - width / 2;
        rightEdge -= width + spread;

        return { label, width, centreX };
      });

      placed.forEach((item, index) => {
        const strong = Boolean(row.blocks[index]?.highlight);

        pen.draw(markerSwash(item.centreX, baseline, item.width, size, strong), 80);
        pen.draw(inkText(item.label, item.centreX, baseline, size, 700), 110);
      });

      // A hand-drawn arrow joins the two ideas on the line, always running from
      // the letter to the word it appears in.
      if (placed.length === 2) {
        const firstIsLetter = placed[0].label.length <= placed[1].label.length;
        const letter = firstIsLetter ? placed[0] : placed[1];
        const word = firstIsLetter ? placed[1] : placed[0];
        const towardsWord = word.centreX < letter.centreX ? -1 : 1;

        const from = { x: letter.centreX + towardsWord * (letter.width / 2 + size * 0.5), y: centreY };
        const to = { x: word.centreX - towardsWord * (word.width / 2 + size * 0.5), y: centreY };

        curvedArrow(from, to, m, 0.14).forEach((shape) => pen.draw(shape, 80));
      }
    }

    cursor += height + gap;
  });

  return pen.shapes;
}

export function blocksToShapes(blocks: BoardBlock[], size: BoardSize = DEFAULT_BOARD): ShapeInstruction[] {
  const clean = (blocks || []).filter(Boolean);

  if (clean.length === 0) return [];

  const m = metrics(size);

  return conceptBoard(clean, m) ?? sequentialBoard(clean, m);
}
