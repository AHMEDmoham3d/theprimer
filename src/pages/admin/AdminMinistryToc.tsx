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
  const stopRef = useRef(false);

  const token = async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || '';
  };

  const call = async <T,>(payload: Record<string, unknown>): Promise<T> => {
    const response = await fetch('/api/admin-curriculum', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${await token()}`,
      },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const failure = new Error(result.error || 'الطلب فشل.') as Error & { quota?: boolean };
      failure.quota = Boolean(result.quota);
      throw failure;
    }
    return result as T;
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

  const extractOne = async (book: BookRow) => {
    const result = await call<{ units: UnitDraft[]; pages_sent?: number }>({
      action: 'toc_extract',
      bookId: book.id,
    });
    return { book, units: result.units || [], pagesSent: result.pages_sent };
  };

  const extractSingle = async (book: BookRow) => {
    setBusyId(book.id);
    setError('');
    setNotice('');
    try {
      const draft = await extractOne(book);
      setDrafts(previous => [draft, ...previous.filter(item => item.book.id !== book.id)]);
      await loadBooks();
      await loadStats();
    } catch (err) {
      setError((err as Error).message);
      await loadBooks();
    } finally {
      setBusyId(null);
    }
  };

  // One book at a time, capped per day, resumable: the server hands out the
  // next book that is still pending, so a stopped run continues where it left.
  const runBatch = async () => {
    setRunning(true);
    stopRef.current = false;
    setError('');
    setNotice('');

    try {
      for (;;) {
        if (stopRef.current) {
          setNotice('وقفت. اللي اتقرأ محفوظ كحالة، وتقدر تكمّل بعدين.');
          break;
        }

        const current = await call<Stats>({ action: 'toc_stats' });
        setStats(current);

        if (current.usedToday >= dailyCap) {
          setNotice(`وصلنا سقف اليوم (${dailyCap}). كمّل بكرة أو ارفع السقف.`);
          break;
        }

        const next = await call<{ book: BookRow | null; remaining: number }>({ action: 'toc_next' });
        if (!next.book) {
          setNotice('مفيش كتب فاضلة في القائمة.');
          break;
        }

        setBusyId(next.book.id);
        try {
          const draft = await extractOne(next.book);
          setDrafts(previous => [draft, ...previous.filter(item => item.book.id !== next.book!.id)]);
        } catch (err) {
          const failure = err as Error & { quota?: boolean };
          setError(`${next.book.title}: ${failure.message}`);
          if (failure.quota) {
            setNotice(
              'جوجل ردّت بحد الحصة (429). وقفت ومش هعيد المحاولة. الحصة بتتجدد نص ليل بتوقيت المحيط الهادي (١٠ الصبح بتوقيت القاهرة) — شغّل تاني بعدها وهيكمّل من اللي فاضل.'
            );
            break;
          }
        }
        await loadBooks();
        await loadStats();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
      setRunning(false);
    }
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
          الهيكل مستورد بالفعل (منهج + صفوف + مواد + كتب). هنا يتقرأ فهرس كل كتاب من أول ٨ صفحات
          بس، وتشوف الوحدات والدروس قبل أي حفظ. مفيش كتاب بيتحفظ من غير ما تدوس حفظ.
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
                  onClick={() => extractSingle(book)}
                  disabled={busyId === book.id || running}
                  className="btn-secondary shrink-0 text-xs"
                >
                  {busyId === book.id ? (
                    <Loader2 className="animate-spin" size={14} />
                  ) : (
                    <ScanSearch size={14} />
                  )}
                  استخرج الفهرس
                </button>
              </div>
            ))}
            {!pdfBooks.length && (
              <p className="px-4 py-6 text-sm text-slate-400">مفيش كتب مستوردة لسه.</p>
            )}
          </div>
        </Card>
      )}

      <p className="text-xs text-slate-500">
        <BookOpen size={12} className="inline" /> اللي بيتبعت للموديل هو أول ٨ صفحات بس (صفحات
        الفهرس)، ومفيش أي نص من متن الكتاب بيتخزن. تنبيه: على الطبقة المجانية من جوجل، المحتوى
        المُرسل ممكن يُستخدم لتحسين منتجاتهم وممكن يراجعه بشري — عشان كده الحد مقصور على صفحات
        الفهرس.
      </p>
    </div>
  );
}
