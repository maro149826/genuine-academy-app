-- 021_class_topics.sql
-- 반별 진도 체크표.
--   항목 목록(topics): 문법 12개 + 수능 독해 유형 16개. 순서 없이 반마다 나간 것을 체크한다.
--   반마다 항목별로 두 단계: 배우는 중(learning) → 다 나감(done). 체크한 날짜가 남는다.
--   나중에 시험 문항에 항목을 붙여 학생별 정답률을 쌓는 데 쓴다.
--   선생님·조교 둘 다 체크할 수 있다. 반을 지우면 그 반 체크도 같이 지워진다.

begin;

create table if not exists public.topics (
  id smallint generated always as identity primary key,
  area text not null check (area in ('grammar', 'reading')),
  name text not null,
  sort smallint not null,
  active boolean not null default true,
  unique (area, name)
);

create table if not exists public.class_topics (
  class_id uuid not null references public.classes(id) on delete cascade,
  topic_id smallint not null references public.topics(id) on delete cascade,
  status text not null check (status in ('learning', 'done')),
  started_on date,
  done_on date,
  updated_at timestamptz not null default now(),
  primary key (class_id, topic_id)
);

alter table public.topics enable row level security;
alter table public.class_topics enable row level security;

drop policy if exists topics_select on public.topics;
create policy topics_select on public.topics for select to authenticated, anon using (true);

drop policy if exists class_topics_staff_select on public.class_topics;
create policy class_topics_staff_select on public.class_topics for select to authenticated
  using (public.is_staff());

grant select on public.topics to authenticated, anon;
grant select on public.class_topics to authenticated;

insert into public.topics (area, name, sort) values
  ('grammar', '문장의 형식', 1),
  ('grammar', '시제 (진행·완료)', 2),
  ('grammar', '조동사', 3),
  ('grammar', '수동태', 4),
  ('grammar', 'to부정사', 5),
  ('grammar', '동명사', 6),
  ('grammar', '분사 (분사구문)', 7),
  ('grammar', '비교', 8),
  ('grammar', '관계사', 9),
  ('grammar', '접속사 (간접의문문)', 10),
  ('grammar', '가정법', 11),
  ('grammar', '품사·특수구문', 12),
  ('reading', '글의 목적', 1),
  ('reading', '심경·분위기', 2),
  ('reading', '필자의 주장', 3),
  ('reading', '함축 의미', 4),
  ('reading', '요지', 5),
  ('reading', '주제', 6),
  ('reading', '제목', 7),
  ('reading', '도표', 8),
  ('reading', '내용 일치', 9),
  ('reading', '어법', 10),
  ('reading', '어휘', 11),
  ('reading', '빈칸 추론', 12),
  ('reading', '무관한 문장', 13),
  ('reading', '글의 순서', 14),
  ('reading', '문장 삽입', 15),
  ('reading', '요약문 완성', 16)
on conflict (area, name) do nothing;

-- 체크 바꾸기: p_status = 'learning' | 'done' | null(안 나감으로 되돌림). p_date = 그 수업 날짜.
create or replace function public.set_class_topic(p_class_id uuid, p_topic_id smallint, p_status text, p_date date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'staff_required'; end if;
  if not exists (select 1 from public.classes where id = p_class_id)
     or not exists (select 1 from public.topics where id = p_topic_id)
     or (p_status is not null and p_status not in ('learning', 'done'))
     or p_date is null then
    raise exception 'invalid_input';
  end if;

  if p_status is null then
    delete from public.class_topics where class_id = p_class_id and topic_id = p_topic_id;
    return;
  end if;

  insert into public.class_topics as ct (class_id, topic_id, status, started_on, done_on)
  values (p_class_id, p_topic_id, p_status, p_date, case when p_status = 'done' then p_date end)
  on conflict (class_id, topic_id) do update
  set status = excluded.status,
      started_on = least(coalesce(ct.started_on, excluded.started_on), excluded.started_on),
      done_on = case when excluded.status = 'done' then p_date end,
      updated_at = now();
end;
$$;

revoke all on function public.set_class_topic(uuid, smallint, text, date) from public, anon, authenticated;
grant execute on function public.set_class_topic(uuid, smallint, text, date) to authenticated;

commit;
