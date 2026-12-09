-- 007_reports.sql
-- 총평(03): 회차 수치 계산, 반 평균, 총평 초안 준비, 보내기. 선생님만.
-- 수치는 모두 여기서 계산한다(화면은 받은 숫자로 그래프와 문장만 만든다).

begin;

do $$
begin
  if to_regprocedure('public.mark_class_attendance(uuid, date, text)') is null then
    raise exception 'STOP: 006_attendance.sql을 먼저 실행하세요.';
  end if;
end $$;

-- 한 학생의 기간 수치. pct는 100점 만점 환산값(기록이 없으면 null).
--   출석: (출석 + 마친 휴강 보강) / (출석 + 결석 + 마친 휴강 보강)
--   숙제: 해옴 / (해옴 + 안 해옴)
--   단어 정답률: 첫 시험 (문항 - 틀림) / 문항 의 평균
--   단어 한 번에 통과: 첫 시험에서 [통과] / 단어시험 본 횟수
--   시험: 점수 / 만점 의 평균
create function public.student_metrics(p_student_id uuid, p_from date, p_to date)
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
      (select count(*) from rec where vocab_total is not null and vocab_wrong is not null
        and vocab_passed and vocab_retests = 0)::int as first_pass,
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
    'vocab', jsonb_build_object('tests', vocab_tests, 'pct', round(vocab_avg, 1)),
    'first_pass', jsonb_build_object('first', first_pass, 'tests', vocab_tests,
      'retested', retested, 'retest_passed', retest_passed,
      'pct', case when vocab_tests > 0 then round(first_pass * 100.0 / vocab_tests, 1) end),
    'test', jsonb_build_object('count', tests, 'pct', round(test_avg, 1),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object('session_id', session_id, 'date', date, 'name', test_name,
          'score', test_score, 'max', test_max) order by date)
        from rec where test_enabled and test_score is not null), '[]'::jsonb))
  )
  from n;
$$;

-- 회차 하나의 총평 재료: 학생 수치, 반 평균(같은 기간, 지금 같은 반 학생 전체), 시험별 반 평균, 코멘트
create function public.cycle_report_data(p_cycle_id uuid)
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
    'first_pass', round(avg((m -> 'first_pass' ->> 'pct')::numeric), 1),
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
      'retests', v_metrics -> 'first_pass' -> 'retested',
      'tests', v_metrics -> 'test' -> 'count'
    )
  );
end;
$$;

-- 초안 준비: 마감된 회차만. 아직 안 보낸 총평은 수치를 최신으로 바꾼다(문장은 그대로).
create function public.prepare_report(p_cycle_id uuid)
returns public.reports language plpgsql security definer set search_path = public as $$
declare
  v_cycle public.cycles;
  v_data jsonb;
  v_report public.reports;
begin
  if not public.is_teacher() then raise exception 'teacher_required'; end if;
  select * into v_cycle from public.cycles where id = p_cycle_id;
  if v_cycle.id is null or v_cycle.counted < v_cycle.length then raise exception 'cycle_not_finished'; end if;

  select * into v_report from public.reports where cycle_id = p_cycle_id;
  if v_report.id is not null and v_report.status = 'sent' then
    return v_report;
  end if;

  v_data := public.cycle_report_data(p_cycle_id);
  insert into public.reports (cycle_id, metrics, class_avg)
  values (p_cycle_id, v_data -> 'metrics', v_data -> 'class_avg')
  on conflict (cycle_id) do update set metrics = excluded.metrics, class_avg = excluded.class_avg
  returning * into v_report;
  return v_report;
end;
$$;

-- 보내기: 문장을 저장하고 발송 상태로. 이후 학부모 링크에 보인다.
create function public.send_report(p_report_id uuid, p_body text)
returns public.reports language plpgsql security definer set search_path = public as $$
declare
  v_report public.reports;
begin
  if not public.is_teacher() then raise exception 'teacher_required'; end if;
  if btrim(coalesce(p_body, '')) = '' then raise exception 'invalid_input'; end if;
  update public.reports
  set body = btrim(p_body), status = 'sent', sent_at = now(), sent_by = auth.uid()
  where id = p_report_id and status = 'draft'
  returning * into v_report;
  if v_report.id is null then raise exception 'already_sent'; end if;
  return v_report;
end;
$$;

revoke all on function public.student_metrics(uuid, date, date) from public, anon, authenticated;
revoke all on function public.cycle_report_data(uuid) from public, anon, authenticated;
revoke all on function public.prepare_report(uuid) from public, anon, authenticated;
revoke all on function public.send_report(uuid, text) from public, anon, authenticated;
grant execute on function public.cycle_report_data(uuid) to authenticated;
grant execute on function public.prepare_report(uuid) to authenticated;
grant execute on function public.send_report(uuid, text) to authenticated;
-- student_metrics는 다른 함수 안에서만 쓴다(직접 호출 불가)

commit;
