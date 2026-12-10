import { writeFileSync, mkdirSync } from 'node:fs';
import { layoutTriangleFurniture, type LayoutSegment } from '../api/_boardLayout';

const LESSON: LayoutSegment[] = [
  { say: 'هبدأ بنقطة أ فوق', shapes: [
    { kind: 'circle', x: 500, y: 200, r: 8, color: '#1f2937' },
    { kind: 'text', x: 520, y: 210, text: 'أ', size: 36, color: '#1f2937' },
  ] },
  { say: 'نقطة ب تحت', shapes: [
    { kind: 'circle', x: 300, y: 800, r: 8, color: '#1f2937' },
    { kind: 'text', x: 280, y: 820, text: 'ب', size: 36, color: '#1f2937' },
  ] },
  { say: 'نقطة ج تحت', shapes: [
    { kind: 'circle', x: 700, y: 800, r: 8, color: '#1f2937' },
    { kind: 'text', x: 720, y: 820, text: 'ج', size: 36, color: '#1f2937' },
  ] },
  { say: 'هارسم الضلع أ ب', shapes: [
    { kind: 'line', x1: 500, y1: 200, x2: 300, y2: 800, color: '#1f2937' },
  ] },
  { say: 'هارسم الضلع أ ج', shapes: [
    { kind: 'line', x1: 700, y1: 800, x2: 500, y2: 200, color: '#1f2937' },
  ] },
  { say: 'هارسم الضلع ب ج', shapes: [
    { kind: 'line', x1: 300, y1: 800, x2: 700, y2: 800, color: '#1f2937' },
  ] },
  { say: 'الضلعين أ ب و أ ج متساويين', shapes: [
    { kind: 'line', x1: 390, y1: 490, x2: 420, y2: 510, color: '#0f766e' },
  ] },
];

const out = layoutTriangleFurniture(LESSON);
const labels = out.flatMap((s, i) => s.shapes
  .filter(sh => sh.kind === 'text' && sh.text && sh.text.replace(/\s+/g, '').length === 2)
  .map(sh => ({ segment: i + 1, text: sh.text, x: sh.x, y: sh.y })));

console.log('side labels, by the segment that draws the side:');
for (const l of labels) console.log('  segment ' + l.segment + ': "' + l.text + '" at (' + l.x + ',' + l.y + ')');
console.log('total side labels: ' + labels.length);

const counts = new Map<string, number>();
for (const l of labels) {
  const k = (l.text || '').replace(/\s+/g, '');
  counts.set(k, (counts.get(k) || 0) + 1);
}
for (const [name, count] of counts) if (count > 1) console.log('DUPLICATE: ' + name + ' named ' + count + ' times');

function toSvg(segments: LayoutSegment[]): string {
  const body = segments.flatMap((s) => s.shapes).map((s) => {
    const color = s.color || '#1f2937';
    if (s.kind === 'text') return '<text x="' + s.x + '" y="' + s.y + '" fill="' + color + '" font-size="' + (s.size || 34) + '" font-weight="700" text-anchor="middle" font-family="\'Noto Naskh Arabic\',\'Segoe UI\',sans-serif">' + s.text + '</text>';
    if (s.kind === 'circle') return '<circle cx="' + s.x + '" cy="' + s.y + '" r="' + s.r + '" fill="none" stroke="' + color + '" stroke-width="2.5"/>';
    if (s.kind === 'line') return '<line x1="' + s.x1 + '" y1="' + s.y1 + '" x2="' + s.x2 + '" y2="' + s.y2 + '" stroke="' + color + '" stroke-width="5" stroke-linecap="round"/>';
    return '';
  }).join('\n');
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="60 120 900 820" width="900" height="820"><rect x="60" y="120" width="900" height="820" fill="#ffffff"/>' + body + '</svg>';
}

mkdirSync('/tmp/layout-out', { recursive: true });
writeFileSync('/tmp/layout-out/sides.svg', toSvg(out));
console.log('wrote /tmp/layout-out/sides.svg');
