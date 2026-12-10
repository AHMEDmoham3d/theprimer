// The figure one real generated lesson drew (12:21 run), with the two short
// tick strokes the new prompt asks for. Checks that the vertex letters clear
// their dots and that the ticks land on the sides the narration names.
import { layoutTriangleFurniture, type LayoutSegment } from '../api/_boardLayout';

const REAL: LayoutSegment[] = [
  { say: 'هبدأ بنقطة أ فوق', shapes: [
    { kind: 'circle', x: 500, y: 200, r: 8, color: '#1f2937' },
    { kind: 'text', x: 520, y: 210, text: 'أ', size: 36, color: '#1f2937' },
  ] },
  { say: 'هضيف نقطة ب تحت على الشمال', shapes: [
    { kind: 'circle', x: 300, y: 800, r: 8, color: '#1f2937' },
    { kind: 'text', x: 280, y: 820, text: 'ب', size: 36, color: '#1f2937' },
    { kind: 'line', x1: 500, y1: 200, x2: 300, y2: 800, color: '#1f2937' },
  ] },
  { say: 'هضيف نقطة ج تحت على اليمين', shapes: [
    { kind: 'circle', x: 700, y: 800, r: 8, color: '#1f2937' },
    { kind: 'text', x: 720, y: 820, text: 'ج', size: 36, color: '#1f2937' },
    { kind: 'line', x1: 300, y1: 800, x2: 700, y2: 800, color: '#1f2937' },
    { kind: 'line', x1: 700, y1: 800, x2: 500, y2: 200, color: '#1f2937' },
  ] },
  { say: 'الضلعين أ ب و ج أ متساويين', shapes: [
    { kind: 'line', x1: 390, y1: 490, x2: 420, y2: 510, color: '#0f766e' },
    { kind: 'line', x1: 590, y1: 490, x2: 620, y2: 510, color: '#0f766e' },
  ] },
];

const out = layoutTriangleFurniture(REAL);
const shapes = out.flatMap(s => s.shapes);
const vertices = [
  { x: 500, y: 200, letter: 'أ' },
  { x: 300, y: 800, letter: 'ب' },
  { x: 700, y: 800, letter: 'ج' },
];
for (const v of vertices) {
  const text = shapes.find(s => s.kind === 'text' && s.text === v.letter);
  if (!text) { console.log(`letter ${v.letter}: MISSING`); continue; }
  const d = Math.hypot((text.x ?? 0) - v.x, (text.y ?? 0) - v.y);
  console.log(`letter ${v.letter}: ${d.toFixed(1)}px from its dot at (${v.x},${v.y}) -> (${text.x},${text.y})`);
}
const ticks = shapes.filter(s => s.kind === 'line' && s.color === '#0f766e');
const sides = [[0, 1], [1, 2], [2, 0]];
const pts = [{ x: 500, y: 200 }, { x: 300, y: 800 }, { x: 700, y: 800 }];
function distToSide(p: {x:number;y:number}, a: {x:number;y:number}, b: {x:number;y:number}) {
  const vx = b.x - a.x, vy = b.y - a.y, L = vx*vx + vy*vy;
  const t = Math.max(0, Math.min(1, ((p.x-a.x)*vx + (p.y-a.y)*vy) / L));
  return Math.hypot(p.x - (a.x+vx*t), p.y - (a.y+vy*t));
}
for (const t of ticks) {
  const mid = { x: ((t.x1 ?? 0) + (t.x2 ?? 0)) / 2, y: ((t.y1 ?? 0) + (t.y2 ?? 0)) / 2 };
  let best = -1, bestD = Infinity;
  sides.forEach(([i, j], k) => { const d = distToSide(mid, pts[i], pts[j]); if (d < bestD) { bestD = d; best = k; } });
  console.log(`tick at (${mid.x.toFixed(0)},${mid.y.toFixed(0)}): ${bestD.toFixed(2)}px from side ${best}`);
}
console.log(`ticks: ${ticks.length}`);
