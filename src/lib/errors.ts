// Every message the user sees is Arabic. Provider errors (Supabase, GoTrue,
// fetch failures) are English and sometimes internal, so they go to the console
// and the user gets the mapped Arabic line instead.
const MAP: Array<[RegExp, string]> = [
  [/invalid login credentials/i, 'الإيميل أو كلمة المرور غلط.'],
  [/email not confirmed/i, 'الإيميل لسه مش متفعل. فعّله من الرسالة اللي جتلك وبعدين ادخل.'],
  [/password should be at least/i, 'كلمة المرور قصيرة، ٦ حروف على الأقل.'],
  [/user already registered/i, 'الإيميل ده له حساب بالفعل.'],
  [/rate limit|too many requests/i, 'محاولات كتير في وقت قصير. استنى شوية وجرّب تاني.'],
  [/database error querying schema|unexpected_failure|internal server error/i, 'في مشكلة مؤقتة في الخدمة. جرّب تاني بعد شوية.'],
  [/failed to fetch|networkerror|network request failed|load failed/i, 'النت فصل. اتأكد من الاتصال وجرّب تاني.'],
  [/jwt expired|session.*expired|invalid jwt|refresh token/i, 'الجلسة انتهت. سجّل دخول تاني.'],
  [/duplicate key|unique constraint/i, 'الحاجة دي متسجلة بالفعل.'],
  [/row-level security|permission denied|insufficient privilege/i, 'مش مسموح لك بالعملية دي.'],
  [/timeout|timed out/i, 'الخدمة اتأخرت. جرّب تاني.'],
  [/payload too large|entity too large|413/i, 'الملف أكبر من المسموح.'],
  [/unsupported media type/i, 'نوع الملف مش مدعوم.'],
  [/quota|exceeded your current quota/i, 'الحد المسموح اتعدّى دلوقتي. جرّب بعد شوية.'],
];

const ARABIC = /[\u0600-\u06FF]/;

export function humanError(err: unknown, fallback = 'حصل خطأ. جرّب تاني.'): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (raw) console.warn('[ui]', raw);
  if (!raw) return fallback;
  for (const [re, msg] of MAP) if (re.test(raw)) return msg;
  // Our own API and screens already speak Arabic; keep those messages.
  if (ARABIC.test(raw)) return raw;
  return fallback;
}
