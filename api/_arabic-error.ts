// Server side of the same rule: whatever the provider says stays in the log,
// and the client gets an Arabic sentence it can show as-is.
const MAP: Array<[RegExp, string]> = [
  [/invalid login credentials/i, 'الإيميل أو كلمة المرور غلط.'],
  [/email not confirmed/i, 'الإيميل لسه مش متفعل.'],
  [/user already registered/i, 'الإيميل ده له حساب بالفعل.'],
  [/rate limit|too many requests/i, 'محاولات كتير في وقت قصير. استنى شوية وجرّب تاني.'],
  [/database error querying schema|unexpected_failure|internal server error/i, 'في مشكلة مؤقتة في الخدمة. جرّب تاني بعد شوية.'],
  [/duplicate key|unique constraint/i, 'الحاجة دي متسجلة بالفعل.'],
  [/row-level security|permission denied|insufficient privilege/i, 'مش مسموح لك بالعملية دي.'],
  [/timeout|timed out/i, 'الخدمة اتأخرت. جرّب تاني.'],
  [/payload too large|entity too large/i, 'الملف أكبر من المسموح.'],
  [/invalid input syntax|syntax error|column .* does not exist|relation .* does not exist/i, 'البيانات المرسلة مش مظبوطة.'],
  [/quota|exceeded your current quota/i, 'الحد المسموح اتعدّى دلوقتي. جرّب بعد شوية.'],
  [/failed to fetch|network/i, 'النت فصل عند السيرفر. جرّب تاني.'],
];

const ARABIC = /[\u0600-\u06FF]/;

export function arabicServerError(error: unknown, fallback = 'حصل خطأ غير متوقع. جرّب تاني.'): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (raw) console.error('[api]', raw);
  if (!raw) return fallback;
  for (const [re, msg] of MAP) if (re.test(raw)) return msg;
  if (ARABIC.test(raw)) return raw;
  return fallback;
}
