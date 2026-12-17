-- Trial lessons: an admin generates one lesson and a single-use link. The link
-- is consumed once on entry; the session that follows survives a refresh
-- because it carries its own session token. Every turn records its token cost
-- so a trial can never run up a bill nobody sees.
--
-- All access goes through the server (service role). Nothing here is readable
-- by the browser directly, so a leaked anon key cannot read a lesson.

create table if not exists public.trial_lessons (
  id uuid primary key default gen_random_uuid(),
  curriculum text,
  stage text,
  lesson_name text not null,
  term text not null default 'term1' check (term in ('term1', 'term2', 'full')),
  language text not null default 'ar' check (language in ('ar', 'en')),
  students_count integer not null default 1,
  prerequisites jsonb not null default '[]'::jsonb,
  content jsonb,
  entry_token text not null unique,
  status text not null default 'live'
    check (status in ('live', 'active', 'used', 'revoked', 'failed')),
  model text,
  tokens_used integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  created_by text,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  completed_at timestamptz
);

create table if not exists public.trial_sessions (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.trial_lessons(id) on delete cascade,
  session_token text not null unique,
  status text not null default 'active'
    check (status in ('active', 'finished', 'expired')),
  turns integer not null default 0,
  tokens_used integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  state jsonb,
  report jsonb,
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists trial_sessions_lesson_idx
  on public.trial_sessions(lesson_id);

create table if not exists public.trial_messages (
  id bigserial primary key,
  session_id uuid not null references public.trial_sessions(id) on delete cascade,
  role text not null check (role in ('assistant', 'user')),
  content text not null,
  tokens integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists trial_messages_session_idx
  on public.trial_messages(session_id, id);

alter table public.trial_lessons enable row level security;
alter table public.trial_sessions enable row level security;
alter table public.trial_messages enable row level security;

revoke all on public.trial_lessons from anon, authenticated;
revoke all on public.trial_sessions from anon, authenticated;
revoke all on public.trial_messages from anon, authenticated;
revoke all on sequence public.trial_messages_id_seq from anon, authenticated;
