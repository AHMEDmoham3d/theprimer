import type { CSSProperties } from 'react';

// The board's drawing surface: every stroke of a lesson, in the order a teacher
// would put them up, plus the maths blocks whose layout is decided by the
// renderer instead of by a coordinate the model guessed.
//
// Used by the board page and by the local preview, so what is checked in a
// screenshot is the same code that draws in front of a student.

export type MathNode =
  | { t: 'text'; v: string; strike?: boolean }
  | { t: 'frac'; n: string; d: string }
  | { t: 'sup'; v: string }
  | { t: 'sub'; v: string }
  | { t: 'op'; v: string };

export type MathLine = { left: MathNode[]; right?: MathNode[]; changed?: boolean };

export type BoardStroke = {
  kind: 'line' | 'text' | 'circle' | 'rect' | 'arrow' | 'math' | 'mathline' | 'notes';
  id?: string;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  x?: number;
  y?: number;
  r?: number;
  w?: number;
  h?: number;
  text?: string;
  size?: number;
  color?: string;
  nodes?: MathNode[];
  lines?: MathLine[];
  text?: string[];
  dir?: 'ltr' | 'rtl';
  emphasis?: 'new' | 'changed' | 'faded';
  delayMs?: number;
  durationMs?: number;
};

export type BoardSegment = { say: string; shapes: BoardStroke[] };

export type BoardItem = { stroke: BoardStroke; segment: number; offset: number; index: number };

export const INK = '#1f2937';
const CHANGED = '#b45309';
const STRIKE = '#dc2626';
const MATH_FONT = "'Cairo', 'Noto Naskh Arabic', 'Segoe UI', sans-serif";

export function toPath(stroke: BoardStroke): string {
  if (stroke.kind === 'line' || stroke.kind === 'arrow') {
    return `M ${stroke.x1 ?? 0} ${stroke.y1 ?? 0} L ${stroke.x2 ?? 0} ${stroke.y2 ?? 0}`;
  }
  if (stroke.kind === 'circle') {
    const r = stroke.r ?? 20;
    const cx = stroke.x ?? 0;
    const cy = stroke.y ?? 0;
    return `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0`;
  }
  if (stroke.kind === 'rect') {
    const x = stroke.x ?? 0;
    const y = stroke.y ?? 0;
    const w = stroke.w ?? 100;
    const h = stroke.h ?? 60;
    return `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`;
  }
  return '';
}

function MathNodeView({ node }: { node: MathNode }) {
  if (node.t === 'op') {
    return <span style={{ margin: '0 0.34em', fontWeight: 700 }}>{node.v}</span>;
  }

  if (node.t === 'text') {
    const strike = node.strike === true;
    return (
      <span
        style={
          strike
            ? {
                textDecoration: 'line-through',
                textDecorationColor: STRIKE,
                textDecorationThickness: '3px',
                color: STRIKE,
              }
            : undefined
        }
      >
        {node.v}
      </span>
    );
  }

  if (node.t === 'frac') {
    return (
      <span
        style={{
          display: 'inline-flex',
          flexDirection: 'column',
          alignItems: 'center',
          verticalAlign: 'middle',
          margin: '0 0.16em',
          lineHeight: 1.12,
        }}
      >
        <span style={{ borderBottom: '2.5px solid currentColor', padding: '0 0.22em 0.06em' }}>{node.n}</span>
        <span style={{ padding: '0.06em 0.22em 0' }}>{node.d}</span>
      </span>
    );
  }

  if (node.t === 'sup') {
    return <sup style={{ fontSize: '0.62em', lineHeight: 0 }}>{node.v}</sup>;
  }

  if (node.t === 'sub') {
    return <sub style={{ fontSize: '0.62em', lineHeight: 0 }}>{node.v}</sub>;
  }

  return null;
}

function MathExpression({ nodes }: { nodes: MathNode[] }) {
  // Egyptian maths notation runs left to right even though the board is RTL.
  // Each token is its own isolated LTR run, so the bidi algorithm cannot
  // reorder ٢س + ٥ = ١٣ into its mirror image.
  return (
    <span dir="ltr" style={{ whiteSpace: 'nowrap', unicodeBidi: 'isolate' }}>
      {nodes.map((node, index) => (
        <span key={index} dir="ltr" style={{ unicodeBidi: 'isolate' }}>
          <MathNodeView node={node} />
        </span>
      ))}
    </span>
  );
}

function termStyle(changed: boolean): CSSProperties {
  return {
    display: 'inline-block',
    padding: '0.04em 0.26em',
    borderRadius: 10,
    color: changed ? CHANGED : undefined,
    fontWeight: changed ? 800 : 700,
    background: changed ? 'rgba(251,191,36,0.22)' : undefined,
    boxShadow: changed ? 'inset 0 0 0 2px rgba(180,83,9,0.25)' : undefined,
  };
}


// One table for every equals sign on the sheet: the same fixed columns in every
// block, so the derivation reads down one vertical line instead of hopping.
const EQ_COLS = ['46%', '8%', '46%'];

function hasEquals(nodes: MathNode[] | undefined): boolean {
  return (nodes ?? []).some(node => node.t === 'op' && node.v.trim() === '=');
}

function splitOnEquals(nodes: MathNode[]): { left: MathNode[]; right?: MathNode[] } {
  const at = nodes.findIndex(node => node.t === 'op' && node.v.trim() === '=');
  if (at < 0) return { left: nodes };
  return { left: nodes.slice(0, at), right: nodes.slice(at + 1) };
}

function EqualsTable({
  dir,
  rows,
}: {
  dir: 'ltr' | 'rtl';
  rows: { left: MathNode[]; right?: MathNode[]; changed?: boolean }[];
}) {
  return (
    <table
      dir={dir}
      style={{ borderCollapse: 'collapse', borderSpacing: 0, font: 'inherit', tableLayout: 'fixed', width: '100%' }}
    >
      <colgroup>
        <col style={{ width: EQ_COLS[0] }} />
        <col style={{ width: EQ_COLS[1] }} />
        <col style={{ width: EQ_COLS[2] }} />
      </colgroup>
      <tbody>
        {rows.map((line, index) => {
          const changed = line.changed === true;
          const hasRight = Boolean(line.right && line.right.length > 0);

          return (
            <tr key={index}>
              <td style={{ textAlign: 'right', padding: '0.06em 0.18em', whiteSpace: 'nowrap' }}>
                <span style={termStyle(changed)}>
                  <MathExpression nodes={line.left ?? []} />
                </span>
              </td>
              <td style={{ textAlign: 'center', padding: '0.06em 0.1em', fontWeight: 700, color: changed ? CHANGED : undefined }}>
                {hasRight ? '=' : ''}
              </td>
              <td style={{ textAlign: 'left', padding: '0.06em 0.18em', whiteSpace: 'nowrap' }}>
                {hasRight ? (
                  <span style={termStyle(changed)}>
                    <MathExpression nodes={line.right ?? []} />
                  </span>
                ) : null}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function NotesBlockView({ stroke }: { stroke: BoardStroke }) {
  const size = stroke.size ?? 44;
  const color = stroke.emphasis === 'changed' ? CHANGED : stroke.color || INK;
  const x = stroke.x ?? 110;
  const y = stroke.y ?? 250;
  const width = stroke.w ?? 820;
  const height = stroke.h ?? (stroke.text?.length ?? 1) * size * 1.75 + 18;

  const box: CSSProperties = {
    fontFamily: "'Noto Naskh Arabic', 'Segoe UI', sans-serif",
    fontSize: size,
    color,
    lineHeight: 1.6,
    padding: '0.05em 0.15em',
    boxSizing: 'border-box',
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: '0.35em',
  };

  return (
    <foreignObject x={x} y={y} width={width} height={height} style={{ overflow: 'visible' }}>
      <div className="mbFade" dir="rtl" style={box}>
        {((stroke.text as string[] | undefined) ?? []).map((line, index) => (
          <p key={index} style={{ margin: 0, fontWeight: index === 0 ? 700 : 600 }}>
            {line}
          </p>
        ))}
      </div>
    </foreignObject>
  );
}

function MathBlockView({ stroke }: { stroke: BoardStroke }) {
  const size = stroke.size ?? 50;
  const color = stroke.emphasis === 'changed' ? CHANGED : stroke.color || INK;
  const opacity = stroke.emphasis === 'faded' ? 0.34 : 1;
  const x = stroke.x ?? 110;
  const y = stroke.y ?? 250;
  const width = stroke.w ?? 820;
  const height =
    stroke.h ?? (stroke.kind === 'mathline' ? (stroke.lines?.length ?? 1) * size * 1.95 + 18 : size * 1.9);
  // Maths is LTR inside an RTL board, always, unless a lesson says otherwise.
  const dir = stroke.dir ?? 'ltr';

  const box: CSSProperties = {
    fontFamily: MATH_FONT,
    fontSize: size,
    color,
    opacity,
    lineHeight: 1.5,
    padding: '0.06em 0.12em',
    boxSizing: 'border-box',
    width: '100%',
    height: '100%',
    display: 'flex',
    alignItems: 'center',
  };

  return (
    <foreignObject x={x} y={y} width={width} height={height} style={{ overflow: 'visible' }}>
      <div className="mbFade" dir={dir} style={box}>
        {stroke.kind === 'math' && hasEquals(stroke.nodes) ? (
          <EqualsTable dir={dir} rows={[splitOnEquals(stroke.nodes ?? [])]} />
        ) : stroke.kind === 'mathline' ? (
          <EqualsTable
            dir={dir}
            rows={(stroke.lines ?? []).map(line => ({
              left: line.left ?? [],
              right: line.right,
              changed: line.changed === true || stroke.emphasis === 'changed',
            }))}
          />
        ) : (
          <MathExpression nodes={stroke.nodes ?? []} />
        )}
      </div>
    </foreignObject>
  );
}

export function BoardCanvas({
  items,
  visible,
  viewBox = '60 140 900 1020',
  showAll = false,
}: {
  items: BoardItem[];
  visible: Set<number>;
  viewBox?: string;
  showAll?: boolean;
}) {
  return (
    <svg
      viewBox={viewBox}
      preserveAspectRatio="xMidYMid meet"
      style={{
        // Fit the sheet inside whatever the page gives it: on a phone the old
        // fixed height made the board wider than the screen and cut both edges.
        maxWidth: '100%',
        maxHeight: 'calc(100vh - 160px)',
        width: 'auto',
        height: 'auto',
        direction: 'ltr',
      }}
    >
      <style>{`
        .ink { stroke-dasharray: 1; stroke-dashoffset: 1; animation: draw 620ms cubic-bezier(.4,.1,.3,1) forwards; }
        .inkText { opacity: 0; animation: fadeIn 420ms ease-out forwards; }
        .mbFade { opacity: 0; animation: fadeIn 380ms ease-out forwards; }
        .inkPulse { animation: draw 620ms cubic-bezier(.4,.1,.3,1) forwards, pulse 1400ms ease-in-out 620ms 2; }
        @keyframes draw { to { stroke-dashoffset: 0; } }
        @keyframes fadeIn { to { opacity: 1; } }
        @keyframes pulse { 0%, 100% { stroke-width: 5; } 50% { stroke-width: 9; } }
      `}</style>

      {items.map(item => {
        if (!showAll && !visible.has(item.index)) return null;

        const { stroke } = item;

        if (stroke.kind === 'math' || stroke.kind === 'mathline') {
          return <MathBlockView key={`m-${item.index}`} stroke={stroke} />;
        }

        if (stroke.kind === 'notes') {
          return <NotesBlockView key={`n-${item.index}`} stroke={stroke} />;
        }

        const changed = stroke.emphasis === 'changed';
        const color = changed ? CHANGED : stroke.color || INK;
        const opacity = stroke.emphasis === 'faded' ? 0.32 : 1;
        const width = stroke.kind === 'circle' ? 2.5 : changed ? 6.5 : 5;

        if (stroke.kind === 'text') {
          return (
            <text
              key={`t-${item.index}`}
              className="inkText"
              x={stroke.x ?? 0}
              y={stroke.y ?? 0}
              fill={color}
              opacity={opacity}
              fontSize={stroke.size ?? 34}
              fontWeight={changed ? 800 : 700}
              fontFamily="'Noto Naskh Arabic', 'Segoe UI', sans-serif"
              textAnchor="middle"
            >
              {stroke.text}
            </text>
          );
        }

        return (
          <path
            key={`p-${item.index}`}
            className={changed ? 'ink inkPulse' : 'ink'}
            d={toPath(stroke)}
            pathLength={1}
            fill="none"
            stroke={color}
            opacity={opacity}
            strokeWidth={width}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      })}
    </svg>
  );
}

// The same blocks the board draws, rendered as plain HTML. An answer the
// student stopped to ask for has to read exactly like the writing it joins, so
// it is rendered by the board's own notes and maths renderers, not by a
// second, slightly different one.
export function BoardBlockPreview({ stroke }: { stroke: BoardStroke }) {
  if (stroke.kind === 'notes') {
    return (
      <div
        dir="rtl"
        style={{
          fontFamily: "'Noto Naskh Arabic', 'Segoe UI', sans-serif",
          color: stroke.color || INK,
          fontSize: 17,
          lineHeight: 1.75,
          display: 'flex',
          flexDirection: 'column',
          gap: '0.25em',
        }}
      >
        {(stroke.text ?? []).map((line, index) => (
          <p key={index} style={{ margin: 0, fontWeight: index === 0 ? 700 : 600 }}>
            {line}
          </p>
        ))}
      </div>
    );
  }

  if (stroke.kind === 'math' || stroke.kind === 'mathline') {
    const dir = stroke.dir ?? 'ltr';
    return (
      <div
        dir={dir}
        style={{
          fontFamily: MATH_FONT,
          color: stroke.color || INK,
          fontSize: 20,
          lineHeight: 1.6,
        }}
      >
        {stroke.kind === 'math' && hasEquals(stroke.nodes) ? (
          <EqualsTable dir={dir} rows={[splitOnEquals(stroke.nodes ?? [])]} />
        ) : stroke.kind === 'mathline' ? (
          <EqualsTable
            dir={dir}
            rows={(stroke.lines ?? []).map(line => ({
              left: line.left ?? [],
              right: line.right,
              changed: line.changed === true,
            }))}
          />
        ) : (
          <MathExpression nodes={stroke.nodes ?? []} />
        )}
      </div>
    );
  }

  return null;
}
