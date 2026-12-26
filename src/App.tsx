
import { useState, useEffect } from 'react';
import type { Role } from '@/types';

import { AppShell } from '@/components/layout/AppShell';
import { SmartPortal } from '@/components/SmartPortal';
import { StudentContentGuard } from '@/components/StudentContentGuard';

import { LandingPage } from '@/pages/LandingPage';

import { StudentDashboard } from '@/pages/student/StudentDashboard';
import { StudentChat } from '@/pages/student/StudentChat';
import { StudentSessions } from '@/pages/student/StudentSessions';
import { StudentProgress } from '@/pages/student/StudentProgress';
import { StudentExams } from '@/pages/student/StudentExams';

import { TeacherDashboard } from '@/pages/teacher/TeacherDashboard';
import { TeacherLessons } from '@/pages/teacher/TeacherLessons';
import { TeacherStudents } from '@/pages/teacher/TeacherStudents';
import { TeacherInsights } from '@/pages/teacher/TeacherInsights';
import { TeacherReports } from '@/pages/teacher/TeacherReports';

import { ParentDashboard } from '@/pages/parent/ParentDashboard';
import { ParentReports } from '@/pages/parent/ParentReports';
import { ParentBilling } from '@/pages/parent/ParentBilling';

import { LegalPage } from '@/pages/LegalPage';
import { SubscribeRoute } from '@/pages/SubscribePage';
import TrialSession from '@/pages/TrialSession';
import BoardLesson from '@/pages/BoardLesson';
import StudentLesson from '@/pages/student/StudentLesson';
import BoardPreview from '@/dev/board-preview';
import { AdminLogin } from '@/pages/admin/AdminLogin';
import { TeacherLogin } from '@/pages/teacher/TeacherLogin';
import { SchoolLogin } from '@/pages/school/SchoolLogin';
import { AdminDashboard } from '@/pages/admin/AdminDashboard';
import { AdminUsers } from '@/pages/admin/AdminUsers';
import { AdminSchools } from '@/pages/admin/AdminSchools';
import { AdminTeachers } from '@/pages/admin/AdminTeachers';
import { AdminContent } from '@/pages/admin/AdminContent';
import { AdminLessonBuilder } from '@/pages/admin/AdminLessonBuilder';
import { AdminAnalytics } from '@/pages/admin/AdminAnalytics';
import { AdminFinance } from '@/pages/admin/AdminFinance';
import { AdminBilling } from '@/pages/admin/AdminBilling';
import { AdminNotifications } from '@/pages/admin/AdminNotifications';
import { AdminSettings } from '@/pages/admin/AdminSettings';
import { AdminWhatsApp } from '@/pages/admin/AdminWhatsApp';
import { AdminAITemplates } from '@/pages/admin/AdminAITemplates';
import { AdminStudentChats } from '@/pages/admin/AdminStudentChats';
import { AdminBlocked } from '@/pages/admin/AdminBlocked';
import { AdminSummerCourses } from '@/pages/admin/AdminSummerCourses';
import { AdminSubscriptions } from '@/pages/admin/AdminSubscriptions';
import { AdminApiUsage } from '@/pages/admin/AdminApiUsage';
import { AdminExams } from '@/pages/admin/AdminExams';
import { AdminPaperExams } from '@/pages/admin/AdminPaperExams';
import { AdminMinistryImport } from '@/pages/admin/AdminMinistryToc';
import { AdminMinistryDrafts } from '@/pages/admin/AdminMinistryDrafts';
import AdminTrials from '@/pages/admin/AdminTrials';

import { SchoolPortalDashboard } from '@/pages/school/SchoolPortalDashboard';
import { SchoolPortalStudents } from '@/pages/school/SchoolPortalStudents';
import { SchoolPortalTeachers } from '@/pages/school/SchoolPortalTeachers';
import { SchoolPortalActivity } from '@/pages/school/SchoolPortalActivity';

import { supabase } from '@/lib/supabase';
import { studentAccountRequest } from '@/lib/studentAuth';
import { verifyAdminSession } from '@/lib/adminCurriculumApi';

type AppState =
  | 'landing'
  | 'portal'
  | 'app'
  | 'admin-login'
  | 'teacher-login'
  | 'school-login'
  | 'admin-checking'
  | 'student-checking';

function MainApp() {
  const [appState, setAppState] = useState<AppState>(() => {
    if (typeof window === 'undefined') return 'landing';
    const isRoot = window.location.pathname === '/' || window.location.pathname === '';
    if (isRoot && new URLSearchParams(window.location.search).get('portal') === '1') return 'portal';
    if (isRoot && localStorage.getItem('current_student_id')) return 'student-checking';
    return 'landing';
  });

  const [role, setRole] = useState<Role>('student');

  const [activePage, setActivePage] = useState('dashboard');

  const [schoolId, setSchoolId] = useState<string | undefined>(undefined);

  const [studentId, setStudentId] = useState<string | undefined>(undefined);

  // Check admin access when opening the admin route.
  useEffect(() => {
    let cancelled = false;

    async function checkAdminAccess() {
      const currentPath = window.location.pathname;

      // Remove the legacy secret URL hash.
      if (window.location.hash === '#admin-secret') {
        window.history.replaceState(null, '', currentPath);
      }

      // Only check admin access on /admin.
      if (currentPath !== '/admin' && currentPath !== '/admin/') {
        return;
      }

      setAppState('admin-checking');

      try {
        const {
          data: sessionData,
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError) {
          throw sessionError;
        }

        const accessToken =
          sessionData.session?.access_token;

        if (!accessToken) {
          if (!cancelled) {
            setAppState('admin-login');
          }

          return;
        }

        // Verify that the account is an authorized admin.
        await verifyAdminSession(accessToken);

        if (cancelled) {
          return;
        }

        setRole('admin');
        setActivePage('dashboard');
        setAppState('app');

      } catch (error) {
        console.error('Admin access check failed:', error);

        await supabase.auth.signOut();

        if (!cancelled) {
          setAppState('admin-login');
        }
      }
    }

    void checkAdminAccess();

    return () => {
      cancelled = true;
    };
  }, []);

  // Enter the selected application portal.
  const enterApp = (
    selectedRole: Role,
    selectedId?: string
  ) => {
    setRole(selectedRole);

    if (selectedRole === 'school') {
      setSchoolId(selectedId);
      setStudentId(undefined);

    } else if (selectedRole === 'student') {
      setStudentId(selectedId);
      setSchoolId(undefined);

      if (selectedId) {
        localStorage.setItem(
          'current_student_id',
          selectedId
        );
      }

    } else {
      setSchoolId(undefined);
      setStudentId(undefined);
    }

    setActivePage(
      selectedRole === 'school'
        ? 'portal-dashboard'
        : 'dashboard'
    );

    setAppState('app');
  };

  const switchRole = () => {
    setAppState('portal');
  };

  useEffect(() => {
    if (appState !== 'student-checking') return;
    let cancelled = false;

    void studentAccountRequest('current')
      .then((student) => {
        if (cancelled) return;
        if (!student?.id) {
          setAppState('landing');
          return;
        }

        localStorage.setItem('current_student_id', student.id);
        setRole('student');
        setSchoolId(undefined);
        setStudentId(student.id);
        setActivePage('dashboard');
        setAppState('app');
      })
      .catch(() => {
        if (!cancelled) setAppState('landing');
      });

    return () => { cancelled = true; };
  }, [appState]);

  const goLanding = () => {
    setAppState('landing');
  };

  // The board lesson: voice first, the writing drawn stroke by stroke with it.
  if (window.location.pathname === '/board' || window.location.pathname === '/board/') {
    return <BoardLesson />;
  }

  // Local drawing check for the board's blocks: a real dry run, no audio.
  if (window.location.pathname === '/dev/board-preview') {
    return <BoardPreview />;
  }

  // The teacher's door has its own address so it can be sent as a link.
  if ((window.location.pathname === '/teacher' || window.location.pathname === '/teacher/') && appState !== 'app') {
    return (
      <TeacherLogin
        onSuccess={() => {
          window.history.replaceState(null, '', '/');
          setRole('teacher');
          setSchoolId(undefined);
          setStudentId(undefined);
          setActivePage('dashboard');
          setAppState('app');
        }}
        onBack={() => {
          window.history.replaceState(null, '', '/');
          setAppState('landing');
        }}
      />
    );
  }

  // The school admin's door. /school?school=<slug> is the link the platform
  // owner hands to a school; it lands on the sign-in and, once in, on that
  // school's own portal.
  if ((window.location.pathname === '/school' || window.location.pathname === '/school/') && appState !== 'app') {
    return (
      <SchoolLogin
        onSuccess={(school) => {
          window.history.replaceState(null, '', '/');
          setRole('school');
          setSchoolId(school.id);
          setStudentId(undefined);
          setActivePage('portal-dashboard');
          setAppState('app');
        }}
        onBack={() => {
          window.history.replaceState(null, '', '/');
          setAppState('landing');
        }}
      />
    );
  }

  // Public single-use trial lesson page (/trial?t=...). No shell, no auth.
  if (window.location.pathname === '/trial' || window.location.pathname === '/trial/') {
    return <TrialSession />;
  }

  // Admin access verification screen.
  if (appState === 'admin-checking' || appState === 'student-checking') {
    return (
      <main
        dir="rtl"
        className="flex min-h-screen items-center justify-center bg-[#090909] text-white"
      >
        <div className="text-center">

          <div className="mx-auto mb-4 h-9 w-9 animate-spin rounded-full border-2 border-neutral-700 border-t-cyan-400" />

          <p className="text-sm text-neutral-300">
            جارٍ التحقق من صلاحية الدخول...
          </p>

        </div>
      </main>
    );
  }

  // Admin login screen.
  if (appState === 'admin-login') {
    return (
      <AdminLogin
        onSuccess={() => {
          setRole('admin');
          setSchoolId(undefined);
          setStudentId(undefined);
          setActivePage('dashboard');
          setAppState('app');
        }}
        onBack={() => {
          window.history.replaceState(null, '', '/');
          setAppState('landing');
        }}
      />
    );
  }

  // The teacher's door: email + password, and the first sign-in claims the
  // teacher row the admin created.
  if (appState === 'teacher-login') {
    return (
      <TeacherLogin
        onSuccess={() => {
          setRole('teacher');
          setSchoolId(undefined);
          setStudentId(undefined);
          setActivePage('dashboard');
          setAppState('app');
        }}
        onBack={() => {
          window.history.replaceState(null, '', '/');
          setAppState('landing');
        }}
      />
    );
  }

  if (appState === 'school-login') {
    return (
      <SchoolLogin
        onSuccess={(school) => {
          setRole('school');
          setSchoolId(school.id);
          setStudentId(undefined);
          setActivePage('portal-dashboard');
          setAppState('app');
        }}
        onBack={() => {
          window.history.replaceState(null, '', '/');
          setAppState('landing');
        }}
      />
    );
  }

  if (appState === 'landing') {
    return (
      <LandingPage
        onEnter={(role) =>
          setAppState(
            role === 'teacher' ? 'teacher-login' : role === 'school' ? 'school-login' : 'portal'
          )
        }
      />
    );
  }

  if (appState === 'portal') {
    return (
      <SmartPortal
        onChoose={(selectedRole, selectedId) => {
          // A teacher's door is the sign-in page, not the app shell.
          if (selectedRole === 'teacher') {
            setAppState('teacher-login');
            return;
          }
          // A school's door is its own sign-in too, not the app shell.
          if (selectedRole === 'school') {
            setAppState('school-login');
            return;
          }
          enterApp(selectedRole, selectedId);
        }}
        onBack={goLanding}
      />
    );
  }

  // Render the selected page.
  const pageContent = renderPage(
    role,
    activePage,
    setActivePage,
    schoolId,
    studentId
  );

  return (
    <AppShell
      role={role}
      activePage={activePage}
      onNavigate={setActivePage}
      onSwitchRole={switchRole}
      notificationsCount={0}
    >

      {role === 'student' ? (

        <StudentContentGuard
          studentId={studentId}
        >
          {pageContent}
        </StudentContentGuard>

      ) : (

        pageContent

      )}

    </AppShell>
  );
}

function renderPage(
  role: Role,
  page: string,
  onNavigate: (p: string) => void,
  schoolId?: string,
  studentId?: string
) {
  if (role === 'student') {
    switch (page) {
      case 'dashboard':
        return <StudentDashboard onNavigate={onNavigate} />;

      case 'chat':
        return <StudentChat />;

      case 'sessions':
        return <StudentSessions />;

      case 'exams':
        return <StudentExams />;

      case 'progress':
        return <StudentProgress onNavigate={onNavigate} />;

      default:
        return <StudentDashboard onNavigate={onNavigate} />;
    }
  }

  if (role === 'teacher') {
    switch (page) {
      case 'dashboard':
        return <TeacherDashboard onNavigate={onNavigate} />;

      case 'lessons':
        return <TeacherLessons />;

      case 'students':
        return <TeacherStudents />;

      case 'insights':
        return <TeacherInsights />;

      case 'reports':
        return <TeacherReports />;

      default:
        return <TeacherDashboard onNavigate={onNavigate} />;
    }
  }

  if (role === 'parent') {
    switch (page) {
      case 'dashboard':
        return <ParentDashboard />;

      case 'reports':
        return <ParentReports />;

      case 'billing':
        return <ParentBilling />;

      default:
        return <ParentDashboard />;
    }
  }

  if (role === 'school') {
    switch (page) {
      case 'portal-dashboard':
        return (
          <SchoolPortalDashboard
            schoolId={schoolId ?? 's1'}
            onNavigate={onNavigate}
          />
        );

      case 'portal-students':
        return (
          <SchoolPortalStudents
            schoolId={schoolId ?? 's1'}
            onNavigate={onNavigate}
          />
        );

      case 'portal-teachers':
        return (
          <SchoolPortalTeachers
            schoolId={schoolId ?? 's1'}
            onNavigate={onNavigate}
          />
        );

      case 'portal-activity':
        return (
          <SchoolPortalActivity
            schoolId={schoolId ?? 's1'}
            onNavigate={onNavigate}
          />
        );

      default:
        return (
          <SchoolPortalDashboard
            schoolId={schoolId ?? 's1'}
            onNavigate={onNavigate}
          />
        );
    }
  }

  if (role === 'admin') {
    switch (page) {
      case 'dashboard':
        return <AdminDashboard onNavigate={onNavigate} />;

      case 'users':
        return <AdminUsers onNavigate={onNavigate} />;

      case 'schools':
        return <AdminSchools onNavigate={onNavigate} />;

      case 'teachers':
        return <AdminTeachers onNavigate={onNavigate} />;

      case 'content':
        return <AdminContent onNavigate={onNavigate} />;

      case 'content-builder':
        return <AdminLessonBuilder onNavigate={onNavigate} />;

      case 'exams':
        return <AdminExams onNavigate={onNavigate} />;

      case 'paper-exams':
        return <AdminPaperExams onNavigate={onNavigate} />;
      case 'ministry-import':
        return <AdminMinistryImport onNavigate={onNavigate} />;

      case 'ministry-drafts':
        return <AdminMinistryDrafts onNavigate={onNavigate} />;

      case 'trial':
        return <AdminTrials onNavigate={onNavigate} />;

      case 'whatsapp':
        return <AdminWhatsApp onNavigate={onNavigate} />;

      case 'ai-templates':
        return <AdminAITemplates onNavigate={onNavigate} />;

      case 'student-chats':
        return <AdminStudentChats onNavigate={onNavigate} />;

      case 'summer-courses':
        return <AdminSummerCourses onNavigate={onNavigate} />;

      case 'subscriptions':
        return <AdminSubscriptions onNavigate={onNavigate} />;

      case 'api-usage':
        return <AdminApiUsage onNavigate={onNavigate} />;

      case 'blocked':
        return <AdminBlocked onNavigate={onNavigate} />;

      case 'analytics':
        return <AdminAnalytics onNavigate={onNavigate} />;

      case 'finance':
        return <AdminFinance onNavigate={onNavigate} />;

      case 'billing':
        return <AdminBilling onNavigate={onNavigate} />;

      case 'notifications':
        return <AdminNotifications onNavigate={onNavigate} />;

      case 'settings':
        return <AdminSettings onNavigate={onNavigate} />;

      default:
        return <AdminDashboard onNavigate={onNavigate} />;
    }
  }

  return null;
}

function App() {
  const legalPath = window.location.pathname.replace(/\/$/, '');
  if (legalPath === '/privacy') return <LegalPage kind="privacy" />;
  if (legalPath === '/terms') return <LegalPage kind="terms" />;
  if (legalPath === '/subscribe') return <SubscribeRoute />;
  // The student's lesson: one lesson with its details, or the list of them.
  if (legalPath === '/lesson') return <StudentLesson />;
  return <MainApp />;
}

export default App;
