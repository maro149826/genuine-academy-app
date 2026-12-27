// 데이터 백업: 앱의 모든 표를 한 파일(JSON)로 내려받는다. 선생님 계정으로만(결제·상담은 선생님만 읽을 수 있다).
// 나중에 되살릴 때 쓰는 원본 파일이라, 표마다 모든 줄·모든 칸을 그대로 담는다.
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { toISODate } from '../lib/format';

// 표 이름 → 정렬 기준(기본 키). 1000줄씩 나눠 받을 때 순서가 흔들리지 않게.
const TABLES = {
  classes: ['id'],
  students: ['id'],
  student_links: ['student_id', 'role'],
  staff: ['user_id'],
  sessions: ['id'],
  homework_items: ['id'],
  attendance: ['session_id', 'student_id'],
  student_records: ['session_id', 'student_id'],
  makeups: ['id'],
  cycles: ['id'],
  cycle_payments: ['cycle_id'],
  reports: ['id'],
  counselings: ['id'],
  topics: ['id'],
  class_topics: ['class_id', 'topic_id'],
  test_questions: ['session_id', 'no'],
};

export const LAST_BACKUP_KEY = 'genuine-last-backup';

export async function downloadBackup() {
  const tables = {};
  const counts = {};
  for (const [name, keys] of Object.entries(TABLES)) {
    const { data, error } = await fetchAll(() => keys.reduce((q, k) => q.order(k), supabase.from(name).select('*')));
    if (error) throw new Error(`${name}: ${error.message}`);
    tables[name] = data;
    counts[name] = data.length;
  }
  const file = { app: 'genuine-academy', version: 1, created_at: new Date().toISOString(), counts, tables };
  const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `genuine-backup-${toISODate(new Date())}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  localStorage.setItem(LAST_BACKUP_KEY, file.created_at);
  return counts;
}
