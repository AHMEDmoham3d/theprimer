import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ClipboardCheck,
  FileImage,
  Loader2,
  Plus,
  ScanLine,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Badge, Card, EmptyState } from '@/components/ui';
import type { AdminPageProps } from './types';
import { adminFetchStudents } from '@/lib/adminCurriculumApi';
import {
  addPaperSubmission,
  confirmPaperSubmission,
  createPaperExam,
  deletePaperExam,
  deletePaperSubmission,
  getPaperExam,
  gradePaperSubmission,
  listPaperExams,
  preparePages,
  type PaperAnswerKeyItem,
  type PaperExam,
  type PaperExamDetail,
  type PaperSubmission,
} from '@/lib/paperExamsApi';

const INPUT_CLASS =
  'w-full rounded-lg border border-white/10 bg-[#1c1c1c] px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-emerald-500/60 focus:outline-none';

const INPUT_MODE_LABEL: Record<string, string> = {
  scan: 'سكانر',
  photo: 'صور موبايل',
  both: 'سكانر وصور موبايل',
};

const STATUS_META: Record<
  PaperSubmission['status'],
  { label: string; variant: 'default' | 'success' | 'warning' | 'error' | 'info' | 'neutral' }
> = {
  uploaded: { label: 'مرفوعة', variant: 'neutral' },
  grading: { label: 'جاري التصحيح', variant: 'info' },
  graded: { label: 'محتاجة اعتماد', variant: 'warning' },
  confirmed: { label: 'معتمدة', variant: 'success' },
  failed: { label: 'فشلت', variant: 'error' },
};

type KeyRow = { no: number; question: string; answer: string; max: string };

type ReviewState = {
  submissionId: string;
  studentName: string;
  pages: { page_no: number; url: string | null }[];
  answers: {
    no: number;
    student_answer: string | null;
    awarded: string;
    max: number;
    confidence: number;
    note: string;
  }[];
  locked: boolean;
  model: string | null;
};

const emptyRow = (index: number): KeyRow => ({
  no: index + 1,
  question: '',
  answer: '',
  max: '1',
});

export function AdminPaperExams(_props: AdminPageProps) {
  const [exams, setExams] = useState<PaperExam[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [grade, setGrade] = useState('');
  const [lesson, setLesson] = useState('');
  const [inputMode, setInputMode] = useState<'scan' | 'photo' | 'both'>('both');
  const [keyRows, setKeyRows] = useState<KeyRow[]>([emptyRow(0)]);
  const [saving, setSaving] = useState(false);

  const [detail, setDetail] = useState<PaperExamDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [studentName, setStudentName] = useState('');
  const [studentId, setStudentId] = useState('');
  const [students, setStudents] = useState<{ id: string; name: string }[]>([]);
  const [files, setFiles] = useState<{ mime: string; data: string; preview: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [review, setReview] = useState<ReviewState | null>(null);

  // A silent refresh keeps the card counters honest after an upload, a delete
  // or a confirm, without blanking the list while it reloads.
  const loadExams = async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const result = await listPaperExams();
      setExams(result.exams || []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'تعذّر تحميل الامتحانات.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadExams();
    // Linking a paper to a real student record is what makes the confirmed
    // mark land on that student, so the list is loaded once up front.
    void adminFetchStudents()
      .then(rows =>
        setStudents(
          (rows || []).map(row => ({ id: row.id, name: row.name || 'بدون اسم' }))
        )
      )
      .catch(() => setStudents([]));
  }, []);

  const openExam = async (examId: string) => {
    setDetailLoading(true);
    setError('');
    setReview(null);
    setFiles([]);
    setStudentName('');
    try {
      const result = await getPaperExam(examId);
      setDetail(result);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'تعذّر تحميل الامتحان.');
    } finally {
      setDetailLoading(false);
    }
  };

  const totalMarks = useMemo(
    () => keyRows.reduce((sum, row) => sum + (Number(row.max) || 0), 0),
    [keyRows]
  );

  const submitExam = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const answer_key: PaperAnswerKeyItem[] = keyRows.map((row, index) => ({
        no: index + 1,
        question: row.question.trim(),
        answer: row.answer.trim(),
        max: Number(row.max) || 0,
      }));

      const result = await createPaperExam({
        title: title.trim(),
        subject: subject.trim(),
        grade: grade.trim(),
        lesson: lesson.trim(),
        input_mode: inputMode,
        answer_key,
      });

      setShowCreate(false);
      setTitle('');
      setSubject('');
      setGrade('');
      setLesson('');
      setKeyRows([emptyRow(0)]);
      setNotice('الامتحان اتسجّل. ارفع أول ورقة.');
      await loadExams();
      await openExam(result.exam_id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'تعذّر حفظ الامتحان.');
    } finally {
      setSaving(false);
    }
  };

  const handleFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setError('');
    const prepared: { mime: string; data: string; preview: string }[] = [];
    let skipped = 0;
    let unreadable = '';

    for (const file of Array.from(list)) {
      const remaining = 6 - prepared.length;
      if (remaining <= 0) {
        skipped += 1;
        continue;
      }

      try {
        const result = await preparePages(file, remaining);
        prepared.push(...result.pages);
        skipped += result.skipped;
      } catch {
        unreadable = file.name;
      }
    }

    setFiles(prepared);

    if (unreadable) {
      setError(
        `الملف "${unreadable}" مش مقروء. لو صورة من الآيفون حوّلها JPG، ولو PDF جرّب تصدّره من الاسكانر تاني.`
      );
    } else if (skipped > 0) {
      setError(
        `خدت أول 6 صفحات بس. فيه ${skipped} صفحة زيادة مش هتترفع، ارفعها في ورقة تانية لو محتاجها.`
      );
    }
  };

  const uploadAndGrade = async () => {
    if (!detail) return;
    if (files.length === 0) {
      setError('ارفع صورة الورقة الأول.');
      return;
    }
    setUploading(true);
    setError('');
    setNotice('');
    try {
      const linked = students.find(student => student.id === studentId);
      const created = await addPaperSubmission({
        exam_id: detail.exam.id,
        student_name: linked?.name || studentName.trim(),
        student_id: studentId || undefined,
        pages: files.map(file => ({ mime: file.mime, data: file.data })),
      });

      const graded = await gradePaperSubmission(created.submission_id);

      setFiles([]);
      setStudentName('');
      setStudentId('');
      setNotice(
        `التصحيح المقترح جاهز: ${graded.proposed.total} من ${graded.proposed.max}. راجعه قبل الاعتماد.`
      );

      await openExam(detail.exam.id);
      await loadExams(true);
      const refreshed = await getPaperExam(detail.exam.id);
      const target = refreshed.submissions.find(
        row => row.id === created.submission_id
      );
      if (target) startReview(target);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'تعذّر رفع الورقة.');
      await openExam(detail.exam.id);
      await loadExams(true);
    } finally {
      setUploading(false);
    }
  };

  const startReview = (submission: PaperSubmission) => {
    const source = submission.final?.answers?.length
      ? submission.final.answers.map(item => ({
          no: item.no,
          student_answer: null,
          awarded: String(item.awarded),
          max: item.max,
          confidence: 1,
          note: item.note || '',
        }))
      : (submission.proposed?.answers || []).map(item => ({
          no: item.no,
          student_answer: item.student_answer,
          awarded: item.awarded === null ? '' : String(item.awarded),
          max: item.max,
          confidence: item.confidence,
          note: item.note || '',
        }));

    setReview({
      submissionId: submission.id,
      studentName: submission.student_name || '',
      pages: submission.pages,
      answers: source,
      locked: submission.status === 'confirmed',
      model: submission.model ?? null,
    });
  };

  const reviewTotal = useMemo(() => {
    if (!review) return 0;
    return review.answers.reduce((sum, item) => {
      const value = Number(item.awarded);
      if (!Number.isFinite(value)) return sum;
      return sum + Math.min(Math.max(value, 0), item.max);
    }, 0);
  }, [review]);

  const reviewMax = useMemo(() => {
    if (!review) return 0;
    return review.answers.reduce((sum, item) => sum + item.max, 0);
  }, [review]);

  const saveReview = async () => {
    if (!review || !detail) return;
    setSaving(true);
    setError('');
    try {
      // An unreadable answer must not disappear from the total: every question
      // in the key is confirmed, and a blank mark is refused rather than
      // quietly counted as zero.
      const missing = review.answers.filter(
        item => String(item.awarded).trim() === ''
      );

      if (missing.length > 0) {
        throw new Error(
          `لسه فيه ${missing.length} سؤال بدون درجة (${missing
            .map(item => item.no)
            .join('، ')}). حدد الدرجة، واكتب 0 لو الطالب مش جاوب.`
        );
      }

      const answers = review.answers.map(item => ({
        no: item.no,
        awarded: Number(item.awarded) || 0,
        max: item.max,
        note: item.note,
      }));

      const result = await confirmPaperSubmission(review.submissionId, answers);
      setNotice(`الدرجة اتعمدت: ${result.score} من ${result.max}.`);
      setReview(null);
      await openExam(detail.exam.id);
      await loadExams(true);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'تعذّر اعتماد الدرجة.');
    } finally {
      setSaving(false);
    }
  };

  const removeExam = async (examId: string) => {
    if (!window.confirm('حذف الامتحان وكل الأوراق المرفوعة عليه؟ مش هينفع نرجّعهم.')) {
      return;
    }
    setError('');
    try {
      await deletePaperExam(examId);
      if (detail?.exam.id === examId) {
        setDetail(null);
        setReview(null);
      }
      await loadExams();
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : 'تعذّر حذف الامتحان.');
    }
  };

  const removeSubmission = async (submissionId: string) => {
    if (!detail) return;
    if (!window.confirm('حذف الورقة دي وصورها؟')) return;
    try {
      await deletePaperSubmission(submissionId);
      if (review?.submissionId === submissionId) setReview(null);
      await openExam(detail.exam.id);
      await loadExams(true);
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : 'تعذّر حذف الورقة.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white">تصحيح الامتحانات الورقية</h2>
          <p className="mt-1 text-sm text-white/50">
            ارفع ورقة الطالب، والذكاء الاصطناعي يقرأ الإجابات ويقترح الدرجات، والمدرّس يراجع ويعتمد.
            الدرجة مبتتحسبش غير بعد الاعتماد.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setShowCreate(value => !value);
            setError('');
          }}
          className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500"
        >
          {showCreate ? <X size={16} /> : <Plus size={16} />}
          {showCreate ? 'إلغاء' : 'امتحان جديد'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-300">
          {notice}
        </div>
      )}

      {showCreate && (
        <Card>
          <h3 className="mb-4 text-base font-bold text-white">امتحان جديد ومفتاح الإجابة</h3>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="block text-sm text-white/60">
              اسم الامتحان
              <input
                className={`${INPUT_CLASS} mt-1`}
                value={title}
                onChange={event => setTitle(event.target.value)}
                placeholder="مثال: امتحان اللغة العربية - شهر نوفمبر"
              />
            </label>
            <label className="block text-sm text-white/60">
              المادة
              <input
                className={`${INPUT_CLASS} mt-1`}
                value={subject}
                onChange={event => setSubject(event.target.value)}
                placeholder="عربي"
              />
            </label>
            <label className="block text-sm text-white/60">
              الصف
              <input
                className={`${INPUT_CLASS} mt-1`}
                value={grade}
                onChange={event => setGrade(event.target.value)}
                placeholder="الصف الرابع"
              />
            </label>
            <label className="block text-sm text-white/60">
              الدرس (اختياري)
              <input
                className={`${INPUT_CLASS} mt-1`}
                value={lesson}
                onChange={event => setLesson(event.target.value)}
                placeholder="اسم الدرس"
              />
            </label>
          </div>

          <div className="mt-4">
            <div className="mb-2 text-sm text-white/60">طريقة استلام الأوراق</div>
            <div className="flex flex-wrap gap-2">
              {(['both', 'scan', 'photo'] as const).map(mode => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setInputMode(mode)}
                  className={
                    inputMode === mode
                      ? 'rounded-lg border border-emerald-500/60 bg-emerald-500/15 px-3 py-2 text-sm text-emerald-300'
                      : 'rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/70 hover:bg-white/10'
                  }
                >
                  {INPUT_MODE_LABEL[mode]}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-white/40">
              ده بيحدد اللي هيظهر للمدرّس في شاشة الرفع، والاتنين شغالين في كل الحالات.
            </p>
          </div>

          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-sm text-white/60">مفتاح الإجابة</div>
              <div className="text-sm text-white/60">
                إجمالي الدرجات: <span className="font-bold text-white">{totalMarks}</span>
              </div>
            </div>

            <div className="mb-1 hidden gap-2 px-2 text-[11px] text-white/35 md:grid md:grid-cols-[40px_1fr_1fr_80px_40px]">
              <div />
              <div>السؤال</div>
              <div>الإجابة النموذجية</div>
              <div>الدرجة</div>
              <div />
            </div>

            <div className="space-y-2">
              {keyRows.map((row, index) => (
                <div
                  key={index}
                  className="grid gap-2 rounded-lg border border-white/10 bg-white/[0.03] p-2 md:grid-cols-[40px_1fr_1fr_80px_40px]"
                >
                  <div className="flex items-center justify-center text-sm text-white/40">
                    {index + 1}
                  </div>
                  <input
                    className={INPUT_CLASS}
                    value={row.question}
                    onChange={event =>
                      setKeyRows(rows =>
                        rows.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, question: event.target.value } : item
                        )
                      )
                    }
                    placeholder="نص السؤال"
                  />
                  <input
                    className={INPUT_CLASS}
                    value={row.answer}
                    onChange={event =>
                      setKeyRows(rows =>
                        rows.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, answer: event.target.value } : item
                        )
                      )
                    }
                    placeholder="الإجابة النموذجية"
                  />
                  <input
                    className={INPUT_CLASS}
                    value={row.max}
                    inputMode="decimal"
                    onChange={event =>
                      setKeyRows(rows =>
                        rows.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, max: event.target.value } : item
                        )
                      )
                    }
                    placeholder="الدرجة"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setKeyRows(rows =>
                        rows.length === 1
                          ? [emptyRow(0)]
                          : rows.filter((_, itemIndex) => itemIndex !== index)
                      )
                    }
                    className="flex items-center justify-center rounded-lg border border-white/10 text-white/50 hover:bg-white/10 hover:text-red-300"
                    aria-label="حذف السؤال"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setKeyRows(rows => [...rows, emptyRow(rows.length)])}
              className="mt-3 flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/70 hover:bg-white/10"
            >
              <Plus size={14} />
              ضيف سؤال
            </button>
          </div>

          <button
            type="button"
            onClick={submitExam}
            disabled={saving}
            className="mt-5 flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <ClipboardCheck size={16} />}
            حفظ الامتحان
          </button>
        </Card>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-16 text-white/50">
          <Loader2 className="animate-spin" size={20} />
        </div>
      ) : exams.length === 0 && !showCreate ? (
        <Card>
          <EmptyState
            icon={<ScanLine size={28} />}
            title="مفيش امتحانات ورقية لسه"
            description="ابدأ بامتحان جديد: اكتب مفتاح الإجابة مرة واحدة، وبعدها ارفع أوراق الطلاب."
          />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {exams.map(exam => (
            <Card
              key={exam.id}
              hover
              onClick={() => openExam(exam.id)}
              className={
                detail?.exam.id === exam.id
                  ? 'border-emerald-500/40'
                  : undefined
              }
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-white">{exam.title}</div>
                  <div className="mt-1 text-xs text-white/40">
                    {[exam.subject, exam.grade].filter(Boolean).join(' · ') || 'بدون مادة'}
                  </div>
                </div>
                <Badge variant="neutral">{exam.total_marks} درجة</Badge>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <span className="rounded-md bg-white/5 px-2 py-1 text-white/60">
                  {exam.submissions_count} ورقة
                </span>
                <span className="rounded-md bg-emerald-500/10 px-2 py-1 text-emerald-300">
                  {exam.confirmed_count} معتمدة
                </span>
                {exam.pending_count > 0 && (
                  <span className="rounded-md bg-amber-500/10 px-2 py-1 text-amber-300">
                    {exam.pending_count} مستنية مراجعة
                  </span>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {detailLoading && (
        <div className="flex items-center justify-center py-10 text-white/50">
          <Loader2 className="animate-spin" size={20} />
        </div>
      )}

      {detail && !detailLoading && (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-white">{detail.exam.title}</h3>
              <div className="mt-1 text-xs text-white/40">
                {[
                  detail.exam.subject,
                  detail.exam.grade,
                  `${detail.exam.total_marks} درجة`,
                  INPUT_MODE_LABEL[detail.exam.input_mode],
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => removeExam(detail.exam.id)}
              className="flex items-center gap-2 rounded-lg border border-red-500/30 px-3 py-2 text-xs text-red-300 hover:bg-red-500/10"
            >
              <Trash2 size={14} />
              حذف الامتحان
            </button>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="text-white/40">
                <tr>
                  <th className="px-2 py-2 font-normal">م</th>
                  <th className="px-2 py-2 font-normal">السؤال</th>
                  <th className="px-2 py-2 font-normal">الإجابة النموذجية</th>
                  <th className="px-2 py-2 font-normal">الدرجة</th>
                </tr>
              </thead>
              <tbody>
                {detail.exam.answer_key.map(item => (
                  <tr key={item.no} className="border-t border-white/5 text-white/70">
                    <td className="px-2 py-2">{item.no}</td>
                    <td className="px-2 py-2">{item.question || '—'}</td>
                    <td className="px-2 py-2">{item.answer || '—'}</td>
                    <td className="px-2 py-2">{item.max}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-4">
            <div className="mb-3 flex items-center gap-2 text-sm font-bold text-white">
              <Upload size={16} />
              ارفع ورقة طالب
            </div>

            <div className="grid gap-3 md:grid-cols-[1fr_1fr]">
              <div className="block text-sm text-white/60">
                الطالب
                <select
                  className={`${INPUT_CLASS} mt-1`}
                  value={studentId}
                  onChange={event => setStudentId(event.target.value)}
                >
                  <option value="">مش في القائمة، اكتب الاسم</option>
                  {students.map(student => (
                    <option key={student.id} value={student.id}>
                      {student.name}
                    </option>
                  ))}
                </select>
                {!studentId && (
                  <input
                    className={`${INPUT_CLASS} mt-2`}
                    value={studentName}
                    onChange={event => setStudentName(event.target.value)}
                    placeholder="اسم الطالب، ولو سيبتها فاضية الاسم يتقري من الورقة"
                  />
                )}
              </div>
              <div className="block text-sm text-white/60">
                الورقة (صور أو PDF، حتى 6 صفحات)
                <input
                  id="paper-pages"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  multiple
                  onChange={event => void handleFiles(event.target.files)}
                  className="hidden"
                />
                <label
                  htmlFor="paper-pages"
                  className="mt-1 flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-white/20 bg-[#1c1c1c] px-3 py-2 text-sm text-white/70 hover:border-emerald-500/50 hover:text-white"
                >
                  <FileImage size={16} />
                  {files.length > 0
                    ? `${files.length} صفحة جاهزة، دوس لتغييرها`
                    : 'اختار صور الورقة'}
                </label>
              </div>
            </div>

            <p className="mt-2 text-xs text-white/40">
              من الاسكانر اختار PDF أو JPG، والاتنين بيشتغلوا. من الموبايل صوّر الورقة على نور
              كافي وبخط واضح. لو الـPDF فيه صفحات كتير، أول 6 صفحات هي اللي تترفع.
            </p>

            {files.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {files.map((file, index) => (
                  <div
                    key={index}
                    className="relative h-24 w-20 overflow-hidden rounded-lg border border-white/10"
                  >
                    <img src={file.preview} alt={`صفحة ${index + 1}`} className="h-full w-full object-cover" />
                    <span className="absolute bottom-0 right-0 bg-black/70 px-1 text-[10px] text-white">
                      {index + 1}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={uploadAndGrade}
              disabled={uploading || files.length === 0}
              className="mt-4 flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              {uploading ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Sparkles size={16} />
              )}
              {uploading ? 'بيقرأ الورقة ويصحح...' : 'ارفع وصحّح'}
            </button>
            {uploading && (
              <p className="mt-2 text-xs text-white/40">
                قراءة خط اليد بتاخد من 10 لـ 30 ثانية للورقة.
              </p>
            )}
          </div>

          <div className="mt-6">
            <div className="mb-2 text-sm font-bold text-white">أوراق الطلاب</div>
            {detail.submissions.length === 0 ? (
              <p className="text-sm text-white/40">مفيش أوراق مرفوعة على الامتحان ده.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-right text-xs">
                  <thead className="text-white/40">
                    <tr>
                      <th className="px-2 py-2 font-normal">الطالب</th>
                      <th className="px-2 py-2 font-normal">الحالة</th>
                      <th className="px-2 py-2 font-normal">الدرجة</th>
                      <th className="px-2 py-2 font-normal">مراجعة</th>
                      <th className="px-2 py-2 font-normal">حذف</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.submissions.map(submission => {
                      const meta = STATUS_META[submission.status];
                      return (
                        <tr key={submission.id} className="border-t border-white/5">
                          <td className="px-2 py-2 text-white/80">
                            {submission.student_name || 'بدون اسم'}
                          </td>
                          <td className="px-2 py-2">
                            <Badge variant={meta.variant}>{meta.label}</Badge>
                          </td>
                          <td className="px-2 py-2 text-white/70">
                            {submission.score !== null
                              ? `${submission.score} / ${submission.total_marks ?? '—'}`
                              : submission.proposed
                                ? `مقترح ${submission.proposed.total} / ${submission.proposed.max}`
                                : '—'}
                          </td>
                          <td className="px-2 py-2">
                            <button
                              type="button"
                              onClick={() => startReview(submission)}
                              disabled={!submission.proposed && !submission.final}
                              className="flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-white/70 hover:bg-white/10 disabled:opacity-30"
                            >
                              <ChevronLeft size={12} />
                              {submission.status === 'confirmed' ? 'عرض' : 'مراجعة'}
                            </button>
                          </td>
                          <td className="px-2 py-2">
                            <button
                              type="button"
                              onClick={() => void removeSubmission(submission.id)}
                              className="rounded-md border border-white/10 px-2 py-1 text-white/40 hover:bg-red-500/10 hover:text-red-300"
                              aria-label="حذف الورقة"
                            >
                              <Trash2 size={12} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {review && (
            <div className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/[0.04] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <FileImage size={16} />
                  مراجعة ورقة {review.studentName || 'طالب بدون اسم'}
                </div>
                <div className="text-right text-sm text-white/70">
                  المجموع: <span className="font-bold text-white">{reviewTotal}</span> من {reviewMax}
                  {review.model && (
                    <div className="mt-1 text-[11px] text-white/30">
                      قُرئت بواسطة {review.model}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                <div className="space-y-2">
                  {review.pages.map(page => (
                    <div key={page.page_no} className="overflow-hidden rounded-lg border border-white/10">
                      {page.url ? (
                        <img
                          src={page.url}
                          alt={`صفحة ${page.page_no}`}
                          className="w-full object-contain"
                        />
                      ) : (
                        <div className="p-6 text-center text-xs text-white/40">
                          مش قادر أعرض صورة الصفحة {page.page_no}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="space-y-2">
                  {review.answers.map((item, index) => {
                    const lowConfidence = item.confidence < 0.6;
                    return (
                      <div
                        key={item.no}
                        className={
                          lowConfidence && !review.locked
                            ? 'rounded-lg border border-amber-500/30 bg-amber-500/5 p-3'
                            : 'rounded-lg border border-white/10 bg-white/[0.02] p-3'
                        }
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="text-xs text-white/50">سؤال {item.no}</div>
                          <div className="flex items-center gap-2 text-[10px] text-white/40">
                            {lowConfidence && (
                              <span className="flex items-center gap-1 text-amber-300">
                                <AlertTriangle size={11} />
                                ثقة {Math.round(item.confidence * 100)}%
                              </span>
                            )}
                            {!lowConfidence && (
                              <span className="flex items-center gap-1 text-emerald-300">
                                <CheckCircle2 size={11} />
                                ثقة {Math.round(item.confidence * 100)}%
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="mt-1 text-sm text-white/80">
                          {item.student_answer || (
                            <span className="text-white/30">مفيش إجابة مقروءة</span>
                          )}
                        </div>

                        {item.note && (
                          <div className="mt-1 text-[11px] text-amber-300/80">{item.note}</div>
                        )}

                        <div className="mt-2 flex items-center gap-2">
                          <input
                            dir="ltr"
                            className={`${INPUT_CLASS} max-w-[90px] text-center`}
                            value={item.awarded}
                            inputMode="decimal"
                            disabled={review.locked}
                            onChange={event =>
                              setReview(current => {
                                if (!current) return current;
                                const answers = [...current.answers];
                                answers[index] = {
                                  ...answers[index],
                                  awarded: event.target.value,
                                };
                                return { ...current, answers };
                              })
                            }
                            placeholder="الدرجة"
                          />
                          <span className="text-xs text-white/40">من {item.max}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {!review.locked && (
                  <button
                    type="button"
                    onClick={saveReview}
                    disabled={saving}
                    className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {saving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                    اعتماد الدرجة
                  </button>
                )}
                {review.locked && (
                  <span className="text-xs text-emerald-300">
                    الورقة دي معتمدة. الدرجة متسجلة على الطالب.
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setReview(null)}
                  className="rounded-lg border border-white/10 px-4 py-2 text-sm text-white/60 hover:bg-white/10"
                >
                  إغلاق
                </button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
