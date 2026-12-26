// 기준 시안: genuine-design/03_선생님_총평.html (선생님만)
// 시안과 다른 점: 결제 요청 블록 없음(보내기만). 선생님 코멘트는 자동 문장에 넣지 않고 참고로만 보여 준다.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { cycleRange, errorText, monthDay } from '../lib/format';
import { useToast } from '../lib/useToast';
import Radar, { radarAverage, radarAxes, radarValues } from '../components/Radar';
import { metricLines, writeReport } from '../lib/reportText';
import ReportView from '../link/ReportView';

const linkUrl = (token) => `${window.location.origin}/s#${token}`;

export default function ReportsPage() {
  const [cycles, setCycles] = useState(null);
  const [selected, setSelected] = useState(null);
  const [toast, showToast] = useToast();

  const loadList = useCallback(async () => {
    const { data, error } = await supabase
      .from('cycles')
      .select('id, student_id, start_no, length, counted, first_date, last_date, students!inner(name, status, classes(name)), reports(id, status, sent_at)')
      .eq('students.status', 'approved');
    if (error) { showToast('불러오지 못했어요. 새로고침해 주세요.'); return; }
    const done = data
      .filter((c) => c.counted >= c.length)
      .map((c) => ({ ...c, report: c.reports?.[0] ?? c.reports ?? null }))
      .sort((a, b) => {
        const sa = a.report?.status === 'sent' ? 1 : 0;
        const sb = b.report?.status === 'sent' ? 1 : 0;
        return sa - sb || String(b.last_date).localeCompare(String(a.last_date));
      });
    setCycles(done);
    setSelected((cur) => cur ?? done[0]?.id ?? null);
  }, [showToast]);

  useEffect(() => { loadList(); }, [loadList]);

  const groups = useMemo(() => {
    if (!cycles) return [];
    return [8, 10].map((len) => ({ len, items: cycles.filter((c) => c.length === len) })).filter((g) => g.items.length);
  }, [cycles]);

  const current = cycles?.find((c) => c.id === selected);

  return (
    <>
      <div className="page-head">
        <div className="sub">회차가 끝난 학생의 총평을 데이터로 자동 작성해요</div>
        <h1>총평</h1>
      </div>

      {cycles && cycles.length === 0 && (
        <div className="placeholder"><p>아직 회차를 마친 학생이 없어요. 출결에서 회차를 다 채우면 여기에 나와요.</p></div>
      )}

      {cycles && cycles.length > 0 && (
        <div className="manage-cols">
          <section className="report-list">
            {groups.map((g) => (
              <div key={g.len} className="report-group">
                <div className="report-group-label">{g.len === 10 ? '초등' : '중등'} · {g.len}회차 마감</div>
                {g.items.map((c) => (
                  <button key={c.id} className={`report-item${c.id === selected ? ' on' : ''}`} onClick={() => setSelected(c.id)}>
                    <span className="who">
                      <span className="name">{c.students.name}</span>
                      <span className="sub12">{c.students.classes?.name} · {c.counted}/{c.length} · {cycleRange(c)}</span>
                    </span>
                    <span className={`state${c.report?.status === 'sent' || !c.first_date ? ' sent' : ''}`}>
                      {c.report?.status === 'sent' ? `보냄 ${monthDay(c.report.sent_at)}` : c.report ? '작성됨' : c.first_date ? '작성 전' : '기록 없음'}
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </section>

          <section className="class-detail">
            {current && <ReportDetail key={current.id} cycle={current} showToast={showToast} onChanged={loadList} />}
          </section>
        </div>
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}

function ReportDetail({ cycle, showToast, onChanged }) {
  const [report, setReport] = useState(null);
  const [failed, setFailed] = useState(null);
  const [comments, setComments] = useState([]);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const name = cycle.students.name;

  useEffect(() => {
    let alive = true;
    if (!cycle.first_date) {
      setFailed('no_records');
      return () => { alive = false; };
    }
    (async () => {
      const prep = await supabase.rpc('prepare_report', { p_cycle_id: cycle.id });
      if (prep.error) { if (alive) setFailed(errorText(prep.error)); return; }
      const extra = await supabase.rpc('cycle_report_data', { p_cycle_id: cycle.id });
      if (!alive) return;
      const r = prep.data;
      setReport(r);
      setComments(extra.data?.comments ?? []);
      setBody(r.body || writeReport(r.metrics, r.class_avg));
      if (!cycle.report) onChanged();
    })();
    return () => { alive = false; };
  }, [cycle.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!preview) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setPreview(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [preview]);

  const sent = report?.status === 'sent';

  async function saveDraft() {
    if (!report || sent || body === report.body) return;
    const { error } = await supabase.from('reports').update({ body }).eq('id', report.id);
    if (!error) setReport({ ...report, body });
  }

  function rewrite() {
    if (body !== writeReport(report.metrics, report.class_avg) && !window.confirm('고친 문장이 지워지고 수치로 다시 써져요. 다시 쓸까요?')) return;
    setBody(writeReport(report.metrics, report.class_avg));
  }

  async function send() {
    if (!body.trim()) { showToast('총평 문장을 적어 주세요.'); return; }
    if (!window.confirm(`${name} 학생의 총평을 보낼까요? 보내면 학부모 링크에 바로 보이고, 그 뒤로는 고칠 수 없어요.`)) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('send_report', { p_report_id: report.id, p_body: body });
    setBusy(false);
    if (error) { showToast(errorText(error)); return; }
    setReport(data);
    showToast('보냈어요. 학부모 링크를 복사해 보내 주세요.');
    onChanged();
  }

  async function copyParentLink() {
    const { data } = await supabase.from('student_links').select('token').eq('student_id', cycle.student_id).eq('role', 'parent').maybeSingle();
    if (!data) { showToast('학부모 링크가 없어요. 학생 · 반 관리에서 만들어 주세요.'); return; }
    try {
      await navigator.clipboard.writeText(linkUrl(data.token));
      showToast(`${name} 학부모 링크를 복사했어요.`);
    } catch {
      window.prompt('아래 링크를 복사해 주세요.', linkUrl(data.token));
    }
  }

  if (failed === 'no_records') {
    return (
      <div className="card stack12">
        <div className="t16">{name} · {cycleRange(cycle)}</div>
        <div className="note">
          이 회차는 회차 점으로만 맞춰 두었고 앱에 기록된 수업이 없어서, 총평을 만들 근거가 없어요.
          다음 수업부터는 새 회차로 이어서 세고, 그 회차가 끝나면 여기서 총평을 쓸 수 있어요.
        </div>
      </div>
    );
  }
  if (failed) return <div className="placeholder"><p>{failed}</p></div>;
  if (!report) return <div className="placeholder"><p>수치를 계산하고 있어요…</p></div>;

  const m = report.metrics;
  const avg = report.class_avg;
  const lines = metricLines(m, avg);

  return (
    <>
      <div className="row-between wrap" style={{ alignItems: 'flex-end' }}>
        <div className="stack2">
          <div className="t22">{name} · {cycleRange(cycle)} 총평</div>
          <div className="sub13">{cycle.students.classes?.name} · {monthDay(cycle.last_date)} 마감 · 데이터 {m.attendance.counted}회분 기준</div>
        </div>
        <div className="legend">
          <span><i className="solid" />{name}</span>
          <span><i className="dashed" />반 평균</span>
        </div>
      </div>

      <div className="report-top">
        <div className="card radar-card">
          <Radar values={radarValues(m)} average={radarAverage(avg, m)} axes={radarAxes(m)} label={`${name} 학생 5개 항목 방사형 그래프`} />
        </div>
        <div className="card metric-card">
          {lines.map(([k, v, extra], i) => (
            <div key={i} className="metric-line">
              <span className="k">{k}</span>
              <span className="v">{v}{extra && <span className="extra"> {extra}</span>}</span>
            </div>
          ))}
          <div className="sub12 metric-note">그래프는 항목마다 100점 만점으로 바꾼 값이에요. 기록이 없는 항목은 그래프에서 빠져요.</div>
        </div>
      </div>

      <div className="card stack12">
        <div className="row-between wrap" style={{ alignItems: 'center' }}>
          <div className="t16">{sent ? '보낸 총평' : '자동 작성된 총평'} {!sent && <span className="sub12 normal">직접 고칠 수 있어요</span>}</div>
          {!sent && <button className="btn" style={{ fontSize: 13 }} onClick={rewrite}>다시 쓰기</button>}
        </div>
        {sent ? (
          <div className="report-body">{report.body}</div>
        ) : (
          <textarea className="report-body" value={body} onChange={(e) => setBody(e.target.value)} onBlur={saveDraft} />
        )}
        <div className="evidence">
          <span>근거 · 출결 {m.attendance.counted}건</span>
          <span>근거 · 숙제 체크 {m.homework.checked}건</span>
          <span>근거 · 단어 점수 {m.vocab.tests}건{(m.vocab.retested ?? m.first_pass?.retested) ? ` · 재시 ${m.vocab.retested ?? m.first_pass.retested}건` : ''}</span>
          {'grammar' in m ? (
            <>
              <span>근거 · 어법 문항 {m.grammar.total}개</span>
              <span>근거 · 독해 문항 {m.reading.total}개</span>
            </>
          ) : <span>근거 · 오답 정리 체크 {m.review?.checked ?? 0}건</span>}
          <span>근거 · 시험 {m.test.count}건</span>
          {comments.length > 0 && <span className="blue">선생님 코멘트 {comments.length}건 · 참고</span>}
        </div>
        {comments.length > 0 && !sent && (
          <div className="ref-comments">
            <div className="sub12">이 회차 선생님 코멘트예요. 자동 문장에는 넣지 않았어요. 필요하면 위 총평에 직접 옮겨 적어 주세요.</div>
            {comments.map((c, i) => (
              <div key={i} className="ref-comment"><b>{monthDay(c.date)}</b> {c.comment}</div>
            ))}
          </div>
        )}
      </div>

      <div className="send-bar">
        <div className="stack4">
          <div className="t16 white">{sent ? `${monthDay(report.sent_at)}에 보냈어요` : `${name} 학부모에게 총평 보내기`}</div>
          <div className="sub13 light">
            {sent ? '학부모 링크의 총평 화면에 보이고 있어요.' : '보내면 학부모 링크의 총평 화면에 바로 보여요. 학생 링크에는 보이지 않아요.'}
          </div>
        </div>
        <div className="row-actions">
          <button className="btn-dark-outline" onClick={() => setPreview(true)}>학부모 화면 미리보기</button>
          <button className="btn-dark-outline" onClick={copyParentLink}>학부모 링크 복사</button>
          {!sent && <button className="btn-white" disabled={busy} onClick={send}>{busy ? '보내는 중…' : '보내기'}</button>}
        </div>
      </div>

      {preview && (
        <div className="preview-overlay" role="dialog" aria-modal="true" aria-label="학부모 화면 미리보기" onClick={() => setPreview(false)}>
          <div className="preview-frame" onClick={(e) => e.stopPropagation()}>
            <div className="preview-bar">
              <span>{sent ? '학부모에게 보이는 화면' : '보내면 학부모에게 이렇게 보여요'}</span>
              <button className="btn" style={{ fontSize: 13 }} onClick={() => setPreview(false)} autoFocus>닫기</button>
            </div>
            <ReportView name={name} className={cycle.students.classes?.name} cycle={cycle}
              report={{ metrics: report.metrics, class_avg: report.class_avg, body: sent ? report.body : body }} />
          </div>
        </div>
      )}
    </>
  );
}
