import React from 'react';
import ReactDOM from 'react-dom/client';

import '@/index.css';
import { supabase } from '@/lib/supabase';
import { AdminPaperExams } from '@/pages/admin/AdminPaperExams';

// Local-only preview. Not part of the app.
//
// The page's own API client runs unchanged: getSession is patched to return a
// fake admin session and fetch answers /api/paper-exams with fixtures shaped
// exactly like the server's responses, so loading, review and confirm paths
// render for real.

const pageSvg = (title: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="620" height="820" viewBox="0 0 620 820">
  <rect width="620" height="820" fill="#fdfcf7"/>
  <g stroke="#dfd9c9" stroke-width="1">
    ${Array.from({ length: 22 }, (_, i) => `<line x1="40" y1="${70 + i * 32}" x2="580" y2="${70 + i * 32}"/>`).join('')}
  </g>
  <text x="310" y="46" text-anchor="middle" font-family="Cairo, sans-serif" font-size="18" fill="#2b2b2b">${title}</text>
  <g font-family="Cairo, sans-serif" font-size="17" fill="#1f3a93">
    <text x="70" y="102">س ١ : فرحان</text>
    <text x="70" y="198">س ٢ : مبتداء مرفوع</text>
    <text x="70" y="294">س ٣ : ذهب الولد إلى المدرسه</text>
    <text x="70" y="390">س ٤ : لانها مفتوحه بعد ساكن</text>
  </g>
</svg>`)}`;

const ANSWER_KEY = [
  { no: 1, question: 'اكتب مرادف كلمة "سعيد"', answer: 'فرحان / مبسوط', max: 2 },
  { no: 2, question: 'أعرب: الطالبُ مجتهدٌ', answer: 'الطالب: مبتدأ مرفوع', max: 3 },
  { no: 3, question: 'اكتب جملة فيها فعل ماضٍ', answer: 'أي جملة صحيحة فيها فعل ماضٍ', max: 2 },
  { no: 4, question: 'ليه بنكتب الهمزة على السطر؟', answer: 'لأنها مفتوحة بعد ساكن', max: 3 },
];

const EXAMS = [
  {
    id: 'exam-1',
    title: 'امتحان اللغة العربية - نوفمبر',
    subject: 'عربي',
    grade: 'الصف الرابع',
    lesson: 'الهمزة المتوسطة',
    total_marks: 10,
    input_mode: 'both',
    answer_key: ANSWER_KEY,
    created_at: '2026-12-08T19:20:00.000Z',
    submissions_count: 3,
    confirmed_count: 1,
    pending_count: 2,
  },
  {
    id: 'exam-2',
    title: 'امتحان رياضيات - الوحدة الأولى',
    subject: 'رياضيات',
    grade: 'الصف الرابع',
    lesson: 'الجمع والطرح',
    total_marks: 20,
    input_mode: 'scan',
    answer_key: [
      { no: 1, question: '12 + 8 =', answer: '20', max: 5 },
      { no: 2, question: '35 - 17 =', answer: '18', max: 5 },
    ],
    created_at: '2026-12-07T10:00:00.000Z',
    submissions_count: 0,
    confirmed_count: 0,
    pending_count: 0,
  },
];

const SUBMISSIONS = [
  {
    id: 'sub-1',
    exam_id: 'exam-1',
    student_name: 'مريم أحمد',
    status: 'confirmed',
    proposed: {
      answers: ANSWER_KEY.map(item => ({
        no: item.no,
        student_answer: 'إجابة الطالبة',
        awarded: item.max,
        max: item.max,
        confidence: 0.93,
        note: '',
      })),
      total: 10,
      max: 10,
      needs_review: 0,
    },
    final: {
      answers: [
        { no: 1, awarded: 2, max: 2, note: '' },
        { no: 2, awarded: 2, max: 3, note: 'إعراب ناقص' },
        { no: 3, awarded: 2, max: 2, note: '' },
        { no: 4, awarded: 1, max: 3, note: 'إجابة مختصرة' },
      ],
      total: 7,
      max: 10,
    },
    score: 7,
    total_marks: 10,
    model: 'gemini-2.5-flash',
    error: null,
    graded_at: '2026-12-08T20:10:00.000Z',
    confirmed_at: '2026-12-08T20:22:00.000Z',
    created_at: '2026-12-08T20:05:00.000Z',
    pages: [{ page_no: 1, url: pageSvg('ورقة مريم أحمد') }],
  },
  {
    id: 'sub-2',
    exam_id: 'exam-1',
    student_name: 'يوسف علي',
    status: 'graded',
    proposed: {
      answers: [
        {
          no: 1,
          student_answer: 'فرحان',
          awarded: 2,
          max: 2,
          confidence: 0.92,
          note: '',
        },
        {
          no: 2,
          student_answer: 'مبتداء مرفوع',
          awarded: 1.5,
          max: 3,
          confidence: 0.52,
          note: 'الخط مش واضح في كلمة مبتدأ',
        },
        {
          no: 3,
          student_answer: null,
          awarded: null,
          max: 2,
          confidence: 0,
          note: 'غير مقروء',
        },
        {
          no: 4,
          student_answer: 'لانها مفتوحه بعد ساكن',
          awarded: 3,
          max: 3,
          confidence: 0.88,
          note: '',
        },
      ],
      total: 6.5,
      max: 10,
      needs_review: 2,
    },
    final: null,
    score: null,
    total_marks: 10,
    model: 'gemini-2.5-flash',
    error: null,
    graded_at: '2026-12-08T21:02:00.000Z',
    confirmed_at: null,
    created_at: '2026-12-08T21:00:00.000Z',
    pages: [{ page_no: 1, url: pageSvg('ورقة يوسف علي') }],
  },
  {
    id: 'sub-3',
    exam_id: 'exam-1',
    student_name: null,
    status: 'uploaded',
    proposed: null,
    final: null,
    score: null,
    total_marks: null,
    model: null,
    error: null,
    graded_at: null,
    confirmed_at: null,
    created_at: '2026-12-08T21:30:00.000Z',
    pages: [{ page_no: 1, url: pageSvg('ورقة بدون اسم') }],
  },
];

// Patch the session so the page's own API client runs its real code path.
(supabase.auth as unknown as {
  getSession: () => Promise<unknown>;
}).getSession = async () => ({
  data: { session: { access_token: 'preview-token' } },
  error: null,
});

const realFetch = window.fetch.bind(window);

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input.toString();

  if (url.includes('/api/paper-exams')) {
    const payload = JSON.parse(String(init?.body || '{}')) as {
      action?: string;
      exam_id?: string;
    };

    const respond = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    if (payload.action === 'list_exams') return respond({ exams: EXAMS });
    if (payload.action === 'get_exam') {
      return respond({
        exam: EXAMS.find(exam => exam.id === payload.exam_id) || EXAMS[0],
        submissions: SUBMISSIONS,
      });
    }
    return respond({ ok: true });
  }

  return realFetch(input as RequestInfo, init);
};

const view = new URLSearchParams(window.location.search).get('view') || 'exam';

const clickByText = (text: string) => {
  const buttons = Array.from(document.querySelectorAll('button'));
  const target = buttons.find(button => (button.textContent || '').trim() === text);
  target?.click();
  return Boolean(target);
};

function Shell() {
  return (
    <div className="min-h-screen bg-[#0f0f0f] p-6" dir="rtl">
      <div className="mx-auto max-w-6xl">
        <AdminPaperExams onNavigate={() => undefined} />
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(<Shell />);

setTimeout(async () => {
  if (view === 'pdf') {
    const cards = Array.from(document.querySelectorAll('.card-base'));
    const examCard = cards.find(card =>
      (card.textContent || '').includes('امتحان اللغة العربية')
    );
    examCard?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    setTimeout(async () => {
      try {
        document.title = 'pdf:fetching';
        const response = await fetch('/sample-paper.pdf');
        const blob = await response.blob();
        document.title = `pdf:blob-${blob.size}`;
        const file = new File([blob], 'scan.pdf', { type: 'application/pdf' });
        const input = document.getElementById('paper-pages') as HTMLInputElement | null;
        if (!input) {
          document.title = 'pdf:no-input';
          return;
        }
        const transfer = new DataTransfer();
        transfer.items.add(file);
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));

        const started = Date.now();
        const watch = window.setInterval(() => {
          const label = document.getElementById('paper-pages')?.parentElement?.textContent || '';
          const banner = document.body.textContent || '';

          if (label.includes('صفحة جاهزة')) {
            window.clearInterval(watch);
            document.title = 'pdf:done';
          } else if (banner.includes('مش مقروء') || banner.includes('مش قادر يرسم')) {
            window.clearInterval(watch);
            document.title = 'pdf:failed';
          } else if (Date.now() - started > 45000) {
            window.clearInterval(watch);
            document.title = 'pdf:timeout';
          }
        }, 300);
      } catch (error) {
        document.title = `pdf:error-${String(error)}`;
      }
    }, 800);
    return;
  }

  if (view === 'create') {
    clickByText('امتحان جديد');
    return;
  }

  const cards = Array.from(document.querySelectorAll('.card-base'));
  const examCard = cards.find(card =>
    (card.textContent || '').includes('امتحان اللغة العربية')
  );
  examCard?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

  if (view === 'review') {
    setTimeout(() => clickByText('مراجعة'), 900);
  }
}, 600);
