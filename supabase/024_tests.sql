-- 024_tests.sql
-- 시험 기록: 문항마다 진도 항목을 붙이고, 학생마다 틀린 번호만 적는다. 점수는 (문항 수 - 틀린 개수).
--   sessions.test_count: 문항 수(이 방식으로 본 시험). 예전 시험(점수만 적은 것)은 비어 있다.
--   test_questions: 시험 문항별 항목. student_records.test_wrong: 틀린 번호(빈 배열 = 다 맞음).
--   총평 수치에 어법·독해 정답률을 더한다(어휘는 단어시험 정답률). 이미 보낸 총평은 그대로.
--   학생·학부모 화면 '시험' 탭용 link_tests().

begin;

do $$
begin
  if to_regclass('public.topics') is null then
    raise exception 'STOP: 021_class_topics.sql을 먼저 실행하세요.';
  end if;
end $$;

alter table public.sessions add column if not exists test_count smallint
  check (test_count is null or test_count between 1 and 50);
alter table public.student_records add column if not exists test_wrong smallint[];

create table if not exists public.test_questions (
  session_id uuid not null references public.sessions(id) on delete cascade,
  no smallint not null check (no between 1 and 50),
  topic_id smallint references public.topics(id) on delete set null,
  primary key (session_id, no)
);

alter table public.test_questions enable row level security;
drop policy if exists test_questions_staff_all on public.test_questions;
create policy test_questions_staff_all on public.test_questions for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
grant select, insert, update, delete on public.test_questions to authenticated;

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
      'retested', retested, 'retest_passed', retest_passed),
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
    'grammar', round(avg((m -> 'grammar' ->> 'pct')::numeric), 1),
    'reading', round(avg((m -> 'reading' ->> 'pct')::numeric), 1),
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
      'tests', v_metrics -> 'test' -> 'count',
      'grammar', v_metrics -> 'grammar' -> 'total',
      'reading', v_metrics -> 'reading' -> 'total'
    )
  );
end;
$$;

revoke all on function public.student_metrics(uuid, date, date) from public, anon, authenticated;
revoke all on function public.cycle_report_data(uuid) from public, anon, authenticated;
grant execute on function public.cycle_report_data(uuid) to authenticated;

-- 학생·학부모 화면 '시험' 탭: 이 학생이 본 시험(점수 있는 것)과 문항별 항목, 반 평균(100점 기준)
create or replace function public.link_tests()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_sid uuid := public.link_student_id();
begin
  if v_sid is null then
    return null;
  end if;
  return jsonb_build_object(
    'tests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'session_id', s.id,
        'date', s.date,
        'name', s.test_name,
        'count', s.test_count,
        'max', s.test_max,
        'score', r.test_score,
        'wrong', to_jsonb(r.test_wrong),
        'class_avg', (select round(avg(r2.test_score * 100.0 / s.test_max), 1)
                      from public.student_records r2
                      where r2.session_id = s.id and r2.test_score is not null),
        'questions', (select coalesce(jsonb_agg(jsonb_build_object('no', tq.no, 'topic_id', tq.topic_id) order by tq.no), '[]'::jsonb)
                      from public.test_questions tq where tq.session_id = s.id)
      ) order by s.date)
      from public.student_records r join public.sessions s on s.id = r.session_id
      where r.student_id = v_sid and s.test_enabled and r.test_score is not null and s.test_max > 0
    ), '[]'::jsonb),
    'topics', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'area', area, 'name', name, 'sort', sort) order by area, sort)
      from public.topics
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.link_tests() from public, anon, authenticated;
grant execute on function public.link_tests() to anon;

commit;
