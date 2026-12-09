export const digits = (v) => String(v ?? '').replace(/[^0-9]/g, '');

export function formatPhone(v) {
  const d = digits(v);
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return d;
}

export const isPhone = (v) => /^[0-9]{9,11}$/.test(digits(v));

export function monthDay(value) {
  const d = new Date(value);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
export function longToday(d = new Date()) {
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEK[d.getDay()]}요일`;
}

export const cycleRange = (c) => `${c.start_no}–${c.start_no + c.length - 1}회차`;

const MESSAGES = {
  teacher_required: '선생님 계정만 할 수 있어요.',
  class_required: '반을 먼저 골라 주세요.',
  not_approved: '승인된 학생이 아니에요.',
  already_registered: '이미 등록된 학생 번호예요.',
  invalid_input: '이름과 번호를 다시 확인해 주세요.',
};

export function errorText(error) {
  const msg = error?.message ?? String(error ?? '');
  for (const [code, text] of Object.entries(MESSAGES)) {
    if (msg.includes(code)) return text;
  }
  if (msg.includes('duplicate key') && msg.includes('classes_name')) return '같은 이름의 반이 이미 있어요.';
  if (msg.includes('violates foreign key')) return '연결된 기록이 있어서 처리할 수 없어요.';
  return '저장하지 못했어요. 잠시 후 다시 시도해 주세요.';
}
