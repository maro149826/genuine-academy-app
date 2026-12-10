-- 012_counsel_simple.sql
-- 상담을 단순하게: 이름 + 기존/신규 + 날짜·시간 + 상담 일지.
--   name: 상담한 학생 이름(직접 적음)
--   is_new: 신규 상담이면 true, 기존(재원) 학생이면 false
-- 예전 012(신규 상담 칸)를 실행했어도, 안 했어도 그대로 실행하면 된다.

begin;

do $$
begin
  if to_regclass('public.counselings') is null then
    raise exception 'STOP: 011_counseling.sql을 먼저 실행하세요.';
  end if;
end $$;

alter table public.counselings alter column student_id drop not null;
alter table public.counselings drop constraint if exists counselings_who_check;
alter table public.counselings add column if not exists name text;
alter table public.counselings add column if not exists is_new boolean not null default false;

-- 이미 적은 상담에 이름 채우기
update public.counselings c set name = s.name
from public.students s
where c.name is null and s.id = c.student_id;

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'counselings' and column_name = 'prospect_name') then
    update public.counselings set name = prospect_name, is_new = true where name is null and prospect_name is not null;
    alter table public.counselings drop column prospect_name;
    alter table public.counselings drop column if exists prospect_phone;
    alter table public.counselings drop column if exists prospect_school;
  end if;
end $$;

delete from public.counselings where nullif(btrim(name), '') is null;
alter table public.counselings alter column name set not null;
alter table public.counselings drop constraint if exists counselings_name_check;
alter table public.counselings add constraint counselings_name_check check (btrim(name) <> '');
create index if not exists counselings_name_idx on public.counselings (name);

commit;
