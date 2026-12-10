-- 012_counsel_prospects.sql
-- 신규 상담: 아직 등록하지 않은 학생도 상담을 잡고 일지를 적는다.
--   student_id가 비어 있으면 신규 상담. 이름(필수)·연락처·학년/학교를 따로 적는다.
--   나중에 등록하면 그 상담을 등록한 학생에게 연결할 수 있다(student_id를 채움).

begin;

do $$
begin
  if to_regclass('public.counselings') is null then
    raise exception 'STOP: 011_counseling.sql을 먼저 실행하세요.';
  end if;
end $$;

alter table public.counselings alter column student_id drop not null;
alter table public.counselings add column if not exists prospect_name text;
alter table public.counselings add column if not exists prospect_phone text;
alter table public.counselings add column if not exists prospect_school text;

alter table public.counselings drop constraint if exists counselings_who_check;
alter table public.counselings add constraint counselings_who_check
  check (student_id is not null or nullif(btrim(prospect_name), '') is not null);

commit;
