import { humanError } from '@/lib/errors';
import { studentAccountRequest } from '@/lib/studentAuth';

import { useState, useEffect } from 'react';
import {
  ArrowLeft,
  GraduationCap,
  Globe,
  ChevronLeft,
  Sparkles,
  Loader2,
  Users,
  Presentation,
  Building2,
  ArrowRight,
  Zap,
} from 'lucide-react';
import type { Role } from '@/types';
import { useLang } from '@/lib/i18n';
import {
  fetchCurricula,
  fetchCurriculumGrades,
  createStudent,
  type CurriculumRow,
  type CurriculumGradeRow,
} from '@/lib/db';
import { Logo } from '@/components/Logo';
import { supabase } from '@/lib/supabase';

interface SmartPortalProps {
  onChoose: (role: Role, entityId?: string) => void;
  onBack: () => void;
}

type Step = 'welcome' | 'student-onboard' | 'parent-onboard';

export function SmartPortal({ onChoose, onBack }: SmartPortalProps) {
  const { t, lang, setLang } = useLang();

  const [step, setStep] = useState<Step>('welcome');
  const [curricula, setCurricula] = useState<CurriculumRow[]>([]);
  const [curriculumGrades, setCurriculumGrades] = useState<CurriculumGradeRow[]>([]);
  const [loadingCurricula, setLoadingCurricula] = useState(false);
  const [loadingGrades, setLoadingGrades] = useState(false);

  const [studentName, setStudentName] = useState('');
  const [studentStage, setStudentStage] = useState('');
  const [studentGrade, setStudentGrade] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [selectedCurriculumId, setSelectedCurriculumId] = useState<string | null>(null);
  const [selectedCurriculumName, setSelectedCurriculumName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [claimCode, setClaimCode] = useState('');
  const [guardianConsent, setGuardianConsent] = useState(false);

  useEffect(() => {
    void studentAccountRequest('current').then(student => {
      if (student?.id) onChoose('student', student.id);
    }).catch(() => { /* Claim and registration show actionable errors on submit. */ });
  }, []);

  async function handleClaim() {
    setSubmitting(true); setError('');
    try {
      const student = await studentAccountRequest('claim', { code: claimCode.trim() });
      localStorage.setItem('current_student_id', student.id);
      onChoose('student', student.id);
    } catch (e) { setError(humanError(e, 'تعذّر الدخول.')); }
    finally { setSubmitting(false); }
  }

  useEffect(() => {
    let cancelled = false;

    async function loadCurricula() {
      setLoadingCurricula(true);

      try {
        const rows = await fetchCurricula();

        // Hide curricula that have no active grades: a student cannot finish
        // registration with them. Rows stay in the database, nothing is deleted.
        let visibleRows = rows;
        try {
          const { data: gradeRows, error: gradeError } = await supabase
            .from('curriculum_grades')
            .select('curriculum_id')
            .eq('is_active', true);
          if (!gradeError && gradeRows) {
            const withGrades = new Set(gradeRows.map((g) => g.curriculum_id));
            const filtered = rows.filter((c) => withGrades.has(c.id));
            if (filtered.length > 0) visibleRows = filtered;
          }
        } catch (gradeErr) {
          console.error('Could not check curriculum grades:', gradeErr);
        }

        if (!cancelled) {
          setCurricula(visibleRows);
        }
      } catch (err) {
        console.error('Failed to load curricula:', err);

        if (!cancelled) {
          setError(
            lang === 'ar'
              ? 'حصل خطأ أثناء تحميل المناهج الدراسية.'
              : 'Failed to load curricula.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingCurricula(false);
        }
      }
    }

    void loadCurricula();

    return () => {
      cancelled = true;
    };
  }, [lang]);

  const stageOptions = Array.from(
    new Map(
      curriculumGrades.map((grade) => [
        grade.stage,
        {
          value: grade.stage,
          ar: getStageLabel(grade.stage, 'ar'),
          en: getStageLabel(grade.stage, 'en'),
        },
      ])
    ).values()
  );

  const gradeOptions = curriculumGrades.filter(
    (grade) => grade.stage === studentStage
  );

  useEffect(() => {
    const curriculumId = selectedCurriculumId;

    if (curriculumId === null || curriculumId === '') {
      setCurriculumGrades([]);
      setStudentStage('');
      setStudentGrade('');
      setLoadingGrades(false);
      return;
    }

    let cancelled = false;

    async function loadGrades(curriculumId: string) {
      setLoadingGrades(true);
      setCurriculumGrades([]);
      setStudentStage('');
      setStudentGrade('');
      setError('');

      try {
        const grades = await fetchCurriculumGrades(curriculumId);

        if (cancelled) {
          return;
        }

        setCurriculumGrades(grades);

        if (grades.length > 0) {
          setStudentStage(grades[0].stage);
          setStudentGrade(grades[0].grade_code);
        } else {
          setError(
            lang === 'ar'
              ? 'المنهج ده مفيش له صفوف دراسية مسجلة حاليًا.'
              : 'No grades are configured for this curriculum.'
          );
        }
      } catch (err) {
        console.error('Failed to load curriculum grades:', err);

        if (!cancelled) {
          setCurriculumGrades([]);
          setStudentStage('');
          setStudentGrade('');
          setError(
            lang === 'ar'
              ? 'حصل خطأ أثناء تحميل الصفوف الدراسية.'
              : 'Failed to load curriculum grades.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingGrades(false);
        }
      }
    }

    void loadGrades(curriculumId);

    return () => {
      cancelled = true;
    };
  }, [selectedCurriculumId, lang]);

  useEffect(() => {
    const validGrades = curriculumGrades.filter(
      (grade) => grade.stage === studentStage
    );

    if (!validGrades.some((grade) => grade.grade_code === studentGrade)) {
      setStudentGrade(validGrades[0]?.grade_code ?? '');
    }
  }, [studentStage, curriculumGrades, studentGrade]);

  const handleStudentSubmit = async () => {
    setError('');

    const curriculumId = selectedCurriculumId;

    if (!curriculumId) {
      setError(
        lang === 'ar'
          ? 'من فضلك اختار المنهج الدراسي الأول.'
          : 'Please select a curriculum first.'
      );
      return;
    }

    if (!studentName.trim() || !parentPhone.trim()) {
      setError(t.nameRequired);
      return;
    }

    if (loadingGrades) {
      setError(
        lang === 'ar'
          ? 'استنى لحد ما الصفوف الدراسية تتحمّل.'
          : 'Please wait for the available grades to load.'
      );
      return;
    }

    // The server refuses a signup without the guardian's consent, so say so
    // here instead of sending the form and showing a generic failure.
    if (!guardianConsent) {
      setError(
        lang === 'ar'
          ? 'لازم توافق على تسجيل بيانات الطالب الأول (المربع اللي تحت).'
          : "Please agree to the student's data consent first."
      );
      return;
    }

    const selectedGrade = curriculumGrades.find(
      (grade) =>
        grade.stage === studentStage &&
        grade.grade_code === studentGrade
    );

    if (!selectedGrade) {
      setError(
        lang === 'ar'
          ? 'مفيش صف دراسي متاح في المنهج ده دلوقتي. جرّب منهج تاني أو كلّم الدعم.'
          : 'No valid grade is available for this curriculum. Check the grades in the database.'
      );
      return;
    }

    setSubmitting(true);

    const gradeLabel =
      lang === 'ar'
        ? selectedGrade.grade_name_ar || selectedGrade.grade_name
        : selectedGrade.grade_name || selectedGrade.grade_name_ar;

    try {
      const createdStudent = await createStudent({
        guardianConsent,
        name: studentName.trim(),
        grade: gradeLabel,
        stage: selectedGrade.stage,
        grade_code: selectedGrade.grade_code,
        school_id: null,
        school_name: '',
        curriculum_id: curriculumId,
        curriculum_name: selectedCurriculumName,
        parent_name: parentName.trim(),
        parent_phone: parentPhone.trim(),
        parent_email: parentEmail.trim(),
        student_phone: studentPhone.trim(),
        student_email: studentEmail.trim(),
      });

      if (!createdStudent?.id) {
        setError(t.registrationError);
        return;
      }

      const realStudentId = createdStudent.id;

      localStorage.setItem('current_student_id', realStudentId);

      onChoose('student', realStudentId);
    } catch (registrationErr) {
      console.error('Student registration failed:', registrationErr);

      // Show what the server actually said. A generic "try again" hides a
      // missing consent, a busy hour, or a grade that is not open.
      const message =
        registrationErr instanceof Error && registrationErr.message.trim()
          ? registrationErr.message.trim()
          : t.registrationError;

      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0a0a0a] p-4">
      <button
        onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
        className="fixed top-4 right-4 z-50 flex items-center gap-1.5 rounded-xl border border-[#2a2a2a] bg-[#141414] px-4 py-2.5 text-sm font-medium text-neutral-300 transition hover:border-white hover:text-white"
      >
        <Globe size={16} /> {lang === 'ar' ? 'English' : 'العربية'}
      </button>

      <div className="w-full max-w-lg">
        <div className="mb-8 text-center">
          <div className="mb-6 flex justify-center">
            <Logo size={56} />
          </div>
          <h1 className="text-2xl font-bold text-white">{t.portalTitle}</h1>
          <p className="text-sm text-neutral-400 mt-2">{t.portalSubtitle}</p>
        </div>

        {/* Step: Welcome */}
        {step === 'welcome' && (
          <div className="animate-fade-in space-y-4">
            <div className="flex gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-black">
                <Sparkles size={18} />
              </div>
              <div className="rounded-2xl rounded-tr-sm border border-[#2a2a2a] bg-[#141414] p-4">
                <p className="text-sm text-neutral-200 leading-relaxed">
                  {lang === 'ar'
                    ? 'أهلاً بيك! أنا Your prime — مدرّسك الشخصي الذكي. عشان أقدر أساعدك صح، محتاج أعرف إنت مين. اختار اللي يناسبك تحت.'
                    : "Welcome! I'm Your prime — your personal AI tutor. To help you the right way, I need to know who you are. Choose what fits you below."}
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-[#2a2a2a] bg-[#141414] p-5 space-y-3">
              <h3 className="text-base font-bold text-white">عندك حساب؟ ادخل بكود الإدارة</h3>
              <p className="text-xs text-neutral-400">على نفس الجهاز هتدخل تلقائيًا. لو غيرت الجهاز أو مسحت بيانات المتصفح، اطلب كود جديد من الإدارة. تقدّمك محفوظ.</p>
              <input aria-label="كود دخول الطالب" value={claimCode} onChange={e => setClaimCode(e.target.value)} className="w-full rounded-xl border border-[#2a2a2a] bg-[#0f0f0f] px-4 py-3 text-sm text-white" />
              <button disabled={submitting || !claimCode.trim()} onClick={() => void handleClaim()} className="btn-primary w-full text-xs">{submitting ? 'جارٍ الدخول...' : 'دخول حسابي'}</button>
              {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
            </div>
            <div className="space-y-3 pt-2">
              <button
                onClick={() => setStep('student-onboard')}
                className="group flex w-full items-center gap-4 rounded-2xl border border-[#2a2a2a] bg-gradient-to-l from-[#141414] to-[#0f0f0f] p-5 text-right transition hover:border-white hover:from-[#1a1a1a]"
              >
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-neutral-800 text-white transition group-hover:bg-white group-hover:text-black">
                  <GraduationCap size={26} />
                </div>
                <div className="flex-1">
                  <h3 className="text-base font-bold text-white">{t.newStudent}</h3>
                  <p className="text-xs text-neutral-400 mt-1">{t.newStudentDesc}</p>
                </div>
                {lang === 'ar' ? (
                  <ArrowLeft size={20} className="text-neutral-600 group-hover:text-white transition" />
                ) : (
                  <ArrowRight size={20} className="text-neutral-600 group-hover:text-white transition" />
                )}
              </button>

              <button
                onClick={() => setStep('parent-onboard')}
                className="group flex w-full items-center gap-4 rounded-2xl border border-[#2a2a2a] bg-gradient-to-l from-[#141414] to-[#0f0f0f] p-5 text-right transition hover:border-white hover:from-[#1a1a1a]"
              >
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-neutral-800 text-white transition group-hover:bg-white group-hover:text-black">
                  <Users size={26} />
                </div>
                <div className="flex-1">
                  <h3 className="text-base font-bold text-white">{t.parent}</h3>
                  <p className="text-xs text-neutral-400 mt-1">{t.parentDesc}</p>
                </div>
                {lang === 'ar' ? (
                  <ArrowLeft size={20} className="text-neutral-600 group-hover:text-white transition" />
                ) : (
                  <ArrowRight size={20} className="text-neutral-600 group-hover:text-white transition" />
                )}
              </button>

              <button
                onClick={() => onChoose('school')}
                className="group flex w-full items-center gap-4 rounded-2xl border border-[#2a2a2a] bg-gradient-to-l from-[#141414] to-[#0f0f0f] p-5 text-right transition hover:border-white hover:from-[#1a1a1a]"
              >
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-neutral-800 text-white transition group-hover:bg-white group-hover:text-black">
                  <Building2 size={26} />
                </div>
                <div className="flex-1">
                  <h3 className="text-base font-bold text-white">{lang === 'ar' ? 'أنا مدرسة' : "I'm a school"}</h3>
                  <p className="text-xs text-neutral-400 mt-1">
                    {lang === 'ar'
                      ? 'ادخل بإيميل المدرسة اللي الشركة سجّلته.'
                      : 'Sign in with the school email registered for you.'}
                  </p>
                </div>
                {lang === 'ar' ? (
                  <ArrowLeft size={20} className="text-neutral-600 group-hover:text-white transition" />
                ) : (
                  <ArrowRight size={20} className="text-neutral-600 group-hover:text-white transition" />
                )}
              </button>

              <button
                onClick={() => onChoose('teacher')}
                className="group flex w-full items-center gap-4 rounded-2xl border border-[#2a2a2a] bg-gradient-to-l from-[#141414] to-[#0f0f0f] p-5 text-right transition hover:border-white hover:from-[#1a1a1a]"
              >
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-neutral-800 text-white transition group-hover:bg-white group-hover:text-black">
                  <Presentation size={26} />
                </div>
                <div className="flex-1">
                  <h3 className="text-base font-bold text-white">{lang === 'ar' ? 'أنا مدرّس' : "I'm a teacher"}</h3>
                  <p className="text-xs text-neutral-400 mt-1">
                    {lang === 'ar'
                      ? 'ادخل بإيميل المدرسة اللي الإدارة سجّلتك بيه.'
                      : 'Sign in with the school email your admin registered.'}
                  </p>
                </div>
                {lang === 'ar' ? (
                  <ArrowLeft size={20} className="text-neutral-600 group-hover:text-white transition" />
                ) : (
                  <ArrowRight size={20} className="text-neutral-600 group-hover:text-white transition" />
                )}
              </button>
            </div>

            <button
              onClick={onBack}
              className="mx-auto flex items-center gap-2 text-sm text-neutral-400 hover:text-white transition pt-2"
            >
              <Globe size={16} /> {t.backToHome}
            </button>
          </div>
        )}

        {/* Step: Student Onboarding */}
        {step === 'student-onboard' && (
          <div className="animate-fade-in space-y-4">
            <div className="rounded-2xl border border-[#2a2a2a] bg-[#141414] p-6">
              <div className="flex gap-3 mb-5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-black">
                  <GraduationCap size={18} />
                </div>
                <div className="rounded-2xl rounded-tr-sm border border-[#2a2a2a] bg-[#0f0f0f] p-3">
                  <p className="text-sm text-neutral-200">
                    {lang === 'ar'
                      ? 'تمام! عشان أقدر أذاكر معاك صح، محتاج أعرف شوية حاجات عنك. مفيش حاجة هتاخد وقت.'
                      : "Great! To study with you properly, I need to know a few things about you. This won't take long."}
                  </p>
                </div>
              </div>

              {/* Curriculum selection */}
              <div className="mb-4">
                <p className="text-xs text-neutral-400 mb-2">{t.selectCurriculum}</p>
                <div className="flex flex-wrap gap-2">
                  {curricula.map((curriculum) => (
                    <button
                      key={curriculum.id}
                      type="button"
                      onClick={() => {
                        setSelectedCurriculumId(curriculum.id);
                        setSelectedCurriculumName(curriculum.name_ar || curriculum.name);
                        setError('');
                      }}
                      className={`rounded-lg border px-3 py-2 text-xs transition ${
                        selectedCurriculumId === curriculum.id
                          ? 'border-white bg-[#1a1a1a] text-white'
                          : 'border-[#2a2a2a] bg-[#0f0f0f] text-neutral-400 hover:border-[#444]'
                      }`}
                    >
                      {lang === 'ar'
                        ? curriculum.name_ar || curriculum.name
                        : curriculum.name}
                    </button>
                  ))}

                  {loadingCurricula && (
                    <p className="text-xs text-neutral-500">{t.loading}</p>
                  )}

                  {!loadingCurricula && curricula.length === 0 && (
                    <p className="text-xs text-neutral-500">
                      {lang === 'ar'
                        ? 'مفيش مناهج متاحة حاليًا.'
                        : 'No curricula are currently available.'}
                    </p>
                  )}
                </div>
              </div>

              {/* Form fields */}
              <div className="space-y-3">
                <FormField
                  label={t.studentName}
                  value={studentName}
                  onChange={setStudentName}
                  placeholder={lang === 'ar' ? 'أحمد محمد' : 'Ahmed Mohamed'}
                />

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-neutral-400 mb-1.5 block">
                      {lang === 'ar' ? 'المرحلة الدراسية' : 'School stage'}
                    </label>
                    <select
                      value={studentStage}
                      onChange={(event) => {
                        setStudentStage(event.target.value);
                        setError('');
                      }}
                      disabled={
                        !selectedCurriculumId ||
                        loadingGrades ||
                        stageOptions.length === 0
                      }
                      className="w-full rounded-xl border border-[#2a2a2a] bg-[#0f0f0f] px-4 py-3 text-sm text-white focus:outline-none focus:border-[#555] disabled:opacity-50"
                    >
                      {stageOptions.length === 0 && (
                        <option value="">
                          {loadingGrades
                            ? lang === 'ar'
                              ? 'جارٍ تحميل المراحل...'
                              : 'Loading stages...'
                            : lang === 'ar'
                              ? 'اختار المنهج الأول'
                              : 'Select curriculum first'}
                        </option>
                      )}

                      {stageOptions.map((stage) => (
                        <option key={stage.value} value={stage.value}>
                          {lang === 'ar' ? stage.ar : stage.en}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-xs text-neutral-400 mb-1.5 block">
                      {t.grade}
                    </label>
                    <select
                      value={studentGrade}
                      onChange={(event) => {
                        setStudentGrade(event.target.value);
                        setError('');
                      }}
                      disabled={
                        !studentStage ||
                        loadingGrades ||
                        gradeOptions.length === 0
                      }
                      className="w-full rounded-xl border border-[#2a2a2a] bg-[#0f0f0f] px-4 py-3 text-sm text-white focus:outline-none focus:border-[#555] disabled:opacity-50"
                    >
                      {loadingGrades && (
                        <option value="">
                          {lang === 'ar'
                            ? 'جارٍ تحميل الصفوف...'
                            : 'Loading grades...'}
                        </option>
                      )}

                      {!loadingGrades && gradeOptions.length === 0 && (
                        <option value="">
                          {lang === 'ar'
                            ? 'مفيش صفوف متاحة'
                            : 'No grades available'}
                        </option>
                      )}

                      {gradeOptions.map((grade) => (
                        <option key={grade.id} value={grade.grade_code}>
                          {lang === 'ar'
                            ? grade.grade_name_ar || grade.grade_name
                            : grade.grade_name || grade.grade_name_ar}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <FormField
                    label={t.studentPhone}
                    value={studentPhone}
                    onChange={setStudentPhone}
                    placeholder="010xxxxxxxx"
                  />
                  <FormField
                    label={t.studentEmail}
                    value={studentEmail}
                    onChange={setStudentEmail}
                    placeholder="student@email.com"
                  />
                </div>

                <div className="pt-2 border-t border-[#2a2a2a]">
                  <p className="text-xs text-neutral-500 mb-3">{t.parentInfo}</p>
                  <FormField
                    label={t.parentName}
                    value={parentName}
                    onChange={setParentName}
                    placeholder={lang === 'ar' ? 'محمد عبد الرحمن' : 'Mohamed Abdelrahman'}
                  />
                  <div className="grid grid-cols-2 gap-3 mt-3">
                    <FormField
                      label={t.parentPhone}
                      value={parentPhone}
                      onChange={setParentPhone}
                      placeholder="010xxxxxxxx"
                      required
                    />
                    <FormField
                      label={t.parentEmail}
                      value={parentEmail}
                      onChange={setParentEmail}
                      placeholder="parent@email.com"
                    />
                  </div>
                </div>
              </div>

              <label className="flex gap-2 text-xs text-neutral-300 leading-6 mt-4">
                <input type="checkbox" checked={guardianConsent} onChange={event => setGuardianConsent(event.target.checked)} />
                <span>أنا ولي الأمر أو عندي موافقته على تسجيل بيانات الطالب واستخدام الذكاء الاصطناعي، وقرأت <a href="/privacy" className="underline">الخصوصية</a> و<a href="/terms" className="underline">الشروط</a>.</span>
              </label>

              {error && (
                <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/5 px-4 py-3 text-sm text-red-400">
                  {error}
                </div>
              )}

              <button
                onClick={handleStudentSubmit}
                disabled={
                  submitting ||
                  loadingGrades ||
                  loadingCurricula ||
                  !guardianConsent
                }
                className="btn-primary w-full mt-5 disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Zap size={16} />
                )}
                {submitting ? t.registering : t.startStudying}
              </button>
            </div>

            <BackButton onClick={() => setStep('welcome')} label={t.back} />
          </div>
        )}

        {/* Step: Parent Onboard */}
        {step === 'parent-onboard' && (
          <div className="animate-fade-in space-y-4">
            <div className="rounded-2xl border border-[#2a2a2a] bg-[#141414] p-6">
              <div className="flex gap-3 mb-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-black">
                  <Users size={18} />
                </div>
                <div className="rounded-2xl rounded-tr-sm border border-[#2a2a2a] bg-[#0f0f0f] p-3">
                  <p className="text-sm text-neutral-200">
                    {lang === 'ar'
                      ? 'أهلاً بيك! تقدر تتابع تقدّم ابنك وتشوف تقاريره مباشرة. ادخل دلوقتي.'
                      : "Welcome! You can track your child's progress and view their reports directly. Enter now."}
                  </p>
                </div>
              </div>

              <button
                onClick={() => onChoose('parent')}
                className="btn-primary w-full text-xs"
              >
                {t.enterDirectly}
                {lang === 'ar' ? (
                  <ArrowLeft size={14} />
                ) : (
                  <ArrowRight size={14} />
                )}
              </button>
            </div>

            <BackButton onClick={() => setStep('welcome')} label={t.back} />
          </div>
        )}
      </div>
    </div>
  );
}

function getStageLabel(
  stage: string,
  language: 'ar' | 'en'
): string {
  const normalized = stage.trim().toLowerCase();

  const labels: Record<string, { ar: string; en: string }> = {
    primary: { ar: 'ابتدائي', en: 'Primary' },
    preparatory: { ar: 'إعدادي', en: 'Preparatory' },
    secondary: { ar: 'ثانوي', en: 'Secondary' },
    kindergarten: { ar: 'رياض أطفال', en: 'Kindergarten' },
    kg: { ar: 'رياض أطفال', en: 'Kindergarten' },
    early_years: { ar: 'السنوات المبكرة', en: 'Early Years' },
    lower_secondary: { ar: 'إعدادي', en: 'Lower Secondary' },
    middle: { ar: 'متوسط', en: 'Middle School' },
    middle_school: { ar: 'متوسط', en: 'Middle School' },
    upper_secondary: { ar: 'ثانوي', en: 'Upper Secondary' },
    pyp: { ar: 'المرحلة الابتدائية (PYP)', en: 'Primary Years (PYP)' },
    myp: { ar: 'المرحلة المتوسطة (MYP)', en: 'Middle Years (MYP)' },
    dp: { ar: 'الدبلومة (DP)', en: 'Diploma Programme (DP)' },
  };

  if (labels[normalized]) {
    return labels[normalized][language];
  }

  const readable = normalized
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase());

  return readable;
}

function FormField({
  label,
  value,
  onChange,
  placeholder,
  required,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <div>
      <label className="text-xs text-neutral-400 mb-1.5 block">
        {label} {required && <span className="text-red-400">*</span>}
      </label>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="w-full rounded-xl border border-[#2a2a2a] bg-[#0f0f0f] px-4 py-3 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-[#555]"
      />
    </div>
  );
}

function BackButton({
  onClick,
  label,
}: {
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      className="mx-auto flex items-center gap-2 text-sm text-neutral-400 hover:text-white transition"
    >
      <ChevronLeft size={16} /> {label}
    </button>
  );
}
