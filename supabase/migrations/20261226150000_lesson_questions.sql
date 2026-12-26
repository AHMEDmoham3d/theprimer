-- Every stop a student makes in a lesson, and every question they ask there.
--
-- This is the record the per-student profile will be built from: which part
-- they stopped in, where inside it, what they asked, what the tutor answered,
-- and whether the answer came from the lesson or was refused as outside it.
--
-- Nothing here is read by a student. The API writes it with the service role;
-- the browser never sees another student's questions.

create table if not exists public.lesson_questions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  -- 'pause' is the stop on its own; 'ask' is a stop that carried a question.
  kind text not null default 'ask' check (kind in ('pause', 'ask')),
  student_id text,
  lesson_id text,
  entry_token text,
  part integer not null default 1,
  segment_index integer not null default 0,
  position_ms integer not null default 0,
  question text,
  question_hash text,
  answer text,
  -- lesson = answered from the lesson, outside = not in this lesson,
  -- no_content = the lesson carries only its name.
  scope text,
  board jsonb not null default '[]'::jsonb,
  model text,
  tokens integer not null default 0,
  latency_ms integer,
  voice_ms integer
);

alter table public.lesson_questions enable row level security;

-- No policies on purpose: only the service role used by the API touches it.
revoke all on public.lesson_questions from public, anon, authenticated;

create index if not exists lesson_questions_student_idx
  on public.lesson_questions (student_id, created_at desc);
create index if not exists lesson_questions_lesson_idx
  on public.lesson_questions (lesson_id, created_at desc);
create index if not exists lesson_questions_kind_idx
  on public.lesson_questions (kind, created_at desc);
