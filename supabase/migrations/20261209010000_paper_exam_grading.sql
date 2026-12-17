-- Paper exam grading: exams with an answer key, uploaded student papers, and
-- per-question proposed marks that a teacher confirms before they count.
-- All access goes through the server (service role); the browser never reads
-- these tables directly, so papers stay private to the school.

create table if not exists public.paper_exams (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subject text,
  grade text,
  lesson text,
  total_marks numeric not null default 0,
  input_mode text not null default 'both'
    check (input_mode in ('scan', 'photo', 'both')),
  answer_key jsonb not null default '[]'::jsonb,
  created_by text,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);

create table if not exists public.paper_exam_submissions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.paper_exams(id) on delete cascade,
  student_name text,
  student_id uuid,
  status text not null default 'uploaded'
    check (status in ('uploaded', 'grading', 'graded', 'confirmed', 'failed')),
  proposed jsonb,
  final jsonb,
  score numeric,
  total_marks numeric,
  model text,
  error text,
  graded_at timestamptz,
  confirmed_at timestamptz,
  confirmed_by text,
  created_at timestamptz not null default now()
);

create index if not exists paper_exam_submissions_exam_idx
  on public.paper_exam_submissions (exam_id, created_at desc);

create table if not exists public.paper_exam_pages (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null
    references public.paper_exam_submissions(id) on delete cascade,
  page_no int not null default 1,
  storage_path text not null,
  mime text,
  bytes int,
  created_at timestamptz not null default now()
);

create index if not exists paper_exam_pages_submission_idx
  on public.paper_exam_pages (submission_id, page_no);

alter table public.paper_exams enable row level security;
alter table public.paper_exam_submissions enable row level security;
alter table public.paper_exam_pages enable row level security;

revoke all on public.paper_exams from anon, authenticated;
revoke all on public.paper_exam_submissions from anon, authenticated;
revoke all on public.paper_exam_pages from anon, authenticated;

-- Private bucket for the uploaded papers. Photos come from a phone or a
-- scanner, so JPEG/PNG/WebP only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'exam-papers',
  'exam-papers',
  false,
  8388608,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;
