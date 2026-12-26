// 시험 분석 계산 (선생님 '시험 분석'과 학생·학부모 '시험' 탭이 같이 쓴다)
// test: { date, name, count, max, score, wrong:[번호]|null, class_avg(100점 기준)|null, questions:[{no, topic_id}] }

export const AREA_LABEL = { grammar: '문법', syntax: '구문독해', reading: '독해' };
export const AREA_ORDER = ['grammar', 'syntax', 'reading'];

// 총평과 같은 묶음: 어법 = 문법 항목 + 독해 '어법', 독해 = 구문독해 + 나머지 독해 유형
export const isGrammarTopic = (t) => t.area === 'grammar' || (t.area === 'reading' && t.name === '어법');
export const isReadingTopic = (t) => t.area === 'syntax' || (t.area === 'reading' && t.name !== '어법');

const MIN_ATTEMPTS = 4; // 이보다 적으면 판단 중
const RECENT = 8;       // 최근 몇 문항으로 지금 상태를 본다

export const pct = (ok, total) => (total > 0 ? (ok * 100) / total : null);

// 한 학생의 시험들 → 항목별 [{ topic_id, attempts:[{date, ok}], total, correct, pct, recentPct, status }]
export function topicStats(tests) {
  const by = new Map();
  for (const t of [...tests].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    if (!Array.isArray(t.wrong)) continue; // 점수만 적은 예전 시험
    const wrong = new Set(t.wrong);
    for (const q of t.questions ?? []) {
      if (q.topic_id == null) continue;
      if (!by.has(q.topic_id)) by.set(q.topic_id, []);
      by.get(q.topic_id).push({ date: t.date, ok: !wrong.has(q.no) });
    }
  }
  return [...by.entries()].map(([topic_id, attempts]) => {
    const correct = attempts.filter((a) => a.ok).length;
    const recent = attempts.slice(-RECENT);
    const earlier = attempts.slice(0, -RECENT);
    const recentPct = pct(recent.filter((a) => a.ok).length, recent.length);
    const earlierPct = pct(earlier.filter((a) => a.ok).length, earlier.length);
    let status = 'mid';
    if (attempts.length < MIN_ATTEMPTS) status = 'unsure';
    else if (earlier.length >= MIN_ATTEMPTS && earlierPct >= 80 && recentPct < 60) status = 'slipping';
    else if (recentPct >= 80) status = 'good';
    else if (recentPct < 60) status = 'weak';
    return { topic_id, attempts, total: attempts.length, correct, pct: pct(correct, attempts.length), recentPct, status };
  });
}

export const STATUS = {
  good: { label: '익힘', cls: 'blue' },
  mid: { label: '보통', cls: 'gray' },
  weak: { label: '보완 필요', cls: 'orange' },
  slipping: { label: '복습 필요', cls: 'orange' },
  unsure: { label: '판단 중', cls: 'light' },
  learning: { label: '배우는 중', cls: 'light' },
};

// 어법·독해 묶음 정답률
export function areaSummary(stats, topicsById) {
  const sum = (pred) => {
    let ok = 0, total = 0;
    for (const s of stats) {
      const t = topicsById[s.topic_id];
      if (t && pred(t)) { ok += s.correct; total += s.total; }
    }
    return { correct: ok, total, pct: pct(ok, total) };
  };
  return { grammar: sum(isGrammarTopic), reading: sum(isReadingTopic) };
}

// 점수 추이 점: 100점 기준
export const trendPoints = (tests) => [...tests]
  .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  .filter((t) => t.score != null && Number(t.max) > 0)
  .map((t) => ({ date: t.date, name: t.name, score: Number(t.score), max: Number(t.max), pct: (Number(t.score) * 100) / Number(t.max), avg: t.class_avg == null ? null : Number(t.class_avg) }));

// 틀린 번호 입력 글자 → 번호 배열 (중복 제거, 정렬). 형식이 틀리면 null
export function parseWrong(text, count) {
  const s = String(text ?? '').trim();
  if (s === '') return { empty: true };
  const parts = s.split(/[^0-9]+/).filter(Boolean).map(Number);
  if (parts.length === 0) return { bad: true };
  if (parts.length === 1 && parts[0] === 0) return { list: [] }; // 0 = 다 맞음
  if (parts.some((n) => n < 1 || n > count)) return { bad: true };
  return { list: [...new Set(parts)].sort((a, b) => a - b) };
}
