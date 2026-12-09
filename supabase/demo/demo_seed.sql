-- demo_seed.sql (체험용 데이터. 실제 운영 데이터 아님)
-- "체험반(삭제용)"에 체험학생A·B를 만들고 8회 수업 기록을 넣는다. 총평 화면 확인용.
-- 다 보면 demo_cleanup.sql로 지운다.

begin;

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'student_records' and column_name = 'review_done') then
    raise exception 'STOP: 009_review.sql을 먼저 실행하세요.';
  end if;
  if exists (select 1 from public.classes where name = '체험반(삭제용)') then
    raise exception 'STOP: 체험 데이터가 이미 있어요. demo_cleanup.sql로 지운 뒤 다시 실행하세요.';
  end if;
end $$;

do $$
declare
  v_class uuid;
  v_a uuid;
  v_b uuid;
  v_s uuid;
  v_dates date[] := array['2026-11-03','2026-11-05','2026-11-10','2026-11-12','2026-11-17','2026-11-19','2026-11-24','2026-11-26']::date[];
  v_progress text[] := array['Lesson 6 대화문','Lesson 6 본문 ①','Lesson 6 본문 ②','Lesson 6 본문 ③','Lesson 6 문법 복습','Lesson 7 대화문','Lesson 7 본문 ①','Lesson 7 본문 ②'];
  v_wrong_a int[] := array[2, 3, 1, 0, 4, 9, 11, 6];   -- 40문항 중 틀린 개수
  v_retest_a int[] := array[0, 0, 0, 0, 0, 1, 2, 0];   -- 재시험 횟수
  v_hw_a boolean[] := array[true, true, true, true, false, true, true, true];
  v_review_a boolean[] := array[true, true, false, null, true, false, true, true];  -- 오답 정리 (4회차는 결석)
  v_wrong_b int[] := array[1, 0, 2, 1, 0, 3, 2, 1];    -- 30문항 중 틀린 개수
  i int;
begin
  insert into public.classes (name, schedule, cycle_length) values ('체험반(삭제용)', '화·목 6:00', 8) returning id into v_class;
  insert into public.students (name, class_id, status, approved_at) values ('체험학생A', v_class, 'approved', now()) returning id into v_a;
  insert into public.students (name, class_id, status, approved_at) values ('체험학생B', v_class, 'approved', now()) returning id into v_b;
  insert into public.student_links (student_id, role, token) values
    (v_a, 'student', public.new_link_token()), (v_a, 'parent', public.new_link_token()),
    (v_b, 'student', public.new_link_token()), (v_b, 'parent', public.new_link_token());

  for i in 1..8 loop
    insert into public.sessions (class_id, date, progress, test_enabled, test_name, test_max, homework_due)
    values (v_class, v_dates[i], v_progress[i], i = 7, case when i = 7 then '단원평가' end, case when i = 7 then 100 end,
            v_dates[i] + 2)
    returning id into v_s;
    insert into public.homework_items (session_id, content, position) values (v_s, '워크북 ' || (30 + i * 2) || '쪽', 0);

    -- A는 4회차 결석, B는 모두 출석
    insert into public.attendance (session_id, student_id, status) values
      (v_s, v_a, case when i = 4 then 'absent' else 'present' end),
      (v_s, v_b, 'present');

    if i <> 4 then
      insert into public.student_records (session_id, student_id, homework_done, vocab_total, vocab_wrong, vocab_retests, vocab_passed, test_score, comment, review_done)
      values (v_s, v_a, v_hw_a[i], 40, v_wrong_a[i], v_retest_a[i], true,
              case when i = 7 then 78 end,
              case when i = 8 then '단어를 시험 직전에 몰아서 외우는 것 같아요. 하루 10분씩 나눠 외우도록 챙겨 주세요.' end,
              v_review_a[i]);
    end if;
    insert into public.student_records (session_id, student_id, homework_done, vocab_total, vocab_wrong, vocab_retests, vocab_passed, test_score, review_done)
    values (v_s, v_b, true, 30, v_wrong_b[i], 0, true, case when i = 7 then 72 end, i <> 3);
  end loop;
end $$;

commit;
