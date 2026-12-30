// 기준 시안: genuine-design/02_선생님_반별수업기록.html (선생님·조교 공용)
// 시안에 더한 것: 날짜 고르기, 숙제 마감일 고르기, 결정된 단어 결과를 눌러 다시 고르기.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { dayShort, errorText, longDate, shortDate, toISODate } from '../lib/format';
import { useToast } from '../lib/useToast';
import { parseWrong } from '../lib/testStats';
import { useLessonDate } from '../lib/useLessonDate';
import { NotToday } from './AttendancePage';

const EMPTY_FORM = { progress: '', testEnabled: false, testName: '', testMax: '', testCount: '15', questions: [], testLegacy: false, homeworkDue: '', vocabHomework: true, homework: [] };
const num = (v) => (v === '' || v == null ? null : Number(v));
const intText = (v) => String(v).replace(/[^0-9]/g, '').slice(0, 4);
const scoreText = (v) => String(v).replace(/[^0-9.]/g, '').slice(0, 6);

function emptyRow() {
  return { homework_done: null, review_done: null, vocab_total: '', vocab_wrong: '', vocab_retests: 0, vocab_passed: null, vocab_failed: false, vocab_next: '', test_score: '', test_wrong: '', commentOn: false, comment: '' };
}

function rowFromRecord(r) {
  return {
    homework_done: r.homework_done,
    review_done: r.review_done ?? null,
    vocab_next: r.vocab_next ?? '',
    vocab_total: r.vocab_total ?? '',
    vocab_wrong: r.vocab_wrong ?? '',
    vocab_retests: r.vocab_retests ?? 0,
    vocab_passed: r.vocab_passed,
    vocab_failed: Boolean(r.vocab_failed),
    test_score: r.test_score ?? '',
    test_wrong: Array.isArray(r.test_wrong) ? (r.test_wrong.length ? r.test_wrong.join(' ') : '0') : '',
    commentOn: Boolean(r.comment),
    comment: r.comment ?? '',
  };
}

export default function RecordsPage() {
  const [holdDate, setHoldDate] = useState(false);
  const [date, setDate] = useLessonDate(holdDate);
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState(null);
  const [loaded, setLoaded] = useState(null); // { students, attendance, existing:Set }
  const [form, setForm] = useState(EMPTY_FORM);
  const [rows, setRows] = useState({});
  const [dirty, setDirty] = useState(false);
  useEffect(() => { setHoldDate(dirty); }, [dirty]);
  const [saving, setSaving] = useState(false);
  const [toast, showToast] = useToast();
  const [pastTick, setPastTick] = useState(0);
  const [topicData, setTopicData] = useState(null); // { topics, marks: topic_id → { status, started_on, done_on } }

  useEffect(() => {
    if (!classId) return;
    setTopicData(null);
    Promise.all([
      supabase.from('topics').select('id, area, name, sort, note, active').order('sort'),
      supabase.from('class_topics').select('topic_id, status, started_on, done_on').eq('class_id', classId),
    ]).then(([t, m]) => {
      if (t.error || m.error) { showToast('진도 체크표를 불러오지 못했어요. 새로고침해 주세요.'); return; }
      setTopicData({ topics: t.data, marks: Object.fromEntries(m.data.map((r) => [r.topic_id, r])) });
    });
  }, [classId, showToast]);

  useEffect(() => {
    supabase.from('classes').select('id, name').order('name').then(({ data, error }) => {
      if (error) { showToast('불러오지 못했어요. 새로고침해 주세요.'); return; }
      setClasses(data);
      setClassId((cur) => cur ?? data[0]?.id ?? null);
    });
  }, [showToast]);

  const load = useCallback(async () => {
    if (!classId) return;
    const [st, se] = await Promise.all([
      supabase.from('students').select('id, name').eq('class_id', classId).eq('status', 'approved').order('name'),
      supabase.from('sessions')
        .select('id, progress, test_enabled, test_name, test_max, test_count, homework_due, vocab_homework, homework_items(id, content, position), test_questions(no, topic_id)')
        .eq('class_id', classId).eq('date', date).maybeSingle(),
    ]);
    if (st.error || se.error) { showToast('불러오지 못했어요. 새로고침해 주세요.'); return; }
    const session = se.data;
    let attendance = {};
    let records = [];
    if (session) {
      const [at, rc] = await Promise.all([
        supabase.from('attendance').select('student_id, status').eq('session_id', session.id),
        supabase.from('student_records').select('*').eq('session_id', session.id),
      ]);
      if (at.error || rc.error) { showToast('불러오지 못했어요. 새로고침해 주세요.'); return; }
      attendance = Object.fromEntries(at.data.map((a) => [a.student_id, a.status]));
      records = rc.data;
    }
    setForm(session ? {
      progress: session.progress ?? '',
      testEnabled: session.test_enabled,
      testName: session.test_name ?? '',
      testMax: session.test_max ?? '',
      testCount: String(session.test_count ?? 15),
      questions: Array.from({ length: session.test_count ?? 0 }, (_, i) => session.test_questions.find((q) => q.no === i + 1)?.topic_id ?? null),
      testLegacy: session.test_enabled && session.test_count == null,
      homeworkDue: session.homework_due ?? '',
      vocabHomework: session.vocab_homework,
      homework: [...session.homework_items].sort((a, b) => a.position - b.position).map((h) => h.content),
    } : EMPTY_FORM);
    const byStudent = Object.fromEntries(records.map((r) => [r.student_id, r]));
    setRows(Object.fromEntries(st.data.map((s) => [s.id, byStudent[s.id] ? rowFromRecord(byStudent[s.id]) : emptyRow()])));
    setLoaded({ students: st.data, attendance, existing: new Set(records.map((r) => r.student_id)), sessionId: session?.id ?? null });
    setDirty(false);
    setPastTick((t) => t + 1);
  }, [classId, date, showToast]);

  useEffect(() => { setLoaded(null); load(); }, [load]);

  // 저장 안 한 내용이 있으면 떠나기 전에 묻는다
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const guard = (fn) => (...args) => {
    if (dirty && !window.confirm('저장하지 않은 내용이 있어요. 저장하지 않고 넘어갈까요?')) return;
    fn(...args);
  };

  const editForm = (patch) => { setForm((f) => ({ ...f, ...patch })); setDirty(true); };
  const editRow = (id, patch) => { setRows((r) => ({ ...r, [id]: { ...r[id], ...patch } })); setDirty(true); };

  const current = classes.find((c) => c.id === classId);
  const commented = useMemo(
    () => (loaded ? loaded.students.filter((s) => rows[s.id]?.commentOn) : []),
    [loaded, rows],
  );

  function validate() {
    const count = num(form.testCount);
    if (form.testEnabled && form.testLegacy && (!form.testName.trim() || !(num(form.testMax) > 0))) return '시험 이름과 만점을 적어 주세요.';
    if (form.testEnabled && !form.testLegacy && (!form.testName.trim() || !(count >= 1 && count <= 50))) return '시험 이름과 문항 수(1~50)를 적어 주세요.';
    for (const s of loaded.students) {
      const r = rows[s.id];
      const total = num(r.vocab_total);
      const wrong = num(r.vocab_wrong);
      if (wrong != null && total == null) return `${s.name} 학생의 단어 문항 수를 적어 주세요.`;
      if (total != null && total <= 0) return `${s.name} 학생의 단어 문항 수를 다시 확인해 주세요.`;
      if (total != null && wrong != null && wrong > total) return `${s.name} 학생의 틀린 개수가 문항 수보다 많아요.`;
      if (form.testEnabled && form.testLegacy && num(r.test_score) != null && num(r.test_score) > num(form.testMax)) return `${s.name} 학생의 시험 점수가 만점보다 높아요.`;
      if (form.testEnabled && !form.testLegacy && parseWrong(r.test_wrong, count).bad) return `${s.name} 학생의 틀린 번호를 확인해 주세요. 1~${count} 사이 번호만 적을 수 있어요.`;
    }
    return null;
  }

  async function save() {
    const problem = validate();
    if (problem) { showToast(problem); return; }
    const count = num(form.testCount);
    setSaving(true);
    try {
      const { data: session, error: e1 } = await supabase.from('sessions').upsert({
        class_id: classId,
        date,
        progress: form.progress.trim(),
        test_enabled: form.testEnabled,
        test_name: form.testEnabled ? form.testName.trim() : null,
        test_max: !form.testEnabled ? null : form.testLegacy ? num(form.testMax) : count,
        test_count: form.testEnabled && !form.testLegacy ? count : null,
        homework_due: form.homeworkDue || null,
        vocab_homework: form.vocabHomework,
      }, { onConflict: 'class_id,date' }).select('id').single();
      if (e1) throw e1;

      // 시험 문항별 항목: 지우고 다시 넣는다
      const { error: eq1 } = await supabase.from('test_questions').delete().eq('session_id', session.id);
      if (eq1) throw eq1;
      if (form.testEnabled && !form.testLegacy) {
        const qs = Array.from({ length: count }, (_, i) => ({ session_id: session.id, no: i + 1, topic_id: form.questions[i] ?? null }));
        const { error: eq2 } = await supabase.from('test_questions').insert(qs);
        if (eq2) throw eq2;
      }

      const { error: e2 } = await supabase.from('homework_items').delete().eq('session_id', session.id);
      if (e2) throw e2;
      const items = form.homework.map((c) => c.trim()).filter(Boolean).map((content, position) => ({ session_id: session.id, content, position }));
      if (items.length) {
        const { error: e3 } = await supabase.from('homework_items').insert(items);
        if (e3) throw e3;
      }

      const upserts = [];
      const deletes = [];
      for (const s of loaded.students) {
        const r = rows[s.id];
        const away = ['absent', 'canceled'].includes(loaded.attendance[s.id]);
        const total = away ? null : num(r.vocab_total);
        const next = r.vocab_next.trim() || null;
        const wrong = form.testEnabled && !form.testLegacy ? (parseWrong(r.test_wrong, count).list ?? null) : null;
        const rec = {
          session_id: session.id,
          student_id: s.id,
          homework_done: away ? null : r.homework_done,
          review_done: away ? null : r.review_done,
          vocab_total: total,
          vocab_wrong: total == null ? null : num(r.vocab_wrong),
          vocab_retests: total == null ? 0 : r.vocab_retests,
          vocab_passed: total == null ? null : r.vocab_passed,
          vocab_failed: total == null ? false : r.vocab_failed,
          vocab_next: next,
          test_score: away || !form.testEnabled ? null
            : form.testLegacy ? num(r.test_score)
            : (wrong ? count - wrong.length : null),
          test_wrong: away || !form.testEnabled || form.testLegacy ? null : wrong,
          comment: r.commentOn && r.comment.trim() ? r.comment.trim() : null,
        };
        const hasData = rec.homework_done != null || rec.review_done != null || rec.vocab_total != null || rec.test_score != null || rec.comment != null
          || rec.vocab_next != null;
        if (hasData) upserts.push(rec);
        else if (loaded.existing.has(s.id)) deletes.push(s.id);
      }
      if (upserts.length) {
        const { error: e4 } = await supabase.from('student_records').upsert(upserts);
        if (e4) throw e4;
      }
      if (deletes.length) {
        const { error: e5 } = await supabase.from('student_records').delete().eq('session_id', session.id).in('student_id', deletes);
        if (e5) throw e5;
      }
      showToast('저장했어요. 학생과 학부모 화면에 바로 보여요.');
      await load();
    } catch (err) {
      showToast(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  // 이날 수업 기록 지우기: 진도·시험·숙제·학생별 기록을 지운다. 출결은 출결 화면 것이라 그대로 둔다.
  async function clearDay() {
    if (!loaded?.sessionId) return;
    if (!window.confirm(`${shortDate(date)} ${current?.name ?? ''} 수업 기록을 모두 지울까요?\n진도 · 숙제 · 시험 · 단어 · 오답 정리 · 코멘트가 지워지고, 학생·학부모 화면에서도 사라져요. 출결은 그대로 남아요.`)) return;
    setSaving(true);
    try {
      const id = loaded.sessionId;
      const { error: e1 } = await supabase.from('student_records').delete().eq('session_id', id);
      if (e1) throw e1;
      const { error: e2 } = await supabase.from('homework_items').delete().eq('session_id', id);
      if (e2) throw e2;
      if (Object.keys(loaded.attendance).length === 0) {
        const { error: e3 } = await supabase.from('sessions').delete().eq('id', id);
        if (e3) throw e3;
      } else {
        const { error: e3 } = await supabase.from('sessions').update({
          progress: '', test_enabled: false, test_name: null, test_max: null, test_count: null, homework_due: null, vocab_homework: true,
        }).eq('id', id);
        if (e3) throw e3;
        const { error: e4 } = await supabase.from('test_questions').delete().eq('session_id', id);
        if (e4) throw e4;
        if (e3) throw e3;
      }
      showToast('이날 수업 기록을 지웠어요.');
      await load();
    } catch (err) {
      showToast(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  if (classes.length === 0) {
    return <div className="placeholder"><p>먼저 학생 · 반 관리에서 반을 만들어 주세요.</p></div>;
  }

  return (
    <>
      <div className="page-head-row">
        <div className="page-head">
          <div className="sub">{longDate(date)}{current ? ` · ${current.name}` : ''}{loaded ? ` · ${loaded.students.length}명` : ''}</div>
          <h1>반별 수업 기록</h1>
          <NotToday date={date} setDate={(d) => guard(setDate)(d)} />
        </div>
        <div className="head-tools">
          <input type="date" className="date-pill" aria-label="날짜 바꾸기" value={date}
            onChange={(e) => e.target.value && guard(setDate)(e.target.value)} />
          {classes.map((c) => (
            <button key={c.id} className={`pill sm${c.id === classId ? ' on' : ''}`} onClick={() => c.id !== classId && guard(setClassId)(c.id)}>{c.name}</button>
          ))}
        </div>
      </div>

      {loaded && (
        <>
          <div className="records-cols">
            <section className="records-left">
              <div className="section-label">반 전체에 한 번만 입력</div>

              <div className="card stack10">
                <label htmlFor="prog" className="t16">오늘 나간 진도</label>
                <input id="prog" className="input" value={form.progress} onChange={(e) => editForm({ progress: e.target.value })} />
                <div className="sub12">학생 앱과 학부모 화면에 오늘 배운 것으로 보여요.</div>
              </div>

              {current && <NoticeCard key={current.id} klass={current} onToast={showToast} />}
              {current && topicData && (
                <TopicsCard klass={current} date={date} onToast={showToast} topics={topicData.topics.filter((t) => t.active)}
                  marks={topicData.marks} setMarks={(fn) => setTopicData((d) => ({ ...d, marks: fn(d.marks) }))} />
              )}

              <TestCard form={form} editForm={editForm} topicData={topicData} onToast={showToast} />

              <div className="card stack12">
                <div className="row-between">
                  <div className="t16">다음 시간까지 숙제</div>
                  <input type="date" className="date-inline" aria-label="숙제 마감일" value={form.homeworkDue}
                    min={date} onChange={(e) => editForm({ homeworkDue: e.target.value })} />
                </div>
                {form.homework.map((h, i) => (
                  <div key={i} className="hw-item">
                    <input className="hw-input" value={h} placeholder="숙제 내용" aria-label={`숙제 ${i + 1}`}
                      onChange={(e) => editForm({ homework: form.homework.map((x, j) => (j === i ? e.target.value : x)) })} />
                    <button className="icon-btn" aria-label="숙제 지우기" onClick={() => editForm({ homework: form.homework.filter((_, j) => j !== i) })}>
                      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                    </button>
                  </div>
                ))}
                <button className="add-dashed" onClick={() => editForm({ homework: [...form.homework, ''] })}>+ 숙제 추가</button>
                <div className="divider" />
                <div className="toggle-row">
                  <div className="toggle-text">
                    <div className="t15m">단어시험</div>
                    <div className="sub12">항상 자동으로 숙제에 들어가요. 시험 기간엔 꺼 두세요.</div>
                  </div>
                  <button className={`switch${form.vocabHomework ? ' on' : ''}`} aria-pressed={form.vocabHomework}
                    aria-label={form.vocabHomework ? '단어시험 켜짐' : '단어시험 꺼짐'}
                    onClick={() => editForm({ vocabHomework: !form.vocabHomework })}><span /></button>
                </div>
              </div>

              {loaded.sessionId && (
                <button className="btn sm warn" style={{ alignSelf: 'flex-start' }} disabled={saving} onClick={guard(clearDay)}>이날 수업 기록 지우기</button>
              )}

              {classId && (
                <PastLessons classId={classId} date={date} refresh={pastTick} onToast={showToast}
                  onPick={(d) => d !== date && guard(setDate)(d)} />
              )}
            </section>

            <section className="records-right">
              <div className="section-label">학생별 체크</div>
              <div className="table-wrap">
                <table className="t records-t">
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: '9%' }}>이름</th>
                      <th scope="col" style={{ width: '15%' }}>지난 숙제</th>
                      <th scope="col" style={{ width: '15%' }}>오답 정리</th>
                      <th scope="col" style={{ width: '15%' }}>단어 틀림 / 문항</th>
                      <th scope="col" style={{ width: '15%' }}>단어 결과</th>
                      <th scope="col" style={{ width: '12%' }}>단어 외우기 (Day·Unit)</th>
                      {form.testEnabled && <th scope="col" style={{ width: '10%' }}>{form.testName.trim() || '시험'}{!form.testLegacy && ' · 틀린 번호'}</th>}
                      <th scope="col" style={{ width: '9%' }}>코멘트</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loaded.students.length === 0 && (
                      <tr><td colSpan={8} className="empty">이 반에 학생이 없어요.</td></tr>
                    )}
                    {loaded.students.map((s) => (
                      <RecordRow key={s.id} student={s} row={rows[s.id]} away={loaded.attendance[s.id]}
                        testMode={!form.testEnabled ? 'off' : form.testLegacy ? 'legacy' : 'new'} testCount={num(form.testCount)}
                        onChange={(patch) => editRow(s.id, patch)} />
                    ))}
                  </tbody>
                </table>
              </div>

              {commented.length > 0 && (
                <div className="card stack14">
                  <div className="row-between wrap">
                    <div className="t16">선생님 코멘트 · {commented.length}명</div>
                    <div className="sub12">체크한 학생에게만 붙고, 총평에도 반영돼요.</div>
                  </div>
                  {commented.map((s) => (
                    <label key={s.id} className="comment-field">{s.name}
                      <textarea value={rows[s.id].comment} onChange={(e) => editRow(s.id, { comment: e.target.value })} />
                    </label>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className="save-bar">
            <div>저장하면 진도 · 숙제 · 오답 정리 · 단어 점수 · 재시험 · 시험 점수 · 코멘트가 학생과 학부모 화면에 바로 보여요.</div>
            <button disabled={saving} onClick={save}>{saving ? '저장 중…' : dirty ? '저장하기' : '저장됨'}</button>
          </div>
        </>
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}

function VocabResult({ row, onChange }) {
  const n = row.vocab_retests;
  const hasScore = row.vocab_total !== '';
  if (row.vocab_passed) {
    return (
      <button className={`chip-btn ${n > 0 ? 'blue' : 'gray'}`} title="누르면 다시 고를 수 있어요"
        onClick={() => onChange({ vocab_passed: null, vocab_retests: 0, vocab_failed: false })}>
        {n > 0 ? `재시험${n} 통과` : '통과'}
      </button>
    );
  }
  if (row.vocab_failed) {
    return (
      <button className="chip-btn orange" title="누르면 다시 고를 수 있어요" onClick={() => onChange({ vocab_failed: false })}>
        {n > 0 ? `재시험${n} 미통과` : '미통과'}
      </button>
    );
  }
  return (
    <div className="vocab-result">
      {n > 0 && <span className="retest-label">{n === 1 ? '첫 시험' : `재시험${n - 1}`} 미통과 → 재시험{n}</span>}
      <div className="seg2 three">
        <button disabled={!hasScore} onClick={() => onChange({ vocab_passed: true, vocab_failed: false })}>통과</button>
        <button disabled={!hasScore} onClick={() => onChange({ vocab_retests: n + 1, vocab_passed: false })}>재시험</button>
        <button disabled={!hasScore} title="통과하지 못하고 마무리" onClick={() => onChange({ vocab_failed: true, vocab_passed: false })}>미통과</button>
      </div>
    </div>
  );
}

function RecordRow({ student, row, away, testMode, testCount, onChange }) {
  const testEnabled = testMode !== 'off';
  const nextCell = (
    <td>
      <input className="range-in" aria-label={`${student.name} 단어 외우기 범위`} placeholder="예) Day 7-9, Unit 3"
        value={row.vocab_next} onChange={(e) => onChange({ vocab_next: e.target.value.slice(0, 40) })} />
    </td>
  );
  const comment = (
    <td>
      <label className={`check${row.commentOn ? ' on' : ''}`}>
        <input type="checkbox" checked={row.commentOn} onChange={(e) => onChange({ commentOn: e.target.checked })} />남기기
      </label>
    </td>
  );
  if (away === 'absent' || away === 'canceled') {
    return (
      <tr className="away">
        <th scope="row">{student.name}</th>
        <td>{away === 'absent' ? '결석' : '휴강'}</td>
        <td>—</td>
        <td>—</td>
        <td>—</td>
        {nextCell}
        {testEnabled && <td>—</td>}
        {comment}
      </tr>
    );
  }
  const needsRetest = row.vocab_retests > 0;
  return (
    <tr>
      <th scope="row">{student.name}</th>
      <td>
        <div className="seg2 hw">
          <button className={row.homework_done === true ? 'on yes' : ''} onClick={() => onChange({ homework_done: row.homework_done === true ? null : true })}>해옴</button>
          <button className={row.homework_done === false ? 'on no' : ''} onClick={() => onChange({ homework_done: row.homework_done === false ? null : false })}>안 해옴</button>
        </div>
      </td>
      <td>
        <div className="seg2 hw" role="group" aria-label={`${student.name} 오답 정리`}>
          <button className={row.review_done === true ? 'on yes' : ''} onClick={() => onChange({ review_done: row.review_done === true ? null : true })}>해옴</button>
          <button className={row.review_done === false ? 'on no' : ''} onClick={() => onChange({ review_done: row.review_done === false ? null : false })}>안 해옴</button>
        </div>
      </td>
      <td>
        <div className="vocab-inputs">
          <input className={`num-in${needsRetest ? ' warn' : ''}`} inputMode="numeric" aria-label={`${student.name} 틀린 개수`}
            value={row.vocab_wrong} onChange={(e) => onChange({ vocab_wrong: intText(e.target.value) })} />
          <span>/</span>
          <input className="num-in plain" inputMode="numeric" aria-label={`${student.name} 문항 수`}
            value={row.vocab_total} onChange={(e) => {
              const v = intText(e.target.value);
              onChange(v === '' ? { vocab_total: '', vocab_passed: null, vocab_retests: 0, vocab_failed: false } : { vocab_total: v });
            }} />
        </div>
      </td>
      <td><VocabResult row={row} onChange={onChange} /></td>
      {nextCell}
      {testMode === 'legacy' && (
        <td>
          <input className="score-in" inputMode="decimal" aria-label={`${student.name} 시험 점수`}
            value={row.test_score} onChange={(e) => onChange({ test_score: scoreText(e.target.value) })} />
        </td>
      )}
      {testMode === 'new' && <td><WrongCell student={student} row={row} count={testCount} onChange={onChange} /></td>}
      {comment}
    </tr>
  );
}


// 틀린 번호 칸: "3 7 12"처럼 적는다. 0 = 다 맞음, 비우면 시험 안 봄.
function WrongCell({ student, row, count, onChange }) {
  const parsed = parseWrong(row.test_wrong, count ?? 0);
  return (
    <div className="wrong-cell">
      <input className={`wrong-in${parsed.bad ? ' invalid' : ''}`} aria-label={`${student.name} 틀린 번호`} placeholder="예) 3 7 12"
        value={row.test_wrong} onChange={(e) => onChange({ test_wrong: e.target.value.replace(/[^0-9 ,]/g, '').slice(0, 80) })} />
      {parsed.list ? (
        <span className="wrong-score">{count - parsed.list.length}/{count}</span>
      ) : (
        <button className="link-btn" onClick={() => onChange({ test_wrong: '0' })}>만점</button>
      )}
    </div>
  );
}

// 시험 카드: 이름 · 문항 수 · 문항별 항목. 항목은 이 반 진도 체크표에서 체크한 것(배우는 중·다 나감)만 고를 수 있다.
function TestCard({ form, editForm, topicData, onToast }) {
  const [pick, setPick] = useState(null);
  const count = Math.min(50, Math.max(0, Number(form.testCount) || 0));
  const topics = topicData?.topics ?? [];
  const byId = Object.fromEntries(topics.map((t) => [t.id, t]));
  const usable = topics.filter((t) => t.active && topicData?.marks[t.id]);
  const order = { grammar: 0, syntax: 1, reading: 2 };
  usable.sort((a, b) => order[a.area] - order[b.area] || a.sort - b.sort);
  const qs = Array.from({ length: count }, (_, i) => form.questions[i] ?? null);

  const setQs = (next) => editForm({ questions: next });
  function tap(i) {
    if (pick == null) {
      if (qs[i] != null) { setQs(qs.map((q, j) => (j === i ? null : q))); return; }
      onToast('위에서 항목을 먼저 골라 주세요.');
      return;
    }
    setQs(qs.map((q, j) => (j === i ? (q === pick ? null : pick) : q)));
  }

  // 항목별 번호 묶음: 수동태 1~10 · 시제 11~15
  const groups = [];
  qs.forEach((q, i) => {
    const last = groups[groups.length - 1];
    if (last && last.topic === q && last.to === i) last.to = i + 1;
    else groups.push({ topic: q, from: i + 1, to: i + 1 });
  });
  const unset = qs.filter((q) => q == null).length;
  const summary = groups.filter((g) => g.topic != null)
    .map((g) => `${byId[g.topic]?.name ?? '?'} ${g.from === g.to ? g.from : `${g.from}~${g.to}`}`).join(' · ');

  return (
    <div className="card stack12">
      <label className="check-title">
        <input type="checkbox" checked={form.testEnabled} onChange={(e) => editForm({ testEnabled: e.target.checked })} />오늘 시험을 봤어요
      </label>
      {form.testEnabled && form.testLegacy && (
        <>
          <div className="test-grid">
            <label className="field">시험 이름<input className="input" value={form.testName} onChange={(e) => editForm({ testName: e.target.value })} /></label>
            <label className="field">만점<input className="input" inputMode="decimal" value={form.testMax} onChange={(e) => editForm({ testMax: scoreText(e.target.value) })} /></label>
          </div>
          <div className="sub12">점수만 적는 예전 방식으로 저장된 시험이에요.</div>
          <button className="link-btn" onClick={() => editForm({ testLegacy: false, questions: [] })}>문항별 항목 방식으로 바꾸기</button>
        </>
      )}
      {form.testEnabled && !form.testLegacy && (
        <>
          <div className="test-grid">
            <label className="field">시험 이름<input className="input" value={form.testName} placeholder="예) 누적 테스트 5" onChange={(e) => editForm({ testName: e.target.value })} /></label>
            <label className="field">문항 수<input className="input" inputMode="numeric" value={form.testCount}
              onChange={(e) => editForm({ testCount: e.target.value.replace(/[^0-9]/g, '').slice(0, 2) })} /></label>
          </div>
          <div className="stack8">
            <div className="sub12">항목을 고르고 번호를 누르면 그 문항에 붙어요. 같은 번호를 다시 누르면 빠져요.</div>
            {usable.length === 0 ? (
              <div className="note">진도 체크표에서 이 반이 나간 항목(배우는 중·다 나감)을 먼저 체크해 주세요. 항목 없이 저장해도 점수는 남아요.</div>
            ) : (
              <div className="topic-grid">
                {usable.map((t) => (
                  <button key={t.id} className={`topic-chip ${pick === t.id ? 'done' : 'none'}`} aria-pressed={pick === t.id}
                    onClick={() => setPick(pick === t.id ? null : t.id)}>{t.name}</button>
                ))}
              </div>
            )}
          </div>
          {count > 0 && (
            <>
              <div className="q-grid">
                {qs.map((q, i) => (
                  <button key={i} className={`q-cell${q != null ? ' on' : ''}${q != null && q === pick ? ' sel' : ''}`}
                    title={q != null ? byId[q]?.name : '항목 없음'} onClick={() => tap(i)}>
                    <b>{i + 1}</b><span>{q != null ? byId[q]?.name ?? '?' : '—'}</span>
                  </button>
                ))}
              </div>
              <div className="row-between wrap">
                <button className="link-btn" disabled={pick == null} onClick={() => setQs(qs.map(() => pick))}>전체를 고른 항목으로</button>
                <button className="link-btn" disabled={unset === count} onClick={() => setQs(qs.map(() => null))}>모두 비우기</button>
              </div>
              <div className="sub12">{summary || '아직 항목을 붙인 문항이 없어요.'}{unset > 0 && summary ? ` · 항목 없음 ${unset}문항` : ''}</div>
            </>
          )}
        </>
      )}
      <div className="sub12">{form.testEnabled && !form.testLegacy ? '오른쪽 표에 학생마다 틀린 번호만 적으면 점수가 자동으로 계산돼요. 다 맞으면 0이나 [만점].' : '체크하면 오른쪽 표에 시험 칸이 생겨요.'}</div>
    </div>
  );
}

// 반별 진도 체크표: 항목을 누를 때마다 안 나감 → 배우는 중 → 다 나감 → 안 나감.
// 누른 날짜는 지금 보고 있는 수업 날짜로 남는다. 수업 기록 저장과 따로 바로 저장된다.
const TOPIC_AREAS = [['grammar', '문법'], ['syntax', '구문독해 (천일문 기본)'], ['reading', '독해 (수능 유형)']];
const TOPIC_NEXT = { none: 'learning', learning: 'done', done: null };
const TOPIC_LABEL = { none: '안 나감', learning: '배우는 중', done: '다 나감' };

function TopicsCard({ klass, date, onToast, topics, marks, setMarks }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);

  async function step(topic) {
    const cur = marks[topic.id]?.status ?? 'none';
    const next = TOPIC_NEXT[cur];
    if (next === null && !window.confirm(`'${topic.name}'을(를) 안 나감으로 되돌릴까요? 체크한 날짜도 지워져요.`)) return;
    setBusy(topic.id);
    const { error } = await supabase.rpc('set_class_topic', { p_class_id: klass.id, p_topic_id: topic.id, p_status: next, p_date: date });
    setBusy(null);
    if (error) { onToast(errorText(error)); return; }
    setMarks((m) => {
      const copy = { ...m };
      if (next === null) delete copy[topic.id];
      else copy[topic.id] = {
        status: next,
        started_on: m[topic.id]?.started_on && m[topic.id].started_on < date ? m[topic.id].started_on : date,
        done_on: next === 'done' ? date : null,
      };
      return copy;
    });
  }

  const count = (area, st) => topics.filter((t) => t.area === area && marks[t.id]?.status === st).length;

  return (
    <div className="card stack12">
      <div className="row-between">
        <div className="t16">진도 체크표</div>
        <button className="link-btn" onClick={() => setOpen((v) => !v)}>{open ? '접기' : '열기'}</button>
      </div>
      <div className="sub12">
        {TOPIC_AREAS.map(([area, label]) => (
          <div key={area}>
            {label.split(' ')[0]} · 다 나감 {count(area, 'done')}/{topics.filter((t) => t.area === area).length} · 배우는 중 {count(area, 'learning')}
          </div>
        ))}
      </div>
      {open && (
        <>
          {TOPIC_AREAS.map(([area, label]) => (
            <div key={area} className="topic-group">
              <div className="topic-area">{label}</div>
              <div className="topic-grid">
                {topics.filter((t) => t.area === area).map((t) => {
                  const mk = marks[t.id];
                  const st = mk?.status ?? 'none';
                  const tip = mk ? [mk.started_on && `${shortDate(mk.started_on)} 시작`, mk.done_on && `${shortDate(mk.done_on)} 다 나감`].filter(Boolean).join(' · ') : '안 나감';
                  return (
                    <button key={t.id} className={`topic-chip ${st}`} disabled={busy === t.id} title={tip}
                      aria-label={`${t.name}: ${TOPIC_LABEL[st]}. 누르면 ${topicNextLabel(st)}`} onClick={() => step(t)}>
                      {st === 'done' && <span aria-hidden="true">✓ </span>}{t.name}{t.note && <span className="topic-note"> {t.note}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="topic-legend sub12">
            <span className="topic-chip none">안 나감</span>→<span className="topic-chip learning">배우는 중</span>→<span className="topic-chip done">✓ 다 나감</span>
          </div>
          <div className="sub12">누를 때마다 단계가 바뀌고, 지금 보고 있는 수업 날짜({shortDate(date)})로 기록돼요. 배우는 중인 항목은 시험 분석에서 약점으로 잡지 않을 거예요.</div>
        </>
      )}
    </div>
  );
}

const topicNextLabel = (st) => TOPIC_LABEL[TOPIC_NEXT[st] ?? 'none'];

// 반 공지: 반마다 하나. 내릴 때까지 학생·학부모 홈에 계속 보인다.
// 수업 기록 저장과 따로 바로 저장된다. 체크를 끄면 바로 내려간다.
function NoticeCard({ klass, onToast }) {
  const [saved, setSaved] = useState(null); // { notice, notice_at }
  const [on, setOn] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from('classes').select('notice, notice_at').eq('id', klass.id).single().then(({ data, error }) => {
      if (error) { onToast('공지를 불러오지 못했어요. 새로고침해 주세요.'); return; }
      setSaved(data);
      setOn(Boolean(data.notice));
      setText(data.notice ?? '');
    });
  }, [klass.id, onToast]);

  async function put(body, okText) {
    setBusy(true);
    const { error } = await supabase.rpc('set_class_notice', { p_class_id: klass.id, p_notice: body });
    setBusy(false);
    if (error) { onToast(errorText(error)); return false; }
    setSaved({ notice: body, notice_at: body ? new Date().toISOString() : null });
    onToast(okText);
    return true;
  }

  async function toggle(next) {
    if (next) { setOn(true); return; }
    if (!saved?.notice) { setOn(false); setText(''); return; }
    if (!window.confirm(`${klass.name} 공지를 내릴까요? 학생·학부모 화면에서 바로 사라져요.`)) return;
    if (await put(null, '공지를 내렸어요.')) { setOn(false); setText(''); }
  }

  if (!saved) return null;
  const body = text.trim();
  const changed = body !== (saved.notice ?? '');

  return (
    <div className="card stack12">
      <label className="check-title">
        <input type="checkbox" checked={on} disabled={busy} onChange={(e) => toggle(e.target.checked)} />반 공지
      </label>
      {on && (
        <>
          <textarea className="notice-input" aria-label="반 공지 내용" value={text}
            placeholder="예) 다음 주 수요일은 시험 대비로 30분 일찍 시작해요."
            onChange={(e) => setText(e.target.value)} />
          <div className="row-between wrap">
            <div className="sub12">
              {saved.notice ? `${shortDate(toISODate(new Date(saved.notice_at)))}에 올린 공지가 보이고 있어요.` : '아직 올리지 않았어요.'}
            </div>
            <button className="btn sm primary" disabled={busy || !body || !changed}
              onClick={() => put(body, saved.notice ? '공지를 바꿨어요.' : '공지를 올렸어요.')}>
              {saved.notice ? '공지 바꾸기' : '공지 올리기'}
            </button>
          </div>
        </>
      )}
      <div className="sub12">올린 공지는 내릴 때까지 이 반 학생·학부모 홈에 계속 보여요. 체크를 끄면 바로 내려가요.</div>
    </div>
  );
}

// 지난 수업: 이 반에서 기록한 수업을 최신순으로. 누르면 그날 기록을 연다.
const PAST_PAGE = 15;
function PastLessons({ classId, date, refresh, onToast, onPick }) {
  const [list, setList] = useState(null);
  const [limit, setLimit] = useState(PAST_PAGE);

  useEffect(() => { setLimit(PAST_PAGE); }, [classId]);

  useEffect(() => {
    let alive = true;
    supabase.from('sessions')
      .select('id, date, progress, test_enabled, test_name, homework_items(count), student_records(count)')
      .eq('class_id', classId)
      .order('date', { ascending: false })
      .limit(limit + 1)
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) { onToast('지난 수업을 불러오지 못했어요.'); return; }
        setList(data);
      });
    return () => { alive = false; };
  }, [classId, limit, refresh, onToast]);

  if (!list) return null;
  const shown = list.slice(0, limit);

  return (
    <div className="card stack10">
      <div className="t16">지난 수업</div>
      {shown.length === 0 && <div className="sub13">아직 기록한 수업이 없어요.</div>}
      <div className="past-list">
        {shown.map((s) => {
          const hw = s.homework_items?.[0]?.count ?? 0;
          const recs = s.student_records?.[0]?.count ?? 0;
          const meta = [s.test_enabled && s.test_name, hw > 0 && `숙제 ${hw}개`, recs > 0 && `학생 기록 ${recs}명`].filter(Boolean).join(' · ');
          return (
            <button key={s.id} className={`past-row${s.date === date ? ' on' : ''}`} onClick={() => onPick(s.date)}>
              <span className="past-date">{dayShort(s.date)}</span>
              <span className="past-main">
                <span className={s.progress ? 'past-prog' : 'past-prog none'}>{s.progress || '진도 기록 없음'}</span>
                {meta && <span className="past-meta">{meta}</span>}
              </span>
            </button>
          );
        })}
      </div>
      {list.length > limit && (
        <button className="link-btn" onClick={() => setLimit((n) => n + PAST_PAGE)}>더 보기</button>
      )}
    </div>
  );
}
