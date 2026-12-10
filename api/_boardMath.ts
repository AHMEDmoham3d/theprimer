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
