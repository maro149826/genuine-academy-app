-- 015_class_notice_keep.sql
-- 반 공지를 반마다 하나로: 내릴 때까지 계속 보인다.
--   바꾸면 예전 공지는 지워지고 새 공지로 바뀐다. 체크를 끄면 바로 내려간다.
--   선생님·조교 둘 다 올릴 수 있다.
-- 014에서 날짜별로 올린 공지는 반마다 가장 최근 것 하나만 옮겨 온다.

begin;

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'sessions' and column_name = 'notice') then
    raise exception 'STOP: 014_class_notice.sql을 먼저 실행하세요.';
  end if;
end $$;

alter table public.classes add column if not exists notice text;
alter table public.classes add column if not exists notice_at timestamptz;

-- 014 공지 옮기기 (반마다 가장 최근 날짜 것)
update public.classes c
set notice = x.notice, notice_at = x.updated_at
from (
  select distinct on (class_id) class_id, btrim(notice) as notice, updated_at
  from public.sessions
  where notice is not null and btrim(notice) <> ''
  order by class_id, date desc
) x
where x.class_id = c.id and c.notice is null;
update public.sessions set notice = null where notice is not null;

-- 공지 올리기·바꾸기·내리기 (빈 내용이면 내림)
create or replace function public.set_class_notice(p_class_id uuid, p_notice text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_body text := nullif(btrim(coalesce(p_notice, '')), '');
begin
  if not public.is_staff() then raise exception 'staff_required'; end if;
  update public.classes
  set notice = v_body, notice_at = case when v_body is null then null else now() end
  where id = p_class_id;
  if not found then raise exception 'invalid_input'; end if;
end;
$$;

revoke all on function public.set_class_notice(uuid, text) from public, anon, authenticated;
grant execute on function public.set_class_notice(uuid, text) to authenticated;

-- 학생·학부모 화면: 반 공지를 반에 올라가 있는 것으로 (나머지는 014와 같음)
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
  with ev as (
    select s.id as session_id, s.date as d, 0 as k, s.id as ref
    from public.attendance a join public.sessions s on s.id = a.session_id
    where a.student_id = v_sid and a.status in ('present', 'absent')
    union all
    select m.missed_session_id, m.date, 1, m.id
    from public.makeups m
    join public.attendance a on a.session_id = m.missed_session_id and a.student_id = m.student_id
    where m.student_id = v_sid and m.status = 'done' and a.status = 'canceled'
  ),
  num as (
    select session_id, (v_student.carry_in + row_number() over (order by d, k, ref))::int as no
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
  left join num n on n.session_id = s.id;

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
