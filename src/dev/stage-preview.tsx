import React from 'react';
import ReactDOM from 'react-dom/client';

import { LiveTutorStage } from '@/components/chat/LiveTutorStage';
import { blocksToShapes } from '@/lib/boardLayout';
import type { StepAnimation } from '@/types';
import '@/index.css';

// Local-only preview of the tutor's live board. Not part of the app.
const blockSteps = [
  { id: 's1', label: 'عنوان الدرس', narration: 'النهاردة هنعرف حرف الألف، وازاي بنكتبه في أول الكلمة وفي وسطها.', blocks: [{ kind: 'title' as const, text: 'الوحدة: من أكون - الدرس: أنا مميز' }] },
  { id: 's2', label: 'الفكرة', narration: 'حرف الألف شكله خط عمودي، وبيتكتب من فوق لتحت زي ما بنشوفه في السبورة.', blocks: [
    { kind: 'line' as const, text: 'حرف الألف خط عمودي بنكتبه من فوق لتحت في أول الكلمة.' },
    { kind: 'box' as const, text: 'أ' },
    { kind: 'box' as const, text: 'باب' },
    { kind: 'arrow' as const },
  ] },
  { id: 's3', label: 'المثال', narration: 'كلمة باب فيها حرف الباء مرتين، وكلمة ماما فيها الميم مرتين، وكلهم حروف اتعلمناها.', blocks: [
    { kind: 'line' as const, text: 'ونلاقي الحروف دي في كلمات بنستخدمها كل يوم في البيت.' },
    { kind: 'box' as const, text: 'م' },
    { kind: 'box' as const, text: 'ماما' },
    { kind: 'arrow' as const },
  ] },
  { id: 's4', label: 'القاعدة', narration: 'يبقى القاعدة: الحرف ليه شكل ثابت، وبيتغير شكله على حسب مكانه في الكلمة.', blocks: [
    { kind: 'line' as const, text: 'القاعدة: شكل الحرف بيتغير حسب مكانه في الكلمة.' },
    { kind: 'box' as const, text: 'اكتب كلمة فيها حرف الألف', highlight: true },
  ] },
];

const lessonSteps: StepAnimation[] = blockSteps.map((step) => ({
  ...step,
  durationMs: 5000,
  shapes: blocksToShapes(step.blocks),
}));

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
          selected={null}
          onSelect={() => {}}
          onRecentre={() => {}}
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
