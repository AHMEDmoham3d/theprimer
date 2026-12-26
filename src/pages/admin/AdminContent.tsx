import { humanError } from '@/lib/errors';
import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen, Plus, ChevronLeft, ChevronDown, Search, Loader2,
  GraduationCap, FolderTree, Layers, FileText, Pencil, Trash2, RefreshCw,
} from 'lucide-react';
import { Card, Badge, StatCard } from '@/components/ui';
import { getSubjectMeta } from '@/data/subjects';
import {
  fetchCurricula, fetchCurriculumGrades, fetchCurriculumSubjects, fetchUnits, fetchLessons,
  fetchCurriculumPublicationSettings, fetchCurriculumContentTotals,
  type CurriculumRow, type CurriculumGradeRow, type CurriculumSubjectRow, type CurriculumUnitRow, type CurriculumLessonRow,
} from '@/lib/db';
import {
  adminCreateCurriculum, adminUpdateCurriculum, adminDeleteCurriculum,
  adminCreateGrade, adminUpdateGrade, adminDeleteGrade,
  adminCreateSubject, adminUpdateSubject, adminDeleteSubject,
  adminCreateUnit, adminUpdateUnit, adminDeleteUnit,
  adminCreateLesson, adminUpdateLesson, adminDeleteLesson,
  adminUpdatePublicationSettings,
  adminLessonAuditLog,
  type PublicationTerm,
  type LessonAuditEntry,
} from '@/lib/adminCurriculumApi';
import type { AdminPageProps } from './types';
import { LessonEditorModal, composeLessonContent, parseLessonContent, type LessonDraft } from './LessonEditorModal';
import { LessonDetailsModal, type LessonDetailsDraft } from './LessonDetailsModal';
import { BulkSourceTextModal } from './BulkSourceTextModal';

type Notice = { kind: 'success' | 'error'; text: string } | null;

const AUDIT_FIELD_LABELS: Record<string, string> = {
  summary: 'الدرس بيتكلم عن إيه',
  key_points: 'النقط المهمة',
  focus_note: 'ركز على إيه',
  source_text: 'نص الدرس',
};

export function AdminContent(_: AdminPageProps) {
  const [curricula, setCurricula] = useState<CurriculumRow[]>([]);
  const [contentTotals, setContentTotals] = useState({ subjects: 0, units: 0, lessons: 0 });
  const [bulkOpen, setBulkOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [expandedCurriculum, setExpandedCurriculum] = useState<string | null>(null);
  const [expandedSubject, setExpandedSubject] = useState<string | null>(null);
  const [expandedUnit, setExpandedUnit] = useState<string | null>(null);
  const [grades, setGrades] = useState<Record<string, CurriculumGradeRow[]>>({});
  const [subjects, setSubjects] = useState<Record<string, CurriculumSubjectRow[]>>({});
  const [units, setUnits] = useState<Record<string, CurriculumUnitRow[]>>({});
  const [lessons, setLessons] = useState<Record<string, CurriculumLessonRow[]>>({});
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditRows, setAuditRows] = useState<LessonAuditEntry[] | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [lessonModal, setLessonModal] = useState<{ title: string; initial: LessonDraft; onSave: (d: LessonDraft) => Promise<void> } | null>(null);
  const [details, setDetails] = useState<{ lesson: CurriculumLessonRow; unitLessons: CurriculumLessonRow[] } | null>(null);
  const [dialog, setDialog] = useState<{
    kind: 'text' | 'text2' | 'confirm';
    message: string;
    value: string;
    second?: string;
    secondLabel?: string;
    resolve: (v: string | boolean | null | [string, string]) => void;
  } | null>(null);

  const askText = (message: string, defaultValue = '') =>
    new Promise<string | null>((resolve) =>
      setDialog({ kind: 'text', message, value: defaultValue, resolve: resolve as (v: string | boolean | null | [string, string]) => void })
    );

  // Two names in one step: asking for the Arabic name and then the English one
  // in two dialogs made an ordinary edit look like it had not saved.
  const askText2 = (message: string, firstDefault = '', secondLabel = 'الاسم بالإنجليزية', secondDefault = '') =>
    new Promise<[string, string] | null>((resolve) =>
      setDialog({
        kind: 'text2',
        message,
        value: firstDefault,
        second: secondDefault,
        secondLabel,
        resolve: resolve as (v: string | boolean | null | [string, string]) => void,
      })
    );

  const askConfirm = (message: string) =>
    new Promise<boolean>((resolve) =>
      setDialog({ kind: 'confirm', message, value: '', resolve: resolve as (v: string | boolean | null | [string, string]) => void })
    );

  const closeDialog = (result: string | boolean | null | [string, string]) => {
    dialog?.resolve(result);
    setDialog(null);
  };

  const [currentTerm, setCurrentTerm] = useState<PublicationTerm>('first');
  const [savedCurrentTerm, setSavedCurrentTerm] = useState<PublicationTerm>('first');
  const [publicationLoading, setPublicationLoading] = useState(true);

  async function refreshCurricula() {
    setLoading(true);

    try {
      setCurricula(await fetchCurricula());
    } catch (e) {
      setNotice({ kind: 'error', text: errorMessage(e) });
    } finally {
      setLoading(false);
    }
  }

  async function loadPublicationSettings() {
    setPublicationLoading(true);

    try {
      const settings = await fetchCurriculumPublicationSettings();
      setCurrentTerm(settings.current_term);
      setSavedCurrentTerm(settings.current_term);
    } catch (e) {
      setNotice({ kind: 'error', text: errorMessage(e) });
    } finally {
      setPublicationLoading(false);
    }
  }

  useEffect(() => {
    void refreshCurricula();
    void loadPublicationSettings();
    void loadContentTotals();
  }, []);

  async function loadContentTotals() {
    try {
      setContentTotals(await fetchCurriculumContentTotals());
    } catch {
      // A denied count is shown as zero only after this fails; the tree below still loads.
    }
  }

  function errorMessage(error: unknown) {
    return humanError(error, 'حصل خطأ غير متوقع. راجع صلاحيات Supabase.');
  }

  async function runAction(action: () => Promise<void>) {
    setBusy(true);
    setNotice(null);

    try {
      await action();

      setNotice({
        kind: 'success',
        text: 'تم حفظ التغييرات بنجاح.',
      });

      void loadContentTotals();
    } catch (e) {
      setNotice({
        kind: 'error',
        text: errorMessage(e),
      });
    } finally {
      setBusy(false);
    }
  }

  async function loadGrades(curriculumId: string) {
    try {
      const data = await fetchCurriculumGrades(curriculumId);

      setGrades(p => ({
        ...p,
        [curriculumId]: data,
      }));
    } catch (e) {
      setNotice({
        kind: 'error',
        text: errorMessage(e),
      });
    }
  }

  async function loadSubjects(curriculumId: string) {
    try {
      const data = await fetchCurriculumSubjects(curriculumId);

      setSubjects(p => ({
        ...p,
        [curriculumId]: data,
      }));
    } catch (e) {
      setNotice({
        kind: 'error',
        text: errorMessage(e),
      });
    }
  }

  async function loadUnits(subjectId: string) {
    try {
      const data = await fetchUnits(subjectId);

      setUnits(p => ({
        ...p,
        [subjectId]: data,
      }));
    } catch (e) {
      setNotice({
        kind: 'error',
        text: errorMessage(e),
      });
    }
  }

  async function loadLessons(unitId: string) {
    try {
      const data = await fetchLessons(unitId);

      setLessons(p => ({
        ...p,
        [unitId]: data,
      }));
    } catch (e) {
      setNotice({
        kind: 'error',
        text: errorMessage(e),
      });
    }
  }

  async function addCurriculum() {
    const name = await askText(
      'اسم المنهج بالإنجليزية أو الاسم الأساسي:'
    );

    if (!name?.trim()) return;

    const name_ar =
      await askText('اسم المنهج بالعربية:') || '';

    const stage =
      await askText(
        'المرحلة (مثال: primary / preparatory / secondary) — اختياري:'
      ) || '';

    const description =
      await askText('وصف المنهج — اختياري:') || '';

    await runAction(async () => {
      await adminCreateCurriculum({
        name,
        name_ar,
        stage,
        description,
      });

      await refreshCurricula();
    });
  }

  async function editCurriculum(row: CurriculumRow) {
    const name = await askText(
      'اسم المنهج:',
      row.name
    );

    if (!name?.trim()) return;

    const name_ar = await askText(
      'الاسم بالعربية:',
      row.name_ar || ''
    ) ?? row.name_ar;

    const description = await askText(
      'الوصف:',
      row.description || ''
    ) ?? row.description;

    await runAction(async () => {
      await adminUpdateCurriculum(row.id, {
        name,
        name_ar,
        description,
      });

      await refreshCurricula();
    });
  }

  async function removeCurriculum(row: CurriculumRow) {
    if (
      !await askConfirm(
        `حذف منهج «${row.name_ar || row.name}»؟ سيتم حذف الصفوف والمواد والوحدات والدروس التابعة إذا كانت العلاقات مفعّلة بالحذف المتتابع.`
      )
    ) {
      return;
    }

    await runAction(async () => {
      await adminDeleteCurriculum(row.id);
      await refreshCurricula();
    });
  }

  async function addGrade(curriculumId: string) {
    const stage = await askText(
      'المرحلة الدراسية (مثال: secondary):'
    );

    if (!stage?.trim()) return;

    const grade_code = await askText(
      'كود الصف (مثال: secondary-1):'
    );

    if (!grade_code?.trim()) return;

    const grade_name_ar = await askText(
      'اسم الصف بالعربية:'
    );

    if (!grade_name_ar?.trim()) return;

    const grade_name =
      await askText(
        'اسم الصف بالإنجليزية:',
        grade_code
      ) || grade_code;

    await runAction(async () => {
      await adminCreateGrade({
        curriculum_id: curriculumId,
        stage,
        grade_code,
        grade_name,
        grade_name_ar,
        sort_order:
          (grades[curriculumId]?.length || 0) + 1,
      });

      await loadGrades(curriculumId);
    });
  }

  async function editGrade(row: CurriculumGradeRow) {
    const grade_name_ar = await askText(
      'اسم الصف بالعربية:',
      row.grade_name_ar
    );

    if (!grade_name_ar?.trim()) return;

    const grade_name = await askText(
      'اسم الصف بالإنجليزية:',
      row.grade_name
    ) ?? row.grade_name;

    await runAction(async () => {
      await adminUpdateGrade(row.id, {
        grade_name_ar,
        grade_name,
      });

      await loadGrades(row.curriculum_id);
    });
  }

  async function removeGrade(row: CurriculumGradeRow) {
    if (
      !await askConfirm(
        `حذف الصف «${row.grade_name_ar}»؟`
      )
    ) {
      return;
    }

    await runAction(async () => {
      await adminDeleteGrade(row.id);
      await loadGrades(row.curriculum_id);
    });
  }

  async function addSubject(curriculumId: string) {
    // Subjects must be attached to a grade that already exists in Supabase.
    let curriculumGrades = grades[curriculumId];

    if (!curriculumGrades) {
      try {
        curriculumGrades = await fetchCurriculumGrades(curriculumId);
        setGrades(previous => ({
          ...previous,
          [curriculumId]: curriculumGrades!,
        }));
      } catch (error) {
        setNotice({ kind: 'error', text: errorMessage(error) });
        return;
      }
    }

    const availableGrades = curriculumGrades.filter(
      gradeRow => gradeRow.is_active
    );

    if (availableGrades.length === 0) {
      setNotice({
        kind: 'error',
        text: 'لازم تضيف صفًا دراسيًا وتفعّله أولًا قبل إضافة مادة.',
      });
      return;
    }

    const gradeOptions = availableGrades
      .map((gradeRow, index) =>
        `${index + 1}) ${gradeRow.grade_name_ar} (${gradeRow.stage} / ${gradeRow.grade_code})`
      )
      .join('\n');

    const selectedGradeNumber = await askText(
      `اختار الصف الذي تريد إضافة المادة إليه بكتابة رقمه:\n\n${gradeOptions}`
    );

    if (selectedGradeNumber === null || !selectedGradeNumber.trim()) return;

    const selectedGradeIndex = Number(selectedGradeNumber) - 1;
    const selectedGrade = availableGrades[selectedGradeIndex];

    if (!Number.isInteger(selectedGradeIndex) || !selectedGrade) {
      setNotice({
        kind: 'error',
        text: 'رقم الصف غير صحيح. حاول مرة أخرى.',
      });
      return;
    }

    const subject_name_ar = await askText('اسم المادة بالعربية:');
    if (!subject_name_ar?.trim()) return;

    const subject_name =
      (await askText('اسم المادة بالإنجليزية (اختياري):'))?.trim() ||
      subject_name_ar.trim();

    const subject_key_input = await askText(
      'مفتاح المادة باللغة الإنجليزية أو بحروف صغيرة، مثل: arabic أو math أو physics.\nاكتب مفتاحًا مميزًا لهذه المادة:'
    );

    if (!subject_key_input?.trim()) return;

    const subject_key = subject_key_input.trim().toLowerCase();

    if (!/^[a-z0-9_]+$/.test(subject_key)) {
      setNotice({
        kind: 'error',
        text: 'مفتاح المادة يجب أن يحتوي على حروف إنجليزية صغيرة أو أرقام أو _ فقط.',
      });
      return;
    }

    let curriculumSubjects = subjects[curriculumId];

    if (!curriculumSubjects) {
      try {
        curriculumSubjects = await fetchCurriculumSubjects(curriculumId);
        setSubjects(previous => ({
          ...previous,
          [curriculumId]: curriculumSubjects!,
        }));
      } catch (error) {
        setNotice({ kind: 'error', text: errorMessage(error) });
        return;
      }
    }

    const duplicateSubject = curriculumSubjects.some(subject =>
      subject.stage === selectedGrade.stage &&
      subject.grade === selectedGrade.grade_code &&
      subject.subject_key.toLowerCase() === subject_key
    );

    if (duplicateSubject) {
      setNotice({
        kind: 'error',
        text: 'المادة بهذا المفتاح موجودة بالفعل في الصف المحدد.',
      });
      return;
    }

    const gradeSubjectsCount = curriculumSubjects.filter(subject =>
      subject.stage === selectedGrade.stage &&
      subject.grade === selectedGrade.grade_code
    ).length;

    await runAction(async () => {
      await adminCreateSubject({
        curriculum_id: curriculumId,
        stage: selectedGrade.stage,
        grade: selectedGrade.grade_code,
        subject_key,
        subject_name: subject_name.trim(),
        subject_name_ar: subject_name_ar.trim(),
        sort_order: gradeSubjectsCount + 1,
        is_active: true,
      });

      await loadSubjects(curriculumId);
    });
  }

  async function editSubject(row: CurriculumSubjectRow) {
    const names = await askText2(
      'اسم المادة بالعربية والإنجليزية:',
      row.subject_name_ar,
      'اسم المادة بالإنجليزية',
      row.subject_name
    );

    if (!names) return;

    const [subject_name_ar, subject_name] = names;

    if (!subject_name_ar.trim()) return;

    await runAction(async () => {
      await adminUpdateSubject(row.id, {
        subject_name_ar: subject_name_ar.trim(),
        subject_name: subject_name.trim() || row.subject_name,
      });

      await loadSubjects(row.curriculum_id);
    });
  }

  async function removeSubject(row: CurriculumSubjectRow) {
    if (
      !await askConfirm(
        `حذف المادة «${row.subject_name_ar}»؟ سيتم حذف وحداتها ودروسها التابعة.`
      )
    ) {
      return;
    }

    await runAction(async () => {
      await adminDeleteSubject(row.id);
      await loadSubjects(row.curriculum_id);

      setUnits(p => ({
        ...p,
        [row.id]: [],
      }));
    });
  }

  // تحديد المناهج المصرية التي تكون فيها تالتة ثانوي سنة كاملة.
  function isEgyptianThirdSecondary(
    subject: CurriculumSubjectRow
  ): boolean {
    if (
      subject.stage !== 'secondary' ||
      subject.grade !== 'secondary_3'
    ) {
      return false;
    }

    const curriculum = curricula.find(curr =>
      subjects[curr.id]?.some(item => item.id === subject.id)
    );

    if (!curriculum) return false;

    const curriculumName =
      `${curriculum.name || ''} ${curriculum.name_ar || ''}`.toLowerCase();

    const allowedCurricula = [
      'البكالوريا المصرية',
      'التعليم الأزهري',
      'المنهج المصري العام',
      'شهادة مدارس النيل الدولية',
      'egyptian baccalaureate',
      'al-azhar',
      'azhar',
      'egyptian general',
      'nile schools',
      'nile international',
    ];

    return allowedCurricula.some(name =>
      curriculumName.includes(name)
    );
  }

  // حفظ الترم المنشور حاليًا لجميع الطلاب.
  async function savePublishedTerm() {
    await runAction(async () => {
      const settings = await adminUpdatePublicationSettings(currentTerm);

      setCurrentTerm(settings.current_term);
      setSavedCurrentTerm(settings.current_term);
    });
  }

  async function addUnit(subject: CurriculumSubjectRow) {
    const name_ar = await askText(
      'اسم الوحدة بالعربية:'
    );

    if (!name_ar?.trim()) return;

    const name =
      await askText(
        'اسم الوحدة الأساسي:',
        name_ar
      ) || name_ar;

    const isFullYear = isEgyptianThirdSecondary(subject);

    let term: 'first' | 'second' | 'full_year' = 'first';

    if (isFullYear) {
      term = 'full_year';
    } else {
      const selectedTerm = await askText(
        'ترم الوحدة: اكتب first للترم الأول أو second للترم الثاني:',
        'first'
      );

      if (selectedTerm === null) return;

      if (selectedTerm !== 'first' && selectedTerm !== 'second') {
        setNotice({
          kind: 'error',
          text: 'اكتب first أو second فقط.',
        });
        return;
      }

      term = selectedTerm;
    }

    await runAction(async () => {
      await adminCreateUnit({
        subject_id: subject.id,
        name,
        name_ar,
        sort_order:
          (units[subject.id]?.length || 0) + 1,
        term,
      });

      await loadUnits(subject.id);
    });
  }

  async function editUnit(row: CurriculumUnitRow) {
    const name_ar = await askText(
      'اسم الوحدة:',
      row.name_ar || row.name
    );

    if (!name_ar?.trim()) return;

    const name =
      await askText(
        'الاسم الأساسي:',
        row.name
      ) || row.name;

    const subject = Object.values(subjects)
      .flat()
      .find(item => item.id === row.subject_id);

    const isFullYear = subject
      ? isEgyptianThirdSecondary(subject)
      : row.term === 'full_year';

    let term: 'first' | 'second' | 'full_year' = 'first';

    if (isFullYear) {
      term = 'full_year';
    } else {
      const selectedTerm = await askText(
        'ترم الوحدة: اكتب first للترم الأول أو second للترم الثاني:',
        row.term === 'second' ? 'second' : 'first'
      );

      if (selectedTerm === null) return;

      if (selectedTerm !== 'first' && selectedTerm !== 'second') {
        setNotice({
          kind: 'error',
          text: 'اكتب first أو second فقط.',
        });
        return;
      }

      term = selectedTerm;
    }

    await runAction(async () => {
      await adminUpdateUnit(row.id, {
        name,
        name_ar,
        term,
      });

      await loadUnits(row.subject_id);
    });
  }

  async function removeUnit(row: CurriculumUnitRow) {
    if (
      !await askConfirm(
        `حذف الوحدة «${row.name_ar || row.name}» ودروسها؟`
      )
    ) {
      return;
    }

    await runAction(async () => {
      await adminDeleteUnit(row.id);
      await loadUnits(row.subject_id);
    });
  }

  function addLesson(unit: CurriculumUnitRow) {
    setLessonModal({
      title: 'درس جديد',
      initial: { name_ar: '', name: '', objectives: '', explanation: '', examples: '', notes: '', source_text: '' },
      onSave: async (d) => {
        await runAction(async () => {
          await adminCreateLesson({
            unit_id: unit.id,
            name: d.name,
            name_ar: d.name_ar.trim(),
            content: composeLessonContent(d),
            source_text: d.source_text.trim() || null,
            sort_order: (lessons[unit.id]?.length || 0) + 1,
          });
          await loadLessons(unit.id);
        });
        setLessonModal(null);
      },
    });
  }

  function editLesson(row: CurriculumLessonRow) {
    setLessonModal({
      title: 'تعديل الدرس',
      initial: {
        name_ar: row.name_ar || row.name,
        name: row.name,
        source_text: row.source_text || '',
        ...parseLessonContent(row.content),
      },
      onSave: async (d) => {
        await runAction(async () => {
          await adminUpdateLesson(row.id, {
            name: d.name,
            name_ar: d.name_ar.trim(),
            content: composeLessonContent(d),
            source_text: d.source_text.trim() || null,
          });
          await loadLessons(row.unit_id);
        });
        setLessonModal(null);
      },
    });
  }

  async function removeLesson(row: CurriculumLessonRow) {
    if (
      !await askConfirm(
        `حذف الدرس «${row.name_ar || row.name}»؟`
      )
    ) {
      return;
    }

    await runAction(async () => {
      await adminDeleteLesson(row.id);
      await loadLessons(row.unit_id);
    });
  }

  const filteredCurricula = useMemo(
    () =>
      curricula.filter(
        c =>
          !search ||
          [
            c.name,
            c.name_ar,
            c.description,
            c.stage,
          ].some(v =>
            v?.toLowerCase().includes(
              search.toLowerCase()
            )
          )
      ),
    [curricula, search]
  );

  const totalSubjects = Object.values(subjects)
    .reduce((n, rows) => n + rows.length, 0);

  const totalUnits = Object.values(units)
    .reduce((n, rows) => n + rows.length, 0);

  const totalLessons = Object.values(lessons)
    .reduce((n, rows) => n + rows.length, 0);

  // The audit card is loaded on demand: it is a record, not something the
  // page needs to render curriculum.
  async function loadAudit() {
    setAuditLoading(true);
    try {
      const rows = await adminLessonAuditLog();
      setAuditRows(rows);
    } catch (error) {
      setNotice({ kind: 'error', text: humanError(error) });
    } finally {
      setAuditLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-white">
          إدارة المناهج والمحتوى
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setBulkOpen(true)}
            className="rounded-lg border border-[#2f2f2f] px-3 py-2 text-xs text-white hover:border-emerald-500/40"
          >
            استيراد نصوص الدروس (CSV)
          </button>

          <button
            disabled={busy}
            onClick={() => void addCurriculum()}
            className="btn-primary text-xs"
          >
            <Plus size={16} />
            إضافة منهج
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-[#2a2a2a] bg-[#121212] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-white">سجل تعديلات الدروس</p>
            <p className="text-[11px] text-neutral-500">
              مين غيّر أنهي حقل في الدرس، ومن إيه لإيه.
            </p>
          </div>

          <button
            onClick={() => {
              const next = !auditOpen;
              setAuditOpen(next);
              if (next && auditRows === null) void loadAudit();
            }}
            className="rounded-lg border border-[#2f2f2f] px-3 py-2 text-xs text-white hover:border-emerald-500/40"
          >
            {auditOpen ? 'إخفاء السجل' : 'اعرض السجل'}
          </button>
        </div>

        {auditOpen && (
          <div className="mt-3 space-y-2">
            <button
              onClick={() => void loadAudit()}
              disabled={auditLoading}
              className="flex items-center gap-1 text-xs text-neutral-400 hover:text-white disabled:opacity-50"
            >
              {auditLoading ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
              تحديث
            </button>

            {auditRows !== null && auditRows.length === 0 && (
              <p className="text-xs text-neutral-500">
                مفيش أي تعديل على تفاصيل الدروس لحد دلوقتي.
              </p>
            )}

            {auditRows !== null && auditRows.length > 0 && (
              <div className="max-h-80 overflow-y-auto rounded-lg border border-[#242424]">
                <table className="w-full text-right text-[11px]">
                  <thead className="sticky top-0 bg-[#181818] text-neutral-500">
                    <tr>
                      <th className="px-2 py-2 font-normal">الوقت</th>
                      <th className="px-2 py-2 font-normal">مين</th>
                      <th className="px-2 py-2 font-normal">الدرس</th>
                      <th className="px-2 py-2 font-normal">الحقل</th>
                      <th className="px-2 py-2 font-normal">قبل</th>
                      <th className="px-2 py-2 font-normal">بعد</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditRows.map(row => (
                      <tr key={row.id} className="border-t border-[#1f1f1f] text-neutral-300">
                        <td className="whitespace-nowrap px-2 py-1.5 text-neutral-500">
                          {new Date(row.created_at).toLocaleString('ar-EG')}
                        </td>
                        <td className="px-2 py-1.5">
                          {row.editor_name || row.editor_email || '—'}
                        </td>
                        <td className="px-2 py-1.5">
                          {row.lesson?.name_ar || row.lesson?.name || row.lesson_id.slice(0, 8)}
                          {row.lesson?.unit
                            ? ` · ${row.lesson.unit.name_ar || row.lesson.unit.name || ''}`
                            : ''}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-neutral-400">
                          {AUDIT_FIELD_LABELS[row.field] || row.field}
                        </td>
                        <td className="max-w-[16rem] px-2 py-1.5 text-neutral-500">
                          <span className="line-clamp-2">{row.old_value || '—'}</span>
                        </td>
                        <td className="max-w-[16rem] px-2 py-1.5 text-neutral-200">
                          <span className="line-clamp-2">{row.new_value || '—'}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 p-4">
        <p className="text-sm text-blue-300">
          أضف المنهج ثم المواد مع تحديد المرحلة وكود الصف،
          وبعدها أضف الوحدات والدروس ومحتواها.
          البيانات مرتبطة بجداول Supabase الفعلية.
        </p>
      </div>

      {/* Global published term settings */}
      <div className="rounded-xl border border-[#2a2a2a] bg-[#141414] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-white">
              الترم المنشور حاليًا للطلاب
            </h3>

            <p className="mt-1 text-xs text-neutral-400">
              تغيير الاختيار هنا يطبّق على جميع المناهج والصفوف التي تعمل بنظام الترمين.
              تالتة ثانوي في المناهج المصرية المحددة تظل سنة كاملة.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={currentTerm}
              disabled={publicationLoading || busy}
              onChange={e =>
                setCurrentTerm(e.target.value as PublicationTerm)
              }
              className="rounded-lg border border-[#333] bg-[#0f0f0f] px-3 py-2 text-sm text-white"
            >
              <option value="first">الترم الأول</option>
              <option value="second">الترم الثاني</option>
            </select>

            <button
              type="button"
              disabled={
                publicationLoading ||
                busy ||
                currentTerm === savedCurrentTerm
              }
              onClick={() => void savePublishedTerm()}
              className="btn-primary text-xs disabled:cursor-not-allowed disabled:opacity-50"
            >
              حفظ الترم المنشور
            </button>
          </div>
        </div>

        {publicationLoading && (
          <p className="mt-2 text-xs text-neutral-500">
            جارٍ تحميل إعدادات الترم...
          </p>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-lg border p-3 text-sm ${
            notice.kind === 'error'
              ? 'border-red-500/30 bg-red-500/10 text-red-300'
              : 'border-green-500/30 bg-green-500/10 text-green-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      {busy && (
        <div className="flex items-center gap-2 text-xs text-neutral-400">
          <Loader2 size={14} className="animate-spin" />
          جارٍ حفظ التغييرات...
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
        <StatCard
          label="المناهج"
          value={curricula.length}
          icon={<GraduationCap size={20} />}
        />

        <StatCard
          label="المواد"
          value={contentTotals.subjects}
          icon={<BookOpen size={20} />}
        />

        <StatCard
          label="الوحدات"
          value={contentTotals.units}
          icon={<Layers size={20} />}
        />

        <StatCard
          label="الدروس"
          value={contentTotals.lessons}
          icon={<FileText size={20} />}
        />
      </div>

      <div className="flex items-center gap-2 rounded-xl border border-[#2a2a2a] bg-[#141414] px-4 py-3">
        <Search size={18} className="text-neutral-500" />

        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="ابحث عن منهج..."
          className="flex-1 bg-transparent text-sm text-white placeholder:text-neutral-600 focus:outline-none"
        />
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2
            size={24}
            className="animate-spin text-neutral-500"
          />
        </div>
      ) : (
        <div className="space-y-3">
          {filteredCurricula.map(curr => {
            const isExpanded =
              expandedCurriculum === curr.id;

            const currSubjects =
              subjects[curr.id] ?? [];

            return (
              <Card key={curr.id}>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      const next = isExpanded
                        ? null
                        : curr.id;

                      setExpandedCurriculum(next);

                      if (next && !subjects[next]) {
                        void loadSubjects(next);
                      }

                      if (next && !grades[next]) {
                        void loadGrades(next);
                      }
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 text-right"
                  >
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-neutral-800 text-white">
                      <FolderTree size={21} />
                    </div>

                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-bold text-white">
                        {curr.name_ar || curr.name}
                      </h3>

                      <p className="mt-0.5 truncate text-xs text-neutral-500">
                        {curr.name}
                        {curr.stage ? ` — ${curr.stage}` : ''}
                        {curr.description
                          ? ` — ${curr.description}`
                          : ''}
                      </p>
                    </div>

                    {subjects[curr.id] && (
                      <Badge variant="info">
                        {currSubjects.length} مواد
                      </Badge>
                    )}

                    {isExpanded ? (
                      <ChevronDown size={18} />
                    ) : (
                      <ChevronLeft size={18} />
                    )}
                  </button>

                  <button
                    title="تعديل المنهج"
                    onClick={() => void editCurriculum(curr)}
                    className="rounded-lg p-2 text-neutral-400 hover:bg-neutral-800 hover:text-white"
                  >
                    <Pencil size={15} />
                  </button>

                  <button
                    title="حذف المنهج"
                    onClick={() => void removeCurriculum(curr)}
                    className="rounded-lg p-2 text-red-400 hover:bg-red-500/10"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>

                {isExpanded && (
                  <div className="mt-4 space-y-2 border-t border-[#2a2a2a] pt-4">
                    <div className="rounded-lg border border-[#292929] bg-[#101010] p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <p className="text-xs font-semibold text-neutral-300">
                          الصفوف والمراحل الدراسية
                        </p>

                        <button
                          onClick={() => void addGrade(curr.id)}
                          className="flex items-center gap-1 text-xs text-neutral-400 hover:text-white"
                        >
                          <Plus size={12} />
                          إضافة صف
                        </button>
                      </div>

                      {(grades[curr.id] || []).length === 0 ? (
                        <p className="text-[11px] text-neutral-500">
                          لم تتم إضافة صفوف لهذا المنهج بعد.
                        </p>
                      ) : (
                        (() => {
                          // A grade row with no subject under it is a grade that has
                          // not started. It is kept, and folded away, instead of
                          // colouring the page with empty shelves.
                          const gradeChips = (g: CurriculumGradeRow) => (
                            <span
                              key={g.id}
                              className="inline-flex items-center gap-2 rounded-md bg-neutral-800 px-2 py-1 text-[11px] text-neutral-300"
                            >
                              {g.grade_name_ar} · {g.stage}

                              <button
                                title="تعديل الصف"
                                onClick={() => void editGrade(g)}
                                className="text-neutral-400 hover:text-white"
                              >
                                <Pencil size={11} />
                              </button>

                              <button
                                title="حذف الصف"
                                onClick={() => void removeGrade(g)}
                                className="text-red-400"
                              >
                                <Trash2 size={11} />
                              </button>
                            </span>
                          );

                          const allGrades = grades[curr.id];
                          const started = allGrades.filter(g =>
                            (subjects[curr.id] ?? []).some(
                              subject => subject.grade === g.grade_code
                            )
                          );
                          const notStarted = allGrades.filter(
                            g => !started.some(item => item.id === g.id)
                          );

                          return (
                            <>
                              <div className="flex flex-wrap gap-2">
                                {started.map(gradeChips)}
                              </div>

                              {notStarted.length > 0 && (
                                <details className="mt-2 rounded-lg border border-[#2a2a2a] bg-[#0f0f0f] px-3 py-2">
                                  <summary className="cursor-pointer text-[11px] text-neutral-500">
                                    لم يبدأ — {notStarted.length} صف من غير مواد
                                  </summary>

                                  <div className="mt-2 flex flex-wrap gap-2">
                                    {notStarted.map(gradeChips)}
                                  </div>
                                </details>
                              )}
                            </>
                          );
                        })()
                      )}
                    </div>

                    {!currSubjects.length && (
                      <p className="py-2 text-xs text-neutral-500">
                        مفيش مواد لهذا المنهج بعد.
                      </p>
                    )}

                    {currSubjects.map(cs => {
                      const meta = getSubjectMeta(
                        cs.subject_key,
                        cs.subject_name_ar,
                        cs.subject_name,
                      );

                      const open =
                        expandedSubject === cs.id;

                      const subUnits =
                        units[cs.id] ?? [];

                      return (
                        <div key={cs.id}>
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => {
                                const next = open
                                  ? null
                                  : cs.id;

                                setExpandedSubject(next);

                                if (next && !units[next]) {
                                  void loadUnits(next);
                                }
                              }}
                              className="flex min-w-0 flex-1 items-center gap-3 rounded-xl bg-[#0f0f0f] p-3 text-right hover:bg-[#171717]"
                            >
                              <span
                                className="flex h-8 w-8 items-center justify-center rounded-lg"
                                style={{
                                  background: meta.accentSoft,
                                  color: meta.accent,
                                }}
                              >
                                <meta.icon size={16} />
                              </span>

                              <span className="min-w-0 flex-1">
                                <span className="block text-sm text-white">
                                  {cs.subject_name_ar}
                                </span>

                                <span className="block text-[10px] text-neutral-500">
                                  {cs.subject_name} · {cs.stage} · {cs.grade}
                                </span>
                              </span>

                              {units[cs.id] && (
                                <span className="text-xs text-neutral-400">
                                  {subUnits.length} وحدات
                                </span>
                              )}

                              {open ? (
                                <ChevronDown size={15} />
                              ) : (
                                <ChevronLeft size={15} />
                              )}
                            </button>

                            <button
                              title="تعديل المادة"
                              onClick={() => void editSubject(cs)}
                              className="p-2 text-neutral-400 hover:text-white"
                            >
                              <Pencil size={14} />
                            </button>

                            <button
                              title="حذف المادة"
                              onClick={() => void removeSubject(cs)}
                              className="p-2 text-red-400"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>

                          {open && (
                            <div className="mr-4 mt-2 space-y-2 border-r border-[#2a2a2a] pr-4">
                              {subUnits.map(unit => {
                                const unitOpen =
                                  expandedUnit === unit.id;

                                const unitLessons =
                                  lessons[unit.id] ?? [];

                                return (
                                  <div key={unit.id}>
                                    <div className="flex items-center gap-1">
                                      <button
                                        onClick={() => {
                                          const next = unitOpen
                                            ? null
                                            : unit.id;

                                          setExpandedUnit(next);

                                          if (
                                            next &&
                                            !lessons[next]
                                          ) {
                                            void loadLessons(next);
                                          }
                                        }}
                                        className="flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-[#0f0f0f] p-3 text-right hover:bg-[#171717]"
                                      >
                                        <Layers
                                          size={14}
                                          className="text-neutral-500"
                                        />

                                        <span className="flex-1 text-xs text-neutral-200">
                                          {unit.name_ar || unit.name}
                                        </span>

                                        <span className="rounded-md bg-neutral-800 px-2 py-1 text-[10px] text-neutral-400">
                                          {unit.term === 'full_year'
                                            ? 'سنة كاملة'
                                            : unit.term === 'second'
                                              ? 'الترم الثاني'
                                              : 'الترم الأول'}
                                        </span>

                                        {lessons[unit.id] && (
                                          <span className="text-[10px] text-neutral-500">
                                            {unitLessons.length} دروس
                                          </span>
                                        )}

                                        {unitOpen ? (
                                          <ChevronDown size={14} />
                                        ) : (
                                          <ChevronLeft size={14} />
                                        )}
                                      </button>

                                      <button
                                        title="تعديل الوحدة"
                                        onClick={() => void editUnit(unit)}
                                        className="p-2 text-neutral-400"
                                      >
                                        <Pencil size={13} />
                                      </button>

                                      <button
                                        title="حذف الوحدة"
                                        onClick={() => void removeUnit(unit)}
                                        className="p-2 text-red-400"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </div>

                                    {unitOpen && (
                                      <div className="mr-4 mt-1 space-y-1 border-r border-[#2a2a2a] pr-3">
                                        {unitLessons.map(lesson => (
                                          <div
                                            key={lesson.id}
                                            className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-[#141414]"
                                          >
                                            <FileText
                                              size={12}
                                              className="text-neutral-600"
                                            />

                                            <span className="min-w-0 flex-1 text-xs text-neutral-300">
                                              {lesson.name_ar || lesson.name}
                                            </span>

                                            {(() => {
                                              // The admin sees the same state the student
                                              // meets: approved, still a draft, waiting for
                                              // review, or not prepared at all yet.
                                              // A lesson can carry a written body that is
                                              // not a status record at all. Reading
                                              // that as a draft told the admin a
                                              // finished lesson was unfinished.
                                              const raw = String(
                                                (lesson as { content?: string }).content || ''
                                              ).trim();
                                              let status = '';
                                              if (raw) {
                                                try {
                                                  status = String(
                                                    (JSON.parse(raw) as { status?: string })
                                                      .status || 'plain'
                                                  );
                                                } catch {
                                                  status = 'plain';
                                                }
                                              }
                                              const label =
                                                status === 'approved'
                                                  ? 'معتمد'
                                                  : status === 'needs_review'
                                                    ? 'محتاج مراجعة'
                                                    : status === 'rejected'
                                                      ? 'مرفوض'
                                                      : status === 'draft'
                                                        ? 'مسودة'
                                                        : status === 'plain'
                                                          ? 'فيه محتوى'
                                                          : 'لسه مش متاح';
                                              const tone =
                                                status === 'approved'
                                                  ? 'border-green-500/30 bg-green-500/10 text-green-300'
                                                  : status === 'needs_review'
                                                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                                                    : status === 'rejected'
                                                      ? 'border-red-500/30 bg-red-500/10 text-red-300'
                                                      : 'border-neutral-600/40 bg-neutral-700/20 text-neutral-400';
                                              return (
                                                <span
                                                  className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] ${tone}`}
                                                >
                                                  {label}
                                                </span>
                                              );
                                            })()}

                                            <button
                                              title="تفاصيل الدرس اللي هيتشرح منه"
                                              onClick={() =>
                                                setDetails({
                                                  lesson,
                                                  unitLessons,
                                                })
                                              }
                                              className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] ${
                                                (lesson.summary || '').trim() &&
                                                lesson.details_updated_at
                                                  ? 'border-green-500/30 bg-green-500/10 text-green-300'
                                                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                                              }`}
                                            >
                                              {(lesson.summary || '').trim() &&
                                              lesson.details_updated_at
                                                ? 'فيه تفاصيل'
                                                : 'ناقص تفاصيل'}
                                            </button>

                                            <button
                                              title="تعديل الدرس والمحتوى"
                                              onClick={() => editLesson(lesson)}
                                              className="p-1 text-neutral-400"
                                            >
                                              <Pencil size={12} />
                                            </button>

                                            <button
                                              title="حذف الدرس"
                                              onClick={() => void removeLesson(lesson)}
                                              className="p-1 text-red-400"
                                            >
                                              <Trash2 size={12} />
                                            </button>
                                          </div>
                                        ))}

                                        <button
                                          onClick={() => addLesson(unit)}
                                          className="flex items-center gap-2 rounded-lg px-2 py-2 text-xs text-neutral-400 hover:text-white"
                                        >
                                          <Plus size={12} />
                                          إضافة درس
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}

                              <button
                                onClick={() => void addUnit(cs)}
                                className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-neutral-400 hover:text-white"
                              >
                                <Plus size={12} />
                                إضافة وحدة
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    <button
                      onClick={() => void addSubject(curr.id)}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-neutral-400 hover:text-white"
                    >
                      <Plus size={12} />
                      إضافة مادة للمنهج
                    </button>
                  </div>
                )}
              </Card>
            );
          })}

          {!filteredCurricula.length && (
            <p className="py-10 text-center text-sm text-neutral-500">
              لا توجد مناهج مطابقة للبحث.
            </p>
          )}
        </div>
      )}
      {dialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" dir="rtl">
          <div className="w-full max-w-md rounded-xl border border-[#2a2a2a] bg-[#141414] p-5">
            <p className="mb-4 text-sm leading-relaxed text-white">{dialog.message}</p>
            {dialog.kind === 'text' && (
              <input
                autoFocus
                value={dialog.value}
                onChange={(e) => setDialog({ ...dialog, value: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') closeDialog(dialog.value);
                  if (e.key === 'Escape') closeDialog(null);
                }}
                className="mb-4 w-full rounded-lg border border-[#2a2a2a] bg-[#0f0f0f] px-3 py-2 text-sm text-white outline-none focus:border-white/40"
              />
            )}
            {dialog.kind === 'text2' && (
              <div className="mb-4 space-y-2">
                <input
                  autoFocus
                  value={dialog.value}
                  onChange={(e) => setDialog({ ...dialog, value: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') closeDialog([dialog.value, dialog.second ?? '']);
                    if (e.key === 'Escape') closeDialog(null);
                  }}
                  placeholder="الاسم بالعربية"
                  className="w-full rounded-lg border border-[#2a2a2a] bg-[#0f0f0f] px-3 py-2 text-sm text-white outline-none focus:border-white/40"
                />
                <input
                  value={dialog.second ?? ''}
                  onChange={(e) => setDialog({ ...dialog, second: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') closeDialog([dialog.value, dialog.second ?? '']);
                    if (e.key === 'Escape') closeDialog(null);
                  }}
                  placeholder={dialog.secondLabel}
                  className="w-full rounded-lg border border-[#2a2a2a] bg-[#0f0f0f] px-3 py-2 text-sm text-white outline-none focus:border-white/40"
                />
              </div>
            )}
            <div className="flex justify-start gap-2">
              <button
                onClick={() =>
                  closeDialog(
                    dialog.kind === 'confirm'
                      ? true
                      : dialog.kind === 'text2'
                        ? [dialog.value, dialog.second ?? '']
                        : dialog.value
                  )
                }
                className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-black"
              >
                {dialog.kind === 'confirm' ? 'تأكيد' : 'موافق'}
              </button>
              <button
                onClick={() => closeDialog(dialog.kind === 'confirm' ? false : null)}
                className="rounded-lg px-4 py-2 text-sm text-neutral-400 hover:text-white"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
      {bulkOpen && (
        <BulkSourceTextModal
          onClose={() => setBulkOpen(false)}
          onSaved={(message) => setNotice({ kind: 'success', text: message })}
        />
      )}
      {lessonModal && (
        <LessonEditorModal
          title={lessonModal.title}
          initial={lessonModal.initial}
          onSave={lessonModal.onSave}
          onClose={() => setLessonModal(null)}
        />
      )}
      {details && (
        <LessonDetailsModal
          lesson={details.lesson}
          unitLessons={details.unitLessons}
          onOpen={next => setDetails({ lesson: next, unitLessons: details.unitLessons })}
          onSave={async (lesson, draft, moveToNext) => {
            const written = draft.summary.trim();
            await adminUpdateLesson(lesson.id, {
              summary: written,
              key_points: draft.keyPoints.trim(),
              focus_note: draft.focusNote.trim(),
              source_text: draft.sourceText.trim() || null,
              details_updated_at: written ? new Date().toISOString() : null,
            });
            // The list keeps the new state, so the counter and the "next lesson
            // without details" are right without a full reload.
            const patched = {
              ...lesson,
              summary: written,
              key_points: draft.keyPoints.trim(),
              focus_note: draft.focusNote.trim(),
              source_text: draft.sourceText.trim() || null,
              details_updated_at: written ? new Date().toISOString() : null,
            };
            const updatedUnit = details.unitLessons.map(row =>
              row.id === lesson.id ? patched : row
            );
            setLessons(prev => ({ ...prev, [lesson.unit_id]: updatedUnit }));
            if (!moveToNext) {
              setDetails({ lesson: patched, unitLessons: updatedUnit });
              return;
            }
            const index = updatedUnit.findIndex(row => row.id === lesson.id);
            const after = [
              ...updatedUnit.slice(index + 1),
              ...updatedUnit.slice(0, Math.max(index, 0)),
            ].filter(row => row.id !== lesson.id);
            const next =
              after.find(row => !((row.summary || '').trim() && row.details_updated_at)) ||
              after[0] ||
              null;
            if (next) {
              setDetails({ lesson: next, unitLessons: updatedUnit });
            } else {
              setDetails(null);
              setNotice({
                kind: 'success',
                text: 'خلصت دروس الوحدة دي كلها.',
              });
            }
          }}
          onClose={() => setDetails(null)}
        />
      )}
    </div>
  );
}
