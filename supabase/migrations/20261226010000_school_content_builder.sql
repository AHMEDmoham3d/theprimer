-- The school curriculum builder: the fields a school (or the admin) fills in so
-- a lesson can actually be taught, and the language it is taught in.
--
-- Additive only. Every column has a default, so existing rows keep exactly the
-- meaning they had: a lesson whose details were never written reads as empty,
-- and a subject nobody set a term model for reads as two terms.

alter table public.curriculum_grade_subjects
  add column if not exists term_model text not null default 'two_terms';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'curriculum_grade_subjects_term_model_check'
  ) then
    alter table public.curriculum_grade_subjects
      add constraint curriculum_grade_subjects_term_model_check
      check (term_model in ('full_year', 'two_terms'));
  end if;
end $$;

alter table public.curriculum_lessons
  add column if not exists summary text not null default '',
  add column if not exists key_points text not null default '',
  add column if not exists focus_note text not null default '',
  add column if not exists details_updated_at timestamptz;

comment on column public.curriculum_grade_subjects.term_model is
  'full_year = one book covers the whole year; two_terms = the subject is split into first and second term.';
comment on column public.curriculum_lessons.summary is
  'What the lesson talks about, written by the school/admin. The tutor teaches from this, never from the title.';
comment on column public.curriculum_lessons.key_points is
  'The points that must land in the lesson, one per line.';
comment on column public.curriculum_lessons.focus_note is
  'What to slow down on when the lesson is hard.';
comment on column public.curriculum_lessons.details_updated_at is
  'When the details above were last written. Null means the lesson still carries only a name, and is not taught.';

-- A lesson is taught in the language of its subject, not only in Arabic or
-- English. The prepared teaching is stored per lesson, language and part.
alter table public.trial_lessons drop constraint if exists trial_lessons_language_check;
alter table public.trial_lessons add constraint trial_lessons_language_check
  check (language in ('ar', 'en', 'fr', 'de', 'it', 'es', 'ja'));
