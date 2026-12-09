-- 003_add_staff.sql
-- 선생님·조교 계정 연결. 먼저 Supabase 대시보드 → Authentication → Users → Add user 로
-- 이메일·비밀번호 계정을 만든 뒤, 아래 이메일과 이름을 바꿔서 실행한다.
-- role: 'teacher'(선생님) 또는 'assistant'(조교)

insert into public.staff (user_id, name, role)
select id, '이름', 'teacher'
from auth.users
where email = 'teacher@example.com'
on conflict (user_id) do update set name = excluded.name, role = excluded.role;
