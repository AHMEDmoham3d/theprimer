-- What the tutor remembers about one student, and nothing more.
--
-- One row per student, written only from what actually happened in a session:
-- the lesson that was open, the last line the tutor wrote on the board, and the
-- questions the student asked. Nothing here is inferred or invented.
--
-- Separate from the speech cache migration on purpose, so either can be undone
-- on its own.

create table if not exists public.tutor_student_memory (
  student_id uuid primary key,
  lesson_id text,
  lesson_title text,
  lesson_unit text,
  last_line text,
  asked_about text[] not null default '{}',
  got_wrong text[] not null default '{}',
  note text,
  sessions integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.tutor_student_memory enable row level security;

-- No policies: only the service role used by the API may read or write it.

create index if not exists tutor_student_memory_updated_idx
  on public.tutor_student_memory (updated_at);
