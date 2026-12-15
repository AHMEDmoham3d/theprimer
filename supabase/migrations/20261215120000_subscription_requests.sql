-- Subscription requests coming from the landing page price buttons.
-- There is no online payment gateway yet, so a request is a real, stored
-- intent: the admin sees it, contacts the guardian, and activates the account
-- from the admin subscriptions screen.
--
-- Service-role only: no anon/authenticated policies. Every read and write goes
-- through /api/subscription-request (insert) or /api/admin-curriculum
-- (list + decide), both of which use the service role on the server.

create table if not exists public.subscription_requests (
  id uuid primary key default gen_random_uuid(),
  plan text not null check (plan in ('monthly', 'summer')),
  plan_price numeric not null check (plan_price >= 0),
  student_id uuid references public.students(id) on delete set null,
  student_name text not null,
  grade text,
  parent_name text,
  parent_phone text not null,
  parent_email text,
  note text,
  status text not null default 'pending' check (status in ('pending', 'contacted', 'activated', 'cancelled')),
  source text not null default 'landing',
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by text
);

create index if not exists subscription_requests_status_created_idx
  on public.subscription_requests (status, created_at desc);

create index if not exists subscription_requests_phone_idx
  on public.subscription_requests (parent_phone, created_at desc);

alter table public.subscription_requests enable row level security;

revoke all on public.subscription_requests from anon, authenticated;

comment on table public.subscription_requests is
  'Paid-plan requests from the landing page. Written by /api/subscription-request, read and decided by admins only.';
