import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, Loader2, Pause, Play, ScanSearch, X } from 'lucide-react';

import { Card } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import type { AdminPageProps } from './types';

// Ministry books imported as structure (source = 'ministry'). The table of
// contents is read by the server (api/admin-curriculum → toc_*) and shown here
// for review. Reading a book never writes units; only "احفظ" does.

interface BookRow {
  id: string;
  title: string;
  language: string;
  book_type: string;
  term: string;
  source_url: string;
  toc_status: string | null;
  toc_units_count: number | null;
}

interface UnitDraft {
  group?: string | null;
  name?: string;
  page?: number | null;
  lessons?: { name?: string; page?: number | null }[];
}

interface Draft {
  book: BookRow;
  units: UnitDraft[];
  pagesSent?: number;
}

interface Preview {
  book: BookRow;
  pages: number;
  thumbs: string[];
  pdfBase64: string;
}

// The server sends the first pages of the book back as a PDF; they are drawn
// here in the browser so the admin can see what each page actually is before
// anything goes to a model. Nothing leaves the machine at this step.
async function renderThumbs(base64: string, pages: number): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');

  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);

  const doc = await pdfjs.getDocument({ data: bytes }).promise;
  const out: string[] = [];

  for (let index = 1; index <= Math.min(pages, doc.numPages); index += 1) {
    const page = await doc.getPage(index);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(1, 240 / Math.max(base.width, base.height));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));

    const context = canvas.getContext('2d');
    if (!context) throw new Error('المتصفح مش قادر يرسم صفحة الـPDF.');

    const render = page.render as unknown as (params: {
      canvasContext: CanvasRenderingContext2D;
      viewport: unknown;
    }) => { promise: Promise<void> };

    await render.call(page, { canvasContext: context, viewport }).promise;
    out.push(canvas.toDataURL('image/jpeg', 0.7));
  }

  return out;
}

interface Stats {
  pending: number;
  extracted: number;
  failed: number;
  saved: number;
  usedToday: number;
}

const DEFAULT_DAILY_CAP = 20;

const STATUS_LABEL: Record<string, string> = {
  pending: 'لسه',
  extracted: 'مستخرج — مستني مراجعة',
  failed: 'فشل',
  saved: 'محفوظ',
};

// The picked pages are drawn again, bigger, and sent as images. A whole PDF of
// eight scanned pages is several megabytes and the request body has a limit; a
// few JPEGs are a fraction of that, and only the chosen pages leave the browser.
async function renderPageImages(
  base64: string,
  pages: number[]
): Promise<{ mime: string; data: string }[]> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');

  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);

  const doc = await pdfjs.getDocument({ data: bytes }).promise;
  const out: { mime: string; data: string }[] = [];

  for (const pageNumber of pages) {
    const page = await doc.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(3, 1500 / Math.max(base.width, base.height));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));

    const context = canvas.getContext('2d');
    if (!context) throw new Error('المتصفح مش قادر يرسم الصفحة.');

    const render = page.render as unknown as (params: {
      canvasContext: CanvasRenderingContext2D;
      viewport: unknown;
    }) => { promise: Promise<void> };

    await render.call(page, { canvasContext: context, viewport }).promise;

    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    out.push({ mime: 'image/jpeg', data: dataUrl.split(',')[1] || '' });
  }

  return out.filter(image => image.data);
}

export function AdminMinistryImport(_: AdminPageProps) {
  const [books, setBooks] = useState<BookRow[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [dailyCap, setDailyCap] = useState(DEFAULT_DAILY_CAP);
  const [running, setRunning] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [stage, setStage] = useState('');
  const [seconds, setSeconds] = useState(0);
  const stopRef = useRef(false);

  // A visible clock while the model works: a silent minute is what made the
  // last attempt look like nothing happened.
  useEffect(() => {
    if (!busyId) {
      setSeconds(0);
      return;
    }
    const timer = setInterval(() => setSeconds(value => value + 1), 1000);
    return () => clearInterval(timer);
  }, [busyId]);

  const token = async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || '';
  };

  const call = async <T,>(payload: Record<string, unknown>): Promise<T> => {
    const accessToken = await token();
    if (!accessToken) {
      throw new Error('الجلسة خلصت. اعمل خروج ودخول تاني وبعدها جرّب.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90000);

    try {
      const response = await fetch('/api/admin-curriculum', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const raw = await response.text();
      let result: { error?: string; quota?: boolean } & Record<string, unknown> = {};
      try {
        result = raw ? JSON.parse(raw) : {};
      } catch {
        result = {};
      }

      if (!response.ok) {
        const plain = (result.error || raw || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        const failure = new Error(
          `${plain ? plain.slice(0, 240) : 'الطلب فشل.'} (HTTP ${response.status})`
        ) as Error & { quota?: boolean };
        failure.quota = Boolean(result.quota);
        throw failure;
      }

      return result as T;
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        throw new Error('الطلب أخد أكتر من ٩٠ ثانية واتلغى. جرّب تاني.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  const loadBooks = async () => {
    const { data, error: dbError } = await supabase
      .from('curriculum_books')
      .select('id, title, language, book_type, term, source_url, toc_status, toc_units_count')
      .eq('source', 'ministry')
      .like('source_url', '%.pdf')
      .order('title')
      .limit(300);
    if (dbError) setError(dbError.message);
    setBooks((data || []) as BookRow[]);
    setLoading(false);
  };

  const loadStats = async () => {
    try {
      const result = await call<Stats>({ action: 'toc_stats' });
      setStats(result);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    loadBooks();
    loadStats();
  }, []);

  const pdfBooks = useMemo(
    () => books.filter(book => book.source_url.toLowerCase().endsWith('.pdf')),
    [books]
  );

  const extractOne = async (
    book: BookRow,
    pages: number[],
    images: { mime: string; data: string }[]
  ) => {
    const result = await call<{ units: UnitDraft[]; pages_sent?: number }>({
      action: 'toc_extract',
      bookId: book.id,
      pages,
      images,
    });
    return { book, units: result.units || [], pagesSent: result.pages_sent };
  };

  // Step one: look at the first pages locally and pick the table of contents.
  const openPreview = async (book: BookRow) => {
    setBusyId(book.id);
    setError('');
    setNotice('');
    try {
      const result = await call<{ pages: number; pdf_base64: string }>({
        action: 'toc_preview',
        bookId: book.id,
      });
      const thumbs = await renderThumbs(result.pdf_base64, result.pages);
      setPreview({ book, pages: result.pages, thumbs, pdfBase64: result.pdf_base64 });
      setPicked([]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
      setStage('');
    }
  };

  const extractSingle = async (book: BookRow, pages: number[], pdfBase64: string) => {
    if (!pages.length) {
      setError('مفيش صفحات مختارة. دوس على صور صفحات الفهرس الأول، وبعدها اضغط اقرأ.');
      return;
    }
    setBusyId(book.id);
    setError('');
    setNotice('');
    setStage('١/٣ بنجهز صور الصفحات في المتصفح…');
    try {
      const images = await renderPageImages(pdfBase64, pages);
      if (!images.length) throw new Error('مقدرتش أجهز صور الصفحات. جرّب تعمل معاينة تاني.');
      setStage(`٢/٣ بنبعت ${images.length} صفحة للموديل وبنستنى الرد…`);
      const draft = await extractOne(book, pages, images);
      setDrafts(previous => [draft, ...previous.filter(item => item.book.id !== book.id)]);
      setPreview(null);
      setPicked([]);
      setStage('');
      await loadBooks();
      await loadStats();
    } catch (err) {
      setError((err as Error).message);
      await loadBooks();
    } finally {
      setBusyId(null);
    }
  };

  // Paused until the page-scope rule is agreed: every book needs its own
  // table-of-contents pages picked from the preview, and a blind run would send
  // body pages of some books to the model.
  const runBatch = async () => {
    setRunning(false);
    setError('');
    setNotice(
      'الاستخراج بالجملة متوقف لحد ما نتفق على قاعدة اختيار صفحات الفهرس: كل كتاب ليه صفحاته، وبتتحدد من المعاينة الأول — مفيش إرسال لمزوّر قبل كده.'
    );
  };

  const saveDraft = async (draft: Draft) => {
    setBusyId(draft.book.id);
    setError('');
    try {
      const result = await call<{ savedUnits: number; savedLessons: number }>({
        action: 'toc_save',
        bookId: draft.book.id,
        units: draft.units,
      });
      setNotice(
        `${draft.book.title}: اتحفظ ${result.savedUnits} وحدة و${result.savedLessons} درس.`
      );
      setDrafts(previous => previous.filter(item => item.book.id !== draft.book.id));
      await loadBooks();
      await loadStats();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const removeDraft = (bookId: string) =>
    setDrafts(previous => previous.filter(item => item.book.id !== bookId));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">فهارس مناهج الوزارة</h2>
        <p className="mt-1 text-sm text-slate-400">
          الهيكل مستورد بالفعل (منهج + صفوف + مواد + كتب). هنا بتشوف أول صفحات الكتاب في
          المتصفح، بتعلّم على صفحات الفهرس بس، وبعدين بس بتتبعت للموديل وتشوف الوحدات والدروس
          قبل أي حفظ. مفيش كتاب بيتحفظ من غير ما تدوس حفظ.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-300">
          {notice}
        </div>
      )}

      <Card className="space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={runBatch}
            disabled={running}
            className="btn-primary text-xs"
          >
            {running ? <Loader2 className="animate-spin" size={14} /> : <Play size={14} />}
            استخرج الكل
          </button>
          <button
            type="button"
            onClick={() => {
              stopRef.current = true;
            }}
            disabled={!running}
            className="btn-secondary text-xs"
          >
            <Pause size={14} /> إيقاف
          </button>

          <label className="flex items-center gap-2 text-xs text-slate-400" title="عدادنا نحن، مش حد جوجل">
            سقف التطبيق
            <input
              type="number"
              min={1}
              max={200}
              value={dailyCap}
              onChange={event => setDailyCap(Number(event.target.value) || DEFAULT_DAILY_CAP)}
              className="w-16 rounded border border-white/10 bg-transparent px-2 py-1 text-white"
            />
          </label>

          {stats && (
            <span className="text-xs text-slate-400">
              لسه {stats.pending} · مستخرج {stats.extracted} · فشل {stats.failed} · محفوظ{' '}
              {stats.saved} · استخدام اليوم {stats.usedToday}/{dailyCap}
            </span>
          )}
        </div>
        <p className="text-xs text-slate-500">
          الشغل تتابعي: كتاب ورا كتاب، بيقف عند سقف التطبيق (عدادنا إحنا، مش حد جوجل)، وبيكمّل من
          اللي فاضل من غير ما يعيد اللي خلص. حصة جوجل نفسها بتتحسب على المشروع وبتتجدد نص ليل
          بتوقيت المحيط الهادي (١٠ الصبح بتوقيت القاهرة) — لو الموديل ردّ بـ429 الشغل بيقف فورًا
          وبيوريك رسالة جوجل نفسها.
        </p>
      </Card>

      {drafts.length > 0 && (
        <Card className="space-y-4 p-4">
          <h3 className="text-sm font-bold text-white">
            فهارس مستنية مراجعة ({drafts.length})
          </h3>
          <div className="space-y-4">
            {drafts.map(draft => (
              <div key={draft.book.id} className="rounded-lg border border-white/10 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-white">{draft.book.title}</p>
                    <p className="mt-1 text-xs text-slate-400">
                      {draft.units.length} وحدة
                      {typeof draft.pagesSent === 'number'
                        ? ` · اتقرأ ${draft.pagesSent} صفحات من أول الكتاب بس`
                        : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => saveDraft(draft)}
                      disabled={busyId === draft.book.id || !draft.units.length}
                      className="btn-primary text-xs"
                    >
                      {busyId === draft.book.id ? (
                        <Loader2 className="animate-spin" size={14} />
                      ) : (
                        <Check size={14} />
                      )}
                      احفظ
                    </button>
                    <button
                      type="button"
                      onClick={() => removeDraft(draft.book.id)}
                      className="text-slate-500 hover:text-red-400"
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>

                <div className="mt-3 max-h-64 space-y-2 overflow-auto">
                  {draft.units.map((unit, index) => (
                    <div key={`${unit.name}-${index}`} className="rounded border border-white/5 p-2">
                      {unit.group ? <p className="text-[11px] text-slate-500">{unit.group}</p> : null}
                      <div className="flex items-center justify-between gap-2">
                        <input
                          value={unit.name || ''}
                          onChange={event => {
                            const units = [...draft.units];
                            units[index] = { ...unit, name: event.target.value };
                            setDrafts(previous =>
                              previous.map(item =>
                                item.book.id === draft.book.id ? { ...item, units } : item
                              )
                            );
                          }}
                          className="w-full rounded bg-transparent text-sm text-white outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDrafts(previous =>
                              previous.map(item =>
                                item.book.id === draft.book.id
                                  ? { ...item, units: item.units.filter((_, i) => i !== index) }
                                  : item
                              )
                            )
                          }
                          className="shrink-0 text-slate-500 hover:text-red-400"
                        >
                          <X size={13} />
                        </button>
                      </div>
                      {(unit.lessons || []).length ? (
                        <ul className="mt-1 space-y-1 ps-4">
                          {(unit.lessons || []).map((lesson, lessonIndex) => (
                            <li
                              key={`${lesson.name}-${lessonIndex}`}
                              className="text-xs text-slate-300"
                            >
                              {lesson.name}
                              {lesson.page ? (
                                <span className="text-slate-500"> — ص {lesson.page}</span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-slate-400">
          <Loader2 className="animate-spin" size={16} /> بيحمّل الكتب...
        </div>
      ) : (
        <Card className="p-0">
          <div className="max-h-[460px] overflow-auto divide-y divide-white/5">
            {pdfBooks.map(book => (
              <div key={book.id} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm text-white">{book.title}</p>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {book.language.toUpperCase()} · {book.book_type} ·{' '}
                    {STATUS_LABEL[book.toc_status || 'pending'] || book.toc_status}
                    {book.toc_units_count ? ` · ${book.toc_units_count} وحدة` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openPreview(book)}
                  disabled={busyId === book.id || running}
                  className="btn-secondary shrink-0 text-xs"
                >
                  {busyId === book.id ? (
                    <Loader2 className="animate-spin" size={14} />
                  ) : (
                    <ScanSearch size={14} />
                  )}
                  شوف الصفحات
                </button>
              </div>
            ))}
            {!pdfBooks.length && (
              <p className="px-4 py-6 text-sm text-slate-400">مفيش كتب مستوردة لسه.</p>
            )}
          </div>
        </Card>
      )}

      {preview && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/70 p-4">
          <div className="w-full max-w-4xl rounded-xl border border-white/10 bg-slate-950 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-white">{preview.book.title}</p>
                <p className="mt-1 text-xs text-slate-400">
                  دوس على الصفحات اللي فيها فهرس بس. اللي هيتعلم عليه هو اللي هيتبعت للموديل.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPreview(null);
                  setPicked([]);
                }}
                className="shrink-0 text-slate-500 hover:text-red-400"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-3 grid max-h-[60vh] grid-cols-4 gap-3 overflow-auto sm:grid-cols-6">
              {preview.thumbs.map((thumb, index) => {
                const page = index + 1;
                const on = picked.includes(page);
                return (
                  <button
                    key={page}
                    type="button"
                    onClick={() => {
                      setPicked(previous => {
                        if (previous.includes(page)) {
                          return previous.filter(item => item !== page);
                        }
                        if (previous.length >= 3) {
                          setError('أقصى ٣ صفحات في المرة. شيل واحدة الأول.');
                          return previous;
                        }
                        setError('');
                        return [...previous, page].sort((a, b) => a - b);
                      });
                    }}
                    className={`overflow-hidden rounded border-2 text-start ${
                      on ? 'border-emerald-400' : 'border-white/10 hover:border-white/30'
                    }`}
                  >
                    <img src={thumb} alt={`صفحة ${page}`} className="w-full" />
                    <span
                      className={`block px-1 py-0.5 text-center text-[11px] ${
                        on ? 'bg-emerald-400/20 text-emerald-200' : 'text-slate-400'
                      }`}
                    >
                      صفحة {page}
                    </span>
                  </button>
                );
              })}
            </div>

            {error && (
              <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-sm text-red-200">
                {error}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => extractSingle(preview.book, picked, preview.pdfBase64)}
                disabled={busyId === preview.book.id}
                className="btn-primary text-xs"
              >
                {busyId === preview.book.id ? (
                  <Loader2 className="animate-spin" size={14} />
                ) : (
                  <ScanSearch size={14} />
                )}
                اقرأ الفهرس من {picked.length ? `(${picked.length}) صفحة` : 'الصفحات المختارة'}
              </button>
              <span className="text-xs text-slate-400">
                {busyId === preview.book.id
                  ? `${stage || 'بنشتغل…'}${seconds ? ` (${seconds} ثانية)` : ''}`
                  : picked.length
                    ? `هيتبعت: ${picked.join('، ')}`
                    : 'لسه مفيش صفحات مختارة — دوس على صور صفحات الفهرس.'}
              </span>
            </div>
          </div>
        </div>
      )}

      <p className="text-xs text-slate-500">
        <BookOpen size={12} className="inline" /> اللي بيتبعت للموديل هو الصفحات اللي بتعلّم
        عليها من أول ٨ صفحات بس — مش الكتاب كله ومش المتن. ومفيش أي نص من متن الكتاب بيتخزن. تنبيه: على الطبقة المجانية من جوجل، المحتوى
        المُرسل ممكن يُستخدم لتحسين منتجاتهم وممكن يراجعه بشري — عشان كده الحد مقصور على صفحات
        الفهرس.
      </p>
    </div>
  );
}
