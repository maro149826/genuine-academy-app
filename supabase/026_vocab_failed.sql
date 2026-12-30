-- 026_vocab_failed.sql
-- 단어시험 결과에 '미통과'(끝내 통과하지 못하고 감)를 더한다.
--   student_records.vocab_failed: true면 미통과. 재시험 횟수(vocab_retests)는 그대로 남는다(예: 재시험2 미통과).
--   학생·학부모 화면(link_view)과 총평 수치(student_metrics의 vocab.failed)에 반영. 나머지는 017·024와 같다.

begin;

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'student_records' and column_name = 'test_wrong') then
    raise exception 'STOP: 024_tests.sql을 먼저 실행하세요.';
  end if;
end $$;

alter table public.student_records add column if not exists vocab_failed boolean not null default false;
alter table public.student_records drop constraint if exists vocab_failed_check;
alter table public.student_records add constraint vocab_failed_check
  check (not vocab_failed or (vocab_total is not null and vocab_passed is not true));

create or replace function public.link_view()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_sid uuid := public.link_student_id();
  v_parent boolean := public.link_role() = 'parent';
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_student public.students;
  v_class public.classes;
  v_lessons jsonb;
  v_latest jsonb;
  v_cycles jsonb;
  v_makeups jsonb;
  v_reports jsonb;
  v_notices jsonb;
begin
  if v_sid is null then
    return null;
  end if;
  select * into v_student from public.students where id = v_sid;
  select * into v_class from public.classes where id = v_student.class_id;

  -- 이 학생이 출결이나 기록을 가진 수업. 회차에 든 수업에는 전체 몇 번째 수업인지(no)를 붙인다.
  -- 순서는 회차 계산(recompute_cycles)과 같다: 날짜 → 수업 먼저, 보강 나중.
  -- key: 수업은 수업 id, 휴강을 대신한 보강은 그 휴강 수업 id, 회차에 포함한 추가 보강은 보강 id
  with ev as (
    select s.id as key, s.date as d, 0 as k, s.id as ref
    from public.attendance a join public.sessions s on s.id = a.session_id
    where a.student_id = v_sid and a.status in ('present', 'absent')
    union all
    select coalesce(m.missed_session_id, m.id), m.date, 1, m.id
    from public.makeups m
    left join public.attendance a on a.session_id = m.missed_session_id and a.student_id = m.student_id
    where m.student_id = v_sid and m.status = 'done'
      and (a.status = 'canceled' or (m.missed_session_id is null and m.counts))
  ),
  num as (
    select key, (v_student.carry_in + row_number() over (order by d, k, ref))::int as no
    from ev
  ),
  ls as (
    select s.* from public.sessions s
    where exists (select 1 from public.attendance a where a.session_id = s.id and a.student_id = v_sid)
       or exists (select 1 from public.student_records r where r.session_id = s.id and r.student_id = v_sid)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'session_id', s.id,
      'date', s.date,
      'progress', s.progress,
      'test_name', case when s.test_enabled then s.test_name end,
      'test_max', case when s.test_enabled then s.test_max end,
      'attendance', a.status,
      'no', n.no,
      'makeup', (select jsonb_build_object('date', m.date, 'time', m.time, 'status', m.status)
                 from public.makeups m
                 where m.missed_session_id = s.id and m.student_id = v_sid and m.status <> 'missed'
                 limit 1),
      'record', case when r.session_id is null then null else jsonb_build_object(
        'homework_done', r.homework_done,
        'review_done', r.review_done,
        'vocab_total', r.vocab_total,
        'vocab_wrong', r.vocab_wrong,
        'vocab_retests', r.vocab_retests,
        'vocab_passed', r.vocab_passed,
        'vocab_failed', r.vocab_failed,
        'vocab_next', r.vocab_next,
        'test_score', case when s.test_enabled then r.test_score end,
        'comment', r.comment) end,
      'test_class_avg', case when s.test_enabled and r.test_score is not null then (
        select round(avg(x.test_score), 1) from public.student_records x
        where x.session_id = s.id and x.test_score is not null) end
    ) order by s.date desc), '[]'::jsonb)
  into v_lessons
  from ls s
  left join public.attendance a on a.session_id = s.id and a.student_id = v_sid
  left join public.student_records r on r.session_id = s.id and r.student_id = v_sid
  left join num n on n.key = s.id;

  -- 회차에 포함한 추가 보강(마친 것)도 수업 줄로 넣는다
  v_lessons := v_lessons || coalesce((
    with ev as (
      select s.id as key, s.date as d, 0 as k, s.id as ref
      from public.attendance a join public.sessions s on s.id = a.session_id
      where a.student_id = v_sid and a.status in ('present', 'absent')
      union all
      select coalesce(m.missed_session_id, m.id), m.date, 1, m.id
      from public.makeups m
      left join public.attendance a on a.session_id = m.missed_session_id and a.student_id = m.student_id
      where m.student_id = v_sid and m.status = 'done'
        and (a.status = 'canceled' or (m.missed_session_id is null and m.counts))
    ),
    num as (
      select key, (v_student.carry_in + row_number() over (order by d, k, ref))::int as no
      from ev
    )
    select jsonb_agg(jsonb_build_object(
        'session_id', m.id,
        'date', m.date,
        'progress', '',
        'attendance', 'extra',
        'no', n.no,
        'makeup', jsonb_build_object('date', m.date, 'time', m.time, 'status', m.status),
        'record', null,
        'test_class_avg', null
      ) order by m.date desc)
    from public.makeups m join num n on n.key = m.id
    where m.student_id = v_sid and m.missed_session_id is null), '[]'::jsonb);

  -- 홈: 지금 반의 가장 최근 수업(오늘까지). 진도와 다음 시간 숙제.
  select jsonb_build_object(
      'session_id', s.id,
      'date', s.date,
      'progress', s.progress,
      'homework_due', s.homework_due,
      'vocab_homework', s.vocab_homework,
      'homework', coalesce((select jsonb_agg(h.content order by h.position)
                            from public.homework_items h where h.session_id = s.id), '[]'::jsonb))
  into v_latest
  from public.sessions s
  where s.class_id = v_student.class_id and s.date <= v_today
  order by s.date desc
  limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id,
      'seq', c.seq,
      'start_no', c.start_no,
      'length', c.length,
      'counted', c.counted,
      'first_date', c.first_date,
      'last_date', c.last_date,
      'report_sent_at', case when v_parent then (
        select r.sent_at from public.reports r where r.cycle_id = c.id and r.status = 'sent') end
    ) order by c.seq), '[]'::jsonb)
  into v_cycles
  from public.cycles c where c.student_id = v_sid;

  -- 잡혀 있는 보강(아직 안 끝난 것)
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id,
      'date', m.date,
      'time', m.time,
      'counts', m.counts,
      'missed_date', s.date,
      'missed_status', a.status,
      'missed_progress', s.progress
    ) order by m.date, m.time nulls first), '[]'::jsonb)
  into v_makeups
  from public.makeups m
  left join public.sessions s on s.id = m.missed_session_id
  left join public.attendance a on a.session_id = m.missed_session_id and a.student_id = v_sid
  where m.student_id = v_sid and m.status = 'scheduled';

  -- 반 공지: 지금 반에 올라가 있는 공지 하나(내릴 때까지 계속 보임)
  v_notices := case when v_class.notice is null then '[]'::jsonb
                    else jsonb_build_array(jsonb_build_object(
                      'date', (v_class.notice_at at time zone 'Asia/Seoul')::date,
                      'body', v_class.notice)) end;

  -- 보낸 총평: 학부모 링크만
  if v_parent then
    select coalesce(jsonb_agg(jsonb_build_object(
        'cycle_id', r.cycle_id,
        'sent_at', r.sent_at,
        'body', r.body,
        'metrics', r.metrics,
        'class_avg', r.class_avg
      ) order by r.sent_at desc), '[]'::jsonb)
    into v_reports
    from public.reports r join public.cycles c on c.id = r.cycle_id
    where c.student_id = v_sid and r.status = 'sent';
  end if;

  return jsonb_build_object(
    'role', case when v_parent then 'parent' else 'student' end,
    'today', v_today,
    'student', jsonb_build_object('name', v_student.name),
    'class', case when v_class.id is null then null
                  else jsonb_build_object('name', v_class.name, 'cycle_length', v_class.cycle_length) end,
    'cycles', v_cycles,
    'lessons', v_lessons,
    'latest', v_latest,
    'makeups', v_makeups,
    'notices', v_notices,
    'reports', coalesce(v_reports, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.link_view() from public, anon, authenticated;
grant execute on function public.link_view() to anon;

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
    left join public.attendance a on a.session_id = m.missed_session_id and a.student_id = m.student_id
    where m.student_id = p_student_id and m.status = 'done'
      and (a.status = 'canceled' or (m.missed_session_id is null and m.counts))
      and m.date between p_from and p_to
  ),
  rec as (
    select r.*, s.date, s.test_enabled, s.test_name, s.test_max
    from public.student_records r join public.sessions s on s.id = r.session_id
    where r.student_id = p_student_id and s.date between p_from and p_to
  ),
  -- 문항별 결과(틀린 번호로 채점한 시험만): 어법 = 문법 항목 + 독해 '어법', 독해 = 구문독해 + 나머지 독해 유형
  q as (
    select (t.area = 'grammar' or (t.area = 'reading' and t.name = '어법')) as is_grammar,
           (t.area = 'syntax' or (t.area = 'reading' and t.name <> '어법')) as is_reading,
           not (tq.no = any (r.test_wrong)) as ok
    from rec r
    join public.test_questions tq on tq.session_id = r.session_id
    join public.topics t on t.id = tq.topic_id
    where r.test_enabled and r.test_wrong is not null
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
      (select count(*) from rec where vocab_failed)::int as vocab_failed,
      (select count(*) from rec where test_enabled and test_score is not null)::int as tests,
      (select avg(test_score * 100.0 / test_max) from rec where test_enabled and test_score is not null) as test_avg,
      (select count(*) from q where is_grammar)::int as g_total,
      (select count(*) from q where is_grammar and ok)::int as g_ok,
      (select count(*) from q where is_reading)::int as r_total,
      (select count(*) from q where is_reading and ok)::int as r_ok
  )
  select jsonb_build_object(
    'attendance', jsonb_build_object('attended', attended, 'counted', counted,
      'pct', case when counted > 0 then round(attended * 100.0 / counted, 1) end),
    'homework', jsonb_build_object('done', hw_done, 'checked', hw_checked,
      'pct', case when hw_checked > 0 then round(hw_done * 100.0 / hw_checked, 1) end),
    'vocab', jsonb_build_object('tests', vocab_tests, 'pct', round(vocab_avg, 1),
      'retested', retested, 'retest_passed', retest_passed, 'failed', vocab_failed),
    'review', jsonb_build_object('done', rv_done, 'checked', rv_checked,
      'pct', case when rv_checked > 0 then round(rv_done * 100.0 / rv_checked, 1) end),
    'grammar', jsonb_build_object('correct', g_ok, 'total', g_total,
      'pct', case when g_total > 0 then round(g_ok * 100.0 / g_total, 1) end),
    'reading', jsonb_build_object('correct', r_ok, 'total', r_total,
      'pct', case when r_total > 0 then round(r_ok * 100.0 / r_total, 1) end),
    'test', jsonb_build_object('count', tests, 'pct', round(test_avg, 1),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object('session_id', session_id, 'date', date, 'name', test_name,
          'score', test_score, 'max', test_max) order by date)
        from rec where test_enabled and test_score is not null), '[]'::jsonb))
  )
  from n;
$$;

revoke all on function public.student_metrics(uuid, date, date) from public, anon, authenticated;

commit;
