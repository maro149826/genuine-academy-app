-- 002_schema.sql
-- 제뉴인-학생앱 새 설계: 표, 회차 계산, 권한(RLS), 가입·승인·링크 함수.
-- 001_drop_old_app.sql 실행 후, public 스키마가 비어 있을 때만 실행된다.

begin;

do $$
begin
  if exists (select 1 from pg_tables where schemaname = 'public') then
    raise exception 'STOP: public 스키마에 표가 남아 있습니다. 001_drop_old_app.sql을 먼저 실행하세요.';
  end if;
end $$;

create extension if not exists pgcrypto with schema extensions;

-- ─────────────────────────────────────────────
-- 표
-- ─────────────────────────────────────────────

-- 선생님·조교. 계정은 Supabase Auth에서 직접 만들고 여기에 한 줄 넣는다.
create table public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  role text not null check (role in ('teacher', 'assistant')),
  created_at timestamptz not null default now()
);

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (btrim(name) <> ''),
  schedule text not null default '',                       -- 예: 화·목 6:00
  cycle_length smallint not null check (cycle_length in (8, 10)),
  created_at timestamptz not null default now()
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  phone text not null check (phone ~ '^[0-9]{9,11}$'),     -- 학생 번호(가입 때 입력), 숫자만 저장
  parent_phone text check (parent_phone is null or parent_phone ~ '^[0-9]{9,11}$'),  -- 학부모 연락처(선생님이 04에서 입력)
  class_id uuid references public.classes(id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  withdrawn_at timestamptz,
  constraint approved_needs_class check (status <> 'approved' or class_id is not null)
);

create unique index students_active_phone_idx
  on public.students (phone) where status in ('pending', 'approved');
create index students_class_idx on public.students (class_id);

-- 학생·학부모 전용 링크 토큰. 선생님만 읽을 수 있다(링크 복사용).
create table public.student_links (
  student_id uuid primary key references public.students(id) on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now()
);

-- 수업(반 단위, 하루 한 번)
create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete restrict,
  date date not null,
  progress text not null default '',                       -- 오늘 나간 진도
  test_enabled boolean not null default false,             -- 오늘 시험을 봤어요
  test_name text,
  test_max numeric check (test_max is null or test_max > 0),
  homework_due date,                                       -- 다음 시간까지 숙제 마감일
  vocab_homework boolean not null default true,            -- 단어시험을 숙제에 넣기
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (class_id, date),
  constraint test_fields check (not test_enabled or (test_name is not null and test_max is not null))
);

create table public.homework_items (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  content text not null check (btrim(content) <> ''),
  position smallint not null default 0
);
create index homework_items_session_idx on public.homework_items (session_id);

-- 출결: 출석 / 결석 / 휴강
create table public.attendance (
  session_id uuid not null references public.sessions(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  status text not null check (status in ('present', 'absent', 'canceled')),
  updated_at timestamptz not null default now(),
  primary key (session_id, student_id)
);
create index attendance_student_idx on public.attendance (student_id);

-- 학생별 수업 기록
create table public.student_records (
  session_id uuid not null references public.sessions(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  homework_done boolean,                                   -- 지난 숙제 해옴/안 해옴
  vocab_total smallint check (vocab_total is null or vocab_total > 0),   -- 문항 수
  vocab_wrong smallint,                                    -- 틀린 개수 (첫 시험)
  vocab_retests smallint not null default 0 check (vocab_retests >= 0),  -- [재시험]을 누른 횟수
  vocab_passed boolean,                                    -- [통과]를 눌렀는가
  test_score numeric check (test_score is null or test_score >= 0),
  comment text,                                            -- 체크한 학생만
  updated_at timestamptz not null default now(),
  primary key (session_id, student_id),
  constraint vocab_wrong_range check (
    vocab_wrong is null or (vocab_total is not null and vocab_wrong between 0 and vocab_total)
  ),
  constraint vocab_result_needs_score check (
    (vocab_passed is null and vocab_retests = 0) or vocab_total is not null
  )
);
create index student_records_student_idx on public.student_records (student_id);
-- 화면 표시: vocab_passed=true, vocab_retests=0 → "통과" / =n → "재시험n 통과"
--           vocab_passed가 true가 아니고 vocab_retests=n>0 → 재시험n 대기

-- 보강. 반 전체 보강은 같은 group_id로 학생마다 한 줄씩 만든다.
create table public.makeups (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  missed_session_id uuid references public.sessions(id) on delete cascade,  -- 어떤 결석·휴강의 보강인지
  date date not null,
  group_id uuid,
  status text not null default 'scheduled' check (status in ('scheduled', 'done', 'missed')),
  created_at timestamptz not null default now()
);
create index makeups_student_idx on public.makeups (student_id);
create index makeups_missed_session_idx on public.makeups (missed_session_id);

-- 회차 묶음. 회차 계산 함수만 쓴다.
-- 회차에 드는 것: 출석, 결석, 휴강을 대신한 보강(마친 것). 휴강과 결석을 대신한 보강은 빠진다.
create table public.cycles (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  seq integer not null,                                    -- 몇 번째 묶음
  start_no integer not null,                               -- 예: 25 (25–32회차)
  length smallint not null check (length in (8, 10)),
  counted smallint not null default 0,
  first_date date,
  last_date date,
  unique (student_id, seq)
);
-- 마감 여부: counted >= length

-- 결제 체크 (선생님만 보고 바꾼다)
create table public.cycle_payments (
  cycle_id uuid primary key references public.cycles(id) on delete cascade,
  paid boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

-- 총평
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null unique references public.cycles(id) on delete cascade,
  metrics jsonb not null default '{}'::jsonb,              -- 학생 수치(발송 시 고정)
  class_avg jsonb not null default '{}'::jsonb,            -- 반 평균(발송 시 고정)
  body text not null default '',
  status text not null default 'draft' check (status in ('draft', 'sent')),
  sent_at timestamptz,
  sent_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- ─────────────────────────────────────────────
-- 권한 판별
-- ─────────────────────────────────────────────

create function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where user_id = auth.uid());
$$;

create function public.is_teacher()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role = 'teacher');
$$;

-- 전용 링크로 들어온 학생 id. 요청 헤더 x-student-token 으로 판별.
-- 승인 상태가 아니거나(퇴원 등) 토큰이 바뀌었으면 null.
create function public.link_student_id()
returns uuid language sql stable security definer set search_path = public as $$
  select l.student_id
  from public.student_links l
  join public.students s on s.id = l.student_id and s.status = 'approved'
  where l.token = nullif(
    coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json ->> 'x-student-token',
    ''
  );
$$;

-- ─────────────────────────────────────────────
-- 회차 계산
-- ─────────────────────────────────────────────

create function public.recompute_cycles(p_student_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_class_len smallint;
  v_last public.cycles;
  v_cur public.cycles;
  v_unit record;
  v_max_used integer;
begin
  -- 같은 학생 계산이 겹치지 않게
  perform 1 from public.students where id = p_student_id for update;
  if not found then
    return;
  end if;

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

create function public.trg_attendance_recompute()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.recompute_cycles(old.student_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or new.student_id <> old.student_id) then
    perform public.recompute_cycles(new.student_id);
  end if;
  return null;
end;
$$;

create trigger attendance_recompute
after insert or update or delete on public.attendance
for each row execute function public.trg_attendance_recompute();

create trigger makeups_recompute
after insert or update or delete on public.makeups
for each row execute function public.trg_attendance_recompute();

create function public.trg_session_date_recompute()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  for r in select student_id from public.attendance where session_id = new.id
           union select student_id from public.makeups where missed_session_id = new.id
  loop
    perform public.recompute_cycles(r.student_id);
  end loop;
  return null;
end;
$$;

create trigger sessions_date_recompute
after update of date on public.sessions
for each row when (old.date is distinct from new.date)
execute function public.trg_session_date_recompute();

create function public.trg_student_class_recompute()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.recompute_cycles(new.id);
  return null;
end;
$$;

create trigger students_class_recompute
after update of class_id on public.students
for each row when (old.class_id is distinct from new.class_id and new.status = 'approved')
execute function public.trg_student_class_recompute();

create function public.trg_class_length_recompute()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  for r in select id from public.students where class_id = new.id and status = 'approved' loop
    perform public.recompute_cycles(r.id);
  end loop;
  return null;
end;
$$;

create trigger classes_length_recompute
after update of cycle_length on public.classes
for each row when (old.cycle_length is distinct from new.cycle_length)
execute function public.trg_class_length_recompute();

create function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger sessions_touch before update on public.sessions
for each row execute function public.touch_updated_at();
create trigger attendance_touch before update on public.attendance
for each row execute function public.touch_updated_at();
create trigger student_records_touch before update on public.student_records
for each row execute function public.touch_updated_at();
create trigger reports_touch before update on public.reports
for each row execute function public.touch_updated_at();

-- ─────────────────────────────────────────────
-- 가입·승인·링크 (함수로만)
-- ─────────────────────────────────────────────

create function public.new_link_token()
returns text language sql volatile set search_path = public as $$
  select encode(extensions.gen_random_bytes(32), 'hex');
$$;

-- 학생 가입 신청 (로그인 없이)
create function public.request_signup(p_name text, p_phone text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_name text := btrim(coalesce(p_name, ''));
begin
  if v_name = '' or length(v_name) > 30 or v_phone !~ '^01[0-9]{8,9}$' then
    raise exception 'invalid_input';
  end if;
  if exists (select 1 from public.students where phone = v_phone and status in ('pending', 'approved')) then
    raise exception 'already_registered';
  end if;
  insert into public.students (name, phone) values (v_name, v_phone);
end;
$$;

-- 승인: 반을 골라야만 가능. 전용 링크 토큰을 돌려준다.
create function public.approve_student(p_student_id uuid, p_class_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_token text := public.new_link_token();
begin
  if not public.is_teacher() then raise exception 'teacher_required'; end if;
  if p_class_id is null or not exists (select 1 from public.classes where id = p_class_id) then
    raise exception 'class_required';
  end if;

  update public.students
  set status = 'approved', class_id = p_class_id, approved_at = now()
  where id = p_student_id and status = 'pending';
  if not found then raise exception 'not_pending'; end if;

  insert into public.student_links (student_id, token) values (p_student_id, v_token)
  on conflict (student_id) do update set token = excluded.token, created_at = now();

  perform public.recompute_cycles(p_student_id);
  return v_token;
end;
$$;

create function public.reject_student(p_student_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_teacher() then raise exception 'teacher_required'; end if;
  update public.students set status = 'rejected'
  where id = p_student_id and status = 'pending';
  if not found then raise exception 'not_pending'; end if;
end;
$$;

-- 링크 새로 만들기: 예전 링크는 바로 막힌다.
create function public.regenerate_link(p_student_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_token text := public.new_link_token();
begin
  if not public.is_teacher() then raise exception 'teacher_required'; end if;
  if not exists (select 1 from public.students where id = p_student_id and status = 'approved') then
    raise exception 'not_approved';
  end if;
  insert into public.student_links (student_id, token) values (p_student_id, v_token)
  on conflict (student_id) do update set token = excluded.token, created_at = now();
  return v_token;
end;
$$;

-- 퇴원: 링크가 모두 막히고 기록은 남는다.
create function public.withdraw_student(p_student_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_teacher() then raise exception 'teacher_required'; end if;
  update public.students set status = 'withdrawn', withdrawn_at = now()
  where id = p_student_id and status = 'approved';
  if not found then raise exception 'not_approved'; end if;
  delete from public.student_links where student_id = p_student_id;
end;
$$;

-- ─────────────────────────────────────────────
-- RLS
-- ─────────────────────────────────────────────

alter table public.staff enable row level security;
alter table public.classes enable row level security;
alter table public.students enable row level security;
alter table public.student_links enable row level security;
alter table public.sessions enable row level security;
alter table public.homework_items enable row level security;
alter table public.attendance enable row level security;
alter table public.student_records enable row level security;
alter table public.makeups enable row level security;
alter table public.cycles enable row level security;
alter table public.cycle_payments enable row level security;
alter table public.reports enable row level security;

-- 링크로 들어온 사람(anon)은 읽기만. 쓰기 권한 자체를 없앤다.
revoke insert, update, delete, truncate on all tables in schema public from anon;
-- 회차·학생 상태는 함수로만 바뀐다.
revoke insert, update, delete, truncate on public.cycles from authenticated;
revoke insert on public.students from authenticated;

-- staff: 자기 줄, 선생님은 전체. 계정 추가는 대시보드에서 직접.
create policy staff_select on public.staff for select to authenticated
  using (user_id = auth.uid() or public.is_teacher());

-- classes
create policy classes_select on public.classes for select to authenticated, anon
  using (
    public.is_staff()
    or id = (select s.class_id from public.students s where s.id = (select public.link_student_id()))
  );
create policy classes_teacher_insert on public.classes for insert to authenticated
  with check (public.is_teacher());
create policy classes_teacher_update on public.classes for update to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

-- students: 조교는 읽기만. 반 옮기기·삭제는 선생님만. (승인·퇴원은 함수)
create policy students_select on public.students for select to authenticated, anon
  using (public.is_staff() or id = (select public.link_student_id()));
create policy students_teacher_update on public.students for update to authenticated
  using (public.is_teacher()) with check (public.is_teacher());
create policy students_teacher_delete on public.students for delete to authenticated
  using (public.is_teacher());

-- student_links: 선생님만
create policy student_links_teacher_select on public.student_links for select to authenticated
  using (public.is_teacher());

-- sessions / homework_items: 선생님·조교 전체, 학생은 자기 반 수업과 자기가 기록된 수업
create policy sessions_staff_all on public.sessions for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
create policy sessions_link_select on public.sessions for select to anon
  using (
    class_id = (select s.class_id from public.students s where s.id = (select public.link_student_id()))
    or exists (
      select 1 from public.attendance a
      where a.session_id = sessions.id and a.student_id = (select public.link_student_id())
    )
  );

create policy homework_items_staff_all on public.homework_items for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
create policy homework_items_link_select on public.homework_items for select to anon
  using (exists (select 1 from public.sessions s where s.id = homework_items.session_id));

-- attendance / student_records / makeups: 선생님·조교 전체, 학생은 자기 것만
create policy attendance_staff_all on public.attendance for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
create policy attendance_link_select on public.attendance for select to anon
  using (student_id = (select public.link_student_id()));

create policy student_records_staff_all on public.student_records for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
create policy student_records_link_select on public.student_records for select to anon
  using (student_id = (select public.link_student_id()));

create policy makeups_staff_all on public.makeups for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
create policy makeups_link_select on public.makeups for select to anon
  using (student_id = (select public.link_student_id()));

-- cycles: 읽기만
create policy cycles_select on public.cycles for select to authenticated, anon
  using (public.is_staff() or student_id = (select public.link_student_id()));

-- 결제: 선생님만 (학생·학부모와 조교에게는 안 보임)
create policy cycle_payments_teacher_all on public.cycle_payments for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

-- 총평: 선생님·조교 읽기, 선생님만 작성·발송, 학생은 발송된 자기 총평만
create policy reports_staff_select on public.reports for select to authenticated
  using (public.is_staff());
create policy reports_teacher_insert on public.reports for insert to authenticated
  with check (public.is_teacher());
create policy reports_teacher_update on public.reports for update to authenticated
  using (public.is_teacher()) with check (public.is_teacher());
create policy reports_teacher_delete on public.reports for delete to authenticated
  using (public.is_teacher());
create policy reports_link_select on public.reports for select to anon
  using (
    status = 'sent'
    and exists (
      select 1 from public.cycles c
      where c.id = reports.cycle_id and c.student_id = (select public.link_student_id())
    )
  );

-- ─────────────────────────────────────────────
-- 함수 실행 권한
-- ─────────────────────────────────────────────

revoke all on all functions in schema public from public, anon, authenticated;

grant execute on function public.is_staff() to authenticated, anon;
grant execute on function public.is_teacher() to authenticated, anon;
grant execute on function public.link_student_id() to authenticated, anon;
grant execute on function public.request_signup(text, text) to anon, authenticated;
grant execute on function public.approve_student(uuid, uuid) to authenticated;
grant execute on function public.reject_student(uuid) to authenticated;
grant execute on function public.regenerate_link(uuid) to authenticated;
grant execute on function public.withdraw_student(uuid) to authenticated;

-- 앞으로 만드는 함수도 anon·authenticated에 자동으로 열리지 않게 (함수마다 따로 grant)
alter default privileges in schema public revoke execute on functions from anon, authenticated;

commit;
