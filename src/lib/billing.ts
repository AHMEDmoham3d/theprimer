// The arithmetic behind the admin billing page.
//
// Every number here comes from rows the app actually recorded in
// api_usage_logs, api_usage_daily and tts_audio_cache. Nothing is taken from a
// remembered figure, and anything the records cannot answer is reported as
// unavailable rather than guessed.

export type PublishedRate = {
  label: string;
  model: string;
  inputPerM: number;
  outputPerM: number;
  source: string;
  note?: string;
};

// Published list prices, per 1M tokens. Source links are shown on the page so
// anyone reading an invoice can check the rate themselves.
export const CHAT_MODEL = 'openai/gpt-oss-120b';

export const CHAT_RATE: PublishedRate = {
  label: 'موديل الشات (Groq)',
  model: CHAT_MODEL,
  inputPerM: 0.33,
  outputPerM: 0.71,
  source: 'https://console.groq.com/docs/models',
};

export const TTS_RATE: PublishedRate = {
  label: 'موديل الصوت (Gemini TTS)',
  model: 'gemini-3.8-flash-tts',
  inputPerM: 0.5,
  outputPerM: 9,
  source: 'https://cloud.google.com/text-to-speech/pricing',
  note: 'السعر ده ساري لحد ٣١ ديسمبر ٢٠٢٦، وبعد كده بيتضاعف.',
};

export type UsageLog = {
  id: string;
  student_id: string | null;
  student_name: string;
  interaction_type: string;
  subject: string | null;
  tokens_used: number;
  cost_usd: number;
  model: string;
  created_at: string;
};

// A recorded call, with the arithmetic that can be checked from the record.
export type BillingRow = UsageLog & {
  tokens: number;
  recorded: number;
  // The log stores one token total, not a prompt/completion split, so the
  // published rate gives a band rather than a single figure: all-input at the
  // floor, all-output at the ceiling.
  floor: number;
  ceiling: number;
  perMillion: number;
  verdict: 'in_range' | 'below_floor' | 'above_ceiling';
};

const at = (value: number, perM: number) => (value * perM) / 1_000_000;

export function toBillingRow(log: UsageLog, rate: PublishedRate = CHAT_RATE): BillingRow {
  const tokens = Number(log.tokens_used) || 0;
  const recorded = Number(log.cost_usd) || 0;
  const floor = at(tokens, rate.inputPerM);
  const ceiling = at(tokens, rate.outputPerM);

  // A cent of slack so rounding in the recorded numeric column never reads as a
  // wrong price.
  const slack = 0.0000005;
  const verdict: BillingRow['verdict'] =
    recorded < floor - slack ? 'below_floor' : recorded > ceiling + slack ? 'above_ceiling' : 'in_range';

  return {
    ...log,
    tokens,
    recorded,
    floor,
    ceiling,
    perMillion: tokens > 0 ? (recorded / tokens) * 1_000_000 : 0,
    verdict,
  };
}

export type Totals = {
  count: number;
  tokens: number;
  recorded: number;
  floor: number;
  ceiling: number;
  belowFloor: number;
  aboveCeiling: number;
};

export function totalsOf(rows: BillingRow[]): Totals {
  return rows.reduce<Totals>(
    (sum, row) => ({
      count: sum.count + 1,
      tokens: sum.tokens + row.tokens,
      recorded: sum.recorded + row.recorded,
      floor: sum.floor + row.floor,
      ceiling: sum.ceiling + row.ceiling,
      belowFloor: sum.belowFloor + (row.verdict === 'below_floor' ? 1 : 0),
      aboveCeiling: sum.aboveCeiling + (row.verdict === 'above_ceiling' ? 1 : 0),
    }),
    { count: 0, tokens: 0, recorded: 0, floor: 0, ceiling: 0, belowFloor: 0, aboveCeiling: 0 }
  );
}

export type Group = {
  key: string;
  label: string;
  count: number;
  tokens: number;
  recorded: number;
};

function groupRows(rows: BillingRow[], keyOf: (row: BillingRow) => string, labelOf: (row: BillingRow) => string): Group[] {
  const map = new Map<string, Group>();

  rows.forEach((row) => {
    const key = keyOf(row);
    const existing = map.get(key);

    if (existing) {
      existing.count += 1;
      existing.tokens += row.tokens;
      existing.recorded += row.recorded;
      return;
    }

    map.set(key, { key, label: labelOf(row), count: 1, tokens: row.tokens, recorded: row.recorded });
  });

  return Array.from(map.values()).sort((a, b) => b.recorded - a.recorded);
}

// By subject. The log's subject column holds the school subject ("arabic"),
// not the lesson, so a per-lesson split is NOT derivable from these records and
// the page says so instead of guessing.
export function bySubject(rows: BillingRow[]): Group[] {
  return groupRows(
    rows,
    (row) => row.subject || 'بدون مادة',
    (row) => row.subject || 'بدون مادة'
  );
}

export function byStudent(rows: BillingRow[]): Group[] {
  return groupRows(
    rows,
    (row) => row.student_id || row.student_name || 'غير معروف',
    (row) => row.student_name || 'غير معروف'
  );
}

export function byDay(rows: BillingRow[]): Group[] {
  return groupRows(
    rows,
    (row) => row.created_at.slice(0, 10),
    (row) => row.created_at.slice(0, 10)
  ).sort((a, b) => a.key.localeCompare(b.key));
}

export function byType(rows: BillingRow[]): Group[] {
  return groupRows(
    rows,
    (row) => row.interaction_type || 'غير معروف',
    (row) => row.interaction_type || 'غير معروف'
  );
}

// Months are taken from the rows themselves, so the picker never offers a month
// with nothing in it.
export function monthOf(iso: string): string {
  return iso.slice(0, 7);
}

export function monthsIn(rows: UsageLog[]): string[] {
  const set = new Set(rows.map((row) => monthOf(row.created_at)));
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function inMonth(rows: UsageLog[], month: string): UsageLog[] {
  return rows.filter((row) => monthOf(row.created_at) === month);
}

const MONTH_NAMES = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

export function monthLabel(month: string): string {
  const [year, index] = month.split('-');
  const name = MONTH_NAMES[Number(index) - 1] || month;

  return `${name} ${year}`;
}

export function money(value: number, digits = 4): string {
  return `$${value.toFixed(digits)}`;
}

export function tokensText(value: number): string {
  return new Intl.NumberFormat('en-US').format(Math.round(value));
}

export function whenText(iso: string): string {
  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) return iso;

  const pad = (n: number) => String(n).padStart(2, '0');

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
    date.getMinutes()
  )}`;
}

// The CSV behind the numbers: one line per recorded call, with the published
// band next to what was recorded, so the file can be checked line by line.
export function toCsv(rows: BillingRow[], rate: PublishedRate = CHAT_RATE): string {
  const head = [
    'created_at',
    'student_name',
    'student_id',
    'interaction_type',
    'subject',
    'model',
    'tokens_total',
    'cost_recorded_usd',
    'rate_in_per_million',
    'rate_out_per_million',
    'cost_floor_usd',
    'cost_ceiling_usd',
    'effective_per_million_usd',
    'verdict',
  ];

  const cell = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;

  const body = rows.map((row) =>
    [
      row.created_at,
      row.student_name,
      row.student_id ?? '',
      row.interaction_type,
      row.subject ?? '',
      row.model,
      row.tokens,
      row.recorded.toFixed(8),
      rate.inputPerM,
      rate.outputPerM,
      row.floor.toFixed(8),
      row.ceiling.toFixed(8),
      row.perMillion.toFixed(6),
      row.verdict,
    ]
      .map(cell)
      .join(',')
  );

  return [head.map(cell).join(','), ...body].join('\r\n');
}

export const VERDICT_LABEL: Record<BillingRow['verdict'], string> = {
  in_range: 'داخل النطاق المنشور',
  below_floor: 'أقل من السعر المنشور',
  above_ceiling: 'أعلى من السعر المنشور',
};
