
import { useState, useEffect } from 'react';
import {
  Flame,
  Target,
  Clock,
  TrendingUp,
  MessageSquare,
  Video,
  Sparkles,
  ChevronLeft,
  CheckCircle2,
  Circle,
  Brain,
  Send,
  Loader2,
  Sun,
  GraduationCap,
  Lock,
  CreditCard,
  X,
  BookOpen,
} from 'lucide-react';

import {
  Card,
  StatCard,
  Badge,
  ProgressBar,
  Avatar,
} from '@/components/ui';

import { SUBJECT_META } from '@/data/subjects';
import { CurriculumSelector } from '@/components/CurriculumSelector';
import { ParentCodeCard } from '@/components/ParentCodeCard';
import type { StudentPageProps } from './types';
import { fetchStudentExamData } from '@/lib/studentCurriculum';
import { cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';

import {
  fetchStudentById,
  fetchLessonMastery,
  type LessonMasteryRow,
  computeSubjectRealStats,
  fetchStudentSchedule,
  fetchCurriculumSubjects,
  updateScheduleSlotStatus,
  fetchStudentRecommendations,
  fetchSubscriptionSettings,
  isTrialExpired,
  getTrialDaysLeft,
  type StudentRow,
  type ScheduleSlotRow,
  type SummerCourseRecommendation,
  type SubscriptionSettingsRow,
  type CurriculumSubjectRow,
} from '@/lib/db';


// A student row can carry an explicit stage and grade code, or only the Arabic
// grade name. Neither is written back: this only decides which subjects to read.
function resolvePlacement(student: {
  stage?: string | null;
  grade_code?: string | null;
  grade?: string | null;
}): { stage?: string; gradeCode?: string } {
  if (student.stage && student.grade_code) {
    return { stage: student.stage, gradeCode: student.grade_code };
  }

  const text = String(student.grade || '').replace(/\s+/g, ' ').trim();
  const digits: Record<string, string> = {
    'الأول': '1', 'الاول': '1', 'الثاني': '2', 'الثانى': '2', 'الثالث': '3',
    'الرابع': '4', 'الخامس': '5', 'السادس': '6',
  };

  let stage = '';
  if (/الابتدائي|ابتدائي/.test(text)) stage = 'primary';
  else if (/الإعدادي|الاعدادي|إعدادي|اعدادي/.test(text)) stage = 'preparatory';
  else if (/الثانوي|ثانوي/.test(text)) stage = 'secondary';

  const word = Object.keys(digits).find(key => text.includes(`الصف ${key}`) || text.includes(` ${key} `));
  const number = text.match(/الصف\s*(\d)/)?.[1] || (word ? digits[word] : '');

  if (!stage || !number) return {};
  return { stage, gradeCode: `${stage}_${number}` };
}

// The ministry curriculum is the one imported with source = 'ministry'.
async function fetchMinistryCurriculumId(): Promise<string | null> {
  const { data } = await supabase
    .from('curricula')
    .select('id')
    .eq('source', 'ministry')
    .limit(1)
    .maybeSingle();
  return (data?.id as string) || null;
}

export function StudentDashboard({
  studentId,
  onNavigate,
}: StudentPageProps & { studentId?: string }) {
  const storedStudentId =
    typeof window !== 'undefined'
      ? localStorage.getItem('current_student_id')
      : null;

  // Never use a demo or hardcoded student ID.
  const activeStudentId = studentId || storedStudentId || '';

  const [student, setStudent] = useState<StudentRow | null>(null);
  const [masteryRows, setMasteryRows] = useState<LessonMasteryRow[]>([]);
  const [schedule, setSchedule] = useState<ScheduleSlotRow[]>([]);
  const [courses, setCourses] = useState<SummerCourseRecommendation[]>([]);
  const [subSettings, setSubSettings] =
    useState<SubscriptionSettingsRow | null>(null);
  const [curriculumSubjects, setCurriculumSubjects] = useState<
    CurriculumSubjectRow[]
  >([]);

  const [loading, setLoading] = useState(true);
  // Same rule as the other student pages: say what is loading, and after ten
  // seconds stop looking patient and offer a way to try again.
  const [timedOut, setTimedOut] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [updatingSlotId, setUpdatingSlotId] = useState<string | null>(null);
  const [showSuggestion, setShowSuggestion] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setTimedOut(false);
    const guard = setTimeout(() => {
      if (!cancelled) setTimedOut(true);
    }, 10000);

    const clearStudentData = () => {
      setStudent(null);
      setMasteryRows([]);
      setSchedule([]);
      setCourses([]);
      setSubSettings(null);
      setCurriculumSubjects([]);
    };

    const loadDashboard = async () => {
      setLoading(true);

      // Do not request any student-related data without a real student ID.
      if (!activeStudentId) {
        clearStudentData();

        if (!cancelled) {
          setLoading(false);
        }

        return;
      }

      try {
        // Verify the student before loading any associated information.
        const s = await fetchStudentById(activeStudentId);

        if (cancelled) return;

        if (!s) {
          clearStudentData();
          return;
        }

        // Load the verified student's data.
        const [p, sch, c, ss] = await Promise.all([
          fetchStudentExamData(activeStudentId)
            .then((examData) => examData?.masteryRows ?? [])
            .catch((error) => {
              console.warn('Lesson mastery setup failed, reading existing rows:', error);
              return fetchLessonMastery(activeStudentId);
            }),
          fetchStudentSchedule(activeStudentId),
          fetchStudentRecommendations(activeStudentId),
          fetchSubscriptionSettings(),
        ]);

        // Two curricula can hold this student's subjects: the one the student is
        // registered on, and the ministry curriculum that is imported in bulk.
        // Either one alone is enough; a failure in one must not empty the screen.
        const placement = resolvePlacement(s);

        const loadSubjects = async (curriculumId?: string | null) => {
          if (!curriculumId) return [] as CurriculumSubjectRow[];
          try {
            return await fetchCurriculumSubjects(
              curriculumId,
              placement.stage,
              placement.gradeCode
            );
          } catch (error) {
            console.error('StudentDashboard curriculum subjects error:', error);
            return [] as CurriculumSubjectRow[];
          }
        };

        const [ownSubjects, ministrySubjects] = await Promise.all([
          loadSubjects(s.curriculum_id),
          loadSubjects(await fetchMinistryCurriculumId()),
        ]);

        const byKey = new Map<string, CurriculumSubjectRow>();
        for (const subject of ownSubjects) byKey.set(subject.subject_key, subject);
        for (const subject of ministrySubjects) {
          // The ministry row wins: it is the one carrying the imported units.
          byKey.set(subject.subject_key, subject);
        }
        const subjects = Array.from(byKey.values());

        if (cancelled) return;

        setStudent(s);
        setMasteryRows(p);
        setSchedule(sch);
        setCourses(c.filter((r) => r.status === 'confirmed'));
        setSubSettings(ss);
        setCurriculumSubjects(subjects);
      } catch (error) {
        console.error('StudentDashboard loading error:', error);

        if (cancelled) return;

        clearStudentData();
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    loadDashboard();

    return () => {
      cancelled = true;
      clearTimeout(guard);
    };
  }, [activeStudentId, reloadKey]);

  const toggleSlotStatus = async (slot: ScheduleSlotRow) => {
    if (!activeStudentId || !student) return;

    setUpdatingSlotId(slot.id);

    try {
      const newStatus =
        slot.status === 'done' ? 'upcoming' : 'done';

      const ok = await updateScheduleSlotStatus(slot.id, newStatus);

      if (ok) {
        setSchedule((prev) =>
          prev.map((s) =>
            s.id === slot.id ? { ...s, status: newStatus } : s
          )
        );
      }
    } catch (error) {
      console.error('StudentDashboard schedule update error:', error);
    } finally {
      setUpdatingSlotId(null);
    }
  };

  if (loading && !timedOut) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20">
        <Loader2 size={24} className="animate-spin text-neutral-500" />
        <p className="text-xs text-neutral-400">بنجهّز صفحتك من منهجك…</p>
      </div>
    );
  }

  if (loading && timedOut) {
    return (
      <Card>
        <div className="py-10 text-center">
          <p className="font-bold text-white">تحميل صفحتك بياخد وقت أطول من المعتاد</p>
          <p className="mt-2 text-sm text-neutral-400">جرّب تاني، ولو المشكلة كررت كلّم الإدارة.</p>
          <button
            onClick={() => { setTimedOut(false); setLoading(true); setReloadKey(k => k + 1); }}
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
          <GraduationCap
            size={34}
            className="mx-auto mb-3 text-neutral-500"
          />

          <h2 className="font-bold text-white">
            بيانات الطالب غير متاحة
          </h2>

          <p className="mt-2 text-sm text-neutral-400">
            سجّل الدخول بحساب الطالب لعرض لوحة التحكم الخاصة بك.
          </p>
        </div>
      </Card>
    );
  }

  // Use verified student data only.
  const studentData = student;

  const studentName = studentData.name || 'طالب';
  const studentGrade = studentData.grade || 'الصف الدراسي';
  const studentSchool = studentData.school_name || '—';
  const studentAvatar =
    studentData.avatar || studentName.trim().charAt(0) || 'ط';

  // Do not invent learning statistics when the database has no value.
  const streakDays = studentData.streak_days ?? 0;
  const weeklyGoal = studentData.weekly_goal ?? 0;
  const weeklyProgress = studentData.weekly_progress ?? 0;
  const lastActive = studentData.last_active || '—';

  // A subject is visible only when it exists in the student's active curriculum grade.
  const allowedSubjectKeys = new Set(
    curriculumSubjects.map((subject) => subject.subject_key)
  );

  const realStatsFor = (subjectKey: string) =>
    computeSubjectRealStats(masteryRows, subjectKey);

  const visibleMasteryRows = masteryRows.filter((item) =>
    allowedSubjectKeys.has(item.subject)
  );

  const getSubjectDisplay = (subjectKey: string) => {
    const curriculumSubject = curriculumSubjects.find(
      (subject) => subject.subject_key === subjectKey
    );

    const predefinedMeta =
      SUBJECT_META[subjectKey as keyof typeof SUBJECT_META];

    if (predefinedMeta) {
      return {
        ...predefinedMeta,
        labelAr:
          curriculumSubject?.subject_name_ar ||
          curriculumSubject?.subject_name ||
          predefinedMeta.labelAr,
      };
    }

    return {
      labelAr:
        curriculumSubject?.subject_name_ar ||
        curriculumSubject?.subject_name ||
        subjectKey,
      icon: BookOpen,
      accent: '#a3a3a3',
      accentSoft: 'rgba(163, 163, 163, 0.15)',
    };
  };

  const subjectsWithLessons = curriculumSubjects.filter(
    (subject) =>
      masteryRows.some((row) => row.subject === subject.subject_key)
  );

  const avgMastery =
    subjectsWithLessons.length > 0
      ? Math.round(
          subjectsWithLessons.reduce(
            (sum, subject) =>
              sum + realStatsFor(subject.subject_key).masteryPercent,
            0
          ) / subjectsWithLessons.length
        )
      : 0;



  // Only show schedule entries belonging to allowed curriculum subjects.
  const scheduleData = schedule.filter((slot) =>
    allowedSubjectKeys.has(slot.subject)
  );

  const doneSlots = scheduleData.filter(
    (s) => s.status === 'done'
  ).length;

  // Calculate learning hours based on completed sessions.
  const totalLearningHours = ((doneSlots * 25) / 60).toFixed(1);

  const totalSlots = scheduleData.length;

  // Subscription enforcement for the verified student.
  const subStatus = studentData.subscription_status ?? 'trial';
  const subEndDate = studentData.subscription_end_date;

  const expired = isTrialExpired({
    subscription_status: subStatus,
    subscription_end_date: subEndDate ?? null,
  });

  const daysLeft = getTrialDaysLeft({
    subscription_end_date: subEndDate ?? null,
  });

  const trialSubjects = studentData.trial_subjects ?? null;
  const isTrial = subStatus === 'trial' && !expired;

  if (expired) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Card className="max-w-md text-center p-8">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-neutral-800">
            <Lock size={28} className="text-neutral-400" />
          </div>

          <h2 className="text-lg font-bold text-white mb-2">
            انتهت فترة التجربة
          </h2>

          <p className="text-sm text-neutral-400 mb-6 leading-relaxed">
            فترتك التجريبية خلصت. اشترك دلوقتي علشان تكمّل مذاكرة وتفتح كل المواد.
            النظام متاح فوراً بعد الاشتراك.
          </p>

          <button
            onClick={() => onNavigate('progress')}
            className="btn-primary w-full flex items-center justify-center gap-2"
          >
            <CreditCard size={18} />
            اشترك الآن
          </button>

          <p className="text-[10px] text-neutral-600 mt-4">
            {subSettings?.renewal_mode === 'auto'
              ? 'النظام في وضع التجديد التلقائي'
              : 'تواصل مع المدير للتفعيل'}
          </p>
        </Card>
      </div>
    );
  }

  const confirmedCourses = courses.flatMap((r) =>
    r.courses.map((c) => ({
      ...c,
      recId: r.id,
      studentName: r.student_name,
    }))
  );

  return (
    <div className="space-y-6">
      {/* Trial banner */}
      {isTrial && (
        <Card className="border-amber-500/30 bg-gradient-to-br from-amber-500/10 to-[#141414]">
          <div className="flex items-center gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/20">
              <Clock size={20} className="text-amber-400" />
            </div>

            <div className="flex-1">
              <p className="text-sm font-bold text-white">
                فترة تجريبية — باقي {daysLeft} يوم
              </p>

              <p className="text-xs text-neutral-400 mt-0.5">
                المواد المتاحة:{' '}
                {trialSubjects
                  ? curriculumSubjects
                      .filter((subject) =>
                        trialSubjects.includes(subject.subject_key)
                      )
                      .map(
                        (subject) =>
                          subject.subject_name_ar || subject.subject_name
                      )
                      .join('، ') || 'لم تتم إضافة مواد متاحة حتى الآن'
                  : curriculumSubjects.length > 0
                    ? curriculumSubjects
                        .map(
                          (subject) =>
                            subject.subject_name_ar || subject.subject_name
                        )
                        .join('، ')
                    : 'مفيش مواد مضافة للصف الدراسي بتاعك لسه'}
              </p>
            </div>

            <button
              onClick={() => onNavigate('progress')}
              className="btn-secondary text-xs hidden sm:flex"
            >
              اشترك الآن
            </button>
          </div>
        </Card>
      )}

      {/* Greeting */}
      <Card className="border-[#2a2a2a] bg-gradient-to-br from-[#181818] to-[#141414]">
        <div className="flex items-center gap-4">
          <Avatar initials={studentAvatar} size="lg" />

          <div>
            <h2 className="text-xl font-bold text-white">
              أهلاً، {studentName}
            </h2>

            <p className="text-sm text-neutral-400 mt-1">
              {studentData.school_name ? `${studentGrade} — ${studentData.school_name}` : studentGrade}
            </p>
          </div>

          <div className="mr-auto flex flex-col items-end gap-2">
            <Badge variant="warning">
              <Flame size={12} /> {streakDays} يوم متتالي
            </Badge>

            <span className="text-xs text-neutral-500">
              {lastActive}
            </span>
          </div>
        </div>
      </Card>

      {/* Curriculum Selector */}
      <CurriculumSelector
        studentId={activeStudentId}
        currentCurriculumId={studentData.curriculum_id}
        onCurriculumUpdated={(updatedName) => {
          console.log('تم تحديث المنهج إلى:', updatedName);
        }}
      />

      <ParentCodeCard />

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
        <StatCard
          label="الهدف الأسبوعي"
          value={`${weeklyProgress}/${weeklyGoal}`}
          icon={<Target size={20} />}
          change={`متبقي ${Math.max(0, weeklyGoal - weeklyProgress)} جلسات`}
          trend="up"
        />

        <StatCard
          label="أيام الموالاة"
          value={streakDays}
          icon={<Flame size={20} />}
          change="استمرار متواصل"
          trend="up"
        />

        <StatCard
          label="جلسات مكتملة"
          value={doneSlots}
          icon={<Clock size={20} />}
          change={`${totalLearningHours} ساعة تعلم`}
          trend="up"
        />

        <StatCard
          label="معدل التقدم"
          value={`${avgMastery}%`}
          icon={<TrendingUp size={20} />}
          change="تحسن مستمر"
          trend="up"
        />
      </div>

      {/* Quick actions */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card
          hover
          onClick={() => onNavigate('chat')}
          className="flex items-center gap-4"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-black">
            <MessageSquare size={22} />
          </div>

          <div>
            <h3 className="font-semibold text-white">
              مدرّسي الشخصي
            </h3>
            <p className="text-xs text-neutral-400">
              اكتب أو اسأل بصوتك
            </p>
          </div>

          <ChevronLeft
            size={20}
            className="mr-auto text-neutral-500"
          />
        </Card>

        <Card
          hover
          onClick={() => onNavigate('sessions')}
          className="flex items-center gap-4"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-800 text-white">
            <Video size={22} />
          </div>

          <div>
            <h3 className="font-semibold text-white">
              ابدأ جلسة
            </h3>
            <p className="text-xs text-neutral-400">
              جلسة تفاعلية كاملة
            </p>
          </div>

          <ChevronLeft
            size={20}
            className="mr-auto text-neutral-500"
          />
        </Card>

        <Card
          hover
          onClick={() => onNavigate('progress')}
          className="flex items-center gap-4"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-800 text-white">
            <TrendingUp size={22} />
          </div>

          <div>
            <h3 className="font-semibold text-white">
              شوف تقدمك
            </h3>
            <p className="text-xs text-neutral-400">
              تحليل أدائك
            </p>
          </div>

          <ChevronLeft
            size={20}
            className="mr-auto text-neutral-500"
          />
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        {/* Upcoming sessions */}
        <Card className="md:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-bold text-white">
              الجلسات والدروس القادمة
            </h3>

            <button
              onClick={() => onNavigate('sessions')}
              className="text-xs text-neutral-400 hover:text-white"
            >
              عرض الكل
            </button>
          </div>

          <div className="space-y-3">
            {scheduleData
              .filter((s) => s.status === 'upcoming')
              .slice(0, 4)
              .map((slot) => {
                const meta = getSubjectDisplay(slot.subject);
                const Icon = meta.icon;

                return (
                  <div
                    key={slot.id}
                    className="flex items-center gap-4 rounded-xl border border-[#2a2a2a] bg-[#141414] p-4 hover:border-[#444] transition"
                  >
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
                      <h4 className="text-sm font-semibold text-white">
                        {slot.topic}
                      </h4>

                      <p className="text-xs text-neutral-400 mt-0.5">
                        {meta.labelAr} — {slot.duration_minutes} دقيقة
                      </p>
                    </div>

                    <div className="text-left">
                      <p className="text-xs text-neutral-300">
                        {slot.day_name}
                      </p>

                      <p className="text-xs text-neutral-500">
                        {slot.scheduled_time}
                      </p>
                    </div>

                    <Badge variant="info">مجدولة</Badge>
                  </div>
                );
              })}

            {scheduleData.filter((s) => s.status === 'upcoming').length ===
              0 && (
              <p className="py-8 text-center text-sm text-neutral-500">
                مفيش جلسات مجدولة حالياً
              </p>
            )}
          </div>
        </Card>

        {/* Notifications */}
        <Card>
          <h3 className="mb-4 font-bold text-white">
            الإشعارات
          </h3>

          <div className="py-8 text-center">
            <Send
              size={24}
              className="mx-auto mb-3 text-neutral-600"
            />

            <p className="text-sm text-neutral-400">
              لا توجد إشعارات لعرضها حاليًا.
            </p>
          </div>
        </Card>
      </div>

      {/* Progress overview */}
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-bold text-white">
            تقدمك في المواد
          </h3>

          <button
            onClick={() => onNavigate('progress')}
            className="text-xs text-neutral-400 hover:text-white"
          >
            تفاصيل أكثر
          </button>
        </div>

        {curriculumSubjects.length === 0 ? (
          <p className="py-8 text-center text-sm text-neutral-500">
            مفيش مواد مضافة للمنهج والصف الدراسي بتاعك لسه. هتظهر هنا بعد ما الأدمن يضيف المواد.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {curriculumSubjects.map((subject) => {
              const realStats = realStatsFor(subject.subject_key);

              const meta = getSubjectDisplay(subject.subject_key);
              const Icon = meta.icon;

              const masteryValue = realStats.masteryPercent;
              const examsTaken = realStats.examsTaken;
              const lessonsCompleted = realStats.lessonsCompleted;

              return (
                <div
                  key={subject.id}
                  className="rounded-xl border border-[#2a2a2a] bg-[#141414] p-4"
                >
                  <div className="mb-3 flex items-center gap-3">
                    <div
                      className="flex h-9 w-9 items-center justify-center rounded-lg"
                      style={{
                        background: meta.accentSoft,
                        color: meta.accent,
                      }}
                    >
                      <Icon size={18} />
                    </div>

                    <div>
                      <h4 className="text-sm font-semibold text-white">
                        {meta.labelAr}
                      </h4>

                      <p className="text-xs text-neutral-500">
                        {examsTaken} امتحان — {lessonsCompleted} درس مكتمل
                      </p>
                    </div>

                    <span className="mr-auto text-2xl font-bold text-white">
                      {masteryValue}%
                    </span>
                  </div>

                  <ProgressBar
                    value={masteryValue}
                    color={meta.accent}
                  />

                  {realStats.weaknesses.length > 0 && (
                      <p className="text-[10px] text-neutral-500 mt-2 flex items-center gap-1">
                        <Target
                          size={10}
                          className="text-amber-400"
                        />
                        محتاج شغل على:{' '}
                        {realStats.weaknesses.join('، ')}
                      </p>
                    )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Study schedule */}
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Brain size={18} className="text-emerald-400" />
            <h3 className="font-bold text-white">
              جدول مذاكرتك هذا الأسبوع
            </h3>
          </div>

          <span className="text-xs text-neutral-400 flex items-center gap-1">
            <Sparkles size={12} className="text-emerald-400" />
            جدول تلقائي — النظام عمله علشانك
          </span>
        </div>

        <p className="text-xs text-neutral-500 mb-4">
          النظام بيبني الجدول ده تلقائياً بناء على منهجك ومستواك — مش محتاج تحدد أوقات بنفسك. بيبعتولك تذكير قبل كل جلسة، ولي ولي الأمر كمان بيوصله الجدول. اضغط على أي خانة علشان تعلمها كمكتملة.
        </p>

        {scheduleData.length > 0 ? (
          <div className="space-y-2">
            {scheduleData.map((slot) => {
              const meta = getSubjectDisplay(slot.subject);
              const Icon = meta.icon;

              const typeLabels: Record<string, string> = {
                review: 'مراجعة',
                new: 'درس جديد',
                practice: 'تدريب',
                'exam-prep': 'استعداد امتحان',
              };

              const typeColors: Record<string, string> = {
                review: 'bg-blue-500/10 text-blue-400',
                new: 'bg-emerald-500/10 text-emerald-400',
                practice: 'bg-amber-500/10 text-amber-400',
                'exam-prep': 'bg-red-500/10 text-red-400',
              };

              return (
                <button
                  key={slot.id}
                  onClick={() => toggleSlotStatus(slot)}
                  disabled={updatingSlotId === slot.id}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl border p-3 transition text-right',
                    slot.status === 'done'
                      ? 'border-[#2a2a2a] bg-[#0f0f0f] opacity-60'
                      : 'border-[#2a2a2a] bg-[#141414] hover:border-[#444]'
                  )}
                >
                  <div className="flex flex-col items-center gap-0.5 w-14 shrink-0">
                    <span className="text-xs font-bold text-white">
                      {slot.day_name}
                    </span>

                    <span className="text-[10px] text-neutral-500">
                      {slot.scheduled_time}
                    </span>
                  </div>

                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                    style={{
                      background: meta.accentSoft,
                      color: meta.accent,
                    }}
                  >
                    <Icon size={16} />
                  </div>

                  <div className="flex-1 min-w-0">
                    <p
                      className={cn(
                        'text-sm',
                        slot.status === 'done'
                          ? 'text-neutral-500 line-through'
                          : 'text-white'
                      )}
                    >
                      {slot.topic}
                    </p>

                    <div className="flex items-center gap-2 mt-0.5">
                      <span
                        className={cn(
                          'text-[10px] px-1.5 py-0.5 rounded',
                          typeColors[slot.slot_type] ||
                            'bg-neutral-800 text-neutral-400'
                        )}
                      >
                        {typeLabels[slot.slot_type] ?? slot.slot_type}
                      </span>

                      <span className="text-[10px] text-neutral-500">
                        {slot.duration_minutes} دقيقة
                      </span>
                    </div>
                  </div>

                  {updatingSlotId === slot.id ? (
                    <Loader2
                      size={18}
                      className="text-neutral-500 shrink-0 animate-spin"
                    />
                  ) : slot.status === 'done' ? (
                    <CheckCircle2
                      size={18}
                      className="text-emerald-400 shrink-0"
                    />
                  ) : (
                    <Circle
                      size={18}
                      className="text-neutral-600 shrink-0"
                    />
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-neutral-500">
            {curriculumSubjects.length === 0
              ? 'مفيش مواد مضافة للمنهج والصف الدراسي بتاعك لسه.'
              : 'مفيش جلسات مذاكرة مجدولة دلوقتي.'}
          </p>
        )}

        <div className="mt-4 flex items-center justify-between rounded-xl bg-[#0f0f0f] p-3">
          <div className="flex items-center gap-2">
            <Send size={14} className="text-emerald-400" />

            <span className="text-xs text-neutral-400">
              الجدول بيتبعت لولي الأمر كمان على واتساب
            </span>
          </div>

          <span className="text-xs font-bold text-emerald-400">
            {doneSlots}/{totalSlots} مكتمل
          </span>
        </div>
      </Card>

      {/* Summer courses */}
      {confirmedCourses.length > 0 && (
        <Card className="border-amber-500/20 bg-gradient-to-br from-[#1a1a1a] to-[#141414]">
          <div className="mb-4 flex items-center gap-2">
            <Sun size={18} className="text-amber-400" />

            <h3 className="font-bold text-white">
              كورسات الصيف — مخصصة ليك
            </h3>

            <Badge variant="warning">جديد</Badge>
          </div>

          <div className="space-y-3">
            {confirmedCourses.map((course, i) => (
              <div
                key={`${course.recId}-${i}`}
                className="rounded-xl border border-[#2a2a2a] bg-[#141414] p-4"
              >
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div className="flex items-center gap-2">
                    <GraduationCap
                      size={18}
                      className="text-amber-400"
                    />

                    <h4 className="text-sm font-bold text-white">
                      {course.title}
                    </h4>
                  </div>

                  <Badge variant="neutral">
                    {course.duration}
                  </Badge>
                </div>

                <p className="text-xs text-neutral-400 mb-2">
                  {course.description}
                </p>

                <div className="flex items-center gap-2 pt-2 border-t border-[#2a2a2a]">
                  <Sparkles
                    size={12}
                    className="text-emerald-400 shrink-0"
                  />

                  <p className="text-xs text-neutral-500">
                    {course.reason}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* AI proactive message */}
      {showSuggestion && (
        <div className="fixed inset-x-0 bottom-0 z-50 p-3 md:static md:inset-auto md:p-0 md:z-auto">
          <Card className="border-emerald-500/40 bg-gradient-to-br from-[#0f1f1a] to-[#141414] shadow-2xl shadow-emerald-500/10 md:border-white/20 md:shadow-none md:from-[#1a1a1a]">
            <div className="flex items-start gap-3 md:gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-black animate-float-avatar md:h-12 md:w-12 md:bg-white">
                <Sparkles size={20} />
              </div>

              <div className="flex-1">
                <p className="text-sm text-neutral-200 md:text-neutral-300">
                  <span className="font-semibold text-white">
                    رسالة من مدرّسك:
                  </span>{' '}
                  يا {studentName.split(' ')[0]}،
                  {visibleMasteryRows.some(
                    (row) => row.exam_score !== null && !row.exam_passed
                  )
                    ? ` لاحظت إنك بتتعسر في ${visibleMasteryRows.find((row) => row.exam_score !== null && !row.exam_passed)?.lesson_title} — عايز جلسة 25 دقيقة نخلّص الموضوع ده؟`
                    : ' عايز تبدأ جلسة مذاكرة 25 دقيقة النهارده؟'}
                </p>

                <div className="mt-3 flex gap-2">
                  <button
                    onClick={() => onNavigate('chat')}
                    className="btn-primary text-xs"
                  >
                    أيوة، خليني أبدأ
                  </button>

                  <button
                    onClick={() => setShowSuggestion(false)}
                    className="btn-secondary text-xs"
                  >
                    مش دلوقتي
                  </button>
                </div>
              </div>

              <button
                onClick={() => setShowSuggestion(false)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 transition md:hidden"
              >
                <X size={18} />
              </button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
