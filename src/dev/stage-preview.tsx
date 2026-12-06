import React from 'react';
import ReactDOM from 'react-dom/client';

import { LiveTutorStage } from '@/components/chat/LiveTutorStage';
import type { StepAnimation } from '@/types';
import '@/index.css';

// Local-only preview of the tutor's live board. Not part of the app.
const lessonSteps: StepAnimation[] = [
  {
    id: 's1',
    label: 'عنوان الدرس',
    narration: 'النهاردة هنعرف حرف الألف، وازاي بنكتبه في أول الكلمة وفي وسطها.',
    durationMs: 5000,
    shapes: [
      { kind: 'text', color: '#111827', x1: 250, y1: 48, text: 'أنا مميز', fontSize: 30, fontWeight: '700', textAnchor: 'middle' },
    ],
  },
  {
    id: 's2',
    label: 'الحروف',
    narration: 'الألف بشكلها خط عمودي، والميم دايرة صغيرة، والباء تحتها نقطة.',
    durationMs: 5000,
    shapes: [
      { kind: 'text', color: '#111827', x1: 250, y1: 48, text: 'أنا مميز', fontSize: 30, fontWeight: '700', textAnchor: 'middle' },
      { kind: 'text', color: '#111827', x1: 170, y1: 150, text: 'أ', fontSize: 22 },
      { kind: 'text', color: '#111827', x1: 250, y1: 150, text: 'م', fontSize: 22 },
      { kind: 'text', color: '#111827', x1: 330, y1: 150, text: 'ب', fontSize: 22 },
      { kind: 'line', color: '#10b981', x1: 175, y1: 160, x2: 240, y2: 165, strokeWidth: 3 },
    ],
  },
  {
    id: 's3',
    label: 'مثال',
    narration: 'كلمة باب فيها حرف الباء في الأول وفي الآخر، وكلمة ماما فيها الميم مرتين.',
    durationMs: 5000,
    shapes: [
      { kind: 'text', color: '#111827', x1: 250, y1: 48, text: 'أنا مميز', fontSize: 30, fontWeight: '700', textAnchor: 'middle' },
      { kind: 'text', color: '#111827', x1: 170, y1: 150, text: 'أ', fontSize: 22 },
      { kind: 'text', color: '#111827', x1: 250, y1: 150, text: 'م', fontSize: 22 },
      { kind: 'text', color: '#111827', x1: 330, y1: 150, text: 'ب', fontSize: 22 },
      { kind: 'line', color: '#10b981', x1: 175, y1: 160, x2: 240, y2: 165, strokeWidth: 3 },
      { kind: 'text', color: '#1d4ed8', x1: 250, y1: 240, text: 'باب', fontSize: 22 },
      { kind: 'text', color: '#1d4ed8', x1: 250, y1: 285, text: 'ماما', fontSize: 22 }, { kind: 'text', color: '#059669', x1: 250, y1: 305, text: 'اكتب كلمة', fontSize: 22 },
    ],
  },
];

function Preview() {
  const params = new URLSearchParams(window.location.search);
  const step = Number(params.get('step') ?? lessonSteps.length - 1);
  return (
    <div className="bg-[#0a0a0a] p-4" style={{ height: '100vh' }}>
      <div className="mx-auto flex h-full max-w-5xl flex-col">
        <LiveTutorStage
          steps={lessonSteps}
          stepIndex={step}
          status="بيشرح دلوقتي"
          isListening={false}
          micMuted={true}
          followUp=""
          onFollowUpChange={() => {}}
          onSend={() => {}}
          onToggleMic={() => {}}
          onOpenChat={() => {}}
          className="min-h-0 flex-1"
        />
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(<Preview />);
