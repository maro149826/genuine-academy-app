-- 018_carry_in_unlock.sql
-- 회차 점으로 "지금 몇 회차인지" 맞추기를 총평을 보내기 전까지는 할 수 있게 한다.
--   예전: 총평을 한 번이라도 열어 초안이 생기면 점이 막혔다.
--   지금: 아직 안 보낸 총평 초안은 지우고 회차를 맞춘다(총평 화면에서 다시 열면 새 숫자로 다시 만들어짐).
--   보낸 총평이 있거나 이미 다음 회차로 넘어간 학생은 지금처럼 막힌다.

begin;

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'student_records' and column_name = 'vocab_next') then
    raise exception 'STOP: 017_vocab_range.sql을 먼저 실행하세요.';
  end if;
end $$;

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
  if exists (select 1 from public.cycles where student_id = p_student_id and seq > 1)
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

commit;
