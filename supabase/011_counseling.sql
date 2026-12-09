-- 011_counseling.sql
-- 상담 일정·상담 일지. 선생님만 보고 쓴다(조교·학생·학부모 링크에는 안 보임).
--   date/time: 상담 날짜와 시간(시간은 비워도 됨)
--   note: 상담 일지. 적으면 "지난 상담"에 남는다.

begin;

do $$
begin
  if to_regprocedure('public.link_view()') is null then
    raise exception 'STOP: 010_link_view.sql을 먼저 실행하세요.';
  end if;
end $$;

create table if not exists public.counselings (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  date date not null,
  time time,
  note text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists counselings_date_idx on public.counselings (date);
create index if not exists counselings_student_idx on public.counselings (student_id);

drop trigger if exists counselings_touch on public.counselings;
create trigger counselings_touch before update on public.counselings
for each row execute function public.touch_updated_at();

alter table public.counselings enable row level security;
revoke all on public.counselings from anon;

drop policy if exists counselings_teacher_all on public.counselings;
create policy counselings_teacher_all on public.counselings for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

commit;
