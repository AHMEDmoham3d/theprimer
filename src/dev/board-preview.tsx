import { useMemo, useState } from 'react';

import { BoardCanvas, type BoardItem, type BoardSegment } from '@/components/board/BoardCanvas';

// Local check page for the board's drawing language: it renders a lesson the
// model really generated, every stroke visible at once, with the same canvas
// component the student page uses. No audio, no provider call, no saving.
//
//   /dev/board-preview?f=equation
//
// The fixture is a dry run's JSON, dropped into src/dev/fixtures/ and read
// from the module graph so a screenshot never races the network.
const FIXTURES = import.meta.glob('./fixtures/*.json', { eager: true }) as Record<
  string,
  { default: { title?: string; segments?: BoardSegment[] } }
>;

export default function BoardPreview() {
  const name = new URLSearchParams(window.location.search).get('f') || 'sample';
  const fixture = FIXTURES[`./fixtures/${name}.json`]?.default;

  const [error] = useState('');
  const segments = Array.isArray(fixture?.segments) ? (fixture?.segments as BoardSegment[]) : [];
  const title = String(fixture?.title || name);

  const items = useMemo<BoardItem[]>(() => {
    const rows: BoardItem[] = [];
    segments.forEach((segment, segmentIndex) => {
      segment.shapes.forEach((stroke, offset) => {
        rows.push({ stroke, segment: segmentIndex, offset, index: rows.length });
      });
    });
    return rows;
  }, [segments]);

  return (
    <div className="flex min-h-screen flex-col" style={{ background: '#fbfaf6' }}>
      <header className="flex items-center justify-between border-b border-neutral-200 px-5 py-3">
        <div>
          <p className="text-[10px] font-medium tracking-wide text-neutral-500">board preview · no audio</p>
          <h1 className="text-sm font-bold text-neutral-900">{title || '...'}</h1>
        </div>
        <p className="text-[11px] text-neutral-500">
          {segments.length} segments · {items.length} blocks
        </p>
      </header>

      {error && <p className="p-5 text-sm text-red-600">{error}</p>}

      <main className="relative flex min-h-0 flex-1 items-center justify-center px-3 py-4">
        {items.length > 0 && <BoardCanvas items={items} visible={new Set()} showAll />}
      </main>
    </div>
  );
}
