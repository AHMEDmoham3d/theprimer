-- A guardian gets a short, readable request number instead of a raw uuid.
-- The sequence starts at 1042 so the first number looks like a real reference
-- (REQ-1042) rather than REQ-1, and the value stays unique in the database.

create sequence if not exists public.subscription_request_ref_seq start with 1042;

alter table public.subscription_requests
  add column if not exists reference text;

update public.subscription_requests
  set reference = 'REQ-' || nextval('public.subscription_request_ref_seq')
  where reference is null;

alter table public.subscription_requests
  alter column reference set default ('REQ-' || nextval('public.subscription_request_ref_seq'));

alter table public.subscription_requests
  alter column reference set not null;

create unique index if not exists subscription_requests_reference_key
  on public.subscription_requests (reference);

grant usage on sequence public.subscription_request_ref_seq to service_role;
revoke all on sequence public.subscription_request_ref_seq from anon, authenticated;
