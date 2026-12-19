-- The student's own copy of an answer.
--
-- lesson_answer_cache holds an answer once, for the lesson. This table holds
-- how that same answer was said to one student: their wording, their level,
-- their examples. Two different things, two rows, so the shared answer is
-- never overwritten by one student's version.
--
-- Read path: when a student asks a question they already asked, the API serves
-- this copy straight away and no model call happens at all. When the shared
-- cache serves an answer for the first time, the version produced for this
-- student is written here.
--
-- The table is optional, exactly like lesson_answer_cache and tts_audio_cache:
-- if it is missing the tutor still answers, it just always generates. Nothing
-- here touches an existing table.

create table if not exists public.student_answer_copies (
  id uuid primary key default gen_random_uuid(),
  student_id text not null,
  lesson_id text not null,
  question text not null,
  question_hash text not null,
  answer_text text not null,
  board_steps jsonb not null default '[]'::jsonb,
  source_cache_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint student_answer_copies_unique unique (student_id, lesson_id, question_hash)
);

alter table public.student_answer_copies enable row level security;

-- No policies on purpose: only the service role used by the API reads or
-- writes this table. A student never reads another student's copy.

create index if not exists student_answer_copies_student_idx
  on public.student_answer_copies (student_id, lesson_id);

revoke all on public.student_answer_copies from public, anon, authenticated;
