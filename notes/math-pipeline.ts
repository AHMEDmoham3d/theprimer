// Checks the maths pipeline without the model or the browser: what the model
// sends goes through the sanitizer and the column layout, and the placement is
// the renderer's, never a coordinate the model chose.
import { applyBoardHygiene, checkArithmetic, cleanMathBlock, layoutMathFlow, mathHeight, MATH_LEFT, MATH_TOP, MATH_GAP } from '../api/_boardMath.js';

let failures = 0;
function check(name: string, condition: boolean, detail = '') {
  if (!condition) {
    failures += 1;
    console.log('FAIL', name, detail);
  } else {
    console.log('ok  ', name);
  }
}

// 1. a maths block that arrives with coordinates is re-placed by the layout
const raw = cleanMathBlock({
  kind: 'math',
  x: 900,
  y: 40,
  nodes: [{ t: 'text', v: '٢س' }, { t: 'op', v: '+' }, { t: 'text', v: '٥' }, { t: 'op', v: '=' }, { t: 'text', v: '١٣' }],
})!;
check('math block accepted', Boolean(raw));
check('math block has no model coordinates yet', raw.x === undefined && raw.y === undefined);

// 2. a line written as a plain string is turned into nodes
const line = cleanMathBlock({
  kind: 'mathline',
  lines: [
    { left: '٢س + ٥', right: '١٣' },
    { left: '٢س', right: '٨', changed: true },
  ],
})!;
check('string lines become nodes', line.lines?.[0]?.left?.[0]?.t === 'text');
check('changed flag survives', line.lines?.[1]?.changed === true);

// 3. a struck-out term survives, and a fraction and a power survive
const rich = cleanMathBlock({
  kind: 'math',
  nodes: [{ t: 'text', v: '٥', strike: true }, { t: 'op', v: '=' }, { t: 'frac', n: '١', d: '٢' }, { t: 'sup', v: '٣' }],
})!;
check('strike survives', (rich.nodes?.[0] as { strike?: boolean }).strike === true);
check('fraction survives', rich.nodes?.[2]?.t === 'frac');
check('power survives', rich.nodes?.[3]?.t === 'sup');

// 4. junk is refused rather than drawn
check('empty math refused', cleanMathBlock({ kind: 'math', nodes: [] }) === null);
check('empty mathline refused', cleanMathBlock({ kind: 'mathline', lines: [] }) === null);
check('unknown node refused', cleanMathBlock({ kind: 'math', nodes: [{ t: 'video', v: 'x' }] }) === null);

// 5. the column: two maths blocks stack, in order, with no overlap
const segments = [
  { say: 'a', shapes: [{ kind: 'math' } as { kind: string }] },
  { say: 'b', shapes: [{ kind: 'text' } as { kind: string }] },
  { say: 'c', shapes: [{ kind: 'mathline' } as { kind: string }] },
];
const placed = layoutMathFlow([
  { say: 'a', shapes: [{ ...raw }] },
  { say: 'b', shapes: [{ kind: 'text', x: 500, y: 200 }] },
  { say: 'c', shapes: [{ ...line }] },
] as never) as { shapes: { kind: string; x?: number; y?: number; h?: number }[] }[];

const first = placed[0].shapes[0];
const second = placed[1].shapes[0];
const third = placed[2].shapes[0];

check('first block at the top of the column', first.y === MATH_TOP, String(first.y));
check('every maths block shares the left edge', first.x === MATH_LEFT && third.x === MATH_LEFT);
check('a plain text stroke keeps the coordinate the model chose', second.x === 500 && second.y === 200);
check(
  'second block clears the first',
  (third.y ?? 0) >= (first.y ?? 0) + (first.h ?? 0) + MATH_GAP - 1,
  `${third.y} vs ${(first.y ?? 0) + (first.h ?? 0) + MATH_GAP}`,
);
check('block height comes from the layout', first.h === mathHeight(raw) && third.h === mathHeight(line));
check('a two-line block is taller than a one-line block', (third.h ?? 0) > (first.h ?? 0));

// 6. a maths step drops the loose ink the model also placed in it
const mixed = layoutMathFlow([
  { say: 'x', shapes: [{ ...raw }, { kind: 'circle', x: 500, y: 300, r: 20 } as never, { kind: 'text', text: 'س', x: 500, y: 340 } as never] },
  { say: 'y', shapes: [{ kind: 'line', x1: 1, y1: 2, x2: 3, y2: 4 } as never] },
] as never) as { shapes: { kind: string }[] }[];
check('a maths step keeps only its blocks', mixed[0].shapes.length === 1 && mixed[0].shapes[0].kind === 'math');
check('a step with no maths keeps its geometry', mixed[1].shapes.length === 1 && mixed[1].shapes[0].kind === 'line');

// 7. the arithmetic gate: a right derivation passes, a wrong one is refused
const t = (v: string) => ({ t: 'text' as const, v });
const o = (v: string) => ({ t: 'op' as const, v });
const good = checkArithmetic([
  { shapes: [{ kind: 'mathline', lines: [
    { left: [t('٢س'), o('+'), t('٥')], right: [t('١٣')] },
    { left: [t('٢س')], right: [t('٨')] },
    { left: [t('س')], right: [t('٤')] },
  ] }] },
]);
check('a correct derivation passes the gate', good.ok === true, JSON.stringify(good));

const wrong = checkArithmetic([
  { shapes: [{ kind: 'mathline', lines: [
    { left: [t('٢س'), o('+'), t('٥')], right: [t('١٣')] },
    { left: [t('٢س')], right: [t('٩')] },
  ] }] },
]);
check('a step that solves to a different answer is refused', wrong.ok === false, JSON.stringify(wrong));

const fractions = checkArithmetic([
  { shapes: [{ kind: 'math', nodes: [
    { t: 'frac', n: '١', d: '٢' }, o('+'), { t: 'frac', n: '١', d: '٣' }, o('='), { t: 'frac', n: '٥', d: '٦' },
  ] }] },
]);
check('a correct fraction sum passes', fractions.ok === true, JSON.stringify(fractions));

const badFractions = checkArithmetic([
  { shapes: [{ kind: 'math', nodes: [
    { t: 'frac', n: '١', d: '٢' }, o('+'), { t: 'frac', n: '١', d: '٣' }, o('='), { t: 'frac', n: '١', d: '٦' },
  ] }] },
]);
check('a wrong fraction sum is refused', badFractions.ok === false, JSON.stringify(badFractions));

const powers = checkArithmetic([
  { shapes: [{ kind: 'math', nodes: [t('٢'), { t: 'sup', v: '٣' }, o('×'), t('٢'), { t: 'sup', v: '٢' }, o('='), t('٢'), { t: 'sup', v: '٥' }] }] },
]);
check('a power line is left alone rather than guessed at', powers.ok === true);


/* Board hygiene: the general rule the board applies to every lesson. */
{
  const maths = applyBoardHygiene([
    { shapes: [{ kind: 'math', nodes: [{ t: 'text', v: '٢س' }] }, { kind: 'circle', x: 200, y: 200, r: 10 }] },
    { shapes: [{ kind: 'text', text: 'أ', x: 160, y: 212, size: 36 }] },
  ]);
  check('a floating dot in a maths lesson is dropped', maths[0].shapes.length === 1 && maths[1].shapes.length === 0);

  const words = applyBoardHygiene([
    { shapes: [{ kind: 'text', text: 'نضيف ٧', x: 310, y: 290, size: 30 }] },
    { shapes: [{ kind: 'text', text: 'س = ١٢', x: 320, y: 292, size: 30 }] },
  ]);
  check('a word over another word is dropped', words[0].shapes.length === 0 || words[1].shapes.length === 0);

  const tiny = applyBoardHygiene([{ shapes: [{ kind: 'text', text: 'أ', x: 300, y: 300, size: 18 }] }]);
  check('a word too small to read is dropped', tiny[0].shapes.length === 0);

  const doodle = applyBoardHygiene([
    { shapes: [{ kind: 'math', nodes: [{ t: 'text', v: 'س' }], x: 110, y: 250, w: 820, h: 95 }] },
    { shapes: [{ kind: 'circle', x: 200, y: 200, r: 10 }, { kind: 'text', text: 'س', x: 220, y: 212, size: 36 }, { kind: 'arrow', x1: 210, y1: 200, x2: 310, y2: 200 }] },
  ]);
  check('a lone dot with an arrow in a maths lesson is dropped', doodle[1].shapes.length === 0);

  const twoStrokes = applyBoardHygiene([
    { shapes: [{ kind: 'math', nodes: [{ t: 'text', v: 'س' }], x: 110, y: 900, w: 820, h: 95 }] },
    { shapes: [{ kind: 'line', x1: 100, y1: 200, x2: 400, y2: 200 }, { kind: 'arrow', x1: 420, y1: 200, x2: 600, y2: 200 }] },
  ]);
  check('two strokes in a maths lesson are not a figure and go', twoStrokes[1].shapes.length === 0);

  const figureInMaths = applyBoardHygiene([
    { shapes: [{ kind: 'math', nodes: [{ t: 'text', v: 'س' }], x: 110, y: 900, w: 820, h: 95 }] },
    { shapes: [{ kind: 'rect', x: 200, y: 300, w: 400, h: 200 }] },
  ]);
  check('a rectangle in a maths lesson stays', figureInMaths[1].shapes.length === 1);

  const drawing = applyBoardHygiene([{ shapes: [{ kind: 'circle', x: 500, y: 210, r: 10 }, { kind: 'text', text: 'أ', x: 545, y: 222, size: 40 }, { kind: 'line', x1: 500, y1: 210, x2: 250, y2: 720 }] }]);
  check('a labelled point on a drawn side survives', drawing[0].shapes.length === 3);

  const floating = applyBoardHygiene([{ shapes: [{ kind: 'circle', x: 500, y: 210, r: 10 }, { kind: 'text', text: 'أ', x: 545, y: 222, size: 40 }] }]);
  check('a dot no side touches is dropped with its letter', floating[0].shapes.length === 0);

  const geometryWithFormula = applyBoardHygiene(layoutMathFlow([
    { shapes: [{ kind: 'line', x1: 200, y1: 300, x2: 800, y2: 300 }, { kind: 'line', x1: 800, y1: 300, x2: 800, y2: 700 }, { kind: 'line', x1: 800, y1: 700, x2: 200, y2: 300 }] },
    { shapes: [cleanMathBlock({ kind: 'math', nodes: [{ t: 'text', v: '٦٠٠ × ٤٠٠' }] })!] },
  ] as any));
  check('a geometry figure under a maths block stays on the board', geometryWithFormula[0].shapes.length === 3);
}

/* A notes block is the board's text: laid out by the engine, never placed. */
{
  const notes = cleanMathBlock({ kind: 'notes', text: ['أنا مميز', 'ليا اسم وبحبّه', 'بشارك في الفصل'] });
  check('a notes block is accepted', Boolean(notes) && (notes!.text?.length ?? 0) === 3);

  const laid = layoutMathFlow([{ shapes: [notes!] }, { shapes: [notes!] }]);
  check('two notes blocks stack in one column', (laid[0].shapes[0] as any).y === 250 && (laid[1].shapes[0] as any).y! > 250);

  const mathsAndNotes = applyBoardHygiene([
    { shapes: [notes!] },
    { shapes: [{ kind: 'circle', x: 200, y: 200, r: 10 }, { kind: 'arrow', x1: 210, y1: 200, x2: 310, y2: 200 }] },
  ]);
  check('ink beside a notes block is dropped', mathsAndNotes[1].shapes.length === 0);
}

console.log(failures === 0 ? '\nall checks passed' : `\n${failures} checks failed`);
process.exit(failures === 0 ? 0 : 1);
