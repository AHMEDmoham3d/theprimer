-- A cache of answers the tutor already gave, scoped to one lesson.
--
-- The point is not to save pennies at any price: a stored answer may only be
-- served when the new question means the same thing (cosine similarity over an
-- embedding, high threshold) AND a small model confirms the stored answer
-- really answers it. Anything less than certain regenerates.
--
-- The table is optional, exactly like tts_audio_cache: if it is missing the
-- tutor still answers, it just always generates. Nothing here touches an
-- existing table.

create table if not exists public.lesson_answer_cache (
  id uuid primary key default gen_random_uuid(),
  lesson_id text not null,
  question text not null,
  question_hash text not null,
  embedding jsonb,
  dims integer not null default 0,
  answer_text text not null,
  board_steps jsonb not null default '[]'::jsonb,
  model text,
  created_at timestamptz not null default now(),
  hits integer not null default 0,
  last_hit_at timestamptz,
  deleted_at timestamptz,
  constraint lesson_answer_cache_question_unique unique (lesson_id, question_hash)
);

alter table public.lesson_answer_cache enable row level security;

-- No policies on purpose: only the service role used by the API reads or
-- writes this table. Students never touch it directly.

create index if not exists lesson_answer_cache_lesson_idx
  on public.lesson_answer_cache (lesson_id, created_at desc);

-- One row per student question, whether it was served from the cache or
-- generated fresh, with the similarity that decided it. This is the measurement
-- table: if the served share stays near zero the threshold is too high, and a
-- single wrong served answer means it is too low.
create table if not exists public.lesson_answer_cache_uses (
  id bigserial primary key,
  cache_id uuid,
  lesson_id text,
  student_id uuid,
  question text not null,
  similarity double precision,
  decision text not null,
  verifier_model text,
  created_at timestamptz not null default now()
);

alter table public.lesson_answer_cache_uses enable row level security;

create index if not exists lesson_answer_cache_uses_created_idx
  on public.lesson_answer_cache_uses (created_at desc);

create index if not exists lesson_answer_cache_uses_lesson_idx
  on public.lesson_answer_cache_uses (lesson_id, created_at desc);
