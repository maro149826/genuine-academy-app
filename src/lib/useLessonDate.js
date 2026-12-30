// 출결·반별 수업 기록의 날짜. 처음엔 오늘이고, 창을 며칠 열어 둬도 '오늘'을 따라간다.
// 직접 다른 날짜를 고른 경우에는 그대로 둔다. hold=true(저장 안 한 내용이 있음)면 바꾸지 않는다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { toISODate } from './format';

export function useLessonDate(hold = false) {
  const [date, setRaw] = useState(() => toISODate(new Date()));
  const followToday = useRef(true);

  const setDate = useCallback((d) => {
    followToday.current = d === toISODate(new Date());
    setRaw(d);
  }, []);

  useEffect(() => {
    const check = () => {
      const today = toISODate(new Date());
      if (followToday.current && !hold && date !== today) setRaw(today);
    };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    const timer = setInterval(check, 60000);
    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      clearInterval(timer);
    };
  }, [date, hold]);

  return [date, setDate];
}
