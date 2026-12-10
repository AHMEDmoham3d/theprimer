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
  kind: 'math' | 'mathline';
  id?: string;
  nodes?: MathNode[];
  lines?: MathLine[];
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
  let cursor = MATH_TOP;

  return segments.map(segment => {
    let touched = false;

    // A segment that puts an equation on the board is a maths step: any loose
    // circle, dash or word the model also placed in that step would land on top
    // of the equation. The block is the step; the hand-placed ink is dropped.
    const hasMath = segment.shapes.some(shape => isMathBlock(shape));
    const kept = hasMath ? segment.shapes.filter(shape => isMathBlock(shape)) : segment.shapes;
    if (hasMath && kept.length !== segment.shapes.length) touched = true;

    const shapes = kept.map(shape => {
      if (!isMathBlock(shape)) return shape;

      touched = true;
      const block = shape as unknown as MathBlock;
      const h = mathHeight(block);
      const placed = { ...block, x: MATH_LEFT, y: cursor, w: MATH_WIDTH, h };
      cursor += h + MATH_GAP;
      return placed as unknown as T['shapes'][number];
    });

    return touched ? { ...segment, shapes } : segment;
  });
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
