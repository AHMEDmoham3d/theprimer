
import { supabase } from '@/lib/supabase';

import {
  fetchStudentById,
  fetchCurriculumSubjects,
  fetchUnits,
  fetchUnitsWithLessons,
  fetchLessons,
  fetchCurriculumPublicationSettings,
  fetchLessonMastery,
  type StudentRow,
  type CurriculumSubjectRow,
  type CurriculumUnitRow,
  type CurriculumLessonRow,
  type LessonMasteryRow,
} from '@/lib/db';

export interface StudentCurriculumData {
  student: StudentRow;
  subjects: CurriculumSubjectRow[];
}

export interface StudentSubjectLesson {
  subject: CurriculumSubjectRow;
  unit: CurriculumUnitRow;
  lesson: CurriculumLessonRow;
}

// One unit and every lesson under it, including a unit with no lessons at all:
// the student sees the whole curriculum, not only the parts that are written.
export interface StudentSubjectUnit {
  unit: CurriculumUnitRow;
  lessons: CurriculumLessonRow[];
}

export interface StudentExamData extends StudentCurriculumData {
  lessons: Array<{
    lesson: CurriculumLessonRow;
    unit: CurriculumUnitRow;
    subject: CurriculumSubjectRow;
    mastery: LessonMasteryRow | null;
  }>;
  masteryRows: LessonMasteryRow[];
}

// A student row can carry an explicit stage and grade code, or only the Arabic
// grade name. The placement decides which subjects and units are read; it is
// never written back to the student row.
export function resolveStudentPlacement(student: {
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
export async function fetchMinistryCurriculumId(): Promise<string | null> {
  const { data } = await supabase
    .from('curricula')
    .select('id')
    .eq('source', 'ministry')
    .limit(1)
    .maybeSingle();
  return (data?.id as string) || null;
}

function isFullYearThirdSecondary(student: StudentRow): boolean {
  return (
    student.stage === 'secondary' &&
    student.grade_code === 'secondary_3'
  );
}

export async function fetchStudentCurriculum(
  studentId: string
): Promise<StudentCurriculumData | null> {
  const normalizedStudentId = studentId.trim();

  if (!normalizedStudentId) {
    return null;
  }

  try {
    const student = await fetchStudentById(normalizedStudentId);

    if (!student) {
      return null;
    }

    if (!student.curriculum_id) {
      return {
        student,
        subjects: [],
      };
    }

    // Two curricula can hold this student's subjects: the one the student is
    // registered on, and the ministry curriculum imported in bulk. A student
    // row carrying only the Arabic grade name still resolves its placement.
    const placement = resolveStudentPlacement(student);

    const loadSubjects = async (curriculumId?: string | null) => {
      if (!curriculumId) return [] as CurriculumSubjectRow[];
      try {
        return await fetchCurriculumSubjects(
          curriculumId,
          placement.stage,
          placement.gradeCode
        );
      } catch (error) {
        console.error('fetchStudentCurriculum subjects failed:', error);
        return [] as CurriculumSubjectRow[];
      }
    };

    const ministryCurriculumId = await fetchMinistryCurriculumId();
    const [ownSubjects, ministrySubjects] = await Promise.all([
      loadSubjects(student.curriculum_id),
      loadSubjects(ministryCurriculumId),
    ]);

    const byKey = new Map<string, CurriculumSubjectRow>();
    for (const subject of ownSubjects) byKey.set(subject.subject_key, subject);
    for (const subject of ministrySubjects) {
      // The ministry row wins: it is the one carrying the imported units.
      byKey.set(subject.subject_key, subject);
    }

    const subjects = Array.from(byKey.values());

    return {
      student,
      subjects: subjects.filter(
        (subject) =>
          subject.is_active !== false &&
          Boolean(subject.subject_key?.trim())
      ),
    };
  } catch (error) {
    console.error('fetchStudentCurriculum failed:', error);
    return null;
  }
}

/**
 * Loads the actual curriculum lessons for one student and subject.
 */
// The subject's units and lessons, in curriculum order. A unit with nothing
// under it is still returned, so an empty shelf shows as an empty shelf.
// A lesson only counts as teachable when a person has let its explanation
// through. Generated text that is still waiting for review says so in its own
// record; the student sees the lesson as not ready instead of reading a draft
// nobody has checked.
// A lesson is teachable when it carries text a person put there. The book text
// a school pastes is that text, so a lesson with a source text is ready even
// before anything is written into its content column.
export function teachableContent(
  content: unknown,
  sourceText?: unknown,
  summary?: unknown
): string {
  const book = String(sourceText ?? '').trim();
  const text = String(content ?? '').trim();
  if (!text && book) return JSON.stringify({ status: 'approved', source: 'book-text' });
  // A lesson whose details a person wrote is teachable even before anything is
  // pasted into its content column: the tutor reads the details as its source.
  // Without this the student kept seeing "not ready" after a teacher had
  // finished writing the lesson.
  const details = String(summary ?? '').trim();
  if (!text && details) return JSON.stringify({ status: 'approved', source: 'lesson-details' });
  return teachableContentOnly(content);
}

function teachableContentOnly(content: unknown): string {
  const text = String(content ?? '').trim();
  if (!text.startsWith('{')) return text;
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    // A generated lesson is not a lesson until a person approves it. A draft is
    // the model talking to itself, and a student must never be taught from it.
    const status = String(parsed?.status ?? '').trim().toLowerCase();
    if (status === 'draft' || status === 'needs_review' || status === 'rejected') return '';
    return text;
  } catch {
    return text;
  }
}

export async function fetchStudentSubjectOutline(
  studentId: string,
  subjectKey: string
): Promise<StudentSubjectUnit[]> {
  const normalizedStudentId = studentId.trim();
  const normalizedSubjectKey = subjectKey.trim();

  if (!normalizedStudentId || !normalizedSubjectKey) return [];

  const curriculumData = await fetchStudentCurriculum(normalizedStudentId);
  if (!curriculumData) return [];

  const { student, subjects } = curriculumData;
  if (!student.curriculum_id) return [];

  const selectedSubject = subjects.find(
    (subject) =>
      subject.subject_key.toLowerCase() === normalizedSubjectKey.toLowerCase()
  );
  if (!selectedSubject) return [];

  const publicationSettings = await fetchCurriculumPublicationSettings();
  const currentTerm = publicationSettings.current_term;
  const fullYear = isFullYearThirdSecondary(student);

  const units = await fetchUnits(selectedSubject.id);
  const publishedUnits = units.filter((unit) => {
    if (fullYear) return unit.term === 'full_year';
    return unit.term === currentTerm || unit.term === 'full_year';
  });

  const outline = await Promise.all(
    publishedUnits.map(async (unit) => {
      const lessons = await fetchLessons(unit.id);
      return {
        unit,
        // A lesson whose explanation is still waiting for review is shown as
        // not ready: the text stays in the row, the student does not read it.
        lessons: lessons.map((lesson) => ({
          ...lesson,
          content: teachableContent(lesson.content, lesson.source_text, lesson.summary),
        })),
      };
    })
  );

  return outline.sort((a, b) => a.unit.sort_order - b.unit.sort_order);
}

export async function fetchStudentSubjectLessons(
  studentId: string,
  subjectKey: string
): Promise<StudentSubjectLesson[]> {
  const normalizedStudentId = studentId.trim();
  const normalizedSubjectKey = subjectKey.trim();

  if (!normalizedStudentId || !normalizedSubjectKey) {
    return [];
  }

  const curriculumData = await fetchStudentCurriculum(
    normalizedStudentId
  );

  if (!curriculumData) {
    return [];
  }

  const { student, subjects } = curriculumData;

  if (!student.curriculum_id) {
    return [];
  }

  // The same subject key exists once per grade, so the grade has to be part of
  // the match. Without it a primary student was served the preparatory row of
  // the same subject, and that row has no units: the subject looked empty.
  const studentGrade = student.grade_code || student.grade || '';
  const sameKey = subjects.filter(
    (subject) =>
      subject.subject_key.toLowerCase() ===
      normalizedSubjectKey.toLowerCase()
  );

  const selectedSubject =
    sameKey.find((subject) => subject.grade === studentGrade) || sameKey[0];

  if (!selectedSubject) {
    return [];
  }

  try {
    const publicationSettings =
      await fetchCurriculumPublicationSettings();

    const currentTerm = publicationSettings.current_term;
    const fullYear = isFullYearThirdSecondary(student);

    const units = await fetchUnits(selectedSubject.id);

    const publishedUnits = units.filter((unit) => {
      if (fullYear) {
        return unit.term === 'full_year';
      }

      return (
        unit.term === currentTerm ||
        unit.term === 'full_year'
      );
    });

    const results = await Promise.all(
      publishedUnits.map(async (unit) => {
        const lessons = await fetchLessons(unit.id);

        return lessons.map((lesson) => ({
          subject: selectedSubject,
          unit,
          lesson,
        }));
      })
    );

    return results.flat().sort((a, b) => {
      const unitOrder =
        a.unit.sort_order - b.unit.sort_order;

      if (unitOrder !== 0) {
        return unitOrder;
      }

      return a.lesson.sort_order - b.lesson.sort_order;
    });
  } catch (error) {
    console.error('fetchStudentSubjectLessons failed:', error);
    throw error;
  }
}

/**
 * Loads the student's curriculum lessons and their mastery records.
 */
export async function fetchStudentExamData(
  studentId: string
): Promise<StudentExamData | null> {
  const curriculumData = await fetchStudentCurriculum(studentId);

  if (!curriculumData) {
    return null;
  }

  const { student, subjects } = curriculumData;

  if (!student.curriculum_id || subjects.length === 0) {
    return {
      student,
      subjects,
      lessons: [],
      masteryRows: [],
    };
  }

  try {
    const publicationSettings =
      await fetchCurriculumPublicationSettings();

    const currentTerm = publicationSettings.current_term;
    const fullYear = isFullYearThirdSecondary(student);

    const subjectById = new Map(subjects.map((subject) => [subject.id, subject]));
    const allUnits = await fetchUnitsWithLessons(subjects.map((subject) => subject.id));

    const curriculumLessons = allUnits
      .filter((unit) => (fullYear ? unit.term === 'full_year' : unit.term === currentTerm))
      .flatMap((unit) => {
        const subject = subjectById.get(unit.subject_id);
        if (!subject) return [];
        return (unit.curriculum_lessons || []).map((lesson) => ({
          lesson,
          unit,
          subject,
        }));
      })
      .sort((a, b) => {
        const subjectOrder =
          a.subject.sort_order - b.subject.sort_order;

        if (subjectOrder !== 0) {
          return subjectOrder;
        }

        const unitOrder =
          a.unit.sort_order - b.unit.sort_order;

        if (unitOrder !== 0) {
          return unitOrder;
        }

        return a.lesson.sort_order - b.lesson.sort_order;
      });

    const existingMastery = await fetchLessonMastery(studentId);

    const existingLessonIds = new Set(
      existingMastery.map((row) => row.lesson_id)
    );

    const lessonOrderBySubject: Record<string, number> = {};

    const masteryRecords = curriculumLessons
      .map((item) => {
        const subjectKey = item.subject.subject_key;

        lessonOrderBySubject[subjectKey] =
          (lessonOrderBySubject[subjectKey] || 0) + 1;

        return {
          student_id: studentId,
          subject: subjectKey,
          lesson_id: item.lesson.id,
          lesson_title:
            item.lesson.name_ar ||
            item.lesson.name ||
            'درس بدون اسم',
          lesson_order: lessonOrderBySubject[subjectKey],
          mastery: 0,
          exam_score: null,
          exam_passed: false,
          unlocked: lessonOrderBySubject[subjectKey] === 1,
        };
      })
      .filter(
        (record) => !existingLessonIds.has(record.lesson_id)
      );

    if (masteryRecords.length > 0) {
      const { error } = await supabase
        .from('lesson_mastery')
        .upsert(masteryRecords, {
          onConflict: 'student_id,lesson_id',
          ignoreDuplicates: true,
        });

      if (error) {
        throw error;
      }
    }

    const updatedMasteryRows = await fetchLessonMastery(studentId);

    const masteryByLessonId = new Map(
      updatedMasteryRows.map((row) => [
        row.lesson_id,
        row,
      ])
    );

    const lessons = curriculumLessons.map((item) => ({
      ...item,
      mastery:
        masteryByLessonId.get(item.lesson.id) || null,
    }));

    return {
      student,
      subjects,
      lessons,
      masteryRows: updatedMasteryRows,
    };
  } catch (error) {
    console.error('fetchStudentExamData failed:', error);
    throw error;
  }
}
