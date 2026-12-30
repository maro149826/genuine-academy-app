// 총평 문장 자동 작성: 받은 수치만 쓴다. 추측·조언·데이터에 없는 말은 넣지 않는다.
const r0 = (v) => Math.round(Number(v));
// 재시험 횟수 (예전에 보낸 총평은 first_pass 안에 들어 있다)
const retests = (m) => ({
  retested: m.vocab.retested ?? m.first_pass?.retested ?? 0,
  passed: m.vocab.retest_passed ?? m.first_pass?.retest_passed ?? 0,
});
const num = (v) => {
  const n = Number(v);
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
};

function compare(mine, avg, unit) {
  if (avg == null) return '';
  const d = r0(mine) - r0(avg);
  if (d > 0) return `반 평균(${r0(avg)}${unit})보다 ${d}${unit === '%' ? '%p' : unit} 높아요`;
  if (d < 0) return `반 평균(${r0(avg)}${unit})보다 ${-d}${unit === '%' ? '%p' : unit} 낮아요`;
  return `반 평균(${r0(avg)}${unit})과 같아요`;
}

function writeReportV1(m, avg) {
  const out = [];
  const a = m.attendance;
  const h = m.homework;
  const attText = a.counted > 0
    ? (a.attended === a.counted ? `${a.counted}회 모두 빠지지 않고 출석` : `${a.counted}회 중 ${a.attended}회 출석`)
    : null;
  if (attText && h.checked > 0) out.push(`${attText}했고, 숙제는 ${h.checked}번 중 ${h.done}번 해 왔어요.`);
  else if (attText) out.push(`${attText}했어요.`);
  else if (h.checked > 0) out.push(`숙제는 ${h.checked}번 중 ${h.done}번 해 왔어요.`);

  const v = m.vocab;
  const rt = retests(m);
  if (v.tests > 0) {
    const cmp = compare(v.pct, avg?.vocab, '%');
    out.push(`단어시험은 ${v.tests}번 봤고 평균 정답률은 ${r0(v.pct)}%${cmp ? `로 ${cmp}` : '예요'}.`);
    if (rt.retested > 0) {
      out.push(rt.passed === rt.retested
        ? `재시험을 본 ${rt.retested}번은 모두 통과했어요.`
        : `재시험을 본 ${rt.retested}번 중 ${rt.passed}번 통과했어요.`);
    }
  }

  const rv = m.review;
  if (rv?.checked > 0) {
    out.push(rv.done === rv.checked
      ? `오답 정리는 ${rv.checked}번 모두 해 왔어요.`
      : `오답 정리는 ${rv.checked}번 중 ${rv.done}번 해 왔어요.`);
  }

  for (const t of m.test.items ?? []) {
    const cmp = t.class_avg == null ? '' : compare(t.score, t.class_avg, '점');
    out.push(`${t.name} 점수는 ${num(t.score)}점(${num(t.max)}점 만점)${cmp ? `으로 ${cmp}` : '이에요'}.`);
  }
  return out.join(' ');
}

// 오른쪽 숫자 목록
function metricLinesV1(m, avg) {
  const lines = [];
  const a = m.attendance;
  lines.push(['출석', a.counted > 0 ? `${a.attended} / ${a.counted}회` : '기록 없음']);
  const h = m.homework;
  lines.push(['숙제', h.checked > 0 ? `${h.done} / ${h.checked}회 해옴` : '기록 없음']);
  const v = m.vocab;
  let vt = '기록 없음';
  if (v.tests > 0) {
    const rt = retests(m);
    vt = `${r0(v.pct)}% · ${v.tests}회`;
    if (rt.retested > 0) vt += rt.passed === rt.retested ? ` · 재시 ${rt.retested}회 모두 통과` : ` · 재시 ${rt.retested}회 중 ${rt.passed}회 통과`;
  }
  lines.push(['단어시험 평균 정답률', vt]);
  const rv = m.review;
  lines.push(['오답 정리', rv?.checked > 0 ? `${rv.done} / ${rv.checked}회 해옴` : '기록 없음']);
  const items = m.test.items ?? [];
  if (items.length === 0) lines.push(['시험', '기록 없음']);
  for (const t of items) {
    lines.push([t.name, `${num(t.score)}점`, t.class_avg == null ? null : `(반 평균 ${num(t.class_avg)})`]);
  }
  return lines;
}

// ── 새 총평(024~): 출석 · 숙제 · 어휘(단어시험) · 어법 · 독해 + 시험 종합 점수 ──
const isNew = (m) => Boolean(m && 'grammar' in m);

function attendanceSentence(m) {
  const a = m.attendance;
  const h = m.homework;
  const attText = a.counted > 0
    ? (a.attended === a.counted ? `${a.counted}회 모두 빠지지 않고 출석` : `${a.counted}회 중 ${a.attended}회 출석`)
    : null;
  if (attText && h.checked > 0) return `${attText}했고, 숙제는 ${h.checked}번 중 ${h.done}번 해 왔어요.`;
  if (attText) return `${attText}했어요.`;
  if (h.checked > 0) return `숙제는 ${h.checked}번 중 ${h.done}번 해 왔어요.`;
  return null;
}

export function writeReport(m, avg) {
  if (!isNew(m)) return writeReportV1(m, avg);
  const out = [];
  const first = attendanceSentence(m);
  if (first) out.push(first);

  const v = m.vocab;
  const rt = retests(m);
  if (v.tests > 0) {
    const cmp = compare(v.pct, avg?.vocab, '%');
    out.push(`어휘는 단어시험 ${v.tests}번 평균 정답률 ${r0(v.pct)}%${cmp ? `로 ${cmp}` : '예요'}.`);
    if (rt.retested > 0) {
      out.push(rt.passed === rt.retested
        ? `재시험을 본 ${rt.retested}번은 모두 통과했어요.`
        : `재시험을 본 ${rt.retested}번 중 ${rt.passed}번 통과했어요.`);
    }
    if (v.failed > 0) out.push(`단어시험 ${v.failed}번은 통과하지 못하고 마무리했어요.`);
  }
  for (const [key, label] of [['grammar', '어법'], ['reading', '독해']]) {
    const g = m[key];
    if (g?.total > 0) {
      const cmp = compare(g.pct, avg?.[key], '%');
      out.push(`${label}은 시험 ${g.total}문항 중 ${g.correct}문항을 맞혀 정답률 ${r0(g.pct)}%${cmp ? `로 ${cmp}` : '예요'}.`);
    }
  }
  const t = m.test;
  if (t.count > 0 && t.pct != null) {
    const cmp = compare(t.pct, avg?.test, '점');
    out.push(`시험은 ${t.count}번 봤고 종합 점수는 100점 기준 평균 ${r0(t.pct)}점${cmp ? `으로 ${cmp}` : '이에요'}.`);
  }
  return out.join(' ');
}

const pctLine = (g, avgV) => (g?.total > 0
  ? [`${r0(g.pct)}% · ${g.correct}/${g.total}문항`, avgV == null ? null : `(반 평균 ${r0(avgV)}%)`]
  : ['기록 없음', null]);

export function metricLines(m, avg) {
  if (!isNew(m)) return metricLinesV1(m, avg);
  const lines = [];
  const a = m.attendance;
  lines.push(['출석', a.counted > 0 ? `${a.attended} / ${a.counted}회` : '기록 없음']);
  const h = m.homework;
  lines.push(['숙제', h.checked > 0 ? `${h.done} / ${h.checked}회 해옴` : '기록 없음']);
  const v = m.vocab;
  let vt = '기록 없음';
  if (v.tests > 0) {
    const rt = retests(m);
    vt = `${r0(v.pct)}% · 단어시험 ${v.tests}회`;
    if (rt.retested > 0) vt += rt.passed === rt.retested ? ` · 재시 ${rt.retested}회 모두 통과` : ` · 재시 ${rt.retested}회 중 ${rt.passed}회 통과`;
    if (v.failed > 0) vt += ` · 미통과 ${v.failed}회`;
  }
  lines.push(['어휘', vt, v.tests > 0 && avg?.vocab != null ? `(반 평균 ${r0(avg.vocab)}%)` : null]);
  lines.push(['어법', ...pctLine(m.grammar, avg?.grammar)]);
  lines.push(['독해', ...pctLine(m.reading, avg?.reading)]);
  const t = m.test;
  lines.push(['시험 종합', t.count > 0 && t.pct != null ? `${r0(t.pct)}점 · ${t.count}회` : '기록 없음',
    t.count > 0 && avg?.test != null ? `(반 평균 ${r0(avg.test)}점)` : null]);
  return lines;
}
