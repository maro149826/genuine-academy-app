-- 005_separate_parent_link.sql
-- 전용 링크를 학생용과 학부모용으로 나눈다. 총평은 학부모 링크로만 볼 수 있다.
-- (선생님 코멘트를 포함한 나머지 화면은 두 링크가 똑같이 본다)

begin;

do $$
begin
  if to_regprocedure('public.add_student(text, uuid, text, text)') is null then
    raise exception 'STOP: 004_teacher_adds_students.sql을 먼저 실행하세요.';
  end if;
end $$;

-- 링크에 역할 추가. 지금 있는 링크는 학부모 링크로 둔다.
alter table public.student_links drop constraint student_links_pkey;
alter table public.student_links
  add column role text not null default 'parent' check (role in ('student', 'parent'));
alter table public.student_links alter column role drop default;
alter table public.student_links add primary key (student_id, role);

-- 승인된 학생에게 학생 링크도 만들어 둔다.
insert into public.student_links (student_id, role, token)
select s.id, 'student', public.new_link_token()
from public.students s
where s.status = 'approved'
  and not exists (select 1 from public.student_links l where l.student_id = s.id and l.role = 'student');

-- 전용 링크로 들어온 사람의 역할: 'student' | 'parent' | null
create function public.link_role()
returns text language sql stable security definer set search_path = public as $$
  select l.role
  from public.student_links l
  join public.students s on s.id = l.student_id and s.status = 'approved'
  where l.token = nullif(
    coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json ->> 'x-student-token',
    ''
  );
$$;

-- 총평: 발송된 자기 총평을 학부모 링크로만
drop policy reports_link_select on public.reports;
create policy reports_link_select on public.reports for select to anon
  using (
    status = 'sent'
    and (select public.link_role()) = 'parent'
    and exists (
      select 1 from public.cycles c
      where c.id = reports.cycle_id and c.student_id = (select public.link_student_id())
    )
  );

-- 학생 추가: 학생·학부모 링크를 같이 만든다. {"student": 토큰, "parent": 토큰}
drop function public.add_student(text, uuid, text, text);
create function public.add_student(
  p_name text,
  p_class_id uuid,
  p_phone text default null,
  p_parent_phone text default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '');
  v_parent text := nullif(regexp_replace(coalesce(p_parent_phone, ''), '[^0-9]', '', 'g'), '');
  v_id uuid;
  v_student_token text := public.new_link_token();
  v_parent_token text := public.new_link_token();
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

  insert into public.student_links (student_id, role, token)
  values (v_id, 'student', v_student_token), (v_id, 'parent', v_parent_token);

  perform public.recompute_cycles(v_id);
  return jsonb_build_object('student', v_student_token, 'parent', v_parent_token);
end;
$$;

-- 링크 새로 만들기: 고른 쪽(학생 또는 학부모)만 바뀌고 그쪽 예전 링크는 바로 막힌다.
drop function public.regenerate_link(uuid);
create function public.regenerate_link(p_student_id uuid, p_role text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_token text := public.new_link_token();
begin
  if not public.is_teacher() then raise exception 'teacher_required'; end if;
  if p_role not in ('student', 'parent') then raise exception 'invalid_input'; end if;
  if not exists (select 1 from public.students where id = p_student_id and status = 'approved') then
    raise exception 'not_approved';
  end if;
  insert into public.student_links (student_id, role, token) values (p_student_id, p_role, v_token)
  on conflict (student_id, role) do update set token = excluded.token, created_at = now();
  return v_token;
end;
$$;

revoke all on function public.link_role() from public, anon, authenticated;
revoke all on function public.add_student(text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.regenerate_link(uuid, text) from public, anon, authenticated;
grant execute on function public.link_role() to anon, authenticated;
grant execute on function public.add_student(text, uuid, text, text) to authenticated;
grant execute on function public.regenerate_link(uuid, text) to authenticated;

commit;
