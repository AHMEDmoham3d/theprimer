-- One voice, one budget, one generator.
--
-- Two things this closes:
--  * a per-student limit is not a provider limit: sixty students at sixty lines
--    each all land on a project quota of ten, so the budget is now counted per
--    day for the whole project and the call fails closed when it is spent;
--  * two students on the same line used to both miss the cache and both call
--    the provider, so a line is claimed before it is spoken and the loser waits
--    for the winner's audio instead of paying for a second copy.
--
-- Additive only. Rollback: drop table public.tts_inflight; drop function
-- public.tts_reserve(integer); drop table public.tts_daily;

create table if not exists public.tts_daily (
  day date primary key,
  used integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.tts_daily enable row level security;
revoke all on public.tts_daily from public, anon, authenticated;

-- The reservation is the counter: an insert that conflicts only updates while
-- the day is under its cap, so two calls cannot both take the last unit.
create or replace function public.tts_reserve(p_cap integer)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare reserved integer;
begin
  if p_cap < 1 or p_cap > 100000 then raise exception 'Invalid cap'; end if;
  insert into public.tts_daily(day, used)
    values ((now() at time zone 'Africa/Cairo')::date, 1)
    on conflict (day) do update
      set used = public.tts_daily.used + 1, updated_at = now()
      where public.tts_daily.used < p_cap
    returning used into reserved;
  return reserved is not null;
end $$;

revoke all on function public.tts_reserve(integer) from public, anon, authenticated;
grant execute on function public.tts_reserve(integer) to service_role;

create table if not exists public.tts_inflight (
  id text primary key,
  started_at timestamptz not null default now()
);

alter table public.tts_inflight enable row level security;
revoke all on public.tts_inflight from public, anon, authenticated;
