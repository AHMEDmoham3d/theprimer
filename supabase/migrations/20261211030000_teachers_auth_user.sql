-- A teacher is a login, not just a row.
-- Until now a teacher row carried a name, a school and a subject, and nothing
-- that said which sign-in belongs to it, so «طلابي» had nothing to scope by.
-- One login maps to at most one teacher row.
alter table public.teachers
  add column if not exists auth_user_id uuid references auth.users(id) on delete set null;

create unique index if not exists teachers_auth_user_id_unique
  on public.teachers(auth_user_id)
  where auth_user_id is not null;

-- The link is set when a teacher first signs in with the email on their row,
-- by the server only (service role); the browser never writes it.
comment on column public.teachers.auth_user_id is
  'The auth user for this teacher. Set server-side on first sign-in; one login per teacher row.';
