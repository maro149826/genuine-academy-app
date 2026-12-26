-- 022_syntax_topics.sql
-- 진도 체크표에 구문독해 추가(문법과 독해 사이). 천일문 기본의 챕터 16개.

begin;

do $$
begin
  if to_regclass('public.topics') is null then
    raise exception 'STOP: 021_class_topics.sql을 먼저 실행하세요.';
  end if;
end $$;

alter table public.topics drop constraint if exists topics_area_check;
alter table public.topics add constraint topics_area_check check (area in ('grammar', 'syntax', 'reading'));

insert into public.topics (area, name, sort, note) values
  ('syntax', '동사와 문장의 기본 구조', 1, null),
  ('syntax', '주어의 이해', 2, null),
  ('syntax', '목적어의 이해', 3, null),
  ('syntax', '보어의 이해', 4, null),
  ('syntax', '동사의 시제', 5, null),
  ('syntax', '조동사', 6, null),
  ('syntax', '동사의 태', 7, null),
  ('syntax', '가정법', 8, null),
  ('syntax', '수식어구: to부정사·분사', 9, null),
  ('syntax', '분사구문', 10, null),
  ('syntax', '등위절과 병렬구조', 11, null),
  ('syntax', '관계사절', 12, null),
  ('syntax', '부사절', 13, null),
  ('syntax', '전명구를 동반하는 동사구문', 14, null),
  ('syntax', '비교구문', 15, null),
  ('syntax', '특수구문', 16, null)
on conflict (area, name) do update set sort = excluded.sort, note = excluded.note, active = true;

commit;
