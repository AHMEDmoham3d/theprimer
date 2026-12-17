-- The lesson's own text, pasted by the teacher from the real book.
--
-- `content` stays what it was: the short structured sections (objectives,
-- explanation, examples, notes). This new column is the long source text, and
-- it is what the tutor and the board teach from when it exists.
--
-- `source_hash` is a fingerprint of that text. Every cached answer carries the
-- fingerprint it was generated from, so editing the lesson invalidates the old
-- answers instead of serving them against new content.
--
-- Additive only: nothing existing is altered or dropped.

alter table public.curriculum_lessons
  add column if not exists source_text text;

alter table public.curriculum_lessons
  add column if not exists source_hash text;

alter table public.curriculum_lessons
  add column if not exists source_updated_at timestamptz;

comment on column public.curriculum_lessons.source_text is
  'Full lesson text pasted by the teacher; the primary source for the tutor and the board.';
comment on column public.curriculum_lessons.source_hash is
  'sha256 of the normalized source_text, used to invalidate cached answers.';

-- Cached answers remember the lesson text they were generated from. A NULL
-- lesson_hash marks rows written before this column existed: they never match a
-- hash-filtered lookup, so they are simply not served again.
alter table public.lesson_answer_cache
  add column if not exists lesson_hash text;

create index if not exists lesson_answer_cache_lesson_hash_idx
  on public.lesson_answer_cache (lesson_id, lesson_hash);
