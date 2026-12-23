import { useEffect, useMemo, useState } from 'react';
import { Check, FileText, Loader2, Sparkles, X } from 'lucide-react';

import { Card } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import type { AdminPageProps } from './types';

// Ministry lessons arrive as names only: the book text is not ours to copy. So
// a draft is planned from the subject, grade, unit and lesson name, and it
// stays a draft until someone here approves it. No board lesson is generated
// from a draft.

interface UnitRow {
  id: string;
  name_ar: string | null;
  name: string | null;
  term: string | null;
  subject_id: string | null;
}

interface SubjectRow {
  id: string;
  subject_name_ar: string | null;
  subject_name: string | null;
  grade: string | null;
  stage: string | null;
}

interface Section {
  title?: string;
  bullets?: string[];
}

interface Draft {
  status?: string;
  origin?: string;
  model?: string;
  generated_at?: string;
  objectives?: string[];
  sections?: Section[];
  example?: { title?: string; steps?: string[] };
  mistakes?: string[];
  questions?: string[];
}

interface LessonRow {
  id: string;
  name: string;
  unit_id: string;
  draft: Draft | null;
}

const STATUS: Record<string, { label: string; className: string }> = {
  draft: { label: 'مسودة — مستنية مراجعة', className: 'text-amber-300' },
  approved: { label: 'مقبول', className: 'text-emerald-300' },
  rejected: { label: 'مرفوض', className: 'text-red-300' },
};

export function AdminMinistryDrafts(_: AdminPageProps) {
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [subjects, setSubjects] = useState<Record<string, SubjectRow>>({});
  const [unitId, setUnitId] = useState('');
  const [lessons, setLessons] = useState<LessonRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  const token = async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || '';
  };

  const call = async <T,>(payload: Record<string, unknown>): Promise<T> => {
    const accessToken = await token();
    if (!accessToken) throw new Error('الجلسة خلصت. اعمل خروج ودخول تاني.');

    const response = await fetch('/api/admin-curriculum', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload),
    });

    const raw = await response.text();
    let result: { error?: string } & Record<string, unknown> = {};
    try {
      result = raw ? JSON.parse(raw) : {};
    } catch {
      result = {};
    }

    if (!response.ok) {
      const plain = (result.error || raw || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      throw new Error(`${plain ? plain.slice(0, 240) : 'الطلب فشل.'} (HTTP ${response.status})`);
    }

    return result as T;
  };

  useEffect(() => {
    const load = async () => {
      const { data: unitRows } = await supabase
        .from('curriculum_units')
        .select('id, name_ar, name, term, subject_id')
        .order('sort_order', { ascending: true })
        .limit(400);

      const { data: subjectRows } = await supabase
        .from('curriculum_grade_subjects')
        .select('id, subject_name_ar, subject_name, grade, stage')
        .limit(400);

      const map: Record<string, SubjectRow> = {};
      for (const row of (subjectRows || []) as SubjectRow[]) map[row.id] = row;

      const list = ((unitRows || []) as UnitRow[]).filter(unit => {
        const subject = map[unit.subject_id || ''];
        return Boolean(subject);
      });

      setSubjects(map);
      setUnits(list);
      setLoading(false);
    };

    load();
  }, []);

  const loadLessons = async (id: string) => {
    setBusyId('list');
    setError('');
    try {
      const result = await call<{ lessons: LessonRow[] }>({ action: 'draft_list', unitId: id });
      setLessons(result.lessons || []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const selectUnit = async (id: string) => {
    setUnitId(id);
    setLessons([]);
    setEditing(null);
    if (id) await loadLessons(id);
  };

  const generate = async (lesson: LessonRow) => {
    setBusyId(lesson.id);
    setError('');
    setNotice('');
    try {
      await call({ action: 'draft_generate', lessonId: lesson.id });
      await loadLessons(unitId);
    } catch (err) {
      setError(`${lesson.name}: ${(err as Error).message}`);
    } finally {
      setBusyId(null);
    }
  };

  // One lesson after another, so a slow or refused call never hides the others.
  const generateAll = async () => {
    if (!lessons.length) {
      setNotice(
        'الوحدة دي مفيهاش دروس مستوردة لسه، فمفيش حاجة تتولّد. دروس الوحدة بتتجيب من فهرس الكتاب — اقرأ الفهرس الأول من «فهارس الوزارة».'
      );
      return;
    }

    const targets = lessons.filter(lesson => !lesson.draft);
    if (!targets.length) {
      setNotice('كل دروس الوحدة عندها مسودة بالفعل.');
      return;
    }

    for (const lesson of targets) {
      setBusyId(lesson.id);
      setNotice(`بيولّد: ${lesson.name} (${targets.indexOf(lesson) + 1}/${targets.length})`);
      try {
        await call({ action: 'draft_generate', lessonId: lesson.id });
      } catch (err) {
        setError(`${lesson.name}: ${(err as Error).message}`);
        setBusyId(null);
        return;
      }
    }

    setBusyId(null);
    setNotice('خلصت المسودات. راجعها واحدة واحدة.');
    await loadLessons(unitId);
  };

  // Approving is what puts the lesson in front of the student, so this is the
  // one click that publishes a whole unit. Lessons marked needs_review are left
  // alone: nobody knows what they are about yet.
  const approveAll = async () => {
    setBusyId('approve');
    setError('');
    setNotice('');
    try {
      const result = await call<{ approved: number; needsReview: number }>({
        action: 'draft_approve_unit',
        unitId,
      });
      setNotice(
        `اتعتمد ${result.approved} درس. ${
          result.needsReview ? `${result.needsReview} درس محتاج مراجعة ومتعتمدش.` : ''
        }`
      );
      await loadLessons(unitId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const decide = async (lesson: LessonRow, decision: 'approved' | 'rejected') => {
    setBusyId(lesson.id);
    setError('');
    try {
      await call({ action: 'draft_decide', lessonId: lesson.id, decision });
      await loadLessons(unitId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const startEdit = (lesson: LessonRow) => {
    setEditing(lesson.id);
    setEditText(JSON.stringify(lesson.draft || {}, null, 2));
  };

  const saveEdit = async (lesson: LessonRow) => {
    setBusyId(lesson.id);
    setError('');
    try {
      const parsed = JSON.parse(editText) as Draft;
      await call({ action: 'draft_save', lessonId: lesson.id, draft: parsed });
      setEditing(null);
      await loadLessons(unitId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const unitLabel = useMemo(() => {
    return (unit: UnitRow) => {
      const subject = subjects[unit.subject_id || ''];
      const name = unit.name_ar || unit.name || '';
      const subjectName = subject?.subject_name_ar || subject?.subject_name || '';
      return `${subjectName} · ${subject?.grade || ''} · ${name}`;
    };
  }, [subjects]);

  const counts = useMemo(() => {
    const approved = lessons.filter(lesson => lesson.draft?.status === 'approved').length;
    const draft = lessons.filter(lesson => lesson.draft && lesson.draft.status !== 'approved').length;
    return { approved, draft, empty: lessons.length - approved - draft };
  }, [lessons]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">مسودات شرح المنهج</h2>
        <p className="mt-1 text-sm text-slate-400">
          المسودة بتتولد من اسم الدرس والوحدة والمادة والصف بس — مفيش أي نص من الكتاب. مفيش سبورة
          بتتولّد من مسودة قبل ما تعتمدها.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-300">
          {notice}
        </div>
      )}

      <Card className="space-y-4 p-4">
        <label className="block text-xs text-slate-400">الوحدة</label>
        <select
          value={unitId}
          onChange={event => selectUnit(event.target.value)}
          className="w-full rounded border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white"
        >
          <option value="">اختار وحدة…</option>
          {units.map(unit => (
            <option key={unit.id} value={unit.id}>
              {unitLabel(unit)}
            </option>
          ))}
        </select>

        {unitId && (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={generateAll}
              disabled={Boolean(busyId)}
              className="btn-primary text-xs"
            >
              {busyId && busyId !== 'list' ? (
                <Loader2 className="animate-spin" size={14} />
              ) : (
                <Sparkles size={14} />
              )}
              ولّد مسودات الوحدة
            </button>
            <button
              type="button"
              onClick={approveAll}
              disabled={Boolean(busyId) || !counts.draft}
              className="btn-secondary text-xs"
            >
              {busyId === 'approve' ? <Loader2 className="animate-spin" size={14} /> : <Check size={14} />}
              اعتمد الكل
            </button>
            <span className="text-xs text-slate-400">
              مسودات {counts.draft} · مقبول {counts.approved} · من غير مسودة {counts.empty}
            </span>
          </div>
        )}
      </Card>

      {loading && (
        <div className="flex items-center gap-2 text-slate-400">
          <Loader2 className="animate-spin" size={16} /> بيحمّل الوحدات…
        </div>
      )}

      {busyId === 'list' && (
        <div className="flex items-center gap-2 text-slate-400">
          <Loader2 className="animate-spin" size={16} /> بيحمّل دروس الوحدة…
        </div>
      )}

      {unitId && !loading && busyId !== 'list' && !lessons.length && (
        <Card className="p-4">
          <p className="text-sm text-slate-300">
            الوحدة دي مفيهاش دروس مستوردة لسه. دروس الوحدة بتتجيب من فهرس الكتاب، فاقرأ الفهرس
            الأول من «فهارس الوزارة» وبعدها ارجع هنا.
          </p>
        </Card>
      )}

      <div className="space-y-4">
        {lessons.map(lesson => {
          const status = lesson.draft?.status || '';
          const badge = STATUS[status] || { label: 'لسه من غير مسودة', className: 'text-slate-400' };

          return (
            <Card key={lesson.id} className="space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white">{lesson.name}</p>
                  <p className={`mt-1 text-xs ${badge.className}`}>
                    {badge.label}
                    {lesson.draft?.origin === 'names' ? ' · من الأسماء بس' : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {!lesson.draft && (
                    <button
                      type="button"
                      onClick={() => generate(lesson)}
                      disabled={Boolean(busyId)}
                      className="btn-secondary text-xs"
                    >
                      {busyId === lesson.id ? (
                        <Loader2 className="animate-spin" size={14} />
                      ) : (
                        <FileText size={14} />
                      )}
                      ولّد مسودة
                    </button>
                  )}
                  {lesson.draft && (
                    <>
                      <button
                        type="button"
                        onClick={() => decide(lesson, 'approved')}
                        disabled={Boolean(busyId) || status === 'approved'}
                        className="btn-primary text-xs"
                      >
                        <Check size={14} /> قبول
                      </button>
                      <button
                        type="button"
                        onClick={() => decide(lesson, 'rejected')}
                        disabled={Boolean(busyId) || status === 'rejected'}
                        className="btn-secondary text-xs"
                      >
                        <X size={14} /> رفض
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(lesson)}
                        disabled={Boolean(busyId)}
                        className="btn-secondary text-xs"
                      >
                        تعديل
                      </button>
                    </>
                  )}
                </div>
              </div>

              {editing === lesson.id && (
                <div className="space-y-2">
                  <textarea
                    value={editText}
                    onChange={event => setEditText(event.target.value)}
                    rows={16}
                    className="w-full rounded border border-white/10 bg-slate-950 p-3 font-mono text-xs text-slate-200"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => saveEdit(lesson)}
                      disabled={Boolean(busyId)}
                      className="btn-primary text-xs"
                    >
                      احفظ التعديل
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(null)}
                      className="btn-secondary text-xs"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              )}

              {lesson.draft && editing !== lesson.id && (
                <div className="space-y-3 text-sm text-slate-300">
                  {(lesson.draft.objectives || []).length > 0 && (
                    <div>
                      <p className="text-xs font-bold text-slate-400">الأهداف</p>
                      <ul className="mt-1 list-disc space-y-1 ps-5">
                        {(lesson.draft.objectives || []).map((item, index) => (
                          <li key={index}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {(lesson.draft.sections || []).map((section, index) => (
                    <div key={index}>
                      <p className="text-xs font-bold text-slate-400">{section.title}</p>
                      <ul className="mt-1 list-disc space-y-1 ps-5">
                        {(section.bullets || []).map((bullet, bulletIndex) => (
                          <li key={bulletIndex}>{bullet}</li>
                        ))}
                      </ul>
                    </div>
                  ))}

                  {lesson.draft.example && (
                    <div>
                      <p className="text-xs font-bold text-slate-400">
                        {lesson.draft.example.title || 'مثال محلول'}
                      </p>
                      <ol className="mt-1 list-decimal space-y-1 ps-5">
                        {(lesson.draft.example.steps || []).map((step, index) => (
                          <li key={index}>{step}</li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {(lesson.draft.mistakes || []).length > 0 && (
                    <div>
                      <p className="text-xs font-bold text-slate-400">أخطاء شائعة</p>
                      <ul className="mt-1 list-disc space-y-1 ps-5">
                        {(lesson.draft.mistakes || []).map((item, index) => (
                          <li key={index}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {(lesson.draft.questions || []).length > 0 && (
                    <div>
                      <p className="text-xs font-bold text-slate-400">أسئلة تقويم</p>
                      <ul className="mt-1 list-disc space-y-1 ps-5">
                        {(lesson.draft.questions || []).map((item, index) => (
                          <li key={index}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}

export default AdminMinistryDrafts;
