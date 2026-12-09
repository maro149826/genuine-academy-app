-- 006_attendance.sql
-- 출결 화면(01)용: 반 전체 출석·휴강 체크, 반 전체 보강 잡기.
-- 선생님·조교 둘 다 쓸 수 있다.

begin;

do $$
begin
  if to_regprocedure('public.link_role()') is null then
    raise exception 'STOP: 005_separate_parent_link.sql을 먼저 실행하세요.';
  end if;
end $$;

-- 같은 결석·휴강에 대한 보강은 하나만 (못 온 보강은 제외)
create unique index makeups_one_per_missed_idx
  on public.makeups (student_id, missed_session_id)
  where status <> 'missed';

-- 수업 진행(present) / 전체 휴강(canceled): 그날 수업을 만들고 반 학생 전체를 같은 상태로 체크
create function public.mark_class_attendance(p_class_id uuid, p_date date, p_status text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_session uuid;
begin
  if not public.is_staff() then raise exception 'staff_required'; end if;
  if p_status not in ('present', 'canceled') then raise exception 'invalid_input'; end if;
  if p_date is null or not exists (select 1 from public.classes where id = p_class_id) then
    raise exception 'invalid_input';
  end if;

  insert into public.sessions (class_id, date) values (p_class_id, p_date)
  on conflict (class_id, date) do update set class_id = excluded.class_id
  returning id into v_session;

  insert into public.attendance (session_id, student_id, status)
  select v_session, s.id, p_status
  from public.students s
  where s.class_id = p_class_id and s.status = 'approved'
  on conflict (session_id, student_id) do update set status = excluded.status
    where public.attendance.status is distinct from excluded.status;

  return v_session;
end;
$$;

-- 반 전체 보강: 그 수업에서 결석·휴강인 학생 모두에게 같은 날짜로 보강을 잡는다.
-- 이미 잡힌 보강(예정)은 날짜만 바꾸고, 마친 보강은 건드리지 않는다. 잡힌 학생 수를 돌려준다.
create function public.schedule_class_makeup(p_session_id uuid, p_date date)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_group uuid := gen_random_uuid();
  v_count integer;
begin
  if not public.is_staff() then raise exception 'staff_required'; end if;
  if p_date is null or not exists (select 1 from public.sessions where id = p_session_id) then
    raise exception 'invalid_input';
  end if;

  insert into public.makeups (student_id, missed_session_id, date, group_id)
  select a.student_id, p_session_id, p_date, v_group
  from public.attendance a
  join public.students s on s.id = a.student_id and s.status = 'approved'
  where a.session_id = p_session_id and a.status in ('absent', 'canceled')
  on conflict (student_id, missed_session_id) where status <> 'missed'
  do update set date = excluded.date, group_id = excluded.group_id
    where public.makeups.status = 'scheduled';

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.mark_class_attendance(uuid, date, text) from public, anon, authenticated;
revoke all on function public.schedule_class_makeup(uuid, date) from public, anon, authenticated;
grant execute on function public.mark_class_attendance(uuid, date, text) to authenticated;
grant execute on function public.schedule_class_makeup(uuid, date) to authenticated;

commit;
