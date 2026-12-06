import type { BoardBlock, ShapeInstruction } from '@/types';

// The tutor's lesson arrives as typed blocks in order, with no coordinates.
// This module owns every position on the board, so a lesson can never overlap,
// never leave the canvas, and always reads from the top down.

const BOARD_W = 500;
const BOARD_H = 320;
const MARGIN = 14;
const GAP = 10;
const TITLE_HEIGHT = 40;
const LINE_HEIGHT = 26;
const BOX_HEIGHT = 48;

const INK = '#111827';
const BOX_STROKE = '#1d4ed8';
const BOX_FILL = '#ffffff';
const BOX_TEXT = '#1e3a8a';
const HIGHLIGHT_STROKE = '#f59e0b';
const HIGHLIGHT_FILL = '#fef3c7';

type Row = { kind: 'title' | 'line' | 'box'; blocks: BoardBlock[] };

function rowHeight(kind: Row['kind']) {
  if (kind === 'title') return TITLE_HEIGHT;
  if (kind === 'line') return LINE_HEIGHT;

  return BOX_HEIGHT;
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

    if (block.kind === 'box') {
      // A box with no words is never drawn.
      if ((block.text || '').trim()) pending.push(block);
      return;
    }

    flush();
    rows.push({ kind: block.kind, blocks: [block] });
  });

  flush();

  return rows;
}

export function blocksToShapes(blocks: BoardBlock[]): ShapeInstruction[] {
  const rows = buildRows(blocks.filter(Boolean));

  if (rows.length === 0) {
    return [];
  }

  const spacing = GAP * Math.max(0, rows.length - 1);
  const needed = rows.reduce((sum, row) => sum + rowHeight(row.kind), 0) + spacing;
  const available = BOARD_H - MARGIN * 2;
  const scale = needed > available ? available / needed : 1;

  const shapes: ShapeInstruction[] = [];
  let cursor = MARGIN;
  let delay = 0;

  const push = (shape: ShapeInstruction) => {
    shapes.push({ ...shape, delayMs: delay });
    delay += 180;
  };

  rows.forEach((row) => {
    const height = rowHeight(row.kind) * scale;

    if (row.kind === 'title') {
      const fontSize = Math.max(14, Math.round(24 * scale));
      const block = row.blocks[0];

      push({
        kind: 'text',
        color: INK,
        text: (block.text || '').trim(),
        fontSize,
        fontWeight: '700',
        textAnchor: 'middle',
        x1: BOARD_W / 2,
        y1: cursor + height / 2 + fontSize * 0.35,
      });
    }

    if (row.kind === 'line') {
      const fontSize = Math.max(11, Math.round(17 * scale));
      const block = row.blocks[0];

      push({
        kind: 'text',
        color: INK,
        text: (block.text || '').trim(),
        fontSize,
        textAnchor: 'middle',
        x1: BOARD_W / 2,
        y1: cursor + height / 2 + fontSize * 0.35,
      });
    }

    if (row.kind === 'box') {
      const count = row.blocks.length;
      const label = (row.blocks[0].text || '').trim();
      const boxWidth =
        count === 1
          ? Math.min(
              BOARD_W - MARGIN * 2,
              Math.max(150, label.length * 13 + 60)
            )
          : (BOARD_W - MARGIN * 2 - GAP * 2) / 2;
      const fontSize = Math.max(11, Math.round(20 * scale));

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
