-- 023_syntax_no_unit.sql
-- 구문독해 칩에서 Unit 범위 표시를 뺀다.
update public.topics set note = null where area = 'syntax';
