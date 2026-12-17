import { useState } from 'react';
import { Loader2, X } from 'lucide-react';

export interface LessonDraft {
  name_ar: string;
  name: string;
  objectives: string;
  explanation: string;
  examples: string;
  notes: string;
  // The lesson's own text, pasted from the book. Stored on its own column and
  // never packed into `content`.
  source_text: string;
}

const SECTIONS: { key: keyof LessonDraft; heading: string }[] = [
  { key: 'objectives', heading: 'أهداف الدرس' },
  { key: 'explanation', heading: 'الشرح' },
  { key: 'examples', heading: 'أمثلة وتمارين' },
  { key: 'notes', heading: 'ملاحظات للمدرس الذكي' },
];

/** Packs the structured fields into the single `content` text column. */
export function composeLessonContent(d: LessonDraft): string {
  return SECTIONS.map((s) => ({ s, v: (d[s.key] || '').trim() }))
    .filter((x) => x.v)
    .map((x) => `## ${x.s.heading}\n${x.v}`)
    .join('\n\n');
}

/** Reads the fields back. Old free-text lessons land in "explanation". */
export function parseLessonContent(content: string): Pick<LessonDraft, 'objectives' | 'explanation' | 'examples' | 'notes'> {
  const out = { objectives: '', explanation: '', examples: '', notes: '' };
  if (!content || !content.includes('## ')) {
    out.explanation = content || '';
    return out;
  }
  const parts = content.split(/^## /m).filter(Boolean);
  for (const part of parts) {
    const nl = part.indexOf('\n');
    const heading = (nl === -1 ? part : part.slice(0, nl)).trim();
    const body = nl === -1 ? '' : part.slice(nl + 1).trim();
    const sec = SECTIONS.find((s) => s.heading === heading);
    if (sec) (out as Record<string, string>)[sec.key] = body;
    else out.explanation += (out.explanation ? '\n' : '') + part.trim();
  }
  return out;
}

const field =
  'w-full rounded-lg border border-[#333] bg-[#0f0f0f] px-3 py-2 text-sm text-white placeholder:text-neutral-600 focus:border-neutral-500 focus:outline-none';

export function LessonEditorModal({
  title,
  initial,
  onSave,
  onClose,
}: {
  title: string;
  initial: LessonDraft;
  onSave: (draft: LessonDraft) => Promise<void>;
  onClose: () => void;
}) {
  const [d, setD] = useState<LessonDraft>(initial);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof LessonDraft, v: string) => setD((p) => ({ ...p, [k]: v }));

  async function submit() {
    if (!d.name_ar.trim()) return;
    setSaving(true);
    try {
      await onSave({ ...d, name: d.name.trim() || d.name_ar.trim() });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" dir="rtl">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#2a2a2a] bg-[#141414] p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold text-white">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-2 text-neutral-400 hover:bg-neutral-800 hover:text-white" aria-label="إغلاق">
            <X size={16} />
          </button>
        </div>

        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs text-neutral-400">اسم الدرس بالعربية *</span>
            <input className={field} value={d.name_ar} onChange={(e) => set('name_ar', e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-neutral-400">الاسم الأساسي (اختياري)</span>
            <input className={field} value={d.name} onChange={(e) => set('name', e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-neutral-400">أهداف الدرس (سطر لكل هدف)</span>
            <textarea className={field} rows={3} value={d.objectives} onChange={(e) => set('objectives', e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-neutral-400">شرح الدرس</span>
            <textarea className={field} rows={6} value={d.explanation} onChange={(e) => set('explanation', e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-neutral-400">أمثلة وتمارين</span>
            <textarea className={field} rows={4} value={d.examples} onChange={(e) => set('examples', e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-neutral-400">ملاحظات للمدرس الذكي (أخطاء شائعة، طريقة الشرح)</span>
            <textarea className={field} rows={3} value={d.notes} onChange={(e) => set('notes', e.target.value)} />
          </label>

          <div className="rounded-lg border border-[#2f2f2f] bg-[#101010] p-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-neutral-200">
                نص الدرس (المحتوى الحقيقي اللي المدرّس هيشرح منه) *
              </span>
              <span className="mb-2 block text-[11px] leading-5 text-neutral-500">
                الصق هنا الدرس زي ما هو من الكتاب أو الملزمة. مفيش حد أقصى للطول، وخانة الشرح فوق بتفضل
                للتلخيص القصير. السبورة والمدرّس الذكي بيستخدموا النص ده كمصدر أساسي، ولو النص اتغيّر
                الإجابات القديمة المتخزنة بتتلغي لوحدها.
              </span>
              <textarea
                className={`${field} min-h-[280px] leading-7`}
                rows={14}
                dir="rtl"
                placeholder="الصق نص الدرس هنا…"
                value={d.source_text}
                onChange={(e) => set('source_text', e.target.value)}
              />
              <span className="mt-1 block text-[11px] text-neutral-500">
                {d.source_text.trim()
                  ? `${d.source_text.trim().length.toLocaleString('ar-EG')} حرف`
                  : 'فاضي — الدرس ده مش هيتشرح لحد ما تحط النص'}
              </span>
            </label>
          </div>
        </div>

        <div className="mt-4 flex justify-start gap-2">
          <button
            onClick={() => void submit()}
            disabled={saving || !d.name_ar.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-medium text-black disabled:opacity-50"
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            حفظ الدرس
          </button>
          <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-neutral-400 hover:text-white">
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}
