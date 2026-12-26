-- 020_next_cycle_on_full.sql
-- 회차를 다 채우면(예: 8회째 출석) 다음 회차를 바로 만들어 결제가 [미결제]로 바뀌게 한다.
--   다음 회차는 비어 있는 채로 생기고, 다음 수업부터 거기에 쌓인다.
--   출결 화면의 점·총평 대상, 학생·학부모 화면은 다음 수업 전까지 다 채운 회차를 그대로 보여준다(화면 쪽에서 처리).
--   점 찍기(처음 회차 맞추기)는 비어 있는 다음 회차 때문에 잠기지 않는다. 총평을 보낸 뒤에만 잠긴다(018과 같음).
--   마지막에 모든 재원생 회차를 다시 계산한다. 지금 회차를 다 채운 학생은 다음 회차가 생기며 [미결제]로 보인다.

begin;

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'makeups' and column_name = 'counts') then
    raise exception 'STOP: 016_makeup_counts.sql을 먼저 실행하세요.';
  end if;
end $$;

create or replace function public.recompute_cycles(p_student_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_class_len smallint;
  v_last public.cycles;
  v_cur public.cycles;
  v_unit record;
  v_max_used integer;
  v_carry smallint;
  v_keep integer;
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

  -- 회차를 다 채웠으면 다음 회차를 바로 만들어 둔다(결제는 다음 회차로 넘어감)
  if v_cur.id is not null and v_cur.counted >= v_cur.length then
    select * into v_last from public.cycles
    where student_id = p_student_id and seq = v_cur.seq + 1;
    if v_last.id is null then
      insert into public.cycles (student_id, seq, start_no, length)
      values (p_student_id, v_cur.seq + 1, v_cur.start_no + v_cur.length, coalesce(v_class_len, 8));
    else
      update public.cycles set start_no = v_cur.start_no + v_cur.length where id = v_last.id;
    end if;
    v_keep := v_cur.seq + 1;
  end if;

  -- 비어 버린 뒤쪽 묶음 정리(첫 묶음, 총평 있는 묶음, 방금 만든 다음 회차는 남김)
  select coalesce(max(seq), 1) into v_max_used
  from public.cycles where student_id = p_student_id and counted > 0;
  delete from public.cycles c
  where c.student_id = p_student_id and c.seq > v_max_used and c.counted = 0
    and c.seq is distinct from v_keep
    and not exists (select 1 from public.reports r where r.cycle_id = c.id);

  -- 승인된 학생은 항상 진행 중인 묶음이 하나 있게
  if not exists (select 1 from public.cycles where student_id = p_student_id) then
    insert into public.cycles (student_id, seq, start_no, length)
    select p_student_id, 1, 1, v_class_len
    where v_class_len is not null;
  end if;
end;
$$;

create or replace function public.set_carry_in(p_student_id uuid, p_position smallint)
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
  if exists (select 1 from public.cycles where student_id = p_student_id and seq > 1 and counted > 0)
     or exists (select 1 from public.reports where cycle_id = v_cycle.id and status = 'sent') then
    raise exception 'cycle_locked';
  end if;
  if p_position is null or p_position < 0 or p_position > v_cycle.length then raise exception 'invalid_input'; end if;

  v_recorded := v_cycle.counted - v_carry;           -- 앱에서 기록된 횟수
  if p_position < v_recorded then raise exception 'below_recorded'; end if;

  -- 아직 안 보낸 총평 초안은 숫자가 바뀌니 지운다
  delete from public.reports where cycle_id = v_cycle.id and status <> 'sent';

  update public.students set carry_in = p_position - v_recorded where id = p_student_id;
  perform public.recompute_cycles(p_student_id);
end;
$$;

revoke all on function public.set_carry_in(uuid, smallint) from public, anon, authenticated;
grant execute on function public.set_carry_in(uuid, smallint) to authenticated;

select public.recompute_cycles(id) from public.students where status = 'approved';

commit;
