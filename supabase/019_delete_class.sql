-- 019_delete_class.sql
-- 반 삭제 (선생님만).
--   재원생(승인된 학생)이 있으면 못 지운다 → 먼저 다른 반으로 옮기거나 퇴원 처리.
--   다른 반으로 옮긴 학생의 기록이 이 반 수업에 남아 있으면 못 지운다(그 학생 회차가 바뀌므로).
--   그 반의 퇴원생·가입 대기 학생과 그 기록, 그 반 수업 기록(진도·숙제·출결)은 같이 지워진다.
--   상담 일지는 지우지 않고 학생 연결만 끊어 남긴다(이름으로 계속 보임).

begin;

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'student_records' and column_name = 'vocab_next') then
    raise exception 'STOP: 017_vocab_range.sql을 먼저 실행하세요.';
  end if;
end $$;

create or replace function public.delete_class(p_class_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_students integer;
  v_sessions integer;
begin
  if not public.is_teacher() then raise exception 'teacher_required'; end if;
  if not exists (select 1 from public.classes where id = p_class_id) then raise exception 'invalid_input'; end if;

  if exists (select 1 from public.students where class_id = p_class_id and status = 'approved') then
    raise exception 'class_not_empty';
  end if;

  -- 다른 반 학생의 기록이 이 반 수업에 남아 있는지
  if exists (
    select 1 from public.sessions se
    where se.class_id = p_class_id and (
      exists (select 1 from public.attendance a join public.students s on s.id = a.student_id
              where a.session_id = se.id and s.class_id is distinct from p_class_id)
      or exists (select 1 from public.student_records r join public.students s on s.id = r.student_id
              where r.session_id = se.id and s.class_id is distinct from p_class_id)
      or exists (select 1 from public.makeups m join public.students s on s.id = m.student_id
              where m.missed_session_id = se.id and s.class_id is distinct from p_class_id)
    )
  ) then
    raise exception 'class_has_moved_records';
  end if;

  -- 상담 일지는 남긴다
  update public.counselings set student_id = null
  where student_id in (select id from public.students where class_id = p_class_id);

  delete from public.students where class_id = p_class_id;
  get diagnostics v_students = row_count;
  delete from public.sessions where class_id = p_class_id;
  get diagnostics v_sessions = row_count;
  delete from public.classes where id = p_class_id;

  return jsonb_build_object('students', v_students, 'sessions', v_sessions);
end;
$$;

revoke all on function public.delete_class(uuid) from public, anon, authenticated;
grant execute on function public.delete_class(uuid) to authenticated;

commit;
