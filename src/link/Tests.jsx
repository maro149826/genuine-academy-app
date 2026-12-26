// 학생·학부모 '시험' 탭: 점수 추이(반 평균과 함께)와 항목별 정답률.
import { useEffect, useState } from 'react';
import { monthDay } from '../lib/format';
import { AREA_LABEL, AREA_ORDER, areaSummary, topicStats, trendPoints } from '../lib/testStats';
import { ScoreTrend, TopicBars } from '../components/TestCharts';
import { linkClient } from './linkClient';
import { BottomNav } from './ui';

const r0 = (v) => Math.round(v);

export default function Tests({ view, h, token }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    linkClient(token).rpc('link_tests').then(({ data: d, error }) => {
      if (!alive) return;
      if (error || !d) setFailed(true);
      else setData(d);
    });
    return () => { alive = false; };
  }, [token]);

  return (
    <div className="m-page">
      <div className="m-body gap14">
        <div className="m-top">
          <div className="brand m-brand">GENUINE<span>.</span></div>
          <div className="m-sub13">{[view.student.name, view.class?.name].filter(Boolean).join(' · ')}</div>
        </div>
        <h1 className="m-h1">시험</h1>
        {failed && <div className="m-card m-empty">시험 기록을 불러오지 못했어요. 새로고침해 주세요.</div>}
        {!failed && !data && <div className="m-card m-empty">불러오고 있어요…</div>}
        {data && <TestsBody data={data} name={view.student.name} />}
      </div>
      <BottomNav view={view} h={h} active="tests" />
    </div>
  );
}

function TestsBody({ data, name }) {
  const tests = data.tests;
  if (tests.length === 0) return <div className="m-card m-empty">아직 기록된 시험이 없어요.</div>;
  const topicsById = Object.fromEntries(data.topics.map((t) => [t.id, t]));
  const stats = topicStats(tests);
  const area = areaSummary(stats, topicsById);
  const points = trendPoints(tests);
  const overall = points.reduce((s, p) => s + p.pct, 0) / points.length;
  const rows = stats
    .map((s) => ({ ...s, t: topicsById[s.topic_id] }))
    .filter((s) => s.t)
    .sort((a, b) => AREA_ORDER.indexOf(a.t.area) - AREA_ORDER.indexOf(b.t.area) || a.t.sort - b.t.sort)
    .map((s) => ({ key: s.topic_id, area: s.t.area, name: s.t.name, pct: s.pct, correct: s.correct, total: s.total, recentPct: s.recentPct, status: s.status }));

  return (
    <>
      <div className="m-card m-test-sum">
        <div><span>시험 평균</span><b>{r0(overall)}점</b></div>
        <div><span>어법</span><b>{area.grammar.total ? `${r0(area.grammar.pct)}%` : '—'}</b></div>
        <div><span>독해</span><b>{area.reading.total ? `${r0(area.reading.pct)}%` : '—'}</b></div>
      </div>

      <div className="m-card stack10">
        <div className="m-t16">점수 추이</div>
        <ScoreTrend points={points} label={name} narrow />
      </div>

      {rows.length > 0 && (
        <div className="m-card stack14">
          <div className="m-t16">항목별 정답률</div>
          {AREA_ORDER.filter((a) => rows.some((r) => r.area === a)).map((a) => (
            <div key={a} className="stack8">
              <div className="m-sub13 b">{AREA_LABEL[a]}</div>
              <TopicBars rows={rows.filter((r) => r.area === a)} />
            </div>
          ))}
          <div className="m-sub12">익힘은 최근 문제를 꾸준히 맞히는 항목, 복습 필요는 예전엔 맞히다가 최근에 다시 틀리는 항목이에요.</div>
        </div>
      )}

      <div className="m-card m-list">
        {[...tests].reverse().slice(0, 10).map((t) => (
          <div key={t.session_id} className="m-list-row">
            <span className="m-sub">{monthDay(t.date)} · {t.name}</span>
            <span className="b">{Number(t.score)} / {Number(t.max)}{t.class_avg != null && <span className="m-extra"> (반 평균 {r0(t.class_avg)}점)</span>}</span>
          </div>
        ))}
      </div>
    </>
  );
}
