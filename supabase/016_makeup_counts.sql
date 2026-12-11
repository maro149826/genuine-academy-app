-- 016_makeup_counts.sql
-- 추가 보강(빠진 수업 없이 더 하는 수업)에 [회차에 포함]을 고를 수 있게 한다.
--   counts = true 인 추가 보강은 [보강 완료]를 누르면 회차 1회로 센다.
--   counts = false(기본)는 지금처럼 회차에 안 들어간다.
-- 회차 계산, 총평 수치(출석), 학생·학부모 화면의 수업 번호가 같은 기준을 따른다.

begin;

do $$
begin
  if to_regprocedure('public.set_class_notice(uuid, text)') is null then
    raise exception 'STOP: 015_class_notice_keep.sql을 먼저 실행하세요.';
  end if;
end $$;

alter table public.makeups add column if not exists counts boolean not null default false;

-- 회차 계산 (008과 같고, 회차에 포함한 추가 보강만 더함)
create or replace function public.recompute_cycles(p_student_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_class_len smallint;
  v_last public.cycles;
  v_cur public.cycles;
  v_unit record;
  v_max_used integer;
  v_carry smallint;
begin
  -- 같은 학생 계산이 겹치지 않게
  perform 1 from public.students where id = p_student_id for update;
  if not found then
    return;
  end if;

  select carry_in into v_carry from public.students where id = p_student_id;

  select c.cycle_length into v_class_len
  from public.students s join public.classes c on c.id = s.class_id
  where s.id = p_student_id;

  -- 마지막 묶음에 총평이 없으면 지금 반의 회차 기준을 따른다(반을 옮겨도 센 횟수는 유지)
  select * into v_last from public.cycles
  where student_id = p_student_id order by seq desc limit 1;
  if v_last.id is not null and v_class_len is not null
     and not exists (select 1 from public.reports where cycle_id = v_last.id) then
    update public.cycles set length = v_class_len where id = v_last.id;
  end if;

  update public.cycles set counted = 0, first_date = null, last_date = null
  where student_id = p_student_id;

  -- 앱 쓰기 전에 이미 한 횟수는 첫 회차에 미리 넣어 둔다
  if v_carry > 0 then
    if not exists (select 1 from public.cycles where student_id = p_student_id and seq = 1) then
      insert into public.cycles (student_id, seq, start_no, length)
      values (p_student_id, 1, 1, coalesce(v_class_len, 8));
    end if;
    update public.cycles set counted = v_carry where student_id = p_student_id and seq = 1;
  end if;

  select * into v_cur from public.cycles
  where student_id = p_student_id order by seq limit 1;

  for v_unit in
    select u.d
    from (
      select s.date as d, 0 as k, s.id as ref
      from public.attendance a
      join public.sessions s on s.id = a.session_id
      where a.student_id = p_student_id and a.status in ('present', 'absent')
      union all
      select m.date, 1, m.id
      from public.makeups m
      left join public.attendance a
        on a.session_id = m.missed_session_id and a.student_id = m.student_id
      where m.student_id = p_student_id and m.status = 'done'
        and (a.status = 'canceled' or (m.missed_session_id is null and m.counts))
    ) u
    order by u.d, u.k, u.ref
  loop
    if v_cur.id is null then
      insert into public.cycles (student_id, seq, start_no, length)
      values (p_student_id, 1, 1, coalesce(v_class_len, 8))
      returning * into v_cur;
    elsif v_cur.counted >= v_cur.length then
      select * into v_last from public.cycles
      where student_id = p_student_id and seq = v_cur.seq + 1;
      if v_last.id is null then
        insert into public.cycles (student_id, seq, start_no, length)
        values (p_student_id, v_cur.seq + 1, v_cur.start_no + v_cur.length, coalesce(v_class_len, 8))
        returning * into v_last;
      else
        update public.cycles set start_no = v_cur.start_no + v_cur.length
        where id = v_last.id returning * into v_last;
      end if;
      v_cur := v_last;
    end if;

    update public.cycles
    set counted = counted + 1,
        first_date = coalesce(first_date, v_unit.d),
        last_date = v_unit.d
    where id = v_cur.id
    returning * into v_cur;
  end loop;

  -- 비어 버린 뒤쪽 묶음 정리(첫 묶음과 총평 있는 묶음은 남김)
  select coalesce(max(seq), 1) into v_max_used
  from public.cycles where student_id = p_student_id and counted > 0;
  delete from public.cycles c
  where c.student_id = p_student_id and c.seq > v_max_used and c.counted = 0
    and not exists (select 1 from public.reports r where r.cycle_id = c.id);

  -- 승인된 학생은 항상 진행 중인 묶음이 하나 있게
  if not exists (select 1 from public.cycles where student_id = p_student_id) then
    insert into public.cycles (student_id, seq, start_no, length)
    select p_student_id, 1, 1, v_class_len
    where v_class_len is not null;
  end if;
end;
$$;

-- 총평 수치 (009와 같고, 회차에 포함한 추가 보강을 출석에 더함)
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

-- 학생·학부모 화면 (015와 같고, 수업 번호에 회차 포함 추가 보강을 더함)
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
