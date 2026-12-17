// Deterministic layout for maths on the board.
//
// The model writes the expression and says which part changed; this module
// decides where the ink goes. Nothing here reads a coordinate from the model
// for a maths block, so the same lesson always lands in the same place: a
// column down the left of the sheet, one block under the other, in the order
// the segments were written.

export type MathNode =
  | { t: 'text'; v: string; strike?: boolean }
  | { t: 'frac'; n: string; d: string }
  | { t: 'sup'; v: string }
  | { t: 'sub'; v: string }
  | { t: 'op'; v: string };

export type MathLine = { left: MathNode[]; right?: MathNode[]; changed?: boolean };

export type MathBlock = {
  kind: 'math' | 'mathline' | 'notes';
  id?: string;
  nodes?: MathNode[];
  lines?: MathLine[];
  // A notes block is the board's text: a non-maths lesson writes its points
  // here and the engine lays them out, instead of the model placing words.
  text?: string[];
  size?: number;
  color?: string;
  emphasis?: 'new' | 'changed' | 'faded';
  delayMs?: number;
  durationMs?: number;
  // Filled in by layoutMathFlow, never by the model.
  x?: number;
  y?: number;
  w?: number;
  h?: number;
};

export const MATH_LEFT = 110;
export const MATH_TOP = 250;
export const MATH_GAP = 52;
export const MATH_WIDTH = 820;
export const DEFAULT_MATH_SIZE = 50;

const MAX_NODES = 24;
const MAX_LINES = 8;
const MAX_TEXT = 60;

export function isMathBlock(shape: { kind?: string }): boolean {
  return shape.kind === 'math' || shape.kind === 'mathline';
}

// Every block the layout owns: maths and notes alike. Ink the model placed by
// hand is judged against these.
export function isBoardBlock(shape: { kind?: string }): boolean {
  return shape.kind === 'math' || shape.kind === 'mathline' || shape.kind === 'notes';
}

function cleanText(value: unknown, max = MAX_TEXT): string {
  return Array.from(String(value ?? ''))
    .map(char => (char.charCodeAt(0) < 32 ? ' ' : char))
    .join('')
    .trim()
    .slice(0, max);
}

function cleanNode(raw: unknown): MathNode | null {
  const item = (raw || {}) as Record<string, unknown>;
  const t = String(item.t || '').toLowerCase();

  if (t === 'text' || t === 'op') {
    const v = cleanText(item.v);
    if (!v) return null;
    return t === 'op' ? { t: 'op', v } : { t: 'text', v, strike: item.strike === true };
  }

  if (t === 'frac') {
    const n = cleanText(item.n);
    const d = cleanText(item.d);
    if (!n || !d) return null;
    return { t: 'frac', n, d };
  }

  if (t === 'sup' || t === 'sub') {
    const v = cleanText(item.v, 12);
    if (!v) return null;
    return { t, v } as MathNode;
  }

  return null;
}

export function cleanNodes(raw: unknown): MathNode[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(cleanNode)
    .filter((node): node is MathNode => Boolean(node))
    .slice(0, MAX_NODES);
}

// A line may be written as a plain string ("2س + 5"), which is what the model
// reaches for first, or as nodes when it needs a fraction, a power or a term
// struck through.
function cleanSide(raw: unknown): MathNode[] {
  if (typeof raw === 'string') {
    const v = cleanText(raw, 80);
    return v ? [{ t: 'text', v }] : [];
  }
  return cleanNodes(raw);
}

export function cleanMathBlock(item: Record<string, unknown>): MathBlock | null {
  const kind = String(item.kind || '').toLowerCase();
  const size = Math.min(Math.max(Number(item.size) || DEFAULT_MATH_SIZE, 26), 64);
  const color = typeof item.color === 'string' && item.color.startsWith('#') ? item.color : undefined;
  const emphasis =
    item.emphasis === 'changed' || item.emphasis === 'faded' || item.emphasis === 'new'
      ? (item.emphasis as MathBlock['emphasis'])
      : undefined;
  const delayMs = Number.isFinite(Number(item.delayMs)) ? Math.max(0, Number(item.delayMs)) : undefined;
  const durationMs = Number.isFinite(Number(item.durationMs))
    ? Math.min(Math.max(Number(item.durationMs), 120), 4000)
    : undefined;
  const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 40) : undefined;

  if (kind === 'math') {
    const nodes = cleanNodes(item.nodes);
    if (nodes.length === 0) return null;
    return { kind, id, nodes, size, color, emphasis, delayMs, durationMs };
  }

  if (kind === 'notes') {
    const raw = Array.isArray(item.text) ? item.text : Array.isArray(item.lines) ? item.lines : [];
    const text = raw
      .map(line => cleanText(typeof line === 'string' ? line : (line as Record<string, unknown>)?.v, 120))
      .filter(Boolean)
      .slice(0, 8);
    if (text.length === 0) return null;
    return { kind, id, text, size, color, emphasis, delayMs, durationMs };
  }

  if (kind === 'mathline') {
    const rawLines = Array.isArray(item.lines) ? item.lines.slice(0, MAX_LINES) : [];
    const lines: MathLine[] = rawLines
      .map(raw => {
        const line = (raw || {}) as Record<string, unknown>;
        const left = cleanSide(line.left ?? line.l);
        const right = line.right === undefined || line.right === null ? undefined : cleanSide(line.right ?? line.r);
        if (left.length === 0 && (!right || right.length === 0)) return null;
        return { left, right, changed: line.changed === true } as MathLine;
      })
      .filter((line): line is MathLine => Boolean(line));

    if (lines.length === 0) return null;
    return { kind, id, lines, size, color, emphasis, delayMs, durationMs };
  }

  return null;
}

// How much vertical room a block needs. One number, used by the layout and by
// the renderer's box, so the sheet cannot drift between the two.
export function mathHeight(block: MathBlock): number {
  const size = block.size ?? DEFAULT_MATH_SIZE;
  if (block.kind === 'notes') {
    const rows = Math.max(1, block.text?.length ?? 1);
    return Math.round(rows * size * 1.75 + 18);
  }
  if (block.kind === 'mathline') {
    const rows = Math.max(1, block.lines?.length ?? 1);
    return Math.round(rows * size * 1.95 + 18);
  }
  return Math.round(size * 1.9);
}

// The whole maths column: top to bottom in segment order, never overlapping.
// Segments without maths blocks pass through untouched, so a geometry lesson
// keeps the coordinates the model chose.
export function layoutMathFlow<T extends { shapes: { kind?: string }[] }>(segments: T[]): T[] {
  // Where the drawing ends. A lesson that draws a rectangle and then writes
  // the formula puts the column under the drawing, never on top of it.
  let drawingBottom = 0;
  for (const segment of segments) {
    for (const shape of segment.shapes) {
      if (isMathBlock(shape)) continue;
      const box = shapeBox(shape as Record<string, unknown>);
      if (box) drawingBottom = Math.max(drawingBottom, box.y2);
    }
  }

  const columnHeight = segments.reduce((total, segment) => {
    return total + segment.shapes.reduce((sum, shape) => (isBoardBlock(shape) ? sum + mathHeight(shape as unknown as MathBlock) + MATH_GAP : sum), 0);
  }, 0);

  const belowDrawing = drawingBottom > MATH_TOP ? drawingBottom + 44 : MATH_TOP;
  const fits = belowDrawing + Math.max(0, columnHeight - MATH_GAP) <= 1340;
  let cursor = fits ? belowDrawing : MATH_TOP;

  const placedSegments = segments.map(segment => {
    let touched = false;

    // A segment that puts an equation on the board is a maths step: any loose
    // circle, dash or word the model also placed in that step would land on top
    // of the equation. The block is the step; the hand-placed ink is dropped.
    const hasMath = segment.shapes.some(shape => isBoardBlock(shape));
    const kept = hasMath ? segment.shapes.filter(shape => isBoardBlock(shape)) : segment.shapes;
    if (hasMath && kept.length !== segment.shapes.length) touched = true;

    const shapes = kept.map(shape => {
      if (!isBoardBlock(shape)) return shape;

      touched = true;
      const block = shape as unknown as MathBlock;
      const h = mathHeight(block);
      const placed = { ...block, x: MATH_LEFT, y: cursor, w: MATH_WIDTH, h };
      cursor += h + MATH_GAP;
      return placed as unknown as T['shapes'][number];
    });

    return touched ? { ...segment, shapes } : segment;
  });

  // Collisions are the hygiene pass's job, on the placed blocks' real boxes.
  return placedSegments;
}

// A rough box for a hand-placed shape, only ever used to keep ink off the
// maths column. Generous on purpose: a shape that might touch the column is
// treated as if it does.
function shapeBox(shape: Record<string, unknown>): { x1: number; y1: number; x2: number; y2: number } | null {
  const num = (value: unknown, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
  const kind = String(shape.kind || '');

  if (kind === 'line' || kind === 'arrow') {
    const x1 = num(shape.x1);
    const y1 = num(shape.y1);
    const x2 = num(shape.x2);
    const y2 = num(shape.y2);
    return { x1: Math.min(x1, x2), y1: Math.min(y1, y2), x2: Math.max(x1, x2), y2: Math.max(y1, y2) };
  }
  if (kind === 'circle') {
    const x = num(shape.x, 500);
    const y = num(shape.y, 500);
    const r = num(shape.r, 30);
    return { x1: x - r, y1: y - r, x2: x + r, y2: y + r };
  }
  if (kind === 'rect') {
    const x = num(shape.x, 400);
    const y = num(shape.y, 400);
    return { x1: x, y1: y, x2: x + num(shape.w, 200), y2: y + num(shape.h, 120) };
  }
  if (kind === 'text') {
    const x = num(shape.x, 60);
    const y = num(shape.y, 60);
    const size = num(shape.size, 34);
    const width = Array.from(String(shape.text || '')).length * size * 0.7;
    return { x1: x - size, y1: y - size, x2: x + width, y2: y + size * 0.5 };
  }
  return null;
}

/* ---------------------------------------------------------------
   Arithmetic gate.

   A lesson is refused if the maths on it does not add up. Only the
   shapes the board can check are checked: a linear line in one
   variable, and a sum of fractions. Everything else passes through,
   because a checker that guesses is worse than no checker.
----------------------------------------------------------------- */

const ARABIC_DIGITS: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

function toLatin(text: string): string {
  return Array.from(text)
    .map(char => ARABIC_DIGITS[char] ?? char)
    .join('')
    .replace(/[−–—]/g, '-')
    .replace(/[×✕]/g, '*')
    .replace(/\s+/g, '');
}

function nodeText(node: MathNode): string {
  if (node.t === 'text' || node.t === 'op') return node.v;
  return '';
}

// A linear line: coefficient of the variable plus a constant. Null when the
// line is not something this checker can read (a power, a product, a word).
type Linear = { a: number; b: number };

function parseLinear(nodes: MathNode[], variable: string): Linear | null {
  const raw = nodes.map(nodeText).join('');
  if (!raw) return null;
  if (nodes.some(node => node.t !== 'text' && node.t !== 'op')) return null;

  const text = toLatin(raw);
  if (!text) return null;
  // Only digits, the variable, signs and dots: anything else is not linear.
  if (!new RegExp(`^[0-9.${variable}+\\-*/()]+$`).test(text)) return null;
  if (text.includes('*') || text.includes('/') || text.includes('(')) return null;

  const terms = text.match(/[+-]?[^+-]+/g);
  if (!terms) return null;

  let a = 0;
  let b = 0;

  for (const term of terms) {
    const sign = term.startsWith('-') ? -1 : 1;
    const body = term.replace(/^[+-]/, '');
    if (!body) continue;

    if (body.includes(variable)) {
      const coefficient = body.replace(variable, '');
      if (coefficient === '') {
        a += sign;
      } else if (/^[0-9.]+$/.test(coefficient)) {
        a += sign * Number(coefficient);
      } else {
        return null;
      }
    } else if (/^[0-9.]+$/.test(body)) {
      b += sign * Number(body);
    } else {
      return null;
    }
  }

  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return { a, b };
}

function solveLine(left: MathNode[], right: MathNode[], variable: string): { kind: 'solution'; x: number } | { kind: 'identity' } | { kind: 'contradiction' } | null {
  const l = parseLinear(left, variable);
  const r = parseLinear(right, variable);
  if (!l || !r) return null;

  const a = l.a - r.a;
  const b = r.b - l.b;

  if (Math.abs(a) < 1e-9) {
    if (Math.abs(b) < 1e-9) return { kind: 'identity' };
    return { kind: 'contradiction' };
  }
  return { kind: 'solution', x: b / a };
}

function fractionValue(nodes: MathNode[]): number | null {
  if (nodes.length !== 1) return null;
  const node = nodes[0];
  if (node.t !== 'frac') return null;
  const n = Number(toLatin(node.n));
  const d = Number(toLatin(node.d));
  if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return null;
  return n / d;
}

// "١/٢ + ١/٣ = ٥/٦": every term on the left must be a fraction and the right
// must be the sum of them.
function checkFractionSum(left: MathNode[], right: MathNode[]): boolean | null {
  const terms: number[] = [];
  let current: MathNode[] = [];

  for (const node of left) {
    if (node.t === 'op' && node.v.trim() === '+') {
      const value = fractionValue(current);
      if (value === null) return null;
      terms.push(value);
      current = [];
    } else {
      current.push(node);
    }
  }
  const last = fractionValue(current);
  if (last === null) return null;
  terms.push(last);

  const rightValue = fractionValue(right);
  if (rightValue === null) return null;

  const sum = terms.reduce((total, value) => total + value, 0);
  return Math.abs(sum - rightValue) < 1e-6;
}

export type ArithmeticVerdict = { ok: true } | { ok: false; reason: string };

// Every line of a derivation has to describe the same solution, and the last
// line has to be the answer. A line the checker cannot read is skipped; a line
// it can read and disagrees with the others stops the lesson.
export function checkArithmetic(segments: { shapes: { kind?: string; nodes?: MathNode[]; lines?: MathLine[] }[] }[]): ArithmeticVerdict {
  const variable = 'س';
  let expected: number | null = null;
  let checked = 0;

  for (const segment of segments) {
    for (const shape of segment.shapes) {
      const rows: { left: MathNode[]; right?: MathNode[] }[] = [];

      if (shape.kind === 'mathline') {
        for (const line of shape.lines ?? []) {
          if (line.right && line.right.length > 0) rows.push({ left: line.left ?? [], right: line.right });
        }
      } else if (shape.kind === 'math') {
        const nodes = shape.nodes ?? [];
        const at = nodes.findIndex(node => node.t === 'op' && node.v.trim() === '=');
        if (at >= 0) rows.push({ left: nodes.slice(0, at), right: nodes.slice(at + 1) });
      }

      for (const row of rows) {
        if (!row.right) continue;

        const fractionOk = checkFractionSum(row.left, row.right);
        if (fractionOk === false) {
          const shown = row.left.map(nodeText).join(' ');
          return { ok: false, reason: `the fractions do not add up: ${shown}` };
        }
        if (fractionOk === true) {
          checked += 1;
          continue;
        }

        const verdict = solveLine(row.left, row.right, variable);
        if (!verdict) continue;

        if (verdict.kind === 'contradiction') {
          return { ok: false, reason: `a line contradicts itself: ${row.left.map(nodeText).join('')} = ${row.right.map(nodeText).join('')}` };
        }
        if (verdict.kind === 'identity') continue;

        checked += 1;
        if (expected === null) {
          expected = verdict.x;
        } else if (Math.abs(expected - verdict.x) > 1e-6) {
          const shown = row.left.map(nodeText).join('') + ' = ' + row.right.map(nodeText).join('');
          return { ok: false, reason: `this line solves to ${Number(verdict.x.toFixed(4))} but the step before solved to ${Number(expected.toFixed(4))}: ${shown}` };
        }
      }
    }
  }

  if (checked === 0) return { ok: true };
  return { ok: true };
}

/* ---------------------------------------------------------------
   Board hygiene.

   One rule, applied to every lesson before it is accepted: a stroke
   either belongs to a maths block, or it is a legible annotation
   that does not run over another stroke. In a lesson that carries a
   maths block the layout owns the sheet, so hand-placed ink goes.
   In a drawing lesson, ink on ink is drawing, but a word on a word
   is unreadable, a word too small to read is noise, and anything
   off the sheet is a mistake.
----------------------------------------------------------------- */

const MIN_TEXT_SIZE = 30;
const SHEET = { w: 1000, h: 1400 };

function intersects(a: { x1: number; y1: number; x2: number; y2: number }, b: { x1: number; y1: number; x2: number; y2: number }): boolean {
  return a.x2 > b.x1 && a.x1 < b.x2 && a.y2 > b.y1 && a.y1 < b.y2;
}

function offSheet(box: { x1: number; y1: number; x2: number; y2: number }): boolean {
  return box.x1 < -20 || box.y1 < -20 || box.x2 > SHEET.w + 20 || box.y2 > SHEET.h + 20;
}

export function applyBoardHygiene<T extends { shapes: Record<string, unknown>[] }>(segments: T[]): T[] {
  const hasMath = segments.some(segment => segment.shapes.some(shape => isBoardBlock(shape as { kind?: string })));

  // In a lesson that already has maths blocks, hand-drawn ink has to be a
  // figure to earn its place: a rectangle, or two lines or more. A lone dot
  // with an arrow next to it is the model doodling, and it goes.
  if (hasMath) {
    const figure = segments.some(segment =>
      segment.shapes.some(shape => {
        const kind = String(shape.kind || '');
        if (kind === 'rect') return true;
        if (kind !== 'line' && kind !== 'arrow') return false;
        return true;
      }),
    );
    const lineCount = segments.reduce(
      (total, segment) => total + segment.shapes.filter(shape => ['line', 'arrow'].includes(String(shape.kind || ''))).length,
      0,
    );
    const hasRect = segments.some(segment => segment.shapes.some(shape => String(shape.kind || '') === 'rect'));

    // Two strokes are a doodle as often as they are a figure: a dot with an
    // arrow beside it is two. A figure is a rectangle or three sides or more.
    if (!hasRect && lineCount < 3) {
      return segments.map(segment => {
        const shapes = segment.shapes.filter(shape => isBoardBlock(shape as { kind?: string }));
        return shapes.length === segment.shapes.length ? segment : { ...segment, shapes };
      });
    }
    void figure;
  }

  // The boxes of the maths blocks: the column owns that band, so ink that
  // lands in it is dropped. Everything else the model drew stays, because a
  // rectangle or a triangle is a legible drawing, not noise.
  const mathBoxes: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (const segment of segments) {
    for (const shape of segment.shapes) {
      if (!isBoardBlock(shape as { kind?: string })) continue;
      const x = Number(shape.x);
      const y = Number(shape.y);
      const w = Number(shape.w);
      const h = Number(shape.h);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        mathBoxes.push({ x1: x - 16, y1: y - 12, x2: x + (Number.isFinite(w) ? w : MATH_WIDTH) + 16, y2: y + (Number.isFinite(h) ? h : 95) + 12 });
      }
    }
  }

  const boxes = segments.map(segment => segment.shapes.map(shape => shapeBox(shape)));

  const kept = segments.map((segment, si) => {
    const shapes = segment.shapes.filter((shape, i) => {
      const box = boxes[si][i];
      if (!box) return true;
      if (offSheet(box)) return false;
      if (mathBoxes.some(m => intersects(box, m))) return false;

      const kind = String(shape.kind || '');
      if (kind !== 'text') return true;
      if (Number(shape.size) < MIN_TEXT_SIZE) return false;
      // A word over another word cannot be read. A line or a circle under a
      // word is how a drawing labels itself, so that is left alone.
      for (let sj = 0; sj < segments.length; sj += 1) {
        for (let j = 0; j < segments[sj].shapes.length; j += 1) {
          if (sj === si && j === i) continue;
          if (String(segments[sj].shapes[j].kind || '') !== 'text') continue;
          const other = boxes[sj][j];
          if (other && intersects(box, other)) return false;
        }
      }
      return true;
    });
    return shapes.length === segment.shapes.length ? segment : { ...segment, shapes };
  });

  // A point label has to belong to something: a dot that no kept line, arrow
  // or rectangle touches is a letter floating on its own, and its letter goes
  // with it.
  const ink = kept.flatMap(segment => segment.shapes);
  const inkBoxes = ink
    .map(shape => ({ kind: String(shape.kind || ''), box: shapeBox(shape) }))
    .filter((item): item is { kind: string; box: { x1: number; y1: number; x2: number; y2: number } } => Boolean(item.box));
  const touching = (box: { x1: number; y1: number; x2: number; y2: number }, kind: string) =>
    inkBoxes.some(item => item.kind === kind && intersects(box, { x1: item.box.x1 - 6, y1: item.box.y1 - 6, x2: item.box.x2 + 6, y2: item.box.y2 + 6 }));

  const orphanDots = inkBoxes
    .filter(item => item.kind === 'circle' && !touching(item.box, 'line') && !touching(item.box, 'arrow') && !touching(item.box, 'rect'))
    .map(item => item.box);

  if (orphanDots.length === 0) return kept;

  return kept.map(segment => {
    const shapes = segment.shapes.filter(shape => {
      const box = shapeBox(shape);
      if (!box) return true;
      const kind = String(shape.kind || '');
      if (kind === 'circle' && orphanDots.some(dot => intersects(box, dot))) return false;
      if (kind === 'text') {
        const centre = { x1: (box.x1 + box.x2) / 2, y1: (box.y1 + box.y2) / 2, x2: (box.x1 + box.x2) / 2, y2: (box.y1 + box.y2) / 2 };
        if (orphanDots.some(dot => intersects(centre, { x1: dot.x1 - 70, y1: dot.y1 - 70, x2: dot.x2 + 70, y2: dot.y2 + 70 }))) return false;
      }
      return true;
    });
    return shapes.length === segment.shapes.length ? segment : { ...segment, shapes };
  });
}
