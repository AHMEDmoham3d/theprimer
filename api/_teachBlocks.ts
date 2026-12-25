// ---------------------------------------------------------------------------
// The language a lesson is taught in
//
// A subject is never explained in Arabic alone when the subject itself is a
// foreign language: the content — definitions, examples, sentences, what goes
// on the board — is in the language of the book, and the teacher's own talk
// around it is Egyptian Arabic. An Arabic subject is Arabic throughout.
// ---------------------------------------------------------------------------
export type TeachLanguage = 'ar' | 'en' | 'fr' | 'de' | 'it' | 'es' | 'ja';

export const TEACH_LANGUAGES: Record<TeachLanguage, { name: string; rule: string }> = {
  ar: {
    name: 'عربي',
    rule: 'كل الكلام واللي بيتكتب على السبورة بالعربي المصري، والمصطلحات زي ما هي في المنهج.',
  },
  en: {
    name: 'إنجليزي',
    rule: 'المحتوى نفسه — التعريفات والأمثلة والجمل واللي بيتكتب على السبورة — بالإنجليزي زي الكتاب، والكلام اللي حواليه (الربط، التنبيه، التشجيع) بالعربي المصري. ممنوع تشرح الدرس بالعربي بس.',
  },
  fr: {
    name: 'فرنساوي',
    rule: 'المحتوى نفسه — التعريفات والأمثلة والجمل واللي بيتكتب على السبورة — بالفرنساوي زي الكتاب، والكلام اللي حواليه (الربط، التنبيه، التشجيع) بالعربي المصري. ممنوع تشرح الدرس بالعربي بس.',
  },
  de: {
    name: 'ألماني',
    rule: 'المحتوى نفسه — التعريفات والأمثلة والجمل واللي بيتكتب على السبورة — بالألماني زي الكتاب، والكلام اللي حواليه بالعربي المصري. ممنوع تشرح الدرس بالعربي بس.',
  },
  it: {
    name: 'إيطالي',
    rule: 'المحتوى نفسه — التعريفات والأمثلة والجمل واللي بيتكتب على السبورة — بالإيطالي زي الكتاب، والكلام اللي حواليه بالعربي المصري. ممنوع تشرح الدرس بالعربي بس.',
  },
  es: {
    name: 'إسباني',
    rule: 'المحتوى نفسه — التعريفات والأمثلة والجمل واللي بيتكتب على السبورة — بالإسباني زي الكتاب، والكلام اللي حواليه بالعربي المصري. ممنوع تشرح الدرس بالعربي بس.',
  },
  ja: {
    name: 'ياباني',
    rule: 'المحتوى نفسه — التعريفات والأمثلة والجمل واللي بيتكتب على السبورة — بالياباني زي الكتاب، والكلام اللي حواليه بالعربي المصري. ممنوع تشرح الدرس بالعربي بس.',
  },
};

export function teachLanguage(value: unknown): TeachLanguage {
  const code = String(value || '').trim().toLowerCase();
  return (Object.keys(TEACH_LANGUAGES) as TeachLanguage[]).find(language => language === code) || 'ar';
}

// The lesson's details, as the tutor reads them. This is the whole source: a
// lesson with a name and nothing else returns an empty brief, and an empty
// brief is refused instead of being filled with an invented lesson.
export function lessonBrief(row: {
  summary?: unknown;
  key_points?: unknown;
  focus_note?: unknown;
  source_text?: unknown;
  content?: unknown;
}): { text: string; missing: string[] } {
  const summary = String(row.summary || '').trim();
  const keyPoints = String(row.key_points || '').trim();
  const focusNote = String(row.focus_note || '').trim();
  const sourceText = String(row.source_text || '').trim();
  const legacy = String(row.content || '').trim();

  const parts: string[] = [];
  if (summary) parts.push(`بيتكلم عن: ${summary}`);
  else if (legacy) parts.push(`بيتكلم عن: ${legacy.slice(0, 2500)}`);
  if (keyPoints) parts.push(`النقط المهمة:\n${keyPoints}`);
  if (focusNote) parts.push(`ركّز على ده لو الدرس صعب: ${focusNote}`);
  if (sourceText) parts.push(`نص الدرس من الكتاب:\n${sourceText.slice(0, 4000)}`);

  const missing: string[] = [];
  if (!summary && !legacy) missing.push('summary');
  if (!keyPoints) missing.push('key_points');

  return { text: parts.join('\n\n'), missing };
}


// ---------------------------------------------------------------------------
// Elision, checked instead of trusted
//
// "Le article défini" is wrong French: le/la/lo before a vowel (or a mute h)
// become l'. A lesson that teaches the definite articles cannot carry the wrong
// form of the article on its own board, so the rule is enforced on the text
// that reaches the board — the prompt asks for it, and this makes sure.
// ---------------------------------------------------------------------------
const ELISION = /\b(le|la|lo|Le|La|Lo|LE|LA|LO)\s+([aeiouàâäéèêëîïôöûüùhA-ZÀ-Ü])/g;

export function fixElision(text: string): string {
  return String(text || '').replace(ELISION, (_match, _article, next: string) => `l'${next}`);
}

export function languageNeedsElision(lang: string): boolean {
  return lang === 'fr' || lang === 'it';
}

// ---------------------------------------------------------------------------
// A line that calls a correct form wrong
//
// The model sometimes writes "Erreur fréquente: l'école (incorrect)": it takes
// the right elided form and labels it as the mistake. That teaches the student
// the opposite of the truth, so any line that carries a mistake marker and a
// correct elided form in the same breath is dropped from the board.
// ---------------------------------------------------------------------------
// A label, not any mention of a mistake: a line that begins with "Erreur" or
// carries "(incorrect)" is calling the form beside it wrong. A line that says
// "ما تكتبش l'article" is a prohibition and stays.
const MISTAKE_LABEL = /^\s*(erreur|error|mistake|common mistake|خطأ|خطا|الغلط|غلط)\b|[(\[]\s*(incorrect|erreur|faux|wrong|غلط|خطأ)\s*[)\]]/i;
const CORRECT_ELISION = /\bl['’]\s*[aeiouàâäéèêëîïôöûüùhA-ZÀ-Ü]/;

export function lineTeachesCorrectAsWrong(line: string): boolean {
  const text = String(line || '');
  return MISTAKE_LABEL.test(text) && CORRECT_ELISION.test(text);
}

export function dropFalseErrorLines(lines: string[]): string[] {
  return (lines || []).filter(line => !lineTeachesCorrectAsWrong(line));
}
