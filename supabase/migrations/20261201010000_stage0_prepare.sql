-- Stage 0 preparation only. Apply BEFORE preview deployment.
-- This does NOT remove existing policies. Lock-down is a separate final step.
begin;
alter table public.students add column if not exists auth_user_id uuid references auth.users(id);
create unique index if not exists students_auth_user_id_unique on public.students(auth_user_id) where auth_user_id is not null;

create table if not exists public.api_usage_logs (
 id uuid primary key default gen_random_uuid(), student_id text, student_name text,
 interaction_type text not null default 'chat', subject text, tokens_used integer not null default 0,
 cost_usd numeric(12,8) not null default 0, model text not null default '', content_preview text,
 created_at timestamptz not null default now()
);
create table if not exists public.api_usage_daily (
 id uuid primary key default gen_random_uuid(), student_id text, student_name text,
 date date not null default current_date, total_tokens integer not null default 0,
 total_cost_usd numeric(12,8) not null default 0, request_count integer not null default 0,
 created_at timestamptz not null default now(), unique(student_id,date)
);
alter table public.api_usage_logs enable row level security;
alter table public.api_usage_daily enable row level security;
revoke all on public.api_usage_logs, public.api_usage_daily from anon,authenticated;

create table if not exists public.stage0_ai_quota (
  student_id uuid not null references public.students(id),
  day date not null,
  kind text not null check (kind in ('chat','transcribe','tts')),
  request_count integer not null default 0,
  primary key(student_id,day,kind)
);
alter table public.stage0_ai_quota enable row level security;
revoke all on public.stage0_ai_quota from anon, authenticated;

create or replace function public.stage0_reserve_ai_request(p_student_id uuid,p_kind text,p_limit integer)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare reserved integer;
begin
  if p_limit < 1 or p_limit > 1000 then raise exception 'Invalid limit'; end if;
  insert into public.stage0_ai_quota(student_id,day,kind,request_count)
    values(p_student_id,(now() at time zone 'Africa/Cairo')::date,p_kind,1)
    on conflict(student_id,day,kind) do update set request_count=stage0_ai_quota.request_count+1
    where stage0_ai_quota.request_count < p_limit returning request_count into reserved;
  return reserved is not null;
end $$;
revoke all on function public.stage0_reserve_ai_request(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.stage0_reserve_ai_request(uuid,text,integer) to service_role;

create or replace function public.stage0_record_ai_usage(
  p_student_id text,p_student_name text,p_kind text,p_subject text,p_tokens integer,p_cost numeric,p_model text
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  insert into public.api_usage_logs(student_id,student_name,interaction_type,subject,tokens_used,cost_usd,model)
    values(p_student_id,p_student_name,p_kind,p_subject,p_tokens,p_cost,p_model);
  insert into public.api_usage_daily(student_id,student_name,date,total_tokens,total_cost_usd,request_count)
    values(p_student_id,p_student_name,(now() at time zone 'Africa/Cairo')::date,p_tokens,p_cost,1)
    on conflict(student_id,date) do update set
      total_tokens=api_usage_daily.total_tokens+excluded.total_tokens,
      total_cost_usd=api_usage_daily.total_cost_usd+excluded.total_cost_usd,
      request_count=api_usage_daily.request_count+1;
end $$;
revoke all on function public.stage0_record_ai_usage(text,text,text,text,integer,numeric,text) from public,anon,authenticated;
grant execute on function public.stage0_record_ai_usage(text,text,text,text,integer,numeric,text) to service_role;
create table if not exists public.stage0_student_claims (
  student_id uuid primary key references public.students(id) on delete cascade,
  code_hash text unique not null,
  expires_at timestamptz not null,
  used_at timestamptz
);
alter table public.stage0_student_claims enable row level security;
revoke all on public.stage0_student_claims from anon,authenticated;
create or replace function public.stage0_claim_student(p_hash text,p_user uuid)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare sid uuid;
begin
  select student_id into sid from public.stage0_student_claims
    where code_hash=p_hash and expires_at > now() and used_at is null for update;
  if sid is null then return null; end if;
  -- A fresh code explicitly issued by an admin can restore access on a new device.
  update public.students set auth_user_id=p_user where id=sid;
  update public.stage0_student_claims set used_at=now() where student_id=sid;
  return sid;
end $$;
revoke all on function public.stage0_claim_student(text,uuid) from public,anon,authenticated;
grant execute on function public.stage0_claim_student(text,uuid) to service_role;
commit;
