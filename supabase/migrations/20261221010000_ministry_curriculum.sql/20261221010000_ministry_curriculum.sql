-- Ministry curriculum import: structure only (official unit and lesson names).
--
-- Additive only. Every column added here gets a default that leaves existing
-- rows exactly as they are: `source` defaults to 'manual', so Ahmed's own
-- content is never confused with imported ministry content, and nothing that
-- already exists is updated, renamed or deleted.
--
-- The book level the ministry publishes (student book, workbook, story, ...)
-- has no home in the current schema, so it gets its own small table. Units can
-- point at the book they came from; nothing reads it yet.

alter table public.curricula
  add column if not exists source text not null default 'manual',
  add column if not exists source_url text;

alter table public.curriculum_grades
  add column if not exists source text not null default 'manual';

alter table public.curriculum_grade_subjects
  add column if not exists source text not null default 'manual',
  add column if not exists language text not null default 'ar';

alter table public.curriculum_units
  add column if not exists source text not null default 'manual',
  add column if not exists group_name text;

alter table public.curriculum_lessons
  add column if not exists source text not null default 'manual',
  add column if not exists source_page integer;

create table if not exists public.curriculum_books (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.curriculum_grade_subjects(id) on delete cascade,
  title text not null,
  language text not null default 'ar',
  book_type text not null default 'كتاب الطالب',
  term text not null default 'first',
  source_url text not null,
  source text not null default 'ministry',
  page_count integer,
  created_at timestamptz not null default now()
);

-- A book is unique inside its subject. The ministry catalogue itself lists one
-- file under two grades (naho_general_TR1_1sec.pdf under 1st and 2nd secondary),
-- so a global URL key would drop a real book.
drop index if exists public.curriculum_books_source_url_key;
create unique index if not exists curriculum_books_subject_url_key
  on public.curriculum_books (subject_id, source_url);
create index if not exists curriculum_books_subject_idx
  on public.curriculum_books (subject_id);

alter table public.curriculum_units
  add column if not exists book_id uuid references public.curriculum_books(id) on delete set null;

alter table public.curriculum_books enable row level security;

drop policy if exists "anon_select_curriculum_books" on public.curriculum_books;
create policy "anon_select_curriculum_books" on public.curriculum_books
  for select to anon, authenticated using (true);

comment on column public.curricula.source is
  'manual = written in the admin panel; ministry = imported from studentbooks.moe.gov.eg';
comment on column public.curriculum_grade_subjects.language is
  'Language of the book: ar, en, fr, de, it, es, ja.';
comment on column public.curriculum_units.group_name is
  'Optional section inside the book that groups units (e.g. أولاً: الجبر والهندسة الفراغية).';
comment on column public.curriculum_lessons.source_page is
  'Page number of this lesson in the ministry book, as printed in its table of contents.';
