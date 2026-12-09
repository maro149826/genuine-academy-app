-- demo_cleanup.sql: demo_seed.sql로 만든 체험 데이터만 지운다.
begin;
delete from public.students
where name in ('체험학생A', '체험학생B')
  and class_id = (select id from public.classes where name = '체험반(삭제용)');
delete from public.sessions where class_id = (select id from public.classes where name = '체험반(삭제용)');
delete from public.classes where name = '체험반(삭제용)';
commit;
