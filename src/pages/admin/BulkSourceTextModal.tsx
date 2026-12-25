import { useState } from 'react';
import { Loader2, Upload, X } from 'lucide-react';

import {
  adminBulkSourceText,
  type BulkSourceTextResult,
  type BulkSourceTextRow,
} from '../../lib/adminCurriculumApi';

// A whole chapter arrives as one file: a row per lesson, the lesson named or
// identified, and the text a person typed. The same rows are sent twice, first
// to show what will happen and then to do it, so the admin never saves a file
// they have not seen the plan for.

const INPUT_CLASS =
  'mt-1 w-full rounded-lg border border-[#2a2a2a] bg-[#0f0f0f] px-3 py-2 text-sm text-white placeholder:text-neutral-600 focus:border-emerald-500/40 focus:outline-none';

const ID_KEYS = ['lesson_id', 'id', 'lessonid'];
const NAME_KEYS = ['name', 'lesson_name', 'title', 'اسم الدرس', 'الدرس', 'اسم'];
const TEXT_KEYS = ['text', 'source_text', 'content', 'نص الدرس', 'النص', 'المحتوى'];

function parseCsv(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

function indexOfKey(header: string[], keys: string[]): number {
  return header.findIndex((cell) => keys.includes(cell.trim().toLowerCase()));
}

/** Reads the file into the rows the server expects, and says what it could not read. */
function readRows(cells: string[][]): {
  rows: BulkSourceTextRow[];
  problems: string[];
} {
  const problems: string[] = [];
  if (cells.length === 0) return { rows: [], problems: ['الملف فاضي.'] };

  const header = cells[0].map((cell) => cell.trim().toLowerCase());
  const idIndex = indexOfKey(header, ID_KEYS);
  const nameIndex = indexOfKey(header, NAME_KEYS);
  const textIndex = indexOfKey(header, TEXT_KEYS);

  let idColumn = -1;
  let nameColumn = -1;
  let textColumn = -1;
  let body: string[][];

  if (textIndex !== -1 && (idIndex !== -1 || nameIndex !== -1)) {
    idColumn = idIndex;
    nameColumn = nameIndex;
    textColumn = textIndex;
    body = cells.slice(1);
  } else if (cells[0].length === 2) {
    // No header, two columns: the lesson, then its text.
    nameColumn = 0;
    textColumn = 1;
    body = cells;
  } else {
    return {
      rows: [],
      problems: [
        'مش لاقي عناوين الأعمدة. لازم يكون في صف أول فيه عمود للدرس (name أو lesson_id) وعمود للنص (text).',
      ],
    };
  }

  const rows: BulkSourceTextRow[] = [];
  body.forEach((cells, index) => {
    const name = nameColumn >= 0 ? String(cells[nameColumn] ?? '').trim() : '';
    const lessonId = idColumn >= 0 ? String(cells[idColumn] ?? '').trim() : '';
    const text = String(cells[textColumn] ?? '');
    if (!name && !lessonId) {
      problems.push(`صف ${index + 2}: مفيهوش اسم درس ولا lesson_id — اتجاهل.`);
      return;
    }
    rows.push({ name: name || undefined, lesson_id: lessonId || undefined, text });
  });

  return { rows, problems };
}

export function BulkSourceTextModal({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [gradeCode, setGradeCode] = useState('');
  const [subjectKey, setSubjectKey] = useState('');
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<BulkSourceTextRow[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [preview, setPreview] = useState<BulkSourceTextResult | null>(null);
  const [result, setResult] = useState<BulkSourceTextResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function reset() {
    setRows([]);
    setProblems([]);
    setPreview(null);
    setResult(null);
    setError('');
  }

  async function handleFile(file: File) {
    reset();
    setFileName(file.name);
    const text = await file.text();
    const { rows: parsed, problems: readProblems } = readRows(parseCsv(text));
    setRows(parsed);
    setProblems(readProblems);
    if (parsed.length === 0) {
      setError('الملف مفيهوش صفوف قابلة للقراءة.');
    }
  }

  async function run(dry: boolean) {
    if (rows.length === 0) return;
    setBusy(true);
    setError('');
    try {
      const payload = {
        rows,
        dry,
        grade_code: gradeCode.trim() || undefined,
        subject_key: subjectKey.trim() || undefined,
      };
      const answer = await adminBulkSourceText(payload);
      if (dry) {
        setPreview(answer);
        setResult(null);
      } else {
        setResult(answer);
        onSaved(
          `اتحفظ نص ${answer.saved ?? 0} درس، والداتابيز فيها ${answer.verified ?? 0} منهم بالنص فعلًا.`
        );
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'حصل خطأ.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4">
      <div className="w-full max-w-3xl rounded-2xl border border-[#2a2a2a] bg-[#141414] p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-white">استيراد نصوص الدروس</h3>
            <p className="mt-1 text-xs leading-6 text-neutral-400">
              ملف CSV فيه عمود للدرس (اسم الدرس أو lesson_id) وعمود للنص.
              النص اللي بيكتبه إنسان هو المحتوى الحقيقي، فبيبقى متاح للطالب على طول.
              من Excel: Save As → CSV UTF-8.
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-neutral-400 hover:bg-[#1c1c1c] hover:text-white"
            aria-label="إغلاق"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-neutral-400">
            الصف (اختياري — يضيّق البحث)
            <input
              className={INPUT_CLASS}
              value={gradeCode}
              onChange={(event) => setGradeCode(event.target.value)}
              placeholder="primary_1"
            />
          </label>
          <label className="block text-xs text-neutral-400">
            المادة (اختياري — يضيّق البحث)
            <input
              className={INPUT_CLASS}
              value={subjectKey}
              onChange={(event) => setSubjectKey(event.target.value)}
              placeholder="math_ar"
            />
          </label>
        </div>

        <label className="mt-4 flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-[#2f2f2f] bg-[#0f0f0f] px-4 py-4 text-sm text-neutral-300 hover:border-emerald-500/40">
          <Upload size={16} />
          {fileName || 'اختار ملف CSV'}
          <input
            type="file"
            accept=".csv,.txt,text/csv"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleFile(file);
            }}
          />
        </label>

        {rows.length > 0 && (
          <p className="mt-3 text-xs text-neutral-400">
            اتحمّل {rows.length} صف من الملف.
          </p>
        )}

        {problems.length > 0 && (
          <ul className="mt-2 max-h-24 space-y-1 overflow-y-auto text-xs text-amber-400">
            {problems.slice(0, 8).map((problem) => (
              <li key={problem}>• {problem}</li>
            ))}
          </ul>
        )}

        {error && <p className="mt-3 text-sm text-red-400">{error}</p>}

        {preview && (
          <div className="mt-4 rounded-xl border border-[#2a2a2a] bg-[#0f0f0f] p-4 text-sm">
            <p className="font-medium text-white">
              معاينة: هيتحفظ {preview.toSave ?? 0} من {preview.rows} صف.
            </p>
            {preview.rejected.length > 0 && (
              <div className="mt-2">
                <p className="text-xs text-red-400">
                  اترفض {preview.rejected.length} صف:
                </p>
                <ul className="mt-1 max-h-32 space-y-1 overflow-y-auto text-xs text-neutral-400">
                  {preview.rejected.map((row) => (
                    <li key={`${row.row}-${row.name}`}>
                      صف {row.row} — {row.name}: {row.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {preview.truncated.length > 0 && (
              <div className="mt-2 text-xs text-amber-400">
                <p>اتقص {preview.truncated.length} صف عند ٤٠٠ ألف حرف:</p>
                <ul className="mt-1 max-h-24 space-y-1 overflow-y-auto">
                  {preview.truncated.map((row) => (
                    <li key={`${row.row}-${row.name}`}>
                      صف {row.row} — {row.name}: كان {row.chars} حرف.
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {result && (
          <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm">
            <p className="font-medium text-emerald-300">
              اتحفظ {result.saved ?? 0} درس. الداتابيز فيها {result.verified ?? 0} منهم بالنص فعلًا.
            </p>
            {(result.failed?.length ?? 0) > 0 && (
              <ul className="mt-2 max-h-24 space-y-1 overflow-y-auto text-xs text-red-400">
                {result.failed?.map((row) => (
                  <li key={`${row.row}-${row.name}`}>
                    {row.name}: {row.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm text-neutral-400 hover:text-white"
          >
            إغلاق
          </button>
          <button
            disabled={busy || rows.length === 0}
            onClick={() => void run(true)}
            className="rounded-lg border border-[#2f2f2f] px-4 py-2 text-sm text-white disabled:opacity-40"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : 'معاينة'}
          </button>
          <button
            disabled={busy || !preview || (preview.toSave ?? 0) === 0}
            onClick={() => void run(false)}
            className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-black disabled:opacity-40"
          >
            احفظ {preview ? preview.toSave ?? 0 : 0} صف
          </button>
        </div>
      </div>
    </div>
  );
}
