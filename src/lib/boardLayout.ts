import type { BoardBlock, ShapeInstruction } from '@/types';

// The tutor's lesson arrives as typed blocks in order, with no coordinates.
// This module owns every position on the board, so a lesson can never overlap,
// never leave the canvas, and always reads from the top down.

const BOARD_W = 500;
const BOARD_H = 320;
const MARGIN = 14;
const GAP = 10;
const TITLE_SIZE = 25;
const LINE_SIZE = 18;
const BOX_SIZE = 20;
const LINE_HEIGHT = 25;
const BOX_HEIGHT = 46;
const LINE_CHARS = 44;

// Everything the tutor writes on the board is handwritten; only the app's own
// chrome keeps the normal face.
export const BOARD_FONT = "'Aref Ruqaa', 'Cairo', sans-serif";

const INK = '#111827';
const BOX_STROKE = '#1d4ed8';
const BOX_FILL = '#ffffff';
const BOX_TEXT = '#1e3a8a';
const HIGHLIGHT_STROKE = '#f59e0b';
const HIGHLIGHT_FILL = '#fef3c7';

type Row =
  | { kind: 'title'; text: string }
  | { kind: 'line'; lines: string[] }
  | { kind: 'box'; blocks: BoardBlock[] };

function wrapText(text: string): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  words.forEach((word) => {
    if (!current) {
      current = word;
      return;
    }

    if ((current + ' ' + word).length <= LINE_CHARS) {
      current += ' ' + word;
      return;
    }

    lines.push(current);
    current = word;
  });

  if (current) lines.push(current);

  return lines.slice(0, 3);
}

function buildRows(blocks: BoardBlock[]): Row[] {
  const rows: Row[] = [];
  let pending: BoardBlock[] = [];

  const flush = () => {
    while (pending.length > 0) {
      rows.push({ kind: 'box', blocks: pending.slice(0, 2) });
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
      rows.push({ kind: 'title', text });
      return;
    }

    rows.push({ kind: 'line', lines: wrapText(text) });
  });

  flush();

  return rows;
}

function rowHeight(row: Row) {
  if (row.kind === 'title') return 38;
  if (row.kind === 'line') return row.lines.length * LINE_HEIGHT;

  return BOX_HEIGHT;
}

export function blocksToShapes(blocks: BoardBlock[]): ShapeInstruction[] {
  const rows = buildRows(blocks.filter(Boolean));

  if (rows.length === 0) {
    return [];
  }

  const spacing = GAP * Math.max(0, rows.length - 1);
  const needed = rows.reduce((sum, row) => sum + rowHeight(row), 0) + spacing;
  const available = BOARD_H - MARGIN * 2;
  const scale = needed > available ? available / needed : 1;

  const shapes: ShapeInstruction[] = [];
  let cursor = MARGIN;
  let delay = 0;

  const push = (shape: ShapeInstruction) => {
    shapes.push({ ...shape, delayMs: delay, fontFamily: BOARD_FONT });
    delay += 140;
  };

  rows.forEach((row) => {
    const height = rowHeight(row) * scale;

    if (row.kind === 'title') {
      const fontSize = Math.max(15, Math.round(TITLE_SIZE * scale));

      push({
        kind: 'text',
        color: INK,
        text: row.text,
        fontSize,
        fontWeight: '700',
        textAnchor: 'middle',
        x1: BOARD_W / 2,
        y1: cursor + height / 2 + fontSize * 0.35,
      });
    }

    if (row.kind === 'line') {
      const fontSize = Math.max(12, Math.round(LINE_SIZE * scale));

      row.lines.forEach((line, index) => {
        push({
          kind: 'text',
          color: INK,
          text: line,
          fontSize,
          textAnchor: 'middle',
          x1: BOARD_W / 2,
          y1: cursor + LINE_HEIGHT * index * scale + fontSize * 1.1,
        });
      });
    }

    if (row.kind === 'box') {
      const count = row.blocks.length;
      const label = (row.blocks[0].text || '').trim();
      const boxWidth =
        count === 1
          ? Math.min(
              BOARD_W - MARGIN * 2,
              Math.max(150, label.length * 14 + 60)
            )
          : (BOARD_W - MARGIN * 2 - GAP * 2) / 2;
      const fontSize = Math.max(12, Math.round(BOX_SIZE * scale));

      row.blocks.forEach((block, index) => {
        // Right to left: the first box of a row sits on the right.
        const slot = count === 1 ? 0 : index;
        const rightEdge =
          count === 1
            ? BOARD_W / 2 + boxWidth / 2
            : BOARD_W - MARGIN - slot * (boxWidth + GAP);
        const leftEdge = rightEdge - boxWidth;
        const centreX = (leftEdge + rightEdge) / 2;
        const centreY = cursor + height / 2;
        const highlight = Boolean(block.highlight);

        push({
          kind: 'rect',
          color: highlight ? HIGHLIGHT_STROKE : BOX_STROKE,
          strokeWidth: 3,
          fill: highlight ? HIGHLIGHT_FILL : BOX_FILL,
          fillOpacity: 1,
          radius: 12,
          x1: leftEdge,
          y1: centreY - height / 2,
          x2: rightEdge,
          y2: centreY + height / 2,
        });

        push({
          kind: 'text',
          color: BOX_TEXT,
          text: (block.text || '').trim(),
          fontSize,
          fontWeight: '700',
          textAnchor: 'middle',
          x1: centreX,
          y1: centreY + fontSize * 0.35,
        });

        if (count === 2 && index === 0) {
          const startX = rightEdge - boxWidth;
          const endX = rightEdge - boxWidth - GAP;

          push({
            kind: 'line',
            color: '#10b981',
            strokeWidth: 3,
            lineCap: 'round',
            x1: startX,
            y1: centreY,
            x2: endX,
            y2: centreY,
          });
          push({
            kind: 'line',
            color: '#10b981',
            strokeWidth: 3,
            lineCap: 'round',
            x1: endX,
            y1: centreY,
            x2: endX + 6,
            y2: centreY - 5,
          });
          push({
            kind: 'line',
            color: '#10b981',
            strokeWidth: 3,
            lineCap: 'round',
            x1: endX,
            y1: centreY,
            x2: endX + 6,
            y2: centreY + 5,
          });
        }
      });
    }

    cursor += height + GAP * scale;
  });

  return shapes;
}
