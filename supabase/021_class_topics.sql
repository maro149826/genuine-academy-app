-- 021_class_topics.sql
-- 반별 진도 체크표.
--   항목 목록(topics): 문법 12개 + 수능 독해 유형 15개(문항 번호 표시). 순서 없이 반마다 나간 것을 체크한다.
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
  note text,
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

alter table public.topics add column if not exists note text;  -- 먼저 돌린 경우 대비

alter table public.topics enable row level security;
alter table public.class_topics enable row level security;

drop policy if exists topics_select on public.topics;
create policy topics_select on public.topics for select to authenticated, anon using (true);

drop policy if exists class_topics_staff_select on public.class_topics;
create policy class_topics_staff_select on public.class_topics for select to authenticated
  using (public.is_staff());

grant select on public.topics to authenticated, anon;
grant select on public.class_topics to authenticated;

insert into public.topics (area, name, sort, note) values
  ('grammar', '문장의 형식', 1, null),
  ('grammar', '시제 (진행·완료)', 2, null),
  ('grammar', '조동사', 3, null),
  ('grammar', '수동태', 4, null),
  ('grammar', 'to부정사', 5, null),
  ('grammar', '동명사', 6, null),
  ('grammar', '분사 (분사구문)', 7, null),
  ('grammar', '비교', 8, null),
  ('grammar', '관계사', 9, null),
  ('grammar', '접속사 (간접의문문)', 10, null),
  ('grammar', '가정법', 11, null),
  ('grammar', '품사·특수구문', 12, null),
  ('reading', '글의 목적', 1, '18번'),
  ('reading', '심경 변화', 2, '19번'),
  ('reading', '필자의 주장', 3, '20번'),
  ('reading', '함축적 의미 추론', 4, '21번'),
  ('reading', '요지·주제·제목', 5, '22~24번'),
  ('reading', '도표·내용 일치', 6, '25~28번'),
  ('reading', '어법', 7, '29번'),
  ('reading', '문맥상 어휘', 8, '30번'),
  ('reading', '빈칸 추론', 9, '31~34번'),
  ('reading', '무관한 문장', 10, '35번'),
  ('reading', '순서 배열', 11, '36~37번'),
  ('reading', '문장 삽입', 12, '38~39번'),
  ('reading', '요약문 완성', 13, '40번'),
  ('reading', '장문 (제목·어휘)', 14, '41~42번'),
  ('reading', '장문 (순서·지칭·내용 일치)', 15, '43~45번')
on conflict (area, name) do update set sort = excluded.sort, note = excluded.note, active = true;

-- 목록에 없는 항목은 숨긴다(이미 체크한 기록은 남김)
update public.topics set active = false
where area <> 'syntax' and (area, name) not in (
  select v.area, v.name from (values
    ('grammar', '문장의 형식'), ('grammar', '시제 (진행·완료)'), ('grammar', '조동사'), ('grammar', '수동태'),
    ('grammar', 'to부정사'), ('grammar', '동명사'), ('grammar', '분사 (분사구문)'), ('grammar', '비교'),
    ('grammar', '관계사'), ('grammar', '접속사 (간접의문문)'), ('grammar', '가정법'), ('grammar', '품사·특수구문'),
    ('reading', '글의 목적'), ('reading', '심경 변화'), ('reading', '필자의 주장'), ('reading', '함축적 의미 추론'),
    ('reading', '요지·주제·제목'), ('reading', '도표·내용 일치'), ('reading', '어법'), ('reading', '문맥상 어휘'),
    ('reading', '빈칸 추론'), ('reading', '무관한 문장'), ('reading', '순서 배열'), ('reading', '문장 삽입'),
    ('reading', '요약문 완성'), ('reading', '장문 (제목·어휘)'), ('reading', '장문 (순서·지칭·내용 일치)')
  ) v(area, name)
);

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
