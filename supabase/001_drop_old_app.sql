-- 001_drop_old_app.sql
-- 제뉴인-학생앱(dpbawxhkoiflwtulisof) 전용. 예전 단어·숙제 앱의 표와 함수를 모두 지운다.
-- 안전장치: 예전 앱에만 있는 표(vocab_sets, vocab_test_submissions)가 없으면
-- 아무것도 지우지 않고 멈춘다. "제뉴인"(출결 앱) 프로젝트에서 잘못 실행하는 것을 막기 위함.

begin;

do $$
begin
  if to_regclass('public.vocab_sets') is null
     or to_regclass('public.vocab_test_submissions') is null then
    raise exception 'STOP: 예전 학생앱 표가 없습니다. 제뉴인-학생앱 프로젝트가 맞는지 확인하세요. 아무것도 지우지 않았습니다.';
  end if;
end $$;

-- 단어 사진 Storage 정책 (사진 파일과 버킷 자체는 대시보드에서 지운다)
do $$
begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists "admins can read vocab test photos" on storage.objects';
    execute 'drop policy if exists "admins can delete vocab test photos" on storage.objects';
  end if;
end $$;

drop table if exists public.vocab_test_submissions cascade;
drop table if exists public.homework_submissions cascade;
drop table if exists public.homework_student_assignments cascade;
drop table if exists public.homework_assignments cascade;
drop table if exists public.vocab_progress cascade;
drop table if exists public.vocab_assignments cascade;
drop table if exists public.vocab_words cascade;
drop table if exists public.vocab_sets cascade;
drop table if exists public.attendance_records cascade;
drop table if exists public.notices cascade;
drop table if exists public.students cascade;
drop table if exists public.admins cascade;
drop table if exists public.classes cascade;

-- public 스키마에 직접 만든 함수 전부 (확장 기능 소속 함수는 제외)
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not exists (
        select 1 from pg_depend d
        where d.objid = p.oid and d.deptype = 'e'
      )
  loop
    execute format('drop function if exists %s cascade', r.sig);
  end loop;
end $$;

-- 위 목록에 없던 표가 남아 있으면 알려만 준다(지우지 않음)
do $$
declare
  leftover text;
begin
  select string_agg(tablename, ', ') into leftover
  from pg_tables where schemaname = 'public';
  if leftover is not null then
    raise notice '남아 있는 public 표: %', leftover;
  end if;
end $$;

commit;
