// 시험 분석 (선생님·조교): 반을 고르면 반 전체, 학생을 고르면 그 학생의 점수 추이와 항목별 정답률.
// 항목별 정답률은 반별 수업 기록에서 문항마다 항목을 붙이고 틀린 번호를 적은 시험만으로 계산한다.
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAll } from '../lib/fetchAll';
import { monthDay } from '../lib/format';
import { useToast } from '../lib/useToast';
import { AREA_LABEL, AREA_ORDER, areaSummary, pct, topicStats, trendPoints } from '../lib/testStats';
import { ScoreTrend, TopicBars } from '../components/TestCharts';

const r0 = (v) => Math.round(v);

export default function TestsPage() {
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState(null);
  const [data, setData] = useState(null);
  const [who, setWho] = useState('all'); // 'all' | student id
  const [toast, showToast] = useToast();

  useEffect(() => {
    supabase.from('classes').select('id, name').order('name').then(({ data: rows, error }) => {
      if (error) { showToast('불러오지 못했어요. 새로고침해 주세요.'); return; }
      setClasses(rows);
      setClassId((cur) => cur ?? rows[0]?.id ?? null);
    });
  }, [showToast]);

  useEffect(() => {
    if (!classId) return undefined;
    let alive = true;
    setData(null);
    setWho('all');
    (async () => {
      const [st, se, vc, tp, ct] = await Promise.all([
        supabase.from('students').select('id, name').eq('class_id', classId).eq('status', 'approved').order('name'),
        supabase.from('sessions').select('id, date, test_name, test_max, test_count, test_questions(no, topic_id)')
          .eq('class_id', classId).eq('test_enabled', true).order('date'),
        fetchAll(() => supabase.from('student_records')
          .select('student_id, session_id, vocab_total, vocab_wrong, vocab_retests, vocab_passed, vocab_failed, sessions!inner(date, class_id)')
          .eq('sessions.class_id', classId).not('vocab_total', 'is', null).not('vocab_wrong', 'is', null)
          .order('session_id').order('student_id')),
        supabase.from('topics').select('id, area, name, sort'),
        supabase.from('class_topics').select('topic_id, status').eq('class_id', classId),
      ]);
      if (st.error || se.error || vc.error || tp.error || ct.error) { if (alive) showToast('불러오지 못했어요. 새로고침해 주세요.'); return; }
      const ids = se.data.map((s) => s.id);
      const rc = ids.length
        ? await fetchAll(() => supabase.from('student_records').select('student_id, session_id, test_score, test_wrong')
          .in('session_id', ids).not('test_score', 'is', null).order('session_id').order('student_id'))
        : { data: [], error: null };
      if (rc.error) { if (alive) showToast('불러오지 못했어요. 새로고침해 주세요.'); return; }
      if (alive) setData({ students: st.data, sessions: se.data, records: rc.data, vocab: vc.data, topics: tp.data, marks: Object.fromEntries(ct.data.map((m) => [m.topic_id, m.status])) });
    })();
    return () => { alive = false; };
  }, [classId, showToast]);

  const model = useMemo(() => (data ? buildModel(data) : null), [data]);
  const current = classes.find((c) => c.id === classId);

  if (classes.length === 0) return <div className="placeholder"><p>먼저 학생 · 반 관리에서 반을 만들어 주세요.</p></div>;

  return (
    <>
      <div className="page-head-row">
        <div className="page-head">
          <div className="sub">{current?.name}{model ? ` · 시험 ${model.sessions.length}개` : ''}</div>
          <h1>시험 분석</h1>
        </div>
        <div className="head-tools">
          {classes.map((c) => (
            <button key={c.id} className={`pill sm${c.id === classId ? ' on' : ''}`} onClick={() => setClassId(c.id)}>{c.name}</button>
          ))}
        </div>
      </div>

      {!model && <div className="placeholder"><p>불러오는 중…</p></div>}
      {model && (
        <>
          <div className="pills" style={{ marginBottom: 16 }}>
            <button className={`pill sm${who === 'all' ? ' on' : ''}`} onClick={() => setWho('all')}>반 전체</button>
            {model.students.map((s) => (
              <button key={s.id} className={`pill sm${who === s.id ? ' on' : ''}`} onClick={() => setWho(s.id)}>{s.name}</button>
            ))}
          </div>
          {model.sessions.length === 0 && model.vocabAll.length === 0 ? (
            <div className="placeholder"><p>아직 이 반에 기록된 시험이나 단어시험이 없어요. 반별 수업 기록에서 저장하면 여기에 쌓여요.</p></div>
          ) : who === 'all' ? <ClassView model={model} /> : <StudentView model={model} student={model.students.find((s) => s.id === who)} />}
        </>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}

// 시험마다 반 평균(100점 기준), 학생마다 시험 목록
function buildModel({ students, sessions, records, vocab, topics, marks }) {
  const topicsById = Object.fromEntries(topics.map((t) => [t.id, t]));
  const bySession = {};
  for (const r of records) (bySession[r.session_id] ??= []).push(r);
  const tests = sessions.map((s) => {
    const rs = (bySession[s.id] ?? []).filter((r) => Number(s.test_max) > 0);
    const avg = rs.length ? rs.reduce((sum, r) => sum + (Number(r.test_score) * 100) / Number(s.test_max), 0) / rs.length : null;
    return { ...s, avg, takers: rs.length, questions: [...(s.test_questions ?? [])].sort((a, b) => a.no - b.no) };
  });
  const testsOf = (sid) => tests.flatMap((t) => {
    const r = (bySession[t.id] ?? []).find((x) => x.student_id === sid);
    return r ? [{ date: t.date, name: t.test_name, count: t.test_count, max: t.test_max, score: r.test_score, wrong: r.test_wrong, class_avg: t.avg, questions: t.questions }] : [];
  });
  // 단어시험(어휘): 수업마다 정답률, 반 평균은 그날 본 학생들 평균
  const vocabRows = vocab.map((r) => ({
    sid: r.student_id, session: r.session_id, date: r.sessions.date, total: Number(r.vocab_total), wrong: Number(r.vocab_wrong),
    pct: ((Number(r.vocab_total) - Number(r.vocab_wrong)) * 100) / Number(r.vocab_total), retests: r.vocab_retests, passed: r.vocab_passed, failed: r.vocab_failed,
  })).filter((r) => r.total > 0).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const vocabAvg = {};
  for (const r of vocabRows) (vocabAvg[r.session] ??= []).push(r.pct);
  for (const k of Object.keys(vocabAvg)) vocabAvg[k] = vocabAvg[k].reduce((a, b) => a + b, 0) / vocabAvg[k].length;
  const vocabOf = (sid) => vocabRows.filter((r) => r.sid === sid)
    .map((r) => ({ date: r.date, name: '단어시험', score: r.total - r.wrong, max: r.total, pct: r.pct, avg: vocabAvg[r.session], retests: r.retests, passed: r.passed, failed: r.failed }));
  const vocabClass = [...new Set(vocabRows.map((r) => r.session))]
    .map((sess) => { const first = vocabRows.find((r) => r.session === sess); return { date: first.date, name: '단어시험 반 평균', score: vocabAvg[sess], max: 100, pct: vocabAvg[sess], avg: null }; });
  return { students, sessions: tests, topicsById, marks, testsOf, vocabOf, vocabClass, vocabAll: vocabRows };
}

// 항목 막대용 줄: 영역 순서 → 항목 순서. 진도 체크표에서 '배우는 중'이면 약점으로 표시하지 않는다.
function barRows(stats, topicsById, marks) {
  return stats
    .map((s) => ({ ...s, t: topicsById[s.topic_id] }))
    .filter((s) => s.t)
    .sort((a, b) => AREA_ORDER.indexOf(a.t.area) - AREA_ORDER.indexOf(b.t.area) || a.t.sort - b.t.sort)
    .map((s) => ({
      key: s.topic_id, area: s.t.area, name: s.t.name, pct: s.pct, correct: s.correct, total: s.total, recentPct: s.recentPct,
      status: marks[s.topic_id] === 'learning' && s.status !== 'good' ? 'learning' : s.status,
    }));
}

function AreaBars({ rows }) {
  return AREA_ORDER.filter((a) => rows.some((r) => r.area === a)).map((a) => (
    <div key={a} className="stack10">
      <div className="t15m">{AREA_LABEL[a]}</div>
      <TopicBars rows={rows.filter((r) => r.area === a)} />
    </div>
  ));
}

function SummaryTiles({ items }) {
  return (
    <div className="headcount">
      {items.map(([label, value, sub]) => (
        <div key={label} className="headcount-item">
          <span>{label}</span>
          <b>{value}</b>
          {sub && <small>{sub}</small>}
        </div>
      ))}
    </div>
  );
}

const pctText = (g) => (g.total > 0 ? `${r0(g.pct)}%` : '—');
const vocabMean = (list) => (list.length ? `${r0(list.reduce((s, v) => s + v.pct, 0) / list.length)}%` : '—');
function vocabSub(list) {
  const retested = list.filter((v) => v.retests > 0);
  const passed = retested.filter((v) => v.passed).length;
  const failed = list.filter((v) => v.failed).length;
  return `단어시험 ${list.length}회${retested.length ? ` · 재시 ${retested.length}회 중 ${passed}회 통과` : ''}${failed ? ` · 미통과 ${failed}회` : ''}`;
}

function ClassView({ model }) {
  // 반 전체 항목 정답률: 학생들의 문항 결과를 모두 합친다
  const merged = new Map();
  for (const s of model.students) {
    for (const st of topicStats(model.testsOf(s.id))) {
      const m = merged.get(st.topic_id) ?? { topic_id: st.topic_id, correct: 0, total: 0 };
      m.correct += st.correct;
      m.total += st.total;
      merged.set(st.topic_id, m);
    }
  }
  const stats = [...merged.values()].map((m) => {
    const p = pct(m.correct, m.total);
    return { ...m, pct: p, recentPct: null, status: m.total < 4 ? 'unsure' : p >= 80 ? 'good' : p < 60 ? 'weak' : 'mid' };
  });
  const rows = barRows(stats, model.topicsById, model.marks);
  const area = areaSummary(stats, model.topicsById);
  const points = model.sessions.filter((t) => t.avg != null)
    .map((t) => ({ date: t.date, name: t.test_name, score: t.avg, max: 100, pct: t.avg, avg: null }));
  const overall = points.length ? points.reduce((s, p) => s + p.pct, 0) / points.length : null;

  return (
    <div className="stack16">
      <SummaryTiles items={[
        ['시험 평균', overall == null ? '—' : `${r0(overall)}점`, `시험 ${points.length}개 · 100점 기준`],
        ['어휘 정답률', vocabMean(model.vocabClass), model.vocabClass.length ? `단어시험 ${model.vocabClass.length}회` : '기록 없음'],
        ['어법 정답률', pctText(area.grammar), area.grammar.total ? `${area.grammar.total}문항` : '기록 없음'],
        ['독해 정답률', pctText(area.reading), area.reading.total ? `${area.reading.total}문항` : '기록 없음'],
      ]} />
      <div className="card stack12">
        <div className="t16">반 평균 점수 추이</div>
        <ScoreTrend points={points} label="반 평균" />
      </div>
      <div className="card stack12">
        <div className="t16">어휘 · 단어시험 반 평균 정답률 추이</div>
        <ScoreTrend points={model.vocabClass} label="반 평균" unit="%" note="그날 단어시험을 본 학생들의 평균 정답률이에요." />
      </div>
      <div className="card stack16">
        <div className="row-between wrap"><div className="t16">항목별 정답률 · 반 전체</div><div className="sub12">문항에 항목을 붙인 시험만 계산해요</div></div>
        {rows.length === 0 ? <TopicBars rows={[]} /> : <AreaBars rows={rows} />}
      </div>
      <TestTable sessions={model.sessions} />
    </div>
  );
}

function StudentView({ model, student }) {
  const tests = model.testsOf(student.id);
  const stats = topicStats(tests);
  const rows = barRows(stats, model.topicsById, model.marks);
  const area = areaSummary(stats, model.topicsById);
  const points = trendPoints(tests);
  const overall = points.length ? points.reduce((s, p) => s + p.pct, 0) / points.length : null;
  const vocab = model.vocabOf(student.id);
  const focus = rows.filter((r) => r.status === 'weak' || r.status === 'slipping')
    .sort((a, b) => (a.recentPct ?? a.pct) - (b.recentPct ?? b.pct)).slice(0, 3);

  return (
    <div className="stack16">
      <SummaryTiles items={[
        ['시험 평균', overall == null ? '—' : `${r0(overall)}점`, `시험 ${points.length}개 · 100점 기준`],
        ['어휘 정답률', vocabMean(vocab), vocab.length ? vocabSub(vocab) : '기록 없음'],
        ['어법 정답률', pctText(area.grammar), area.grammar.total ? `${area.grammar.correct}/${area.grammar.total}문항` : '기록 없음'],
        ['독해 정답률', pctText(area.reading), area.reading.total ? `${area.reading.correct}/${area.reading.total}문항` : '기록 없음'],
      ]} />
      {focus.length > 0 && (
        <div className="card stack8 focus-card">
          <div className="t16">먼저 보완할 항목</div>
          {focus.map((r) => (
            <div key={r.key} className="sub13">
              <b>{r.name}</b> · {r.status === 'slipping' ? '예전엔 잘 맞히다가 최근에 다시 틀려요' : `최근 정답률 ${r0(r.recentPct ?? r.pct)}%`}
            </div>
          ))}
        </div>
      )}
      <div className="card stack12">
        <div className="t16">{student.name} 점수 추이</div>
        <ScoreTrend points={points} label={student.name} />
      </div>
      <div className="card stack12">
        <div className="t16">어휘 · 단어시험 정답률 추이</div>
        <ScoreTrend points={vocab} label={student.name} unit="%" note="단어시험마다 맞힌 비율이에요. 반 평균은 그날 본 학생들 평균이에요." />
      </div>
      <div className="card stack16">
        <div className="row-between wrap"><div className="t16">항목별 정답률</div><div className="sub12">익힘 = 최근 8문항 80% 이상 · 4문항 미만은 판단 중</div></div>
        {rows.length === 0 ? <TopicBars rows={[]} /> : <AreaBars rows={rows} />}
      </div>
      <div className="card stack12">
        <div className="t16">시험 기록</div>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th scope="col">날짜</th><th scope="col">시험</th><th scope="col">점수</th><th scope="col">반 평균</th><th scope="col">틀린 번호</th></tr></thead>
            <tbody>
              {[...tests].reverse().map((t, i) => (
                <tr key={i}>
                  <td>{monthDay(t.date)}</td>
                  <td>{t.name}</td>
                  <td><b>{Number(t.score)}</b> / {Number(t.max)}</td>
                  <td>{t.class_avg == null ? '—' : `${r0(t.class_avg)}점`}</td>
                  <td>{Array.isArray(t.wrong) ? (t.wrong.length ? t.wrong.join(', ') : '없음') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function TestTable({ sessions }) {
  return (
    <div className="card stack12">
      <div className="t16">시험 목록</div>
      <div className="table-wrap">
        <table className="t">
          <thead><tr><th scope="col">날짜</th><th scope="col">시험</th><th scope="col">문항</th><th scope="col">본 학생</th><th scope="col">반 평균</th></tr></thead>
          <tbody>
            {[...sessions].reverse().map((t) => (
              <tr key={t.id}>
                <td>{monthDay(t.date)}</td>
                <td>{t.test_name}</td>
                <td>{t.test_count ? `${t.test_count}문항` : '점수만'}</td>
                <td>{t.takers}명</td>
                <td>{t.avg == null ? '—' : `${r0(t.avg)}점`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
