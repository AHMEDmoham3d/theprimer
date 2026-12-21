import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, Loader2, ScanSearch, X } from 'lucide-react';

import { Card } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import type { AdminPageProps } from './types';

// Ministry books already imported as structure (source = 'ministry'). The table
// of contents is read by the server (api/curriculum-toc) and shown here for
// review: nothing is written until the admin presses save.

interface BookRow {
  id: string;
  title: string;
  language: string;
  book_type: string;
  term: string;
  source_url: string;
  subject_id: string;
}

interface UnitDraft {
  group?: string | null;
  name?: string;
  page?: number | null;
  lessons?: { name?: string; page?: number | null }[];
}

export function AdminMinistryImport(_: AdminPageProps) {
  const [books, setBooks] = useState<BookRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<{ book: BookRow; units: UnitDraft[]; pagesSent?: number } | null>(null);
  const [saved, setSaved] = useState('');

  useEffect(() => {
    supabase
      .from('curriculum_books')
      .select('id, title, language, book_type, term, source_url, subject_id')
      .eq('source', 'ministry')
      .order('title')
      .limit(300)
      .then(({ data, error: dbError }) => {
        if (dbError) setError(dbError.message);
        setBooks((data || []) as BookRow[]);
        setLoading(false);
      });
  }, []);

  const pdfBooks = useMemo(
    () => books.filter(book => book.source_url.toLowerCase().endsWith('.pdf')),
    [books]
  );

  const token = async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || '';
  };

  const extract = async (book: BookRow) => {
    setBusyId(book.id);
    setError('');
    setSaved('');
    try {
      const response = await fetch('/api/admin-curriculum', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await token()}`,
        },
        body: JSON.stringify({ action: 'toc_extract', bookId: book.id }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'الاستخراج فشل.');
      setDraft({ book, units: result.units || [], pagesSent: result.pages_sent });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const save = async () => {
    if (!draft) return;
    setBusyId(draft.book.id);
    setError('');
    try {
      const response = await fetch('/api/admin-curriculum', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await token()}`,
        },
        body: JSON.stringify({ action: 'toc_save', bookId: draft.book.id, units: draft.units }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'الحفظ فشل.');
      setSaved(`اتحفظ ${result.savedUnits} وحدة و${result.savedLessons} درس.`);
      setDraft(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">فهارس مناهج الوزارة</h2>
        <p className="mt-1 text-sm text-slate-400">
          الهيكل مستورد بالفعل (منهج + صفوف + مواد + كتب). هنا تقرا فهرس كتاب من صفحاته الأولى
          وتشوف الوحدات والدروس قبل أي حفظ. مفيش كتاب بيتحفظ من غير موافقتك.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}
      {saved && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
          {saved}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-slate-400">
          <Loader2 className="animate-spin" size={16} /> بيحمّل الكتب...
        </div>
      ) : (
        <Card className="p-0">
          <div className="max-h-[420px] overflow-auto divide-y divide-white/5">
            {pdfBooks.map(book => (
              <div key={book.id} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm text-white">{book.title}</p>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {book.language.toUpperCase()} · {book.book_type} ·{' '}
                    {book.source_url.split('/').pop()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => extract(book)}
                  disabled={busyId === book.id}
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

      {draft && (
        <Card className="space-y-4 p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-white">مراجعة قبل الحفظ — {draft.book.title}</h3>
              <p className="mt-1 text-xs text-slate-400">
                {draft.units.length} وحدة.
                {typeof draft.pagesSent === 'number'
                  ? ` اتقرأ ${draft.pagesSent} صفحات من أول الكتاب بس.`
                  : ''}{' '}
                عدّل أو امسح أي وحدة مش عايزها، وبعدها احفظ.
              </p>
            </div>
            <button type="button" onClick={() => setDraft(null)} className="text-slate-400">
              <X size={18} />
            </button>
          </div>

          <div className="max-h-[420px] space-y-3 overflow-auto">
            {draft.units.map((unit, index) => (
              <div key={`${unit.name}-${index}`} className="rounded-lg border border-white/10 p-3">
                {unit.group ? (
                  <p className="text-xs text-slate-500">{unit.group}</p>
                ) : null}
                <div className="mt-1 flex items-center justify-between gap-3">
                  <input
                    value={unit.name || ''}
                    onChange={event => {
                      const units = [...draft.units];
                      units[index] = { ...unit, name: event.target.value };
                      setDraft({ ...draft, units });
                    }}
                    className="w-full rounded bg-transparent text-sm text-white outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({ ...draft, units: draft.units.filter((_, i) => i !== index) })
                    }
                    className="shrink-0 text-slate-500 hover:text-red-400"
                  >
                    <X size={14} />
                  </button>
                </div>
                {(unit.lessons || []).length ? (
                  <ul className="mt-2 space-y-1 ps-4">
                    {(unit.lessons || []).map((lesson, lessonIndex) => (
                      <li key={`${lesson.name}-${lessonIndex}`} className="text-xs text-slate-300">
                        {lesson.name}
                        {lesson.page ? <span className="text-slate-500"> — ص {lesson.page}</span> : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={save}
              disabled={busyId === draft.book.id || !draft.units.length}
              className="btn-primary text-xs"
            >
              {busyId === draft.book.id ? (
                <Loader2 className="animate-spin" size={14} />
              ) : (
                <Check size={14} />
              )}
              احفظ الوحدات والدروس
            </button>
            <span className="text-xs text-slate-500">
              <BookOpen size={12} className="inline" /> الأسماء بس — مفيش أي نص من الكتاب.
            </span>
          </div>
        </Card>
      )}
    </div>
  );
}
