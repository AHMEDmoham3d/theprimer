import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen, Layers, FileText, Plus, Loader2, CheckCircle2, AlertTriangle,
  ExternalLink, GraduationCap, Sparkles,
} from 'lucide-react';

import { Card, Badge } from '@/components/ui';
import {
  fetchCurricula, fetchCurriculumGrades, fetchCurriculumSubjects, fetchUnits, fetchLessons,
  type CurriculumRow, type CurriculumGradeRow, type CurriculumSubjectRow,
  type CurriculumUnitRow, type CurriculumLessonRow,
} from '@/lib/db';
import {
  adminCreateSubject, adminCreateUnit, adminCreateLesson,
} from '@/lib/adminCurriculumApi';
import {
  SUBJECT_LANGUAGES, subjectLanguage, TERM_LABELS, lessonIsTeachable, lessonGaps,
} from '@/lib/lessonDetails';
import type { AdminPageProps } from './types';

// The school curriculum builder.
//
// One screen, top to bottom: the year (curriculum and grade), the subject and
// the language it is taught in, the unit and its term, then the lesson with the
// details that make it teachable. The panel on the side is the lesson exactly as
// the student will get it, so nothing is written that the student cannot open.
//
// Today this is the admin's screen. It writes the same rows a school will write
// when school accounts exist: the data model does not change, only who is
// allowed in.

const field =
  'w-full rounded-lg border border-[#2f2f2f] bg-[#0f0f0f] px-3 py-2 text-sm text-white placeholder:text-neutral-600 focus:border-neutral-500 focus:outline-none';
const label = 'mb-1 block text-xs font-medium text-neutral-300';

type NewSubject = {
  nameAr: string;
  nameEn: string;
  language: string;
  termModel: 'two_terms' | 'full_year';
};

type NewUnit = {
  nameAr: string;
  nameEn: string;
  term: 'first' | 'second' | 'full_year';
};

type NewLesson = {
  nameAr: string;
  nameEn: string;
  summary: string;
  keyPoints: string;
  focusNote: string;
  sourceText: string;
};

function slug(input: string) {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || `subject-${Date.now()}`;
}

function composeContent(lesson: NewLesson): string {
  const sections: [string, string][] = [
    ['الدرس بيتكلم عن', lesson.summary],
    ['النقط المهمة', lesson.keyPoints],
    ['ركّز على ده لو صعب', lesson.focusNote],
  ];
  return sections
    .filter(([, value]) => value.trim())
    .map(([heading, value]) => `## ${heading}\n${value.trim()}`)
    .join('\n\n');
}

export function AdminLessonBuilder({ onNavigate }: AdminPageProps) {
  const [curricula, setCurricula] = useState<CurriculumRow[]>([]);
  const [grades, setGrades] = useState<CurriculumGradeRow[]>([]);
  const [subjects, setSubjects] = useState<CurriculumSubjectRow[]>([]);
  const [units, setUnits] = useState<CurriculumUnitRow[]>([]);
  const [lessons, setLessons] = useState<CurriculumLessonRow[]>([]);

  const [curriculumId, setCurriculumId] = useState('');
  const [gradeCode, setGradeCode] = useState('');
  const [loading, setLoading] = useState(true);

  const [subjectMode, setSubjectMode] = useState<'new' | 'existing'>('new');
  const [existingSubjectId, setExistingSubjectId] = useState('');
  const [subject, setSubject] = useState<NewSubject>({
    nameAr: '', nameEn: '', language: 'ar', termModel: 'two_terms',
  });

  const [unitMode, setUnitMode] = useState<'new' | 'existing'>('new');
  const [existingUnitId, setExistingUnitId] = useState('');
  const [unit, setUnit] = useState<NewUnit>({ nameAr: '', nameEn: '', term: 'first' });

  const [lesson, setLesson] = useState<NewLesson>({
    nameAr: '', nameEn: '', summary: '', keyPoints: '', focusNote: '', sourceText: '',
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<{ lessonId: string; lessonName: string; subjectName: string; language: string } | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const rows = await fetchCurricula();
        setCurricula(rows);
        const first = rows.find(row => row.source !== 'ministry') || rows[0];
        if (first) setCurriculumId(first.id);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!curriculumId) return;
    setGradeCode('');
    setSubjects([]);
    setUnits([]);
    setLessons([]);
    (async () => {
      try {
        setGrades(await fetchCurriculumGrades(curriculumId));
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [curriculumId]);

  useEffect(() => {
    if (!curriculumId || !gradeCode) {
      setSubjects([]);
      return;
    }
    setExistingSubjectId('');
    setUnits([]);
    setLessons([]);
    (async () => {
      try {
        const rows = await fetchCurriculumSubjects(curriculumId, undefined, gradeCode);
        setSubjects(rows);
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [curriculumId, gradeCode]);

  const chosenSubject = useMemo(
    () => subjects.find(row => row.id === existingSubjectId) || null,
    [subjects, existingSubjectId]
  );

  useEffect(() => {
    if (subjectMode !== 'existing' || !existingSubjectId) {
      setUnits([]);
      return;
    }
    setExistingUnitId('');
    setLessons([]);
    (async () => {
      try {
        setUnits(await fetchUnits(existingSubjectId));
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [subjectMode, existingSubjectId]);

  useEffect(() => {
    if (unitMode !== 'existing' || !existingUnitId) {
      setLessons([]);
      return;
    }
    (async () => {
      try {
        setLessons(await fetchLessons(existingUnitId));
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [unitMode, existingUnitId]);

  const language = subjectLanguage(
    subjectMode === 'existing' ? chosenSubject?.language : subject.language
  );
  const termModel = subjectMode === 'existing'
    ? (chosenSubject?.term_model || 'two_terms')
    : subject.termModel;

  const details = {
    summary: lesson.summary.trim(),
    keyPoints: lesson.keyPoints.trim(),
    focusNote: lesson.focusNote.trim(),
    sourceText: lesson.sourceText.trim(),
  };
  const teachable = lessonIsTeachable(details);
  const gaps = lessonGaps(details);

  const canSave =
    Boolean(curriculumId && gradeCode && lesson.nameAr.trim()) &&
    (subjectMode === 'existing' ? Boolean(existingSubjectId) : Boolean(subject.nameAr.trim())) &&
    (unitMode === 'existing' ? Boolean(existingUnitId) : Boolean(unit.nameAr.trim()));

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError('');
    setSaved(null);

    try {
      const grade = grades.find(row => row.grade_code === gradeCode);

      let subjectId = existingSubjectId;
      let subjectNameAr = chosenSubject?.subject_name_ar || '';

      if (subjectMode === 'new') {
        const created = await adminCreateSubject({
          curriculum_id: curriculumId,
          stage: grade?.stage || '',
          grade: gradeCode,
          subject_key: slug(subject.nameEn || subject.nameAr),
          subject_name: subject.nameEn.trim() || subject.nameAr.trim(),
          subject_name_ar: subject.nameAr.trim(),
          sort_order: subjects.length + 1,
          language: subject.language,
          term_model: subject.termModel,
        });
        subjectId = created.id;
        subjectNameAr = created.subject_name_ar;
      }

      let unitId = existingUnitId;
      if (unitMode === 'new') {
        const createdUnit = await adminCreateUnit({
          subject_id: subjectId,
          name: unit.nameEn.trim() || unit.nameAr.trim(),
          name_ar: unit.nameAr.trim(),
          sort_order: units.length + 1,
          term: termModel === 'full_year' ? 'full_year' : unit.term,
        });
        unitId = createdUnit.id;
      }

      const created = await adminCreateLesson({
        unit_id: unitId,
        name: lesson.nameEn.trim() || lesson.nameAr.trim(),
        name_ar: lesson.nameAr.trim(),
        content: composeContent(lesson),
        source_text: lesson.sourceText.trim(),
        sort_order: lessons.length + 1,
        summary: details.summary,
        key_points: details.keyPoints,
        focus_note: details.focusNote,
        details_updated_at: teachable ? new Date().toISOString() : null,
      });

      setSaved({
        lessonId: created.id,
        lessonName: created.name_ar || created.name,
        subjectName: subjectNameAr || subject.nameAr,
        language: language.code,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-8 text-sm text-neutral-400">
        <Loader2 className="h-4 w-4 animate-spin" /> بجيب المناهج...
      </div>
    );
  }

  return (
    <div className="space-y-5" dir="rtl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white">بناء المنهج</h1>
          <p className="mt-1 text-xs text-neutral-400">
            المدرسة أو الأدمن بيضيف المادة والوحدة والدرس بتفاصيله، والطالب بيفتح الدرس فيتلخّص له من
            التفاصيل دي — مش من عنوان الدرس.
          </p>
        </div>
        <Badge variant="neutral">أدمن فقط النهاردة · المدارس لما يبقى لها حسابات</Badge>
      </div>

      {error && (
        <Card className="border-red-500/30 bg-red-500/5">
          <p className="flex items-center gap-2 text-sm text-red-300">
            <AlertTriangle className="h-4 w-4" /> {error}
          </p>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          {/* 1 — the year */}
          <Card>
            <div className="mb-3 flex items-center gap-2">
              <GraduationCap className="h-4 w-4 text-neutral-400" />
              <h2 className="text-sm font-bold text-white">١ — السنة والصف</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={label}>المنهج</span>
                <select className={field} value={curriculumId} onChange={event => setCurriculumId(event.target.value)}>
                  <option value="">اختار المنهج</option>
                  {curricula.map(row => (
                    <option key={row.id} value={row.id}>{row.name_ar || row.name}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={label}>الصف</span>
                <select className={field} value={gradeCode} onChange={event => setGradeCode(event.target.value)}>
                  <option value="">اختار الصف</option>
                  {grades.map(row => (
                    <option key={row.id} value={row.grade_code}>{row.grade_name_ar}</option>
                  ))}
                </select>
              </label>
            </div>
          </Card>

          {/* 2 — the subject and its language */}
          <Card>
            <div className="mb-3 flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-neutral-400" />
              <h2 className="text-sm font-bold text-white">٢ — المادة ولغة شرحها</h2>
            </div>

            <div className="mb-3 flex gap-2">
              <button
                onClick={() => setSubjectMode('new')}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${subjectMode === 'new' ? 'bg-white text-black' : 'bg-[#1a1a1a] text-neutral-300'}`}
              >
                <Plus className="ml-1 inline h-3 w-3" /> مادة جديدة
              </button>
              <button
                onClick={() => setSubjectMode('existing')}
                disabled={subjects.length === 0}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-40 ${subjectMode === 'existing' ? 'bg-white text-black' : 'bg-[#1a1a1a] text-neutral-300'}`}
              >
                مادة موجودة ({subjects.length})
              </button>
            </div>

            {subjectMode === 'existing' ? (
              <label className="block">
                <span className={label}>المادة</span>
                <select className={field} value={existingSubjectId} onChange={event => setExistingSubjectId(event.target.value)}>
                  <option value="">اختار المادة</option>
                  {subjects.map(row => (
                    <option key={row.id} value={row.id}>
                      {row.subject_name_ar || row.subject_name} — {subjectLanguage(row.language).labelAr}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className={label}>اسم المادة بالعربي *</span>
                  <input
                    className={field}
                    value={subject.nameAr}
                    placeholder="مثال: اللغة الفرنسية"
                    onChange={event => setSubject(prev => ({ ...prev, nameAr: event.target.value }))}
                  />
                </label>
                <label className="block">
                  <span className={label}>اسم المادة بالإنجليزي (اختياري)</span>
                  <input
                    className={field}
                    value={subject.nameEn}
                    placeholder="French"
                    onChange={event => setSubject(prev => ({ ...prev, nameEn: event.target.value }))}
                  />
                </label>
                <label className="block">
                  <span className={label}>لغة شرح المادة</span>
                  <select
                    className={field}
                    value={subject.language}
                    onChange={event => setSubject(prev => ({ ...prev, language: event.target.value }))}
                  >
                    {SUBJECT_LANGUAGES.map(option => (
                      <option key={option.code} value={option.code}>
                        {option.labelAr} — {option.labelNative}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={label}>المنهج سنة كاملة ولا ترمين؟</span>
                  <select
                    className={field}
                    value={subject.termModel}
                    onChange={event => setSubject(prev => ({ ...prev, termModel: event.target.value as 'two_terms' | 'full_year' }))}
                  >
                    <option value="two_terms">ترمين (أول وتاني)</option>
                    <option value="full_year">سنة كاملة</option>
                  </select>
                </label>
                <p className="sm:col-span-2 rounded-lg border border-[#2a2a2a] bg-[#101010] px-3 py-2 text-[11px] leading-5 text-neutral-400">
                  {language.rule}
                </p>
              </div>
            )}
          </Card>

          {/* 3 — the unit */}
          <Card>
            <div className="mb-3 flex items-center gap-2">
              <Layers className="h-4 w-4 text-neutral-400" />
              <h2 className="text-sm font-bold text-white">٣ — الوحدة والترم</h2>
            </div>

            <div className="mb-3 flex gap-2">
              <button
                onClick={() => setUnitMode('new')}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${unitMode === 'new' ? 'bg-white text-black' : 'bg-[#1a1a1a] text-neutral-300'}`}
              >
                <Plus className="ml-1 inline h-3 w-3" /> وحدة جديدة
              </button>
              <button
                onClick={() => setUnitMode('existing')}
                disabled={units.length === 0}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-40 ${unitMode === 'existing' ? 'bg-white text-black' : 'bg-[#1a1a1a] text-neutral-300'}`}
              >
                وحدة موجودة ({units.length})
              </button>
            </div>

            {unitMode === 'existing' ? (
              <label className="block">
                <span className={label}>الوحدة</span>
                <select className={field} value={existingUnitId} onChange={event => setExistingUnitId(event.target.value)}>
                  <option value="">اختار الوحدة</option>
                  {units.map(row => (
                    <option key={row.id} value={row.id}>
                      {row.name_ar || row.name} — {TERM_LABELS[row.term] || row.term}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block sm:col-span-1">
                  <span className={label}>اسم الوحدة بالعربي *</span>
                  <input
                    className={field}
                    value={unit.nameAr}
                    placeholder="مثال: الوحدة الأولى"
                    onChange={event => setUnit(prev => ({ ...prev, nameAr: event.target.value }))}
                  />
                </label>
                <label className="block">
                  <span className={label}>بالإنجليزي (اختياري)</span>
                  <input
                    className={field}
                    value={unit.nameEn}
                    placeholder="Unité 1"
                    onChange={event => setUnit(prev => ({ ...prev, nameEn: event.target.value }))}
                  />
                </label>
                <label className="block">
                  <span className={label}>الترم</span>
                  <select
                    className={field}
                    disabled={termModel === 'full_year'}
                    value={termModel === 'full_year' ? 'full_year' : unit.term}
                    onChange={event => setUnit(prev => ({ ...prev, term: event.target.value as 'first' | 'second' | 'full_year' }))}
                  >
                    {termModel === 'full_year' ? (
                      <option value="full_year">سنة كاملة</option>
                    ) : (
                      <>
                        <option value="first">الترم الأول</option>
                        <option value="second">الترم الثاني</option>
                      </>
                    )}
                  </select>
                </label>
              </div>
            )}

            {unitMode === 'existing' && lessons.length > 0 && (
              <p className="mt-2 text-[11px] text-neutral-500">
                الوحدة دي فيها {lessons.length} درس مسجل: {lessons.map(row => row.name_ar || row.name).join(' · ')}
              </p>
            )}
          </Card>

          {/* 4 — the lesson and its details */}
          <Card>
            <div className="mb-3 flex items-center gap-2">
              <FileText className="h-4 w-4 text-neutral-400" />
              <h2 className="text-sm font-bold text-white">٤ — الدرس وتفاصيله</h2>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={label}>اسم الدرس بالعربي *</span>
                <input
                  className={field}
                  value={lesson.nameAr}
                  placeholder="مثال: Les articles définis"
                  onChange={event => setLesson(prev => ({ ...prev, nameAr: event.target.value }))}
                />
              </label>
              <label className="block">
                <span className={label}>بالإنجليزي (اختياري)</span>
                <input
                  className={field}
                  value={lesson.nameEn}
                  placeholder="Definite articles"
                  onChange={event => setLesson(prev => ({ ...prev, nameEn: event.target.value }))}
                />
              </label>
            </div>

            <label className="mt-3 block">
              <span className={label}>الدرس بيتكلم عن إيه؟ *</span>
              <textarea
                className={`${field} min-h-[80px] leading-6`}
                value={lesson.summary}
                placeholder="الدرس بيشرح أدوات التعريف في الفرنساوي: le و la و les و l'، وإمتى نستخدم كل واحدة."
                onChange={event => setLesson(prev => ({ ...prev, summary: event.target.value }))}
              />
            </label>

            <label className="mt-3 block">
              <span className={label}>النقط المهمة * (سطر لكل نقطة)</span>
              <textarea
                className={`${field} min-h-[90px] leading-6`}
                value={lesson.keyPoints}
                placeholder={'le للمذكر المفرد\nla للمؤنث المفرد\nles للجمع\nl\' قبل الحرف المتحرك'}
                onChange={event => setLesson(prev => ({ ...prev, keyPoints: event.target.value }))}
              />
            </label>

            <label className="mt-3 block">
              <span className={label}>لو الدرس صعب، ركّز على إيه؟</span>
              <textarea
                className={`${field} min-h-[70px] leading-6`}
                value={lesson.focusNote}
                placeholder="الفرق بين le و la هو أكتر حاجة بتلخبط الطلبة — خد وقتك فيه."
                onChange={event => setLesson(prev => ({ ...prev, focusNote: event.target.value }))}
              />
            </label>

            <label className="mt-3 block">
              <span className={label}>نص الدرس من الكتاب (اختياري)</span>
              <textarea
                className={`${field} min-h-[90px] leading-6`}
                value={lesson.sourceText}
                placeholder="لو عندك نص الدرس زي ما هو، الصقه هنا — المدرّس هيشرح منه بدل ما يبني من التفاصيل لوحدها."
                onChange={event => setLesson(prev => ({ ...prev, sourceText: event.target.value }))}
              />
            </label>
          </Card>
        </div>

        {/* The student's side, exactly as it will open */}
        <div className="space-y-4">
          <Card className="lg:sticky lg:top-4">
            <div className="mb-3 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-neutral-400" />
              <h2 className="text-sm font-bold text-white">اللي الطالب هيشوفه</h2>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="info">{language.labelAr}</Badge>
                <Badge variant="neutral">
                  {termModel === 'full_year' ? 'سنة كاملة' : TERM_LABELS[unit.term]}
                </Badge>
              </div>
              <p className="text-[11px] text-neutral-500">
                {(subjectMode === 'existing' ? chosenSubject?.subject_name_ar : subject.nameAr) || 'المادة'} ·{' '}
                {(unitMode === 'existing' ? units.find(row => row.id === existingUnitId)?.name_ar : unit.nameAr) || 'الوحدة'}
              </p>
              <h3 className="text-base font-bold text-white">
                {lesson.nameAr || 'اسم الدرس'}
              </h3>

              <div className="space-y-2 rounded-lg border border-[#2a2a2a] bg-[#101010] p-3">
                <div>
                  <p className="mb-0.5 text-[10px] font-medium text-neutral-500">الدرس بيتكلم عن</p>
                  <p className="leading-6 text-neutral-200">{lesson.summary || '—'}</p>
                </div>
                <div>
                  <p className="mb-0.5 text-[10px] font-medium text-neutral-500">النقط المهمة</p>
                  <p className="whitespace-pre-line leading-6 text-neutral-200">{lesson.keyPoints || '—'}</p>
                </div>
                <div>
                  <p className="mb-0.5 text-[10px] font-medium text-neutral-500">ركّز على ده لو صعب</p>
                  <p className="leading-6 text-neutral-200">{lesson.focusNote || '—'}</p>
                </div>
              </div>

              {teachable ? (
                <p className="flex items-center gap-1.5 rounded-lg border border-green-500/20 bg-green-500/5 px-3 py-2 text-[11px] text-green-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> الدرس جاهز يتشرح من التفاصيل دي
                </p>
              ) : (
                <p className="flex items-start gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-[11px] leading-5 text-amber-300">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  ناقص: {gaps.join(' و ')}. لو حفظت كده، الطالب هيعرف إن الدرس لسه مش جاهز للشرح بدل ما
                  المدرّس يألّف محتوى.
                </p>
              )}
            </div>

            <button
              onClick={() => void save()}
              disabled={!canSave || saving}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-black disabled:opacity-40"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              حفظ الدرس
            </button>
            {!canSave && (
              <p className="mt-2 text-[11px] text-neutral-500">
                لازم المنهج والصف والمادة والوحدة واسم الدرس.
              </p>
            )}
          </Card>

          {saved && (
            <Card className="border-green-500/30 bg-green-500/5">
              <p className="flex items-center gap-2 text-sm font-bold text-green-300">
                <CheckCircle2 className="h-4 w-4" /> الدرس اتحفظ
              </p>
              <p className="mt-1 text-xs text-neutral-300">
                {saved.subjectName} — {saved.lessonName}
              </p>
              <div className="mt-3 space-y-2">
                <a
                  href={`/lesson?id=${saved.lessonId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#2f2f2f] bg-[#141414] px-3 py-2 text-xs font-medium text-white"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> افتح الدرس زي الطالب
                </a>
                <button
                  onClick={() => onNavigate('content')}
                  className="w-full rounded-lg px-3 py-2 text-xs text-neutral-400 hover:text-white"
                >
                  شوفه في شجرة المحتوى
                </button>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
