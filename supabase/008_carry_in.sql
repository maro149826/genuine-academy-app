-- 008_carry_in.sql
-- 학생마다 등록 시기가 달라서, 첫 회차에서 "이미 몇 회 했는지"를 맞춰 둘 수 있게 한다.
-- 맞춘 뒤로는 수업 진행을 누를 때마다 각자의 횟수에서 이어서 센다.

begin;

do $$
begin
  if to_regprocedure('public.prepare_report(uuid)') is null then
    raise exception 'STOP: 007_reports.sql을 먼저 실행하세요.';
  end if;
end $$;

-- 앱을 쓰기 전에 이미 한 횟수(첫 회차에만 더해진다)
alter table public.students
  add column carry_in smallint not null default 0 check (carry_in between 0 and 10);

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
      join public.attendance a
        on a.session_id = m.missed_session_id and a.student_id = m.student_id
      where m.student_id = p_student_id and m.status = 'done' and a.status = 'canceled'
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

-- 지금 몇 회차인지 맞추기: p_position = 이번 회차에서 지금까지 한 횟수(0~회차 기준)
-- 첫 회차에서만 가능(다음 회차로 넘어갔거나 총평이 있으면 막힘). 선생님·조교.
create function public.set_carry_in(p_student_id uuid, p_position smallint)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_cycle public.cycles;
  v_carry smallint;
  v_recorded integer;
begin
  if not public.is_staff() then raise exception 'staff_required'; end if;
  select carry_in into v_carry from public.students where id = p_student_id and status = 'approved';
  if not found then raise exception 'not_approved'; end if;

  select * into v_cycle from public.cycles where student_id = p_student_id and seq = 1;
  if v_cycle.id is null then raise exception 'invalid_input'; end if;
  if exists (select 1 from public.cycles where student_id = p_student_id and seq > 1)
     or exists (select 1 from public.reports where cycle_id = v_cycle.id) then
    raise exception 'cycle_locked';
  end if;
  if p_position is null or p_position < 0 or p_position > v_cycle.length then raise exception 'invalid_input'; end if;

  v_recorded := v_cycle.counted - v_carry;           -- 앱에서 기록된 횟수
  if p_position < v_recorded then raise exception 'below_recorded'; end if;

  update public.students set carry_in = p_position - v_recorded where id = p_student_id;
  perform public.recompute_cycles(p_student_id);
end;
$$;

revoke all on function public.set_carry_in(uuid, smallint) from public, anon, authenticated;
grant execute on function public.set_carry_in(uuid, smallint) to authenticated;

-- 총평 재료: 앱 기록이 하나도 없는 회차는 만들 수 없게 메시지를 분명히
create or replace function public.prepare_report(p_cycle_id uuid)
returns public.reports language plpgsql security definer set search_path = public as $$
declare
  v_cycle public.cycles;
  v_data jsonb;
  v_report public.reports;
begin
  if not public.is_teacher() then raise exception 'teacher_required'; end if;
  select * into v_cycle from public.cycles where id = p_cycle_id;
  if v_cycle.id is null or v_cycle.counted < v_cycle.length then raise exception 'cycle_not_finished'; end if;
  if v_cycle.first_date is null then raise exception 'no_records'; end if;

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

commit;
