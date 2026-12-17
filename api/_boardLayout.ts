// Deterministic placement for the parts of a triangle figure that the model
// gets wrong when it picks its own coordinates: the tick marks that say two
// sides are equal, and the labels that name each side.
//
// The model is good at the triangle itself (three vertices, three sides, the
// words that go with them) and bad at where to put the small furniture. So the
// furniture is placed here, from the geometry that was actually drawn: a tick
// sits ON its side, and a side label sits just outside its own side, at that
// side's midpoint. Nothing is moved when the figure is not a three-vertex
// triangle, so other lessons pass through untouched.

export type Point = { x: number; y: number };

export type LayoutStroke = {
  // Maths blocks pass through this module untouched: their placement is the
  // maths column's job, not the triangle furniture's.
  kind: 'line' | 'text' | 'circle' | 'rect' | 'arrow' | 'math' | 'mathline';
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
};

export type LayoutSegment = { say?: string; shapes: LayoutStroke[] };

const VERTEX_MAX_R = 14;
const LABEL_GAP = 46; // px from the side to the middle of the label
const TICK_HALF = 13; // half length of one tick mark
const VERTEX_GAP = 40; // px from a vertex to the middle of its letter
const TICK_AT = [0.42, 0.58]; // where along the side the two ticks sit
const EPS = 1e-6;

function norm(text: string | undefined): string {
  return (text || '').replace(/\s+/g, '').trim();
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function sidePointDistance(p: Point, a: Point, b: Point): { distance: number; t: number } {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  const t = len2 < EPS ? 0 : ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2;
  const clamped = Math.max(0, Math.min(1, t));
  const proj = { x: a.x + vx * clamped, y: a.y + vy * clamped };
  return { distance: dist(p, proj), t };
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

// Unit vector pointing away from the triangle, so a label never lands inside it.
function outwardNormal(a: Point, b: Point, centroid: Point): Point {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const nx = -(b.y - a.y);
  const ny = b.x - a.x;
  const len = Math.hypot(nx, ny) || 1;
  const ux = nx / len;
  const uy = ny / len;
  // Pick the direction that points away from the centroid.
  const away = (mx - centroid.x) * ux + (my - centroid.y) * uy >= 0 ? 1 : -1;
  return { x: ux * away, y: uy * away };
}

function lineLength(s: LayoutStroke): number {
  return Math.hypot((s.x2 ?? 0) - (s.x1 ?? 0), (s.y2 ?? 0) - (s.y1 ?? 0));
}

function lineMid(s: LayoutStroke): Point {
  return { x: ((s.x1 ?? 0) + (s.x2 ?? 0)) / 2, y: ((s.y1 ?? 0) + (s.y2 ?? 0)) / 2 };
}

function tickStroke(at: Point, along: Point, color?: string): LayoutStroke {
  // Perpendicular to the side, centred on `at`.
  return {
    kind: 'line',
    x1: +(at.x - along.x * TICK_HALF).toFixed(2),
    y1: +(at.y - along.y * TICK_HALF).toFixed(2),
    x2: +(at.x + along.x * TICK_HALF).toFixed(2),
    y2: +(at.y + along.y * TICK_HALF).toFixed(2),
    color: color || '#0f766e',
  };
}

/**
 * Repositions the tick marks and side labels of a drawn triangle.
 * Returns fresh segments; the input is not mutated. Segments that contain no
 * moved shape keep their identity so draw order and narration stay in step.
 */
export function layoutTriangleFurniture<T extends LayoutSegment>(segments: T[]): T[] {
  const flat: LayoutStroke[] = segments.flatMap((s) => s.shapes || []);

  // 1. The three vertices, in the order they were drawn.
  const vertices: Point[] = [];
  for (const s of flat) {
    if (s.kind === 'circle' && typeof s.x === 'number' && typeof s.y === 'number') {
      const r = typeof s.r === 'number' ? s.r : 0;
      if (r > 0 && r <= VERTEX_MAX_R) vertices.push({ x: s.x, y: s.y });
    }
    if (vertices.length === 3) break;
  }
  if (vertices.length !== 3) return segments;

  const [v0, v1, v2] = vertices;
  const sides: Array<[Point, Point]> = [
    [v0, v1],
    [v1, v2],
    [v2, v0],
  ];
  const centroid = {
    x: (v0.x + v1.x + v2.x) / 3,
    y: (v0.y + v1.y + v2.y) / 3,
  };

  // 2. Which letter names which vertex: the single-letter texts nearest a vertex.
  const letters = flat.filter((s) => s.kind === 'text' && norm(s.text).length === 1 && typeof s.x === 'number');
  const vertexLetter = new Map<number, string>();
  const vertexLabelStroke = new Map<number, LayoutStroke>();
  for (const t of letters) {
    let best = -1;
    let bestD = Infinity;
    vertices.forEach((v, i) => {
      const d = dist({ x: t.x as number, y: t.y as number }, v);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best >= 0 && bestD < 160 && !vertexLetter.has(best)) {
      vertexLetter.set(best, norm(t.text));
      vertexLabelStroke.set(best, t);
    }
  }

  // 3. Side labels: a text that names two vertices, e.g. "أب" or "ب ج".
  const sideLabelFor = (t: LayoutStroke): number => {
    const name = norm(t.text);
    if (name.length !== 2) return -1;
    for (let i = 0; i < sides.length; i += 1) {
      const a = vertexLetter.get(i);
      const b = vertexLetter.get((i + 1) % 3);
      if (!a || !b) continue;
      if (name === a + b || name === b + a) return i;
    }
    return -1;
  };

  // 4. Floating tick marks: short strokes that are not on any side.
  const looseTicks = flat.filter((s) => {
    if (s.kind !== 'line') return false;
    const len = lineLength(s);
    if (len < 12 || len > 90) return false;
    const mid = lineMid(s);
    return sides.every(([a, b]) => sidePointDistance(mid, a, b).distance > 8);
  });

  // Only touch a figure that actually has furniture to place.
  const labels = flat.filter((s) => s.kind === 'text' && sideLabelFor(s) >= 0);

  // A tick the model drew a few pixels off its side is still a tick: short
  // strokes near any side are re-placed from the geometry, exactly like the
  // floating ones. A short stroke far from every side is left alone.
  const tickStrokes = flat.filter((s) => {
    if (s.kind !== 'line') return false;
    const len = lineLength(s);
    if (len < 12 || len > 90) return false;
    const mid = lineMid(s);
    const minD = Math.min(...sides.map(([a, b]) => sidePointDistance(mid, a, b).distance));
    return minD <= 30 || looseTicks.includes(s);
  });

  if (labels.length === 0 && tickStrokes.length === 0 && vertexLabelStroke.size === 0) return segments;

  // 5. Which two sides carry the ticks. The words that go with the ticks are
  // the authority: a step that says "أ ب و ج أ متساويين" marks those two, even
  // if the drawing is a couple of pixels off. When the words name a pair the
  // drawing does not agree with, say so loudly and keep the geometry, because
  // a tick that lies about the figure is worse than one that argues with the
  // voice.
  const lens = sides.map(([a, b]) => dist(a, b));
  const equalPair: number[] = [];
  for (let i = 0; i < 3; i += 1) {
    for (let j = i + 1; j < 3; j += 1) {
      const tolerance = Math.max(lens[i], lens[j]) * 0.03 + 2;
      if (Math.abs(lens[i] - lens[j]) <= tolerance) equalPair.push(i, j);
    }
  }
  const geometricEqual = [...new Set(equalPair)].sort((a, b) => a - b).slice(0, 2);

  // Arabic writes a side as "أ ب", with a space between the two letters, so
  // the words are compared with every space taken out first. Splitting on
  // spaces found nothing, and the ticks then followed the drawing instead of
  // the sentence.
  const namedSides = (text: string | undefined): number[] => {
    const flatText = norm((text || '').replace(/[«».,،]/g, ' '));
    const found = new Set<number>();
    for (let i = 0; i < sides.length; i += 1) {
      const a = vertexLetter.get(i);
      const b = vertexLetter.get((i + 1) % 3);
      if (!a || !b) continue;
      if (flatText.includes(a + b) || flatText.includes(b + a)) found.add(i);
    }
    return [...found].sort((x, y) => x - y);
  };

  const tickSegment =
    segments.find((segment) => namedSides(segment.say).length === 2) ||
    segments.find((segment) => (segment.shapes || []).some((shape) => tickStrokes.includes(shape)));
  const spoken = namedSides(tickSegment?.say);
  let tickSides = geometricEqual;
  if (spoken.length === 2) {
    // The sentence is what the student hears, so the marks follow it: a caption
    // that names two sides and ticks that mark two other sides is the defect
    // this whole pass is about. When the drawing disagrees, say so loudly.
    tickSides = spoken;
    const same = spoken.length === geometricEqual.length && spoken.every((v, i) => v === geometricEqual[i]);
    if (!same) {
      console.warn(
        'board layout: the narration names sides %s as equal but the drawn triangle has %s; the marks follow the narration',
        spoken.join('+'),
        geometricEqual.join('+'),
      );
    }
  }

  // 6. Build the replacements.
  const replace = new Map<LayoutStroke, LayoutStroke[]>();

  // A vertex letter sits on the point the model drew it next to, because the
  // model puts it a few pixels from the dot and the dot then covers it. Push it
  // out along the line from the centroid, so it lands outside the figure and
  // clear of the dot, wherever the model happened to type it.
  for (const [index, stroke] of vertexLabelStroke) {
    const v = vertices[index];
    const dx = v.x - centroid.x;
    const dy = v.y - centroid.y;
    const len = Math.hypot(dx, dy) || 1;
    const size = typeof stroke.size === 'number' ? stroke.size : 34;
    replace.set(stroke, [
      {
        ...stroke,
        x: Math.round(v.x + (dx / len) * VERTEX_GAP),
        y: Math.round(v.y + (dy / len) * VERTEX_GAP + size * 0.34),
      },
    ]);
  }

  for (const label of labels) {
    const index = sideLabelFor(label);
    const [a, b] = sides[index];
    const mid = midpoint(a, b);
    const n = outwardNormal(a, b, centroid);
    const size = typeof label.size === 'number' ? label.size : 34;
    replace.set(label, [
      {
        ...label,
        x: Math.round(mid.x + n.x * LABEL_GAP),
        // Text is drawn from its baseline, so lift it by a third of its size.
        y: Math.round(mid.y + n.y * LABEL_GAP + size * 0.34),
      },
    ]);
  }

  const drawTicks = tickSides.length === 2 && (tickStrokes.length > 0 || spoken.length === 2);
  const newTicks: LayoutStroke[] = [];
  if (drawTicks) {
    const color = (tickStrokes[0] || {}).color || '#0f766e';
    for (const index of tickSides) {
      const [a, b] = sides[index];
      const along = {
        x: (b.x - a.x) / (dist(a, b) || 1),
        y: (b.y - a.y) / (dist(a, b) || 1),
      };
      // A tick cuts across its side, so it runs along the side's normal.
      const across = { x: -along.y, y: along.x };
      for (const t of TICK_AT) {
        const at = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        newTicks.push(tickStroke(at, across, color));
      }
    }
    // The first tick carries the replacements; the rest are dropped. When the
    // model drew none, the ticks are added to the segment that names the sides:
    // a sentence that says two sides are equal has to show it on the board.
    if (tickStrokes.length > 0) {
      replace.set(tickStrokes[0], newTicks);
      for (const extra of tickStrokes.slice(1)) replace.set(extra, []);
    }
  }

  // Which side a drawn line is: its two ends are two of the three vertices.
  const sideOfLine = (s: LayoutStroke): number => {
    if (s.kind !== 'line') return -1;
    const a = { x: s.x1 ?? 0, y: s.y1 ?? 0 };
    const b = { x: s.x2 ?? 0, y: s.y2 ?? 0 };
    for (let i = 0; i < 3; i += 1) {
      const j = (i + 1) % 3;
      const ends =
        (dist(a, vertices[i]) < 12 && dist(b, vertices[j]) < 12) ||
        (dist(a, vertices[j]) < 12 && dist(b, vertices[i]) < 12);
      if (ends) return i;
    }
    return -1;
  };

  // The side a model label already names, so a side is never named twice.
  const namedSide = new Set<number>(labels.map((label) => sideLabelFor(label)).filter((i) => i >= 0));

  return segments.map((segment) => {
    const shapes: LayoutStroke[] = [];
    for (const shape of segment.shapes || []) {
      const replacement = replace.get(shape);
      if (replacement) shapes.push(...replacement);
      else shapes.push(shape);
    }
    if (tickStrokes.length === 0 && segment === tickSegment) shapes.push(...newTicks);

    // A side gets its name on the segment that draws it, so the label appears
    // exactly when that side does, and never twice for the same side.
    for (const shape of segment.shapes || []) {
      const index = sideOfLine(shape);
      if (index < 0 || namedSide.has(index)) continue;
      const a = vertexLetter.get(index);
      const b = vertexLetter.get((index + 1) % 3);
      if (!a || !b) continue;
      const [p1, p2] = sides[index];
      const mid = midpoint(p1, p2);
      const n = outwardNormal(p1, p2, centroid);
      const size = 34;
      namedSide.add(index);
      shapes.push({
        kind: 'text',
        text: `${a} ${b}`,
        x: Math.round(mid.x + n.x * LABEL_GAP),
        y: Math.round(mid.y + n.y * LABEL_GAP + size * 0.34),
        size,
        color: '#1a3f8f',
      });
    }

    return { ...segment, shapes };
  }) as T[];
}
