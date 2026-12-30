-- "أعد الجزء ده": the student asked for the part again. It is a stop like any
-- other, and it says something a pause does not — the part did not land the
-- first time. Same table, same columns, one more kind.
alter table public.lesson_questions
  drop constraint if exists lesson_questions_kind_check;

alter table public.lesson_questions
  add constraint lesson_questions_kind_check
  check (kind in ('pause', 'ask', 'replay'));
