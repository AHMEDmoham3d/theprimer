-- Reading a book's table of contents is a job of its own: it runs in batches,
-- stops at a daily cap, and must resume the next day without redoing a book.
-- These columns hold that state per book. Additive only; every existing row
-- starts as 'pending', which is exactly where a book that has not been read yet
-- belongs.

alter table public.curriculum_books
  add column if not exists toc_status text not null default 'pending',
  add column if not exists toc_units_count integer,
  add column if not exists toc_error text,
  add column if not exists toc_last_attempt_at timestamptz;

create index if not exists curriculum_books_toc_status_idx
  on public.curriculum_books (toc_status);

comment on column public.curriculum_books.toc_status is
  'pending = not read yet; extracted = table of contents read, waiting for review; failed = the read failed; saved = units and lessons were written.';
