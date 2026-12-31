
import { useState, useEffect } from 'react';
import {
  Star,
  AlertCircle,
  Lock,
  CheckCircle2,
  Play,
  Loader2,
  Brain,
  BookOpen,
} from 'lucide-react';

import { Card, ProgressBar, Badge } from '@/components/ui';
import { SUBJECT_META } from '@/data/subjects';
import { cn } from '@/lib/utils';

import {
  fetchStudentById,
  fetchCurriculumSubjects,
  fetchLessonMastery,
  computeSubjectRealStats,
  type LessonMasteryRow,
  type StudentRow,
  type CurriculumSubjectRow,
} from '@/lib/db';
import { fetchStudentExamData } from '@/lib/studentCurriculum';

interface StudentProgressProps {
  studentId?: string;
  onNavigate?: (page: string) => void;
}

export function StudentProgress({
  studentId,
  onNavigate,
}: StudentProgressProps) {
  const storedId =
    typeof window !== 'undefined'
      ? localStorage.getItem('current_student_id')
      : null;

  // No hardcoded fallback student ID.
  const activeStudentId = studentId || storedId || '';

  const [student, setStudent] = useState<StudentRow | null>(null);
  const [mastery, setMastery] = useState<LessonMasteryRow[]>([]);
  const [curriculumSubjects, setCurriculumSubjects] = useState<CurriculumSubjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  // A slow first read must never look like a page that never loads: the count
  // says what is happening, and ten seconds is the point where it stops being
  // patient and offers the student a way to try again.
  const [timedOut, setTimedOut] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    setTimedOut(false);
    const guard = setTimeout(() => {
      if (isMounted) setTimedOut(true);
    }, 10000);

    const clearStudentData = () => {
      setStudent(null);
      setMastery([]);
      setCurriculumSubjects([]);
      setSelectedSubject('');
    };

    const loadStudentProgress = async () => {
      setLoading(true);

      // Do not load any student data without a real student ID.
      if (!activeStudentId) {
        clearStudentData();

        if (isMounted) {
          setLoading(false);
        }

        return;
      }

      try {
        // First, verify that this student actually exists.
        const s = await fetchStudentById(activeStudentId);

        if (!isMounted) return;

        if (!s) {
          clearStudentData();
          return;
        }

        // Load progress only after confirming the student.
        // Real progress comes from lesson_mastery, written by actual exam
        // activity. fetchStudentExamData also creates the student's lesson
        // rows from their curriculum the first time (idempotent upsert).
        let m: LessonMasteryRow[] = [];
        try {
          const examData = await fetchStudentExamData(activeStudentId);
          m = examData?.masteryRows ?? [];
        } catch (error) {
          console.warn('Lesson mastery setup failed, reading existing rows:', error);
          m = await fetchLessonMastery(activeStudentId);
        }

        let subjects: CurriculumSubjectRow[] = [];

        // Load subjects only for this student's exact curriculum, stage, and grade.
        // If any value is missing, do not show subjects from other grades.
        if (s.curriculum_id && s.stage && s.grade_code) {
          try {
            subjects = await fetchCurriculumSubjects(
              s.curriculum_id,
              s.stage,
              s.grade_code
            );
          } catch (error) {
            console.warn(
              'StudentProgress curriculum subjects warning:',
              error
            );
          }
        }

        if (!isMounted) return;

        setStudent(s);
        setMastery(m);
        setCurriculumSubjects(subjects);

        setSelectedSubject((current) =>
          subjects.some((subject) => subject.subject_key === current)
            ? current
            : subjects[0]?.subject_key || ''
        );
      } catch (error) {
        console.error('StudentProgress loading error:', error);

        if (!isMounted) return;

        clearStudentData();
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadStudentProgress();

    return () => {
      isMounted = false;
      clearTimeout(guard);
    };
  }, [activeStudentId, reloadKey]);


  if (loading && !timedOut) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20">
        <Loader2 size={24} className="animate-spin text-neutral-500" />
        <p className="text-xs text-neutral-400">بنجهّز تقدمك من منهجك…</p>
      </div>
    );
  }

  if (loading && timedOut) {
    return (
      <Card>
        <div className="py-10 text-center">
          <AlertCircle size={32} className="mx-auto mb-3 text-amber-400" />
          <h3 className="font-bold text-white">تحميل تقدّمك بياخد وقت أطول من المعتاد</h3>
          <p className="mt-2 text-sm text-neutral-400">
            البيانات لسه مجتش. جرّب تاني، ولو المشكلة كررت كلّم الإدارة.
          </p>
          <button
            onClick={() => {
              setTimedOut(false);
              setLoading(true);
              setReloadKey(key => key + 1);
            }}
            className="mt-4 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black"
          >
            جرّب تاني
          </button>
        </div>
      </Card>
    );
  }

  // No student session or no matching student record.
  if (!activeStudentId || !student) {
    return (
      <Card>
        <div className="py-10 text-center">
          <BookOpen size={32} className="mx-auto mb-3 text-neutral-500" />

          <h3 className="font-bold text-white">
            بيانات الطالب غير متاحة
          </h3>

          <p className="mt-2 text-sm text-neutral-400">
            سجّل الدخول بحساب الطالب لعرض تقدمك الدراسي.
          </p>
        </div>
      </Card>
    );
  }

  const studentName = student.name || 'طالب';
  const studentGrade = student.grade || 'الصف الدراسي';

  const subjectsList = curriculumSubjects;

  const visibleSubjectKeys = new Set(
    subjectsList.map((subject) => subject.subject_key)
  );

  const subjectsWithLessons = subjectsList.filter((subject) =>
    mastery.some((row) => row.subject === subject.subject_key)
  );

  const overallMastery =
    subjectsWithLessons.length > 0
      ? Math.round(
          subjectsWithLessons.reduce(
            (acc, subject) =>
              acc +
              computeSubjectRealStats(mastery, subject.subject_key)
                .masteryPercent,
            0
          ) / subjectsWithLessons.length
        )
      : 0;

  const selectedSubjectRow = subjectsList.find(
    (subject) => subject.subject_key === selectedSubject
  );

  const subjectMastery = selectedSubject
    ? mastery.filter((row) => row.subject === selectedSubject)
    : [];

  const getSubjectMeta = (
    subjectKey: string,
    subjectNameAr?: string,
    subjectName?: string
  ) => {
    const knownMeta =
      SUBJECT_META[subjectKey as keyof typeof SUBJECT_META];

    return {
      labelAr:
        subjectNameAr ||
        subjectName ||
        knownMeta?.labelAr ||
        subjectKey,
      accent: knownMeta?.accent || '#34d399',
      accentSoft:
        knownMeta?.accentSoft || 'rgba(52, 211, 153, 0.15)',
      icon: knownMeta?.icon || BookOpen,
    };
  };

  const activeMeta = selectedSubjectRow
    ? getSubjectMeta(
        selectedSubjectRow.subject_key,
        selectedSubjectRow.subject_name_ar,
        selectedSubjectRow.subject_name
      )
    : {
        labelAr: 'مفيش مادة محددة',
        accent: '#34d399',
        accentSoft: 'rgba(52, 211, 153, 0.15)',
        icon: BookOpen,
      };

  const ActiveIcon = activeMeta.icon;

  const completedCount = subjectMastery.filter(
    (m) => m.mastery >= 100 && m.exam_passed
  ).length;

  const totalCount = subjectMastery.length;

  const subjectPct =
    totalCount > 0
      ? Math.round((completedCount / totalCount) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Overall */}
      <Card className="bg-gradient-to-br from-[#181818] to-[#141414]">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-white">
              تقدمك العام
            </h2>

            <p className="text-sm text-neutral-400 mt-1">
              {studentName} — {studentGrade}
            </p>
          </div>

          <div className="text-left">
            <p className="text-4xl font-bold text-white">
              {overallMastery}%
            </p>

            <p className="text-xs text-green-400 mt-1">
              بداية موفقة هذا الشهر
            </p>
          </div>
        </div>

        <div className="mt-6">
          <ProgressBar value={overallMastery} showLabel />
        </div>
      </Card>

      {/* Subject breakdown: only subjects configured by the admin for this student's grade */}
      {subjectsList.length === 0 ? (
        <Card>
          <div className="py-8 text-center">
            <BookOpen
              size={30}
              className="mx-auto mb-3 text-neutral-500"
            />

            <h3 className="font-bold text-white">
              لا توجد مواد دراسية متاحة حاليًا
            </h3>

            <p className="mt-2 text-sm text-neutral-400">
              لم يضف المسؤول مواد للمنهج والصف الدراسي الخاصين بك حتى الآن.
            </p>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {subjectsList.map((subject) => {
            const subjKey = subject.subject_key;
            const realStats = computeSubjectRealStats(mastery, subjKey);

            const meta = getSubjectMeta(
              subjKey,
              subject.subject_name_ar,
              subject.subject_name
            );

            const Icon = meta.icon;

            const subjLessons = mastery.filter(
              (m) => m.subject === subjKey
            );

            const subjCompleted = subjLessons.filter(
              (m) => m.mastery >= 100 && m.exam_passed
            ).length;

            const subjTotal = subjLessons.length;

            const masteryVal = realStats.masteryPercent;
            const examsTaken = realStats.examsTaken;
            const lessonsCompletedCount = realStats.lessonsCompleted;
            const strengths = realStats.strengths;
            const weaknesses = realStats.weaknesses;

            return (
              <Card key={subjKey}>
                <div className="mb-4 flex items-center gap-3">
                  <div
                    className="flex h-11 w-11 items-center justify-center rounded-xl"
                    style={{
                      background: meta.accentSoft,
                      color: meta.accent,
                    }}
                  >
                    <Icon size={20} />
                  </div>

                  <div className="flex-1">
                    <h3 className="font-bold text-white">
                      {meta.labelAr}
                    </h3>

                    <p className="text-xs text-neutral-500">
                      {subjTotal > 0
                        ? `${examsTaken} امتحان — ${lessonsCompletedCount} درس مكتمل`
                        : 'لا توجد دروس متاحة لهذه المادة حتى الآن'}
                    </p>
                  </div>

                  <span className="text-2xl font-bold text-white">
                    {subjTotal > 0 ? `${masteryVal}%` : '—'}
                  </span>
                </div>

                {subjTotal > 0 && (
                  <ProgressBar
                    value={masteryVal}
                    color={meta.accent}
                    className="mb-4"
                  />
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="mb-2 flex items-center gap-1 text-xs font-medium text-green-400">
                      <Star size={12} />
                      نقاط القوة
                    </p>

                    <div className="flex flex-wrap gap-1.5">
                      {strengths.length > 0 ? (
                        strengths.map((s) => (
                          <Badge
                            key={s}
                            variant="success"
                            className="text-[10px]"
                          >
                            {s}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-[10px] text-neutral-500">
                          جارٍ التقييم...
                        </span>
                      )}
                    </div>
                  </div>

                  <div>
                    <p className="mb-2 flex items-center gap-1 text-xs font-medium text-amber-400">
                      <AlertCircle size={12} />
                      يحتاج تركيز
                    </p>

                    <div className="flex flex-wrap gap-1.5">
                      {weaknesses.length > 0 ? (
                        weaknesses.map((w) => (
                          <Badge
                            key={w}
                            variant="warning"
                            className="text-[10px]"
                          >
                            {w}
                          </Badge>
                        ))
                      ) : (
                        <span className="text-[10px] text-neutral-500">
                          لا توجد نقاط ضعف بعد
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between rounded-lg bg-[#0f0f0f] px-3 py-2">
                  <span className="text-[10px] text-neutral-500">
                    دروس مكتملة
                  </span>

                  <span className="text-xs font-bold text-white">
                    {subjTotal > 0 ? `${subjCompleted}/${subjTotal}` : 'لا توجد دروس'}
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Lesson Progression */}
      <Card>
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Brain size={18} className="text-emerald-400" />

            <h3 className="font-bold text-white">
              مسار الدروس
            </h3>
          </div>

          <span className="text-xs text-neutral-400">
            لازم تكمّل الدرس الحالي 100% وتمتحن كويس علشان يفتح اللي بعده
          </span>
        </div>

        {/* Subject tabs */}
        {subjectsList.length === 0 ? (
          <p className="py-8 text-center text-sm text-neutral-400">
            مسار الدروس غير متاح حاليًا؛ لم تتم إضافة مواد لهذا الصف بعد.
          </p>
        ) : (
          <>
            <div className="mb-5 flex flex-wrap gap-2">
              {subjectsList.map((subject) => {
                const subjKey = subject.subject_key;

                const meta = getSubjectMeta(
                  subjKey,
                  subject.subject_name_ar,
                  subject.subject_name
                );

                const isActive = selectedSubject === subjKey;

                return (
                  <button
                    key={subjKey}
                    onClick={() => setSelectedSubject(subjKey)}
                    className={cn(
                      'flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition',
                      isActive
                        ? 'text-white'
                        : 'text-neutral-500 hover:text-neutral-300'
                    )}
                    style={
                      isActive
                        ? {
                            background: meta.accent + '15',
                            color: meta.accent,
                            border: `1px solid ${meta.accent}30`,
                          }
                        : {
                            border: '1px solid #2a2a2a',
                          }
                    }
                  >
                    <meta.icon size={14} />
                    {meta.labelAr}
                  </button>
                );
              })}
            </div>

            {/* Subject progress bar */}
            <div className="mb-5 rounded-xl border border-[#2a2a2a] bg-[#0f0f0f] p-4">
              <div className="flex items-center gap-3 mb-3">
                <div
                  className="flex h-10 w-10 items-center justify-center rounded-lg"
                  style={{
                    background: activeMeta.accent + '20',
                    color: activeMeta.accent,
                  }}
                >
                  <ActiveIcon size={18} />
                </div>

                <div className="flex-1">
                  <p className="text-sm font-bold text-white">
                    {activeMeta.labelAr}
                  </p>

                  <p className="text-xs text-neutral-500">
                    {totalCount > 0
                      ? `${completedCount} من ${totalCount} دروس مكتملة`
                      : 'لا توجد دروس متاحة لهذه المادة حتى الآن'}
                  </p>
                </div>

                {totalCount > 0 && (
                  <span
                    className="text-2xl font-bold"
                    style={{ color: activeMeta.accent }}
                  >
                    {subjectPct}%
                  </span>
                )}
              </div>

              {totalCount > 0 && (
                <ProgressBar
                  value={subjectPct}
                  color={activeMeta.accent}
                />
              )}
            </div>

            {/* Lesson path */}
            <div className="space-y-2">
              {subjectMastery.map((lesson, i) => {
                const isComplete =
                  lesson.mastery >= 100 && lesson.exam_passed;

                const isLocked = !lesson.unlocked;

                const isInProgress =
                  lesson.unlocked && !isComplete;

                const isNext =
                  isInProgress &&
                  subjectMastery.findIndex(
                    (m) =>
                      m.unlocked &&
                      !(m.mastery >= 100 && m.exam_passed)
                  ) === i;

                return (
                  <div
                    key={lesson.id}
                    className={cn(
                      'relative rounded-xl border p-4 transition',
                      isLocked &&
                        'border-[#222] bg-[#0a0a0a] opacity-70',
                      isComplete &&
                        'border-emerald-500/20 bg-emerald-500/5',
                      isInProgress &&
                        'border-[#2a2a2a] bg-[#141414] hover:border-[#444]'
                    )}
                  >
                    <div className="flex items-center gap-4">
                      <div
                        className={cn(
                          'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                          isComplete &&
                            'bg-emerald-500/15 text-emerald-400',
                          isLocked &&
                            'bg-neutral-800/50 text-neutral-600',
                          isInProgress && 'text-white'
                        )}
                        style={
                          isInProgress
                            ? {
                                background: activeMeta.accent + '20',
                                color: activeMeta.accent,
                              }
                            : undefined
                        }
                      >
                        {isLocked ? (
                          <Lock size={18} />
                        ) : isComplete ? (
                          <CheckCircle2 size={18} />
                        ) : updatingId === lesson.id ? (
                          <Loader2
                            size={18}
                            className="animate-spin"
                          />
                        ) : (
                          <Play size={18} />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p
                            className={cn(
                              'text-sm font-medium',
                              isLocked
                                ? 'text-neutral-600'
                                : 'text-white'
                            )}
                          >
                            {lesson.lesson_title}
                          </p>

                          {isComplete && (
                            <Badge
                              variant="success"
                              className="text-[9px] shrink-0"
                            >
                              <CheckCircle2 size={10} />
                              مكتمل
                            </Badge>
                          )}

                          {isNext && (
                            <Badge
                              variant="info"
                              className="text-[9px] shrink-0"
                            >
                              الدرس الحالي
                            </Badge>
                          )}

                          {isLocked && (
                            <Badge
                              variant="neutral"
                              className="text-[9px] shrink-0"
                            >
                              <Lock size={10} />
                              مقفل
                            </Badge>
                          )}
                        </div>

                        {!isLocked && (
                          <div className="mt-2 flex items-center gap-3">
                            <div className="flex-1 max-w-xs">
                              <div className="h-1.5 rounded-full bg-neutral-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full transition-all"
                                  style={{
                                    width: `${lesson.mastery}%`,
                                    background: isComplete
                                      ? '#10b981'
                                      : activeMeta.accent,
                                  }}
                                />
                              </div>
                            </div>

                            <span className="text-[10px] text-neutral-500">
                              {lesson.mastery}%
                            </span>

                            {lesson.exam_score !== null && (
                              <span
                                className={cn(
                                  'text-[10px]',
                                  lesson.exam_passed
                                    ? 'text-emerald-400'
                                    : 'text-red-400'
                                )}
                              >
                                امتحان: {lesson.exam_score}
                              </span>
                            )}
                          </div>
                        )}

                        {isLocked && (
                          <p className="text-[10px] text-neutral-600 mt-1">
                            يفتح لما تكمّل الدرس اللي قبله بنجاح 100% وتمتحن كويس
                          </p>
                        )}
                      </div>

                      {isNext && !isComplete && (
                        <button
                          onClick={() => onNavigate?.('exams')}
                          className="btn-primary text-xs whitespace-nowrap shrink-0"
                        >
                          <Play size={12} />
                          ادرس وامتحن
                        </button>
                      )}

                      {isComplete && (
                        <button className="btn-secondary text-xs whitespace-nowrap shrink-0">
                          <Play size={12} />
                          مراجعة
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {subjectMastery.length === 0 && (
                <p className="py-8 text-center text-sm text-neutral-500">
                  لم تتم إضافة دروس لهذه المادة حتى الآن.
                </p>
              )}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
