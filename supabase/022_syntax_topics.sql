-- 022_syntax_topics.sql
-- 진도 체크표에 구문독해 추가(문법과 독해 사이). 천일문 기본의 챕터 16개, 칩에 Unit 범위 표시.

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
  ('syntax', '동사와 문장의 기본 구조', 1, 'Unit 1~7'),
  ('syntax', '주어의 이해', 2, 'Unit 8~14'),
  ('syntax', '목적어의 이해', 3, 'Unit 15~20'),
  ('syntax', '보어의 이해', 4, 'Unit 21~26'),
  ('syntax', '동사의 시제', 5, 'Unit 27~31'),
  ('syntax', '조동사', 6, 'Unit 32~37'),
  ('syntax', '동사의 태', 7, 'Unit 38~43'),
  ('syntax', '가정법', 8, 'Unit 44~50'),
  ('syntax', '수식어구: to부정사·분사', 9, 'Unit 51~56'),
  ('syntax', '분사구문', 10, 'Unit 57~59'),
  ('syntax', '등위절과 병렬구조', 11, 'Unit 60~63'),
  ('syntax', '관계사절', 12, 'Unit 64~72'),
  ('syntax', '부사절', 13, 'Unit 73~80'),
  ('syntax', '전명구를 동반하는 동사구문', 14, 'Unit 81~86'),
  ('syntax', '비교구문', 15, 'Unit 87~93'),
  ('syntax', '특수구문', 16, 'Unit 94~101')
on conflict (area, name) do update set sort = excluded.sort, note = excluded.note, active = true;

commit;
