import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, X, SkipForward } from 'lucide-react';

import type { CurriculumLessonRow } from '@/lib/db';

export interface LessonDetailsDraft {
  summary: string;
  keyPoints: string;
  focusNote: string;
  sourceText: string;
}

const field =
  'w-full rounded-lg border border-[#333] bg-[#0f0f0f] px-3 py-2 text-sm text-white placeholder:text-neutral-600 focus:border-neutral-500 focus:outline-none';

function hasDetails(lesson: CurriculumLessonRow): boolean {
  return Boolean(
    (lesson.summary || '').trim() && lesson.details_updated_at
  );
}

/**
 * Writing the details a lesson is taught from, one lesson after another.
 *
 * The admin writes hundreds of these, so the modal never closes between
 * lessons: "حفظ والتالي" saves this one and opens the next one that still has
 * no details, the unit stays where it was, and the counter says how far the
 * unit has come. Ctrl/Cmd+Enter is the same as "حفظ والتالي"; Ctrl/Cmd+S saves
 * without moving.
 */
export function LessonDetailsModal({
  lesson,
  unitLessons,
  onSave,
  onOpen,
  onClose,
}: {
  lesson: CurriculumLessonRow;
  unitLessons: CurriculumLessonRow[];
  onSave: (
    lesson: CurriculumLessonRow,
    draft: LessonDetailsDraft,
    moveToNext: boolean
  ) => Promise<void>;
  onOpen: (lesson: CurriculumLessonRow) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<LessonDetailsDraft>({
    summary: lesson.summary || '',
    keyPoints: lesson.key_points || '',
    focusNote: lesson.focus_note || '',
    sourceText: lesson.source_text || '',
  });
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const summaryRef = useRef<HTMLTextAreaElement | null>(null);

  // Moving to another lesson resets the fields and puts the cursor where the
  // writing starts, so the next lesson is one keystroke away.
  useEffect(() => {
    setDraft({
      summary: lesson.summary || '',
      keyPoints: lesson.key_points || '',
      focusNote: lesson.focus_note || '',
      sourceText: lesson.source_text || '',
    });
    setSavedAt(null);
    summaryRef.current?.focus();
  }, [lesson.id, lesson.summary, lesson.key_points, lesson.focus_note, lesson.source_text]);

  const progress = useMemo(() => {
    const total = unitLessons.length;
    const done = unitLessons.filter(hasDetails).length;
    const index = unitLessons.findIndex(row => row.id === lesson.id) + 1;
    return { total, done, index };
  }, [unitLessons, lesson.id]);

  const nextMissing = useMemo(() => {
    const index = unitLessons.findIndex(row => row.id === lesson.id);
    const after = [
      ...unitLessons.slice(index + 1),
      ...unitLessons.slice(0, Math.max(index, 0)),
    ].filter(row => row.id !== lesson.id);
    return after.find(row => !hasDetails(row)) || after[0] || null;
  }, [unitLessons, lesson.id]);

  async function save(moveToNext: boolean) {
    if (saving) return;
    setSaving(true);
    try {
      await onSave(lesson, draft, moveToNext);
      if (!moveToNext) setSavedAt(Date.now());
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const meta = event.ctrlKey || event.metaKey;
      if (!meta) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        void save(true);
      } else if (event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" dir="rtl">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#2a2a2a] bg-[#141414] p-5">

        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] text-neutral-500">
              الدرس {progress.index} من {progress.total} في الوحدة · خلصت {progress.done} من {progress.total}
            </p>
            <h3 className="text-base font-bold text-white">
              {lesson.name_ar || lesson.name}
            </h3>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-neutral-400 hover:bg-[#1f1f1f]">
            <X size={16} />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-neutral-300">الدرس بيتكلم عن إيه</label>
            <textarea
              ref={summaryRef}
              className={field}
              rows={3}
              value={draft.summary}
              onChange={event => setDraft(prev => ({ ...prev, summary: event.target.value }))}
              placeholder="جملتين عن اللي الدرس بيشرحه، بلغة المادة."
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-neutral-300">النقط المهمة (نقطة في كل سطر)</label>
            <textarea
              className={field}
              rows={4}
              value={draft.keyPoints}
              onChange={event => setDraft(prev => ({ ...prev, keyPoints: event.target.value }))}
              placeholder={'النقطة الأولى\nالنقطة التانية\nالنقطة التالتة'}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-neutral-300">ركز على إيه لو الدرس صعب</label>
            <textarea
              className={field}
              rows={2}
              value={draft.focusNote}
              onChange={event => setDraft(prev => ({ ...prev, focusNote: event.target.value }))}
              placeholder="الحاجة اللي بتلخبط الطلبة أكتر حاجة."
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-neutral-300">نص الدرس من الكتاب (اختياري)</label>
            <textarea
              className={field}
              rows={3}
              value={draft.sourceText}
              onChange={event => setDraft(prev => ({ ...prev, sourceText: event.target.value }))}
              placeholder="لو عندك نص الدرس زي ما هو، الصقه هنا."
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            onClick={() => void save(true)}
            disabled={saving}
            className="btn-primary text-xs disabled:opacity-50"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <SkipForward size={14} />}
            حفظ والتالي
            <span className="mr-1 text-[10px] opacity-70">Ctrl+Enter</span>
          </button>

          <button
            onClick={() => void save(false)}
            disabled={saving}
            className="rounded-lg border border-[#333] px-3 py-2 text-xs text-neutral-200 hover:bg-[#1f1f1f] disabled:opacity-50"
          >
            حفظ
            <span className="mr-1 text-[10px] opacity-70">Ctrl+S</span>
          </button>

          {nextMissing && (
            <button
              onClick={() => onOpen(nextMissing)}
              className="rounded-lg px-3 py-2 text-xs text-neutral-400 hover:bg-[#1f1f1f]"
            >
              الدرس اللي بعده: {nextMissing.name_ar || nextMissing.name}
            </button>
          )}

          {savedAt && (
            <span className="text-[11px] text-green-400">اتحفظ</span>
          )}
        </div>

        {!draft.summary.trim() && (
          <p className="mt-3 text-[11px] text-amber-400">
            من غير «الدرس بيتكلم عن إيه» الدرس مش هيتشرح للطالب — هيتحفظ بس كعنوان.
          </p>
        )}
      </div>
    </div>
  );
}
