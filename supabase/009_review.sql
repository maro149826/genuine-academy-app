-- 009_review.sql
-- 총평 그래프의 "단어 한 번에 통과" 축을 "오답 정리" 축으로 바꾼다.
--   student_records.review_done: 오답 정리 해옴(true) / 안 해옴(false) / 체크 안 함(null)
--   오답 정리 비율: 해옴 / (해옴 + 안 해옴)
-- 이미 보낸 총평은 보낸 때의 수치 그대로 둔다. 아직 안 보낸 총평은 열면 새 수치로 바뀐다.

begin;

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'students' and column_name = 'carry_in') then
    raise exception 'STOP: 008_carry_in.sql을 먼저 실행하세요.';
  end if;
end $$;

alter table public.student_records add column if not exists review_done boolean;

create or replace function public.student_metrics(p_student_id uuid, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = public as $$
  with att as (
    select a.status
    from public.attendance a join public.sessions s on s.id = a.session_id
    where a.student_id = p_student_id and s.date between p_from and p_to
      and a.status in ('present', 'absent')
  ),
  mk as (
    select count(*)::int as n
    from public.makeups m
    join public.attendance a on a.session_id = m.missed_session_id and a.student_id = m.student_id
    where m.student_id = p_student_id and m.status = 'done' and a.status = 'canceled'
      and m.date between p_from and p_to
  ),
  rec as (
    select r.*, s.date, s.test_enabled, s.test_name, s.test_max
    from public.student_records r join public.sessions s on s.id = r.session_id
    where r.student_id = p_student_id and s.date between p_from and p_to
  ),
  n as (
    select
      (select count(*) filter (where status = 'present') from att)::int + (select n from mk) as attended,
      (select count(*) from att)::int + (select n from mk) as counted,
      (select count(*) from rec where homework_done)::int as hw_done,
      (select count(*) from rec where homework_done is not null)::int as hw_checked,
      (select count(*) from rec where vocab_total is not null and vocab_wrong is not null)::int as vocab_tests,
      (select avg((vocab_total - vocab_wrong) * 100.0 / vocab_total) from rec
        where vocab_total is not null and vocab_wrong is not null) as vocab_avg,
      (select count(*) from rec where review_done)::int as rv_done,
      (select count(*) from rec where review_done is not null)::int as rv_checked,
      (select count(*) from rec where vocab_retests > 0)::int as retested,
      (select count(*) from rec where vocab_retests > 0 and vocab_passed)::int as retest_passed,
      (select count(*) from rec where test_enabled and test_score is not null)::int as tests,
      (select avg(test_score * 100.0 / test_max) from rec where test_enabled and test_score is not null) as test_avg
  )
  select jsonb_build_object(
    'attendance', jsonb_build_object('attended', attended, 'counted', counted,
      'pct', case when counted > 0 then round(attended * 100.0 / counted, 1) end),
    'homework', jsonb_build_object('done', hw_done, 'checked', hw_checked,
      'pct', case when hw_checked > 0 then round(hw_done * 100.0 / hw_checked, 1) end),
    'vocab', jsonb_build_object('tests', vocab_tests, 'pct', round(vocab_avg, 1),
      'retested', retested, 'retest_passed', retest_passed),
    'review', jsonb_build_object('done', rv_done, 'checked', rv_checked,
      'pct', case when rv_checked > 0 then round(rv_done * 100.0 / rv_checked, 1) end),
    'test', jsonb_build_object('count', tests, 'pct', round(test_avg, 1),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object('session_id', session_id, 'date', date, 'name', test_name,
          'score', test_score, 'max', test_max) order by date)
        from rec where test_enabled and test_score is not null), '[]'::jsonb))
  )
  from n;
$$;

-- 회차 하나의 총평 재료: 학생 수치, 반 평균(같은 기간, 지금 같은 반 학생 전체), 시험별 반 평균, 코멘트
create or replace function public.cycle_report_data(p_cycle_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_cycle public.cycles;
  v_class uuid;
  v_metrics jsonb;
  v_avg jsonb;
  v_items jsonb;
  v_comments jsonb;
begin
  if not public.is_teacher() then raise exception 'teacher_required'; end if;
  select * into v_cycle from public.cycles where id = p_cycle_id;
  if v_cycle.id is null or v_cycle.first_date is null then raise exception 'invalid_input'; end if;
  select class_id into v_class from public.students where id = v_cycle.student_id;

  v_metrics := public.student_metrics(v_cycle.student_id, v_cycle.first_date, v_cycle.last_date);

  select jsonb_build_object(
    'attendance', round(avg((m -> 'attendance' ->> 'pct')::numeric), 1),
    'homework', round(avg((m -> 'homework' ->> 'pct')::numeric), 1),
    'vocab', round(avg((m -> 'vocab' ->> 'pct')::numeric), 1),
    'review', round(avg((m -> 'review' ->> 'pct')::numeric), 1),
    'test', round(avg((m -> 'test' ->> 'pct')::numeric), 1),
    'students', count(*)
  ) into v_avg
  from (
    select public.student_metrics(s.id, v_cycle.first_date, v_cycle.last_date) as m
    from public.students s where s.class_id = v_class and s.status = 'approved'
  ) x;

  -- 시험별 반 평균 점수
  select coalesce(jsonb_agg(item || jsonb_build_object('class_avg', (
    select round(avg(r.test_score), 1) from public.student_records r
    where r.session_id = (item ->> 'session_id')::uuid and r.test_score is not null
  )) order by item ->> 'date'), '[]'::jsonb)
  into v_items
  from jsonb_array_elements(v_metrics -> 'test' -> 'items') item;
  v_metrics := jsonb_set(v_metrics, '{test,items}', v_items);

  select coalesce(jsonb_agg(jsonb_build_object('date', s.date, 'comment', r.comment) order by s.date), '[]'::jsonb)
  into v_comments
  from public.student_records r join public.sessions s on s.id = r.session_id
  where r.student_id = v_cycle.student_id and r.comment is not null
    and s.date between v_cycle.first_date and v_cycle.last_date;

  return jsonb_build_object(
    'metrics', v_metrics,
    'class_avg', v_avg,
    'comments', v_comments,
    'evidence', jsonb_build_object(
      'attendance', v_metrics -> 'attendance' -> 'counted',
      'homework', v_metrics -> 'homework' -> 'checked',
      'vocab', v_metrics -> 'vocab' -> 'tests',
      'retests', v_metrics -> 'vocab' -> 'retested',
      'review', v_metrics -> 'review' -> 'checked',
      'tests', v_metrics -> 'test' -> 'count'
    )
  );
end;
$$;

revoke all on function public.student_metrics(uuid, date, date) from public, anon, authenticated;
revoke all on function public.cycle_report_data(uuid) from public, anon, authenticated;
grant execute on function public.cycle_report_data(uuid) to authenticated;

commit;
