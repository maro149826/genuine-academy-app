# 제뉴인학원 수업 기록 앱

선생님·조교용 PC 웹과 학생·학부모용 모바일 웹(전용 링크). 화면 디자인 기준은 `genuine-design/`.

## Supabase

프로젝트: 제뉴인-학생앱 (`dpbawxhkoiflwtulisof`). "제뉴인"(출결 앱) 프로젝트와 다르다.

SQL Editor에서 순서대로 실행한다.

1. `supabase/001_drop_old_app.sql`: 예전 앱의 표·함수 삭제. 예전 앱 표가 없으면 아무것도 지우지 않고 멈춘다.
2. `supabase/002_schema.sql`: 새 표, 회차 계산, RLS, 가입·승인·링크 함수. public이 비어 있을 때만 실행된다.
3. `supabase/003_add_staff.sql`: 선생님·조교 계정 연결(계정마다 한 번).

## 개발

```
cp .env.example .env   # VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
npm install
npm run dev
```
