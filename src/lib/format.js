export const digits = (v) => String(v ?? '').replace(/[^0-9]/g, '');

export function formatPhone(v) {
  const d = digits(v);
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return d;
}

export const isPhone = (v) => /^[0-9]{9,11}$/.test(digits(v));

export function monthDay(value) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? fromISODate(value) : new Date(value);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
export function longToday(d = new Date()) {
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEK[d.getDay()]}요일`;
}

export const cycleRange = (c) => `${c.start_no}–${c.start_no + c.length - 1}회차`;

const MESSAGES = {
  teacher_required: '선생님 계정만 할 수 있어요.',
  staff_required: '선생님·조교 계정만 할 수 있어요.',
  cycle_locked: '이미 다음 회차로 넘어갔거나 총평을 보낸 학생이라 점으로 회차를 맞출 수 없어요. 출결로 고쳐 주세요.',
  below_recorded: '앱에 기록된 출결보다 적게 맞출 수 없어요. 출결을 먼저 지워 주세요.',
  no_records: '이 회차에는 앱에 기록된 수업이 없어서 총평을 만들 수 없어요.',
  cycle_not_finished: '아직 회차를 다 채우지 않았어요.',
  already_sent: '이미 보낸 총평이에요.',
  class_required: '반을 먼저 골라 주세요.',
  not_approved: '승인된 학생이 아니에요.',
  already_registered: '이미 등록된 학생 번호예요.',
  invalid_input: '이름과 번호를 다시 확인해 주세요.',
  class_not_empty: '재원생이 있는 반은 지울 수 없어요. 학생을 먼저 옮기거나 퇴원 처리해 주세요.',
  class_has_moved_records: '다른 반으로 옮긴 학생의 수업 기록이 이 반에 남아 있어서 지울 수 없어요. 지우면 그 학생 회차가 바뀌어요.',
};

export function errorText(error) {
  const msg = error?.message ?? String(error ?? '');
  for (const [code, text] of Object.entries(MESSAGES)) {
    if (msg.includes(code)) return text;
  }
  if (msg.includes('duplicate key') && msg.includes('classes_name')) return '같은 이름의 반이 이미 있어요.';
  if (msg.includes('Could not find the function') || msg.includes('schema cache')) {
    return 'DB 업데이트(SQL 실행)가 아직 안 됐어요. 안내받은 SQL 파일을 실행해 주세요.';
  }
  if (msg.includes('makeups_one_per_missed')) return '이 수업에 대한 보강이 이미 잡혀 있어요.';
  if (msg.includes('violates foreign key')) return '연결된 기록이 있어서 처리할 수 없어요.';
  return '저장하지 못했어요. 잠시 후 다시 시도해 주세요.';
}

// 날짜는 'YYYY-MM-DD' 문자열로 다룬다(시간대 밀림 방지).
const pad = (n) => String(n).padStart(2, '0');
export const toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function fromISODate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}
// '12월 9일 화요일'
export const longDate = (iso) => longToday(fromISODate(iso));
// '12/9(화)'
export function shortDate(iso) {
  const d = fromISODate(iso);
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]})`;
}
// '12/9 화'
export function dayShort(iso) {
  const d = fromISODate(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${WEEK[d.getDay()]}`;
}

// '18:30:00' → '18:30'
export const hhmm = (t) => (t ? t.slice(0, 5) : '');
export const atTime = (t) => (t ? ` ${hhmm(t)}` : '');
