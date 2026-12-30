// link_view 결과를 화면에 맞게 정리하는 계산들
const inCycle = (c, no) => no >= c.start_no && no < c.start_no + c.length;

// 수업마다 어느 회차인지 붙인다. 회차에 들지 않은 수업(휴강 등)은 바로 뒤에 오는 회차 수업에 붙인다.
export function lessonsByCycle(view) {
  const asc = [...view.lessons].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const out = new Map(view.cycles.map((c) => [c.id, []]));
  const last = view.cycles[view.cycles.length - 1];
  let pending = [];
  for (const l of asc) {
    const c = l.no != null ? view.cycles.find((x) => inCycle(x, l.no)) : null;
    if (!c) { pending.push(l); continue; }
    out.get(c.id).push(...pending, l);
    pending = [];
  }
  if (pending.length && last) out.get(last.id).push(...pending);
  for (const list of out.values()) list.reverse(); // 최신순
  return out;
}

// 회차 요약: 앱에 기록된 수업만
export function cycleSummary(lessons) {
  let counted = 0, attended = 0, hwDone = 0, hwChecked = 0, vocabSum = 0, vocabN = 0;
  for (const l of lessons) {
    if (l.no != null) {
      counted += 1;
      if (l.attendance === 'present' || l.attendance === 'extra' || (l.attendance === 'canceled' && l.makeup?.status === 'done')) attended += 1;
    }
    const r = l.record;
    if (r?.homework_done != null) { hwChecked += 1; if (r.homework_done) hwDone += 1; }
    if (r?.vocab_total && r.vocab_wrong != null) {
      vocabSum += ((r.vocab_total - r.vocab_wrong) * 100) / r.vocab_total;
      vocabN += 1;
    }
  }
  return { counted, attended, hwDone, hwChecked, vocabPct: vocabN ? Math.round(vocabSum / vocabN) : null };
}

// 단어시험: '40개 중 6개 틀림' + 결과
export function vocabParts(r) {
  if (!r || r.vocab_total == null || r.vocab_wrong == null) return null;
  const n = r.vocab_retests ?? 0;
  let result = null;
  if (r.vocab_passed) result = n > 0 ? `재시험${n} 통과` : '통과';
  else if (r.vocab_failed) result = n > 0 ? `재시험${n} 미통과` : '미통과';
  else if (n > 0) result = `재시험${n} 대기`;
  return { score: `${r.vocab_total}개 중 ${r.vocab_wrong}개 틀림`, result, retested: n > 0, passed: Boolean(r.vocab_passed), failed: Boolean(r.vocab_failed) };
}

// 시험 점수를 100점 기준으로: 8/10 → 80
export function score100(score, max) {
  if (score == null || !(Number(max) > 0)) return null;
  return Math.round((Number(score) * 100) / Number(max));
}

export const num = (v) => {
  const n = Number(v);
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
};

// 다 채우면 다음 회차가 비어 있는 채로 미리 생긴다. 다음 수업 전까지는 다 채운 회차를 보여준다.
export const currentCycle = (view) =>
  [...view.cycles].reverse().find((c) => c.counted > 0) ?? view.cycles[view.cycles.length - 1] ?? null;
export const findReport = (view, cycleId) => view.reports.find((r) => r.cycle_id === cycleId) ?? null;
