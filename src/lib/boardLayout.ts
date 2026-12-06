import type { BoardBlock, ShapeInstruction } from '@/types';

// The tutor's lesson arrives as typed blocks in order, with no coordinates.
// This module owns every position on the board, so a lesson can never overlap,
// never leave the canvas, and always reads from the top down.
//
// The board is drawn like a page from a notebook: dotted paper, one ink pen, a
// single yellow highlighter for the important words, and thin curved arrows
// between ideas. Nothing here draws a UI panel: no heavy borders, no shadows.

const BOARD_W = 500;
const BOARD_H = 320;
const MARGIN = 18;
const GAP = 12;

// The paper the board is drawn on. LiveBoard paints the dots on top of it.
export const BOARD_PAPER = '#fdfcf7';

// Everything the tutor writes on the board is handwritten; only the app's own
// chrome keeps the normal face.
export const BOARD_FONT = "'Aref Ruqaa', 'Cairo', sans-serif";

const INK = '#33313f';
const HIGHLIGHTER = '#ffe27a';

const TITLE_SIZE = 23;
const LINE_SIZE = 16;
const TERM_SIZE = 18;
const LINE_HEIGHT = 22;
const LINE_CHARS = 46;
const TERM_ROW_HEIGHT = 40;
const TITLE_ROW_HEIGHT = 48;

type Row =
  | { kind: 'title'; lines: string[] }
  | { kind: 'line'; lines: string[] }
  | { kind: 'terms'; blocks: BoardBlock[] };

function round(value: number) {
  return Math.round(value * 10) / 10;
}

function wrapText(text: string, maxChars = LINE_CHARS): string[] {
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

  return lines.slice(0, 3);
}

// A generous estimate on purpose: a real highlighter overshoots the word it
// marks, so a band that is a little wide reads as ink, never as a cut word.
function textWidth(text: string, fontSize: number, factor = 0.52) {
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
    fontSize,
    fontWeight: weight,
    textAnchor: 'middle',
    x1: x,
    y1: baseline,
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
  const w = width + 26;
  const h = fontSize * 1.02;
  const x1 = centreX - w / 2;
  const x2 = centreX + w / 2;
  const top = baseline - h * 0.8;
  const bottom = baseline + h * 0.26;
  const lean = 2.4;

  const topLeft = top + lean;
  const topRight = top - lean * 0.4;
  const bottomLeft = bottom + lean * 0.5;
  const bottomRight = bottom - lean;

  return {
    kind: 'path',
    color: HIGHLIGHTER,
    fill: HIGHLIGHTER,
    fillOpacity: strong ? 0.82 : 0.66,
    strokeWidth: 0,
    pathData: [
      `M ${round(x1)} ${round(topLeft)}`,
      `Q ${round(centreX)} ${round(top - 3)} ${round(x2)} ${round(topRight)}`,
      `L ${round(x2 + 3)} ${round(bottomRight)}`,
      `Q ${round(centreX)} ${round(bottom + 3.5)} ${round(x1 - 1)} ${round(bottomLeft)}`,
      'Z',
    ].join(' '),
  };
}

// The hand-drawn line under the lesson title.
function titleSwoosh(centreX: number, baseline: number, width: number): ShapeInstruction {
  const w = Math.max(80, Math.min(300, width));
  const x1 = centreX - w / 2;
  const x2 = centreX + w / 2;
  const y = baseline + 5;

  return {
    kind: 'path',
    color: INK,
    strokeWidth: 1.8,
    fill: 'none',
    lineCap: 'round',
    lineJoin: 'round',
    pathData: `M ${round(x1)} ${round(y + 3)} C ${round(x1 + w * 0.28)} ${round(y - 4)} ${round(
      x1 + w * 0.64
    )} ${round(y + 6)} ${round(x2)} ${round(y - 1)}`,
  };
}

// A thin connector that curves the way a hand would draw it, with a small head.
function curvedArrow(
  from: { x: number; y: number },
  to: { x: number; y: number },
  bend = 0.22
): ShapeInstruction[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);

  if (length < 16) return [];

  const controlX = (from.x + to.x) / 2 - dy * bend;
  const controlY = (from.y + to.y) / 2 + dx * bend;
  const angle = Math.atan2(to.y - controlY, to.x - controlX);

  // The shaft stops just short of the tip so the head reads as an open chevron
  // instead of a filled triangle.
  const stop = 3.5;
  const shaftEnd = {
    x: to.x - Math.cos(angle) * stop,
    y: to.y - Math.sin(angle) * stop,
  };

  const shapes: ShapeInstruction[] = [
    {
      kind: 'path',
      color: INK,
      strokeWidth: 1.1,
      fill: 'none',
      lineCap: 'round',
      lineJoin: 'round',
      pathData: `M ${round(from.x)} ${round(from.y)} Q ${round(controlX)} ${round(
        controlY
      )} ${round(shaftEnd.x)} ${round(shaftEnd.y)}`,
    },
  ];

  const head = Math.max(9, Math.min(12, length * 0.42));
  const wingAngle = 0.52;

  [wingAngle, -wingAngle].forEach((wing) => {
    shapes.push({
      kind: 'line',
      color: INK,
      strokeWidth: 1.1,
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

function buildRows(blocks: BoardBlock[]): Row[] {
  const rows: Row[] = [];
  let pending: BoardBlock[] = [];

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
      rows.push({ kind: 'title', lines: wrapText(text, 34).slice(0, 2) });
      return;
    }

    rows.push({ kind: 'line', lines: wrapText(text) });
  });

  flush();

  return rows;
}

function rowHeight(row: Row) {
  if (row.kind === 'title') return TITLE_ROW_HEIGHT * row.lines.length;
  if (row.kind === 'line') return row.lines.length * LINE_HEIGHT;

  return TERM_ROW_HEIGHT;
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
function conceptBoard(blocks: BoardBlock[]): ShapeInstruction[] | null {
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

  const notes = lines.map((line) => (line.text || '').trim()).slice(0, 2);
  const centreBlock = boxes.find((block) => block.highlight) ?? boxes[0];
  const branches = boxes.filter((block) => block !== centreBlock);

  const pen = makePen();

  // The title, written first, with its underline.
  if (title) {
    const text = (title.text || '').trim();
    const titleLines = wrapText(text, 34).slice(0, 2);
    const fontSize = titleLines.length > 1 ? 20 : 23;
    let baseline = MARGIN + fontSize;

    titleLines.forEach((line) => {
      pen.draw(inkText(line, BOARD_W / 2, baseline, fontSize, 700));
      baseline += fontSize * 1.15;
    });

    const lastLine = titleLines[titleLines.length - 1];
    pen.draw(
      titleSwoosh(BOARD_W / 2, baseline - fontSize * 1.15, textWidth(lastLine, fontSize, 0.45) + 24),
      60
    );
  }

  const centre = { x: BOARD_W / 2, y: notes.length > 0 ? 168 : 178 };
  const centreText = (centreBlock.text || '').trim();
  const centreFont = Math.min(24, Math.max(16, Math.round(190 / Math.max(6, centreText.length) + 12)));
  const centreWidth = textWidth(centreText, centreFont);
  const centreRect: Rect = {
    x: centre.x,
    y: centre.y - centreFont * 0.35,
    w: centreWidth + 18,
    h: centreFont * 1.4,
  };

  const slots =
    branches.length <= 1
      ? [{ x: 0, y: 76 }]
      : branches.length === 2
        ? [
            { x: -158, y: -70 },
            { x: 158, y: -70 },
          ]
        : branches.length === 3
          ? [
              { x: -158, y: -70 },
              { x: 158, y: -70 },
              { x: 0, y: 78 },
            ]
          : [
              { x: -158, y: -74 },
              { x: 158, y: -74 },
              { x: -158, y: 78 },
              { x: 158, y: 78 },
            ];

  const branchRects = branches.map((block, index) => {
    const raw = (block.text || '').trim();
    const slot = slots[index] ?? { x: 0, y: 0 };
    const maxWidth = 186;
    const single = textWidth(raw, 15);
    const twoLines = single > maxWidth ? wrapText(raw, 22).slice(0, 2) : [raw];
    const fontSize = twoLines.length > 1 ? 13 : 15;
    const width = Math.min(
      maxWidth,
      Math.max(
        fontSize * 4,
        Math.max(...twoLines.map((line) => textWidth(line, fontSize))) + 18
      )
    );
    const height = twoLines.length > 1 ? 42 : 30;
    const cx = Math.min(Math.max(centre.x + slot.x, MARGIN + width / 2), BOARD_W - MARGIN - width / 2);
    const cy = Math.min(Math.max(centre.y + slot.y, MARGIN + height / 2 + 34), BOARD_H - MARGIN - height / 2);

    return { text: twoLines, fontSize, rect: { x: cx, y: cy, w: width, h: height } };
  });

  // Arrows first so the ink never crosses a word.
  branchRects.forEach((branch) => {
    const from = edgeOf(centreRect, { x: branch.rect.x, y: branch.rect.y });
    const to = edgeOf(branch.rect, { x: centre.x, y: centre.y });
    const bend = branch.rect.x < centre.x ? -0.2 : 0.2;

    curvedArrow(from, to, bend).forEach((shape) => pen.draw(shape, 90));
  });

  branchRects.forEach((branch) => {
    pen.draw(
      {
        kind: 'rect',
        color: INK,
        strokeWidth: 1.1,
        fill: BOARD_PAPER,
        fillOpacity: 0,
        radius: 12,
        x1: round(branch.rect.x - branch.rect.w / 2),
        y1: round(branch.rect.y - branch.rect.h / 2),
        x2: round(branch.rect.x + branch.rect.w / 2),
        y2: round(branch.rect.y + branch.rect.h / 2),
      },
      90
    );

    branch.text.forEach((line, index) => {
      const offset = branch.text.length > 1 ? (index === 0 ? -0.42 : 0.72) : 0.35;
      pen.draw(
        inkText(line, branch.rect.x, branch.rect.y + branch.fontSize * offset, branch.fontSize, 400),
        90
      );
    });
  });

  // The idea itself, marked with the highlighter last, as the point of it all.
  pen.draw(
    markerSwash(
      centre.x,
      centre.y + centreFont * 0.35,
      centreWidth,
      centreFont,
      Boolean(centreBlock.highlight)
    ),
    120
  );
  pen.draw(inkText(centreText, centre.x, centre.y + centreFont * 0.35, centreFont, 700), 120);

  if (notes.length > 0) {
    const fontSize = 13;
    let baseline = BOARD_H - MARGIN - (notes.length - 1) * 17 - 2;

    notes.forEach((note) => {
      const wrapped = wrapText(note, 58).slice(0, 2);
      wrapped.forEach((line) => {
        pen.draw(inkText(line, BOARD_W / 2, baseline, fontSize, 400), 70);
        baseline += 17;
      });
    });
  }

  return pen.shapes;
}

function sequentialBoard(blocks: BoardBlock[]): ShapeInstruction[] {
  const rows = buildRows(blocks.filter(Boolean));

  if (rows.length === 0) return [];

  const available = BOARD_H - MARGIN * 2;
  const gaps = Math.max(1, rows.length - 1);
  const rawHeight = rows.reduce((sum, row) => sum + rowHeight(row), 0);

  // The lesson fills the page: written larger when there is room, smaller when
  // the board is crowded, and the leftover space is spread between the rows so
  // the writing never piles up at the top.
  const fit = (available - GAP * gaps) / Math.max(1, rawHeight);
  const scale = Math.min(1.35, Math.max(0.6, fit));

  const heights = rows.map((row) => rowHeight(row) * scale);
  const content = heights.reduce((sum, height) => sum + height, 0);
  const leftover = Math.max(0, available - content - GAP * gaps);
  const gap = Math.min(GAP + leftover / gaps, 46);
  const used = content + gap * gaps;

  const pen = makePen();
  let cursor = MARGIN + Math.max(0, (available - used) / 2);

  rows.forEach((row, rowIndex) => {
    const height = heights[rowIndex];

    if (row.kind === 'title') {
      const fontSize = Math.max(15, Math.round(TITLE_SIZE * scale));
      let baseline = cursor + fontSize;

      row.lines.forEach((line) => {
        pen.draw(inkText(line, BOARD_W / 2, baseline, fontSize, 700));
        baseline += fontSize * 1.12;
      });

      const lastLine = row.lines[row.lines.length - 1] ?? '';
      pen.draw(
        titleSwoosh(BOARD_W / 2, baseline - fontSize * 1.12, textWidth(lastLine, fontSize, 0.45) + 24),
        70
      );
    }

    if (row.kind === 'line') {
      const fontSize = Math.max(12, Math.round(LINE_SIZE * scale));

      row.lines.forEach((line, index) => {
        pen.draw(
          inkText(line, BOARD_W / 2, cursor + LINE_HEIGHT * index * scale + fontSize * 1.1, fontSize, 400),
          90
        );
      });
    }

    if (row.kind === 'terms') {
      const fontSize = Math.max(12, Math.round(TERM_SIZE * scale));
      const labels = row.blocks.map((block) => (block.text || '').trim());
      const widths = labels.map((label) => textWidth(label, fontSize));
      const spread = Math.min(72, Math.max(44, 60 * scale));
      const total = widths.reduce((sum, width) => sum + width, 0) + spread * (labels.length - 1);
      const room = BOARD_W - MARGIN * 2;

      // Two long words are written smaller rather than pushed off the page.
      const shrink = total > room ? room / total : 1;
      const size = Math.max(11, Math.round(fontSize * shrink));
      const finalWidths = labels.map((label) => textWidth(label, size));
      const finalTotal =
        finalWidths.reduce((sum, width) => sum + width, 0) + spread * (labels.length - 1);

      const centreY = cursor + height / 2;
      const baseline = centreY + size * 0.35;
      let rightEdge = BOARD_W / 2 + finalTotal / 2;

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

        const from = { x: letter.centreX + towardsWord * (letter.width / 2 + 12), y: centreY };
        const to = { x: word.centreX - towardsWord * (word.width / 2 + 12), y: centreY };

        curvedArrow(from, to, 0.14).forEach((shape) => pen.draw(shape, 80));
      }
    }

    cursor += height + gap;
  });

  return pen.shapes;
}

export function blocksToShapes(blocks: BoardBlock[]): ShapeInstruction[] {
  const clean = (blocks || []).filter(Boolean);

  if (clean.length === 0) return [];

  return conceptBoard(clean) ?? sequentialBoard(clean);
}
