// Dry layout check for the board's triangle furniture.
// Renders the figure to SVG with the same conventions BoardLesson.tsx uses
// (viewBox "60 140 900 1020", text anchored in the middle, 5px ink) and asserts
// that every tick sits on its side and every side label sits against its own
// side. No speech is generated and no provider is called.

import { writeFileSync, mkdirSync } from 'node:fs';
import { layoutTriangleFurniture, type LayoutSegment } from '../api/_boardLayout.js';

const OUT = '/tmp/layout-out';

const FIXTURE: LayoutSegment[] = [
  { shapes: [
    { kind: 'circle', x: 500, y: 210, r: 10, color: '#1f2937' },
    { kind: 'text', x: 545, y: 222, text: 'أ', size: 40, color: '#1f2937' },
  ] },
  { shapes: [
    { kind: 'line', x1: 500, y1: 210, x2: 250, y2: 720, color: '#1f2937' },
    { kind: 'circle', x: 250, y: 720, r: 10, color: '#1f2937' },
    { kind: 'text', x: 195, y: 780, text: 'ب', size: 40, color: '#1f2937' },
  ] },
  { shapes: [
    { kind: 'line', x1: 250, y1: 720, x2: 760, y2: 720, color: '#1f2937' },
    { kind: 'circle', x: 760, y: 720, r: 10, color: '#1f2937' },
    { kind: 'text', x: 815, y: 780, text: 'ج', size: 40, color: '#1f2937' },
  ] },
  { shapes: [
    { kind: 'line', x1: 760, y1: 720, x2: 500, y2: 210, color: '#1f2937' },
  ] },
  { shapes: [
    { kind: 'text', x: 235, y: 880, text: 'أ ب', size: 34, color: '#1a3f8f' },
    { kind: 'text', x: 235, y: 940, text: 'ب ج', size: 34, color: '#1a3f8f' },
    { kind: 'text', x: 235, y: 1000, text: 'ج أ', size: 34, color: '#1a3f8f' },
  ] },
  { shapes: [
    { kind: 'text', x: 500, y: 1110, text: 'مجموع الزوايا = ١٨٠°', size: 34, color: '#8a6d00' },
  ] },
  { say: 'لو الضلعين أ ب و ج أ طلعوا متساويين في الطول، يبقى ده مثلث متساوي الساقين.', shapes: [
    { kind: 'line', x1: 460, y1: 640, x2: 520, y2: 620, color: '#0f766e' },
    { kind: 'line', x1: 545, y1: 640, x2: 605, y2: 620, color: '#0f766e' },
  ] },
];

// A second figure shaped the way the model actually wrote one: a scalene-looking
// triangle with the same two defects, different numbers.
const MODELISH: LayoutSegment[] = [
  { shapes: [
    { kind: 'circle', x: 480, y: 250, r: 9, color: '#1f2937' },
    { kind: 'text', x: 520, y: 262, text: 'أ', size: 38, color: '#1f2937' },
    { kind: 'line', x1: 480, y1: 250, x2: 300, y2: 700, color: '#1f2937' },
    { kind: 'circle', x: 300, y: 700, r: 9, color: '#1f2937' },
    { kind: 'text', x: 255, y: 755, text: 'ب', size: 38, color: '#1f2937' },
  ] },
  { shapes: [
    { kind: 'line', x1: 300, y1: 700, x2: 700, y2: 700, color: '#1f2937' },
    { kind: 'circle', x: 700, y: 700, r: 9, color: '#1f2937' },
    { kind: 'text', x: 745, y: 755, text: 'ج', size: 38, color: '#1f2937' },
    { kind: 'line', x1: 700, y1: 700, x2: 480, y2: 250, color: '#1f2937' },
  ] },
  { shapes: [
    { kind: 'text', x: 200, y: 860, text: 'أ ب', size: 32, color: '#1a3f8f' },
    { kind: 'text', x: 200, y: 910, text: 'ب ج', size: 32, color: '#1a3f8f' },
    { kind: 'text', x: 200, y: 960, text: 'ج أ', size: 32, color: '#1a3f8f' },
  ] },
  { shapes: [
    { kind: 'line', x1: 430, y1: 600, x2: 480, y2: 585, color: '#0f766e' },
    { kind: 'line', x1: 500, y1: 600, x2: 550, y2: 585, color: '#0f766e' },
  ] },
];

type P = { x: number; y: number };
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
const norm = (s?: string) => (s || '').replace(/\s+/g, '').trim();

function sideInfo(p: P, a: P, b: P) {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len = Math.hypot(vx, vy);
  const t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / (len * len);
  const cx = Math.max(0, Math.min(1, t));
  const proj = { x: a.x + vx * cx, y: a.y + vy * cx };
  return { distance: dist(p, proj), t, len };
}

function check(name: string, segments: LayoutSegment[]) {
  const flat = segments.flatMap((s) => s.shapes);
  const vertices: P[] = flat
    .filter((s) => s.kind === 'circle' && (s.r ?? 0) > 0 && (s.r ?? 0) <= 14)
    .map((s) => ({ x: s.x as number, y: s.y as number }))
    .slice(0, 3);
  const [v0, v1, v2] = vertices;
  const sides: Array<[P, P]> = [[v0, v1], [v1, v2], [v2, v0]];
  const letters = flat.filter((s) => s.kind === 'text' && norm(s.text).length === 1);
  const vertexLetter = new Map<number, string>();
  for (const t of letters) {
    let best = -1;
    let bestD = Infinity;
    vertices.forEach((v, i) => {
      const d = dist({ x: t.x as number, y: t.y as number }, v);
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best >= 0 && !vertexLetter.has(best)) vertexLetter.set(best, norm(t.text));
  }
  const centroid = { x: (v0.x + v1.x + v2.x) / 3, y: (v0.y + v1.y + v2.y) / 3 };
  const centroidDistance = (p: P) => dist(p, centroid);

  const problems: string[] = [];
  const notes: string[] = [];

  // Side labels
  for (const t of flat) {
    if (t.kind !== 'text') continue;
    const name = norm(t.text);
    if (name.length !== 2) continue;
    let side = -1;
    for (let i = 0; i < 3; i += 1) {
      const a = vertexLetter.get(i);
      const b = vertexLetter.get((i + 1) % 3);
      if (a && b && (name === a + b || name === b + a)) side = i;
    }
    if (side < 0) continue;
    const [a, b] = sides[side];
    const p = { x: t.x as number, y: (t.y as number) - ((t.size ?? 34) * 0.34) };
    const info = sideInfo(p, a, b);
    const outward = centroidDistance(p) > centroidDistance({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    notes.push(`label ${name}: ${info.distance.toFixed(1)}px from side ${side} at t=${info.t.toFixed(2)}, outside=${outward}`);
    if (Math.abs(info.distance - 46) > 2) problems.push(`label ${name} is ${info.distance.toFixed(1)}px from its side, expected 46`);
    if (info.t < 0.15 || info.t > 0.85) problems.push(`label ${name} sits at t=${info.t.toFixed(2)}, not along the side's middle`);
    if (!outward) problems.push(`label ${name} fell inside the triangle`);
  }

  // Ticks: short strokes, must be perpendicular to a side and centred on it.
  const ticks = flat.filter((s) => s.kind === 'line' && Math.hypot((s.x2 ?? 0) - (s.x1 ?? 0), (s.y2 ?? 0) - (s.y1 ?? 0)) <= 40);
  const perSide = new Map<number, number>();
  for (const tk of ticks) {
    const a = { x: tk.x1 as number, y: tk.y1 as number };
    const b = { x: tk.x2 as number, y: tk.y2 as number };
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let best = -1;
    let bestD = Infinity;
    sides.forEach(([s1, s2], i) => {
      const d = sideInfo(mid, s1, s2).distance;
      if (d < bestD) { bestD = d; best = i; }
    });
    const [s1, s2] = sides[best];
    const sideVec = { x: s2.x - s1.x, y: s2.y - s1.y };
    const tickVec = { x: b.x - a.x, y: b.y - a.y };
    const cos = Math.abs((sideVec.x * tickVec.x + sideVec.y * tickVec.y) / (Math.hypot(sideVec.x, sideVec.y) * Math.hypot(tickVec.x, tickVec.y)));
    const len = Math.hypot(tickVec.x, tickVec.y);
    notes.push(`tick on side ${best}: midpoint ${bestD.toFixed(2)}px off the side, length ${len.toFixed(1)}px, perpendicular error ${(Math.asin(Math.min(1, cos)) * 180 / Math.PI).toFixed(1)}°`);
    if (bestD > 1.5) problems.push(`a tick's midpoint is ${bestD.toFixed(1)}px away from the nearest side`);
    if (cos > 0.12) problems.push(`a tick is ${(Math.asin(Math.min(1, cos)) * 180 / Math.PI).toFixed(1)}° off perpendicular`);
    perSide.set(best, (perSide.get(best) ?? 0) + 1);
  }
  if (ticks.length !== 4) problems.push(`expected 4 ticks (two per equal side), found ${ticks.length}`);
  for (const [side, count] of perSide) {
    if (count !== 2) problems.push(`side ${side} carries ${count} ticks, expected 2`);
  }

  return { name, problems, notes, segments };
}

function toSvg(segments: LayoutSegment[]): string {
  const body = segments.flatMap((s) => s.shapes).map((s) => {
    const color = s.color || '#1f2937';
    if (s.kind === 'text') {
      return `<text x="${s.x}" y="${s.y}" fill="${color}" font-size="${s.size ?? 34}" font-weight="700" text-anchor="middle" font-family="'Noto Naskh Arabic','Segoe UI',sans-serif">${s.text}</text>`;
    }
    if (s.kind === 'circle') {
      return `<circle cx="${s.x}" cy="${s.y}" r="${s.r}" fill="none" stroke="${color}" stroke-width="2.5"/>`;
    }
    if (s.kind === 'line') {
      return `<line x1="${s.x1}" y1="${s.y1}" x2="${s.x2}" y2="${s.y2}" stroke="${color}" stroke-width="5" stroke-linecap="round"/>`;
    }
    if (s.kind === 'rect') {
      return `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" fill="none" stroke="${color}" stroke-width="5"/>`;
    }
    return '';
  }).join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="60 140 900 1020" width="900" height="1020"><rect x="60" y="140" width="900" height="1020" fill="#ffffff"/>${body}</svg>`;
}

mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/before.svg`, toSvg(FIXTURE));

const fixedFixture = layoutTriangleFurniture(FIXTURE);
const fixedModelish = layoutTriangleFurniture(MODELISH);
writeFileSync(`${OUT}/after.svg`, toSvg(fixedFixture));
writeFileSync(`${OUT}/after-model.svg`, toSvg(fixedModelish));

const before = check('fixture before', FIXTURE);
const after = check('fixture after', fixedFixture);
const model = check('model-like after', fixedModelish);

for (const result of [before, after, model]) {
  console.log(`\n== ${result.name}`);
  for (const note of result.notes) console.log('  ' + note);
  if (result.problems.length === 0) console.log('  OK: no geometry problems');
  else for (const p of result.problems) console.log('  FAIL: ' + p);
}

const failures = after.problems.length + model.problems.length;
console.log(`\nsummary: ${before.problems.length} problem(s) before, ${failures} after`);
process.exit(failures === 0 ? 0 : 1);
