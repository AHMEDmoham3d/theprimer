import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Loader2 } from 'lucide-react';

import { Card, EmptyState } from '@/components/ui';
import { LessonDetailsModal, type LessonDetailsDraft } from '@/pages/admin/LessonDetailsModal';
import { supabase } from '@/lib/supabase';
import type { CurriculumLessonRow } from '@/lib/db';

type TeacherSubject = {
  id: string;
  subject_name_ar: string;
  subject_name: string;
  grade: string;
};

type TeacherUnit = {
  id: string;
  subject_id: string;
  name: string;
  name_ar: string;
  sort_order: number;
  term: string;
};

type TeacherMe = { name: string; subject: string; can_edit_lessons: boolean };

type TeacherLessonPage = {
  subjects: TeacherSubject[];
  units: TeacherUnit[];
  lessons: CurriculumLessonRow[];
  total?: number;
  done?: number;
  offset?: number;
  limit?: number;
  subject_key?: string;
};

const PAGE_SIZE = 200;

async function teacherRequest<T>(body: Record<string, unknown>): Promise<T> {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error('سجّل دخول الأول.');

  const response = await fetch('/api/teacher-link', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(body),
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof result.error === 'string' ? result.error : 'تعذّر تنفيذ الطلب.'
    );
  }
  return result.data as T;
}

export function TeacherLessons() {
  const [me, setMe] = useState<TeacherMe | null>(null);
  const [subjects, setSubjects] = useState<TeacherSubject[]>([]);
  const [units, setUnits] = useState<TeacherUnit[]>([]);
  const [lessons, setLessons] = useState<CurriculumLessonRow[]>([]);
  const [totalLessons, setTotalLessons] = useState(0);
  const [doneLessons, setDoneLessons] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [subjectKey, setSubjectKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openUnit, setOpenUnit] = useState<string | null>(null);
  const [editing, setEditing] = useState<{
    lesson: CurriculumLessonRow;
    unitLessons: CurriculumLessonRow[];
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const profile = await teacherRequest<TeacherMe>({ action: 'lessons_me' });
      setMe(profile);
      const data = await teacherRequest<TeacherLessonPage>({
        action: 'lessons_list',
        limit: PAGE_SIZE,
        offset: 0,
      });
      setSubjectKey(data.subject_key || '');
      setSubjects(data.subjects);
      setUnits(data.units);
      setLessons(data.lessons);
      setTotalLessons(typeof data.total === 'number' ? data.total : data.lessons.length);
      setDoneLessons(typeof data.done === 'number' ? data.done : 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل الدروس.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = useCallback(async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    setError('');
    try {
      const data = await teacherRequest<TeacherLessonPage>({
        action: 'lessons_list',
        limit: PAGE_SIZE,
        offset: lessons.length,
      });
      setLessons(prev => {
        const seen = new Set(prev.map(row => row.id));
        return [...prev, ...data.lessons.filter(row => !seen.has(row.id))];
      });
      if (typeof data.total === 'number') setTotalLessons(data.total);
      if (typeof data.done === 'number') setDoneLessons(data.done);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل باقي الدروس.');
    } finally {
      setLoadingMore(false);
    }
  }, [lessons.length, loadingMore]);

  const canEdit = me?.can_edit_lessons !== false;

  const grouped = useMemo(() => {
    return units.map(unit => ({
      unit,
      subject: subjects.find(row => row.id === unit.subject_id) || null,
      lessons: lessons
        .filter(row => row.unit_id === unit.id)
        .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0)),
    }));
  }, [units, subjects, lessons]);

  const totals = useMemo(() => {
    const loadedDone = lessons.filter(
      row => (row.summary || '').trim() && row.details_updated_at
    ).length;
    return {
      done: doneLessons || loadedDone,
      total: totalLessons || lessons.length,
    };
  }, [lessons, doneLessons, totalLessons]);

  async function save(
    lesson: CurriculumLessonRow,
    draft: LessonDetailsDraft,
    moveToNext: boolean
  ) {
    const saved = await teacherRequest<CurriculumLessonRow & { details_updated_at: string | null }>({
      action: 'lessons_save',
      lessonId: lesson.id,
      summary: draft.summary,
      keyPoints: draft.keyPoints,
      focusNote: draft.focusNote,
      sourceText: draft.sourceText,
    });

    const patched = { ...lesson, ...saved } as CurriculumLessonRow;
    const unitLessons = editing?.unitLessons || [];
    const updatedUnit = unitLessons.map(row => (row.id === patched.id ? patched : row));

    setLessons(prev => prev.map(row => (row.id === patched.id ? patched : row)));

    if (!moveToNext) {
      setEditing({ lesson: patched, unitLessons: updatedUnit });
      return;
    }

    const index = updatedUnit.findIndex(row => row.id === patched.id);
    const after = [
      ...updatedUnit.slice(index + 1),
      ...updatedUnit.slice(0, Math.max(index, 0)),
    ].filter(row => row.id !== patched.id);
    const next =
      after.find(row => !((row.summary || '').trim() && row.details_updated_at)) ||
      after[0] ||
      null;

    setEditing(next ? { lesson: next, unitLessons: updatedUnit } : null);
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-8 text-sm text-neutral-400">
        <Loader2 className="h-4 w-4 animate-spin" /> بجيب دروس مادتك...
      </div>
    );
  }

  if (error) {
    return (
      <Card className="p-6">
        <p className="text-sm text-red-400">{error}</p>
      </Card>
    );
  }

  return (
    <div className="space-y-4" dir="rtl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white">دروس مادتي</h1>
          <p className="mt-1 text-xs text-neutral-400">
            بتكتب تفاصيل الدرس اللي المدرّس الذكي هيشرح منها. مش بتشوف بيانات طلبة ولا اشتراكات.
          </p>
        </div>
        <div className="text-right text-xs text-neutral-400">
          <p>
            خلصت {totals.done} من {totals.total} درس
          </p>
          {lessons.length < totals.total && (
            <p className="mt-1 text-[11px] text-neutral-500">
              محمّل {lessons.length} من {totals.total} — اضغط «هات الباقي» تحت.
            </p>
          )}
        </div>
      </div>

      {!canEdit && (
        <Card className="border-amber-500/30 bg-amber-500/10 p-4">
          <p className="text-sm text-amber-300">
            التعديل موقوف على حسابك. تقدر تشوف الدروس، بس مش هتقدر تحفظ. كلّم الإدارة.
          </p>
        </Card>
      )}

      {grouped.length === 0 ? (
        <Card>
          <EmptyState
            icon={<BookOpen size={28} />}
            title="مفيش دروس لمادتك لسه"
            description={`مادتك مسجلة بكود «${subjectKey || me?.subject || '—'}» ومفيش مادة في المنهج بالكود ده. الإدارة لازم تربط المادة قبل ما الدروس تظهر.`}
          />
        </Card>
      ) : (
        grouped.map(({ unit, subject, lessons: unitLessons }) => {
          const done = unitLessons.filter(
            row => (row.summary || '').trim() && row.details_updated_at
          ).length;
          const isOpen = openUnit === unit.id;
          return (
            <Card key={unit.id} className="p-4">
              <button
                onClick={() => setOpenUnit(isOpen ? null : unit.id)}
                className="flex w-full items-center justify-between gap-3 text-right"
              >
                <div>
                  <p className="text-sm font-medium text-white">
                    {unit.name_ar || unit.name}
                  </p>
                  <p className="text-[11px] text-neutral-500">
                    {subject?.subject_name_ar || subject?.subject_name || ''} · {subject?.grade || ''}
                  </p>
                </div>
                <span className="shrink-0 text-[11px] text-neutral-400">
                  {done} من {unitLessons.length}
                </span>
              </button>

              {isOpen && (
                <div className="mt-3 space-y-1">
                  {unitLessons.map(lesson => {
                    const hasDetails =
                      Boolean((lesson.summary || '').trim()) && Boolean(lesson.details_updated_at);
                    return (
                      <div
                        key={lesson.id}
                        className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-[#141414]"
                      >
                        <span className="min-w-0 flex-1 text-xs text-neutral-300">
                          {lesson.name_ar || lesson.name}
                        </span>
                        <button
                          disabled={!canEdit}
                          onClick={() => setEditing({ lesson, unitLessons })}
                          className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] disabled:opacity-50 ${
                            hasDetails
                              ? 'border-green-500/30 bg-green-500/10 text-green-300'
                              : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                          }`}
                        >
                          {hasDetails ? 'فيه تفاصيل' : 'ناقص تفاصيل'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          );
        })
      )}

      {lessons.length < totals.total && (
        <div className="flex justify-center">
          <button
            onClick={() => void loadMore()}
            disabled={loadingMore}
            className="rounded-lg border border-neutral-700 px-4 py-2 text-xs text-neutral-200 disabled:opacity-50"
          >
            {loadingMore ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> بجيب الباقي...
              </span>
            ) : (
              `هات الباقي (${lessons.length} من ${totals.total})`
            )}
          </button>
        </div>
      )}

      {editing && (
        <LessonDetailsModal
          lesson={editing.lesson}
          unitLessons={editing.unitLessons}
          onOpen={next => setEditing({ lesson: next, unitLessons: editing.unitLessons })}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
