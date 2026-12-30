# 제뉴인학원 수업 기록 앱

선생님·조교용 PC 웹과 학생·학부모용 모바일 웹(전용 링크). 화면 디자인 기준은 `genuine-design/`.

## Supabase

프로젝트: 제뉴인-학생앱 (`dpbawxhkoiflwtulisof`). "제뉴인"(출결 앱) 프로젝트와 다르다.

SQL Editor에서 순서대로 실행한다.

1. `supabase/001_drop_old_app.sql`: 예전 앱의 표·함수 삭제. 예전 앱 표가 없으면 아무것도 지우지 않고 멈춘다.
2. `supabase/002_schema.sql`: 새 표, 회차 계산, RLS, 링크 함수. public이 비어 있을 때만 실행된다.
3. `supabase/003_add_staff.sql`: 선생님·조교 계정 연결(계정마다 한 번).
4. `supabase/004_teacher_adds_students.sql`: 학생 가입 신청을 없애고 선생님이 직접 학생을 추가하는 방식으로 바꿈.
5. `supabase/005_separate_parent_link.sql`: 전용 링크를 학생용·학부모용으로 나눔. 총평은 학부모 링크로만 보임.
6. `supabase/006_attendance.sql`: 출결 화면용 반 전체 출석·휴강 체크, 반 전체 보강 잡기.
7. `supabase/007_reports.sql`: 총평 수치 계산, 반 평균, 초안 준비, 보내기.
8. `supabase/008_carry_in.sql`: 학생마다 첫 회차에서 지금 몇 회차인지 맞추기.
9. `supabase/009_review.sql`: 수업 기록에 오답 정리 체크 추가, 총평 그래프 축을 "단어 한 번에 통과"에서 "오답 정리"로 변경.
10. `supabase/010_link_view.sql`: 학생·학부모 링크 화면(05–09)이 쓰는 데이터. 총평은 학부모 링크에만.
11. `supabase/011_counseling.sql`: 상담 일정·상담 일지(선생님만).
12. `supabase/012_counsel_simple.sql`: 상담을 이름 · 기존/신규 · 날짜·시간 · 일지로 단순하게.
13. `supabase/013_makeup_time.sql`: 보강에 시간(선택) 추가.
14. `supabase/014_class_notice.sql`: 반 공지(수업 기록에서 체크한 날만).
15. `supabase/015_class_notice_keep.sql`: 반 공지를 반마다 하나로, 내릴 때까지 계속 보이게.
16. `supabase/016_makeup_counts.sql`: 추가 보강에 [회차에 포함] 선택.
17. `supabase/017_vocab_range.sql`: 학생별 다음 단어 숙제(외울 범위) 직접 적기.
18. `supabase/018_carry_in_unlock.sql`: 총평 보내기 전까지 회차 점으로 회차 맞추기 허용.
19. `supabase/019_delete_class.sql`: 반 삭제(그 반 학생과 기록까지 같이 지움). 018을 건너뛰어도 실행할 수 있다.
20. `supabase/020_next_cycle_on_full.sql`: 회차를 다 채우면 다음 회차를 바로 만들어 결제가 미결제로 바뀌게 한다. 018의 점 찍기 잠금 완화도 포함.
21. `supabase/021_class_topics.sql`: 반별 진도 체크표(문법 12 + 수능 독해 유형 15, 두 단계 체크).
22. `supabase/022_syntax_topics.sql`: 진도 체크표에 구문독해(천일문 기본 챕터 16개) 추가.
23. `supabase/023_syntax_no_unit.sql`: 구문독해 칩의 Unit 범위 표시를 뺀다.
24. `supabase/024_tests.sql`: 시험 기록(문항별 항목 + 틀린 번호), 총평에 어법·독해 정답률, 학생·학부모 시험 탭(link_tests).
25. `supabase/025_link_vocab.sql`: 학생·학부모 시험 탭에 어휘(단어시험) 정답률 추이.
26. `supabase/026_vocab_failed.sql`: 단어시험 결과에 미통과 추가.

체험 데이터: `supabase/demo/demo_seed.sql`(넣기), `supabase/demo/demo_cleanup.sql`(지우기).

## 개발

```
cp .env.example .env   # VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
npm install
npm run dev
```
