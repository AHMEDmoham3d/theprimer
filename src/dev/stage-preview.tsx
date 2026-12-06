import React from 'react';
import ReactDOM from 'react-dom/client';

import { LiveTutorStage } from '@/components/chat/LiveTutorStage';
import type { StepAnimation } from '@/types';
import '@/index.css';

// Local-only preview of the tutor's live board, used to check the layout with
// the real components. Not part of the app.
const lessonSteps: StepAnimation[] = [
  {
    id: 'step-1',
    label: 'عنوان الدرس',
    narration:
      'بص يا أحمد، النهاردة هنشرح درس جمع الكسور اللي مقاماتها مختلفة، وهنشوف إزاي بنوحد المقام الأول.',
    durationMs: 6000,
    shapes: [
      {
        kind: 'text',
        color: '#1d4ed8',
        x1: 250,
        y1: 46,
        text: 'الوحدة الأولى: الأعداد النسبية',
        fontSize: 19,
        fontWeight: '700',
        textAnchor: 'middle',
        delayMs: 100,
      },
      {
        kind: 'text',
        color: '#111827',
        x1: 250,
        y1: 80,
        text: 'الدرس: جمع الكسور',
        fontSize: 24,
        fontWeight: '700',
        textAnchor: 'middle',
        delayMs: 700,
      },
      {
        kind: 'line',
        color: '#93c5fd',
        x1: 90,
        y1: 96,
        x2: 410,
        y2: 96,
        strokeWidth: 3,
        delayMs: 1200,
      },
    ],
  },
  {
    id: 'step-2',
    label: 'المسألة',
    narration:
      'المسألة عندنا نصف زائد ثلث. المقامين مختلفين، فمش ينفع نجمع على طول.',
    durationMs: 6000,
    shapes: [
      {
        kind: 'text',
        color: '#111827',
        x1: 190,
        y1: 150,
        text: '1/2',
        fontSize: 30,
        fontWeight: '700',
        delayMs: 100,
      },
      {
        kind: 'text',
        color: '#dc2626',
        x1: 230,
        y1: 148,
        text: '+',
        fontSize: 28,
        fontWeight: '700',
        delayMs: 700,
      },
      {
        kind: 'text',
        color: '#111827',
        x1: 275,
        y1: 150,
        text: '1/3',
        fontSize: 30,
        fontWeight: '700',
        delayMs: 1200,
      },
      {
        kind: 'text',
        color: '#2563eb',
        x1: 400,
        y1: 150,
        text: '= ؟',
        fontSize: 28,
        fontWeight: '700',
        delayMs: 1800,
      },
    ],
  },
  {
    id: 'step-3',
    label: 'نوحد المقام',
    narration:
      'أصغر عدد يتقسم على ٢ وعلى ٣ هو ٦، يبقى المقام المشترك هو ٦. نضرب البسط والمقام في نفس العدد.',
    durationMs: 7000,
    shapes: [
      {
        kind: 'rect',
        color: '#2563eb',
        x1: 60,
        y1: 190,
        x2: 200,
        y2: 232,
        fill: '#dbeafe',
        fillOpacity: 0.9,
        radius: 6,
        delayMs: 100,
      },
      {
        kind: 'text',
        color: '#1e3a8a',
        x1: 130,
        y1: 219,
        text: '1/2 = 3/6',
        fontSize: 20,
        fontWeight: '700',
        textAnchor: 'middle',
        delayMs: 800,
      },
      {
        kind: 'arrow',
        color: '#f59e0b',
        x1: 250,
        y1: 211,
        x2: 300,
        y2: 211,
        strokeWidth: 3,
        delayMs: 1500,
      },
      {
        kind: 'rect',
        color: '#059669',
        x1: 330,
        y1: 190,
        x2: 470,
        y2: 232,
        fill: '#d1fae5',
        fillOpacity: 0.9,
        radius: 6,
        delayMs: 1900,
      },
      {
        kind: 'text',
        color: '#065f46',
        x1: 400,
        y1: 219,
        text: '1/3 = 2/6',
        fontSize: 20,
        fontWeight: '700',
        textAnchor: 'middle',
        delayMs: 2500,
      },
    ],
  },
  {
    id: 'step-4',
    label: 'الناتج',
    narration:
      'دلوقتي المقامات بقت واحدة، نجمع البسطين: ٣ زائد ٢ يساوي ٥، يبقى الناتج خمسة على ستة.',
    durationMs: 7000,
    shapes: [
      {
        kind: 'text',
        color: '#111827',
        x1: 250,
        y1: 285,
        text: '3/6 + 2/6 = 5/6',
        fontSize: 26,
        fontWeight: '700',
        textAnchor: 'middle',
        delayMs: 200,
      },
      {
        kind: 'highlight',
        color: '#fde047',
        x1: 150,
        y1: 262,
        x2: 350,
        y2: 296,
        fill: '#fde047',
        fillOpacity: 0.45,
        radius: 8,
        delayMs: 1800,
      },
    ],
  },
];

function Preview() {
  const params = new URLSearchParams(window.location.search);
  const step = Number(params.get('step') ?? lessonSteps.length - 1);
  const compact = params.get('w') === 'phone';

  return (
    <div
      className="bg-[#0a0a0a] p-4"
      style={{ height: '100vh', width: compact ? 430 : undefined }}
    >
      <div className="mx-auto flex h-full max-w-5xl flex-col">
        <div className="mb-3 flex items-center gap-3 rounded-2xl border border-[#2a2a2a] bg-[#141414] px-4 py-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-neutral-500 bg-gradient-to-br from-neutral-600 to-neutral-900 text-base font-bold text-white">
            P
          </div>
          <div className="flex flex-col">
            <span className="text-sm font-bold text-white">
              مدرّسك في الرياضيات
            </span>
            <span className="mt-0.5 flex items-center gap-1 text-xs text-green-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-green-500" />
              المدرس بيتكلم...
            </span>
          </div>
        </div>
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
