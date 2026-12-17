// Every official company detail the legal pages need lives here, in one place.
// Anything still in square brackets is missing from the business itself and
// must be filled before the pages go live commercially.
export const COMPANY = {
  productName: 'Your prime',
  siteUrl: 'theprimer.vercel.app',
  legalName: '[اسم الشركة القانوني — ناقص]',
  address: '[العنوان المسجل للشركة — ناقص]',
  contactEmail: '[إيميل التواصل الرسمي — ناقص]',
  contactPhone: '[رقم التواصل الرسمي — ناقص]',
  commercialRegister: '[رقم السجل التجاري — ناقص]',
  taxId: '[الرقم الضريبي — ناقص]',
  city: '[المدينة/المحافظة للاختصاص القضائي — ناقص]',
  lastUpdated: '15 ديسمبر 2026',
};

// True while any of the fields above is still a placeholder. The legal pages
// show a visible notice so nobody mistakes a draft for a finished policy.
export const LEGAL_DETAILS_PENDING = true;

export const PLAN_PRICES = {
  monthly: { price: 299, currency: 'جنيه', period: 'شهرياً', days: 30 },
  summer: { price: 399, currency: 'جنيه', period: 'لكورس الصيف (8 أسابيع)', days: 56 },
} as const;

export type PaidPlan = keyof typeof PLAN_PRICES;
