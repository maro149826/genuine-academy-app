-- 025_link_vocab.sql
-- 학생·학부모 '시험' 탭에 어휘(단어시험) 정답률 추이를 더한다. link_tests()에 vocab 목록 추가(나머지는 024와 같음).

begin;

do $$
begin
  if to_regprocedure('public.link_tests()') is null then
    raise exception 'STOP: 024_tests.sql을 먼저 실행하세요.';
  end if;
end $$;

create or replace function public.link_tests()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_sid uuid := public.link_student_id();
begin
  if v_sid is null then
    return null;
  end if;
  return jsonb_build_object(
    'tests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'session_id', s.id,
        'date', s.date,
        'name', s.test_name,
        'count', s.test_count,
        'max', s.test_max,
        'score', r.test_score,
        'wrong', to_jsonb(r.test_wrong),
        'class_avg', (select round(avg(r2.test_score * 100.0 / s.test_max), 1)
                      from public.student_records r2
                      where r2.session_id = s.id and r2.test_score is not null),
        'questions', (select coalesce(jsonb_agg(jsonb_build_object('no', tq.no, 'topic_id', tq.topic_id) order by tq.no), '[]'::jsonb)
                      from public.test_questions tq where tq.session_id = s.id)
      ) order by s.date)
      from public.student_records r join public.sessions s on s.id = r.session_id
      where r.student_id = v_sid and s.test_enabled and r.test_score is not null and s.test_max > 0
    ), '[]'::jsonb),
    'vocab', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', s.date,
        'total', r.vocab_total,
        'wrong', r.vocab_wrong,
        'retests', r.vocab_retests,
        'passed', r.vocab_passed,
        'class_avg', (select round(avg((r2.vocab_total - r2.vocab_wrong) * 100.0 / r2.vocab_total), 1)
                      from public.student_records r2
                      where r2.session_id = s.id and r2.vocab_total > 0 and r2.vocab_wrong is not null)
      ) order by s.date)
      from public.student_records r join public.sessions s on s.id = r.session_id
      where r.student_id = v_sid and r.vocab_total > 0 and r.vocab_wrong is not null
    ), '[]'::jsonb),
    'topics', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'area', area, 'name', name, 'sort', sort) order by area, sort)
      from public.topics
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.link_tests() from public, anon, authenticated;
grant execute on function public.link_tests() to anon;

commit;
