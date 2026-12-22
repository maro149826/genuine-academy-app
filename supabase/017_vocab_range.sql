-- 017_vocab_range.sql
-- 학생별 단어 범위를 직접 적는다(학생마다 단어장·Day가 다르고, 내주는 양도 날마다 다름).
--   vocab_range: 오늘 본 단어시험 범위 (예: Day 5-6)
--   vocab_next : 다음 시간까지 외울 단어 (예: Day 7-9)
-- 학생·학부모 화면의 오늘 결과·지난 기록·숙제에 보인다.

begin;

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'makeups' and column_name = 'counts') then
    raise exception 'STOP: 016_makeup_counts.sql을 먼저 실행하세요.';
  end if;
end $$;

alter table public.student_records add column if not exists vocab_range text;
alter table public.student_records add column if not exists vocab_next text;

-- 학생·학부모 화면: 수업 기록에 단어 범위 추가 (나머지는 016과 같음)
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
        'vocab_range', r.vocab_range,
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

commit;
