-- 004_teacher_adds_students.sql
-- 학생이 직접 가입 신청하는 방식을 없애고, 선생님이 04 화면에서 학생을 직접 추가한다.
-- 추가하면 바로 승인 상태가 되고 전용 링크가 만들어진다.

begin;

do $$
begin
  if to_regclass('public.students') is null or to_regclass('public.student_links') is null then
    raise exception 'STOP: 002_schema.sql이 적용된 제뉴인-학생앱 프로젝트가 아닙니다.';
  end if;
end $$;

-- 공개 가입 신청과 승인·거절 함수 삭제
drop function if exists public.request_signup(text, text);
drop function if exists public.approve_student(uuid, uuid);
drop function if exists public.reject_student(uuid);

-- 학생 번호는 선택 입력
alter table public.students alter column phone drop not null;

-- 선생님이 학생 추가: 반 필수, 전용 링크 토큰을 돌려준다.
create function public.add_student(
  p_name text,
  p_class_id uuid,
  p_phone text default null,
  p_parent_phone text default null
)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '');
  v_parent text := nullif(regexp_replace(coalesce(p_parent_phone, ''), '[^0-9]', '', 'g'), '');
  v_id uuid;
  v_token text := public.new_link_token();
begin
  if not public.is_teacher() then raise exception 'teacher_required'; end if;
  if v_name = '' or length(v_name) > 30 then raise exception 'invalid_input'; end if;
  if p_class_id is null or not exists (select 1 from public.classes where id = p_class_id) then
    raise exception 'class_required';
  end if;
  if (v_phone is not null and v_phone !~ '^[0-9]{9,11}$')
     or (v_parent is not null and v_parent !~ '^[0-9]{9,11}$') then
    raise exception 'invalid_input';
  end if;
  if v_phone is not null and exists (
    select 1 from public.students where phone = v_phone and status in ('pending', 'approved')
  ) then
    raise exception 'already_registered';
  end if;

  insert into public.students (name, phone, parent_phone, class_id, status, approved_at)
  values (v_name, v_phone, v_parent, p_class_id, 'approved', now())
  returning id into v_id;

  insert into public.student_links (student_id, token) values (v_id, v_token);
  perform public.recompute_cycles(v_id);
  return v_token;
end;
$$;

revoke all on function public.add_student(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.add_student(text, uuid, text, text) to authenticated;

commit;
