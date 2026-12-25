// The details a school (or the admin) writes for a lesson, and the language the
// lesson is taught in.
//
// A lesson with a name and nothing else is not teachable: the tutor would have
// to invent the content, which is the one thing this product must never do. So
// "teachable" is a fact about the row, not a guess, and every screen says it
// the same way.

export type LessonDetails = {
  summary: string;
  keyPoints: string;
  focusNote: string;
  sourceText: string;
};

type LessonDetailSource = {
  summary?: string | null;
  key_points?: string | null;
  focus_note?: string | null;
  source_text?: string | null;
  content?: string | null;
};

export function readLessonDetails(row: LessonDetailSource | null | undefined): LessonDetails {
  const summary = String(row?.summary || '').trim();
  const keyPoints = String(row?.key_points || '').trim();
  const focusNote = String(row?.focus_note || '').trim();
  const sourceText = String(row?.source_text || '').trim();

  // A lesson written before the detail fields existed kept its explanation in
  // `content`. It is read, not thrown away: the fields that exist win, and the
  // old text stands in for the summary when they are empty.
  const legacy = String(row?.content || '').trim();

  return {
    summary: summary || (keyPoints ? '' : legacy),
    keyPoints,
    focusNote,
    sourceText,
  };
}

// What the lesson still needs before it can be taught. The tutor is grounded in
// these fields; with none of them there is nothing to ground it in.
export function lessonGaps(details: LessonDetails): string[] {
  const gaps: string[] = [];
  if (!details.summary) gaps.push('بيتكلم عن إيه');
  if (!details.keyPoints) gaps.push('النقط المهمة');
  return gaps;
}

export function lessonIsTeachable(details: LessonDetails): boolean {
  return lessonGaps(details).length === 0;
}

export type SubjectLanguage = {
  code: string;
  labelAr: string;
  labelNative: string;
  // What the board and the voice carry: the lesson content in this language,
  // the teacher's own talk around it in Egyptian Arabic.
  rule: string;
};

export const SUBJECT_LANGUAGES: SubjectLanguage[] = [
  {
    code: 'ar',
    labelAr: 'عربي',
    labelNative: 'العربية',
    rule: 'الشرح كله بالعربي المصري، والمصطلحات زي ما هي في المنهج.',
  },
  {
    code: 'en',
    labelAr: 'إنجليزي',
    labelNative: 'English',
    rule: 'المحتوى نفسه — التعريفات والأمثلة والجمل العلمية واللي بيتكتب على السبورة — بالإنجليزي زي الكتاب، والكلام اللي حواليه (الربط، التنبيه، التشجيع) بالعربي المصري.',
  },
  {
    code: 'fr',
    labelAr: 'فرنساوي',
    labelNative: 'Français',
    rule: 'المحتوى نفسه — التعريفات والأمثلة والجمل واللي بيتكتب على السبورة — بالفرنساوي زي الكتاب، والكلام اللي حواليه (الربط، التنبيه، التشجيع) بالعربي المصري.',
  },
  {
    code: 'de',
    labelAr: 'ألماني',
    labelNative: 'Deutsch',
    rule: 'المحتوى نفسه — التعريفات والأمثلة والجمل واللي بيتكتب على السبورة — بالألماني زي الكتاب، والكلام اللي حواليه بالعربي المصري.',
  },
  {
    code: 'it',
    labelAr: 'إيطالي',
    labelNative: 'Italiano',
    rule: 'المحتوى نفسه — التعريفات والأمثلة والجمل واللي بيتكتب على السبورة — بالإيطالي زي الكتاب، والكلام اللي حواليه بالعربي المصري.',
  },
  {
    code: 'es',
    labelAr: 'إسباني',
    labelNative: 'Español',
    rule: 'المحتوى نفسه — التعريفات والأمثلة والجمل واللي بيتكتب على السبورة — بالإسباني زي الكتاب، والكلام اللي حواليه بالعربي المصري.',
  },
  {
    code: 'ja',
    labelAr: 'ياباني',
    labelNative: '日本語',
    rule: 'المحتوى نفسه — التعريفات والأمثلة والجمل واللي بيتكتب على السبورة — بالياباني زي الكتاب، والكلام اللي حواليه بالعربي المصري.',
  },
];

export function subjectLanguage(code: string | null | undefined): SubjectLanguage {
  return SUBJECT_LANGUAGES.find(language => language.code === code) || SUBJECT_LANGUAGES[0];
}

export const TERM_LABELS: Record<string, string> = {
  first: 'الترم الأول',
  second: 'الترم الثاني',
  full_year: 'سنة كاملة',
};
