// 기준 시안: genuine-design/01_선생님_출결.html (선생님·조교 공용)
// 시안에 더한 것: 날짜 고르기(지난 수업 출결 고치기), 보강 날짜가 된 학생 줄에 [보강 완료]/[못 옴].
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { atTime, cycleRange, dayShort, errorText, hhmm, longDate, monthDay, shortDate, toISODate } from '../lib/format';
import { useToast } from '../lib/useToast';
import { useLessonDate } from '../lib/useLessonDate';

const STATUS_LABEL = { present: '출석', absent: '결석', canceled: '휴강' };

export default function AttendancePage({ isTeacher }) {
  const [date, setDate] = useLessonDate();
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState(null);
  const [data, setData] = useState(null);
  const [makeupDate, setMakeupDate] = useState('');
  const [makeupTime, setMakeupTime] = useState('');
  const [extraDate, setExtraDate] = useState('');
  const [extraTime, setExtraTime] = useState('');
  const [extraCounts, setExtraCounts] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, showToast] = useToast();

  useEffect(() => {
    supabase.from('classes').select('id, name, schedule, cycle_length').order('name').then(({ data: rows, error }) => {
      if (error) { showToast('불러오지 못했어요. 새로고침해 주세요.'); return; }
      setClasses(rows);
      setClassId((cur) => cur ?? rows[0]?.id ?? null);
    });
  }, [showToast]);

  const load = useCallback(async () => {
    if (!classId) return;
    const [st, se] = await Promise.all([
      supabase.from('students').select('id, name, carry_in').eq('class_id', classId).eq('status', 'approved').order('name'),
      supabase.from('sessions').select('id, date').eq('class_id', classId).eq('date', date).maybeSingle(),
    ]);
    if (st.error || se.error) { showToast('불러오지 못했어요. 새로고침해 주세요.'); return; }
    const students = st.data;
    const ids = students.map((s) => s.id);
    const session = se.data;
    const none = { data: [], error: null };
    const [att, cy, mk] = await Promise.all([
      session ? supabase.from('attendance').select('student_id, status').eq('session_id', session.id) : none,
      ids.length ? supabase.from('cycles').select('id, student_id, seq, start_no, length, counted, first_date, last_date').in('student_id', ids).order('seq') : none,
      ids.length
        ? supabase.from('makeups')
          .select('id, student_id, missed_session_id, date, time, counts, status, missed:sessions(date)')
          .in('student_id', ids)
          .or(session ? `status.eq.scheduled,missed_session_id.eq.${session.id}` : 'status.eq.scheduled')
          .order('date').order('time', { nullsFirst: true })
        : none,
    ]);
    if (att.error || cy.error || mk.error) { showToast('불러오지 못했어요. 새로고침해 주세요.'); return; }
    const fullIds = cy.data.filter((c) => c.counted >= c.length).map((c) => c.id);
    const rp = fullIds.length ? await supabase.from('reports').select('cycle_id, status').in('cycle_id', fullIds) : none;
    // 이 반의 다른 수업에서 빠진 보강이 무엇이었는지(결석/휴강) 표시용
    const missedIds = [...new Set(mk.data.map((m) => m.missed_session_id).filter(Boolean))];
    const ma = missedIds.length
      ? await supabase.from('attendance').select('session_id, student_id, status').in('session_id', missedIds).in('student_id', ids)
      : none;

    // 결제(선생님만): 학생마다 마지막 회차(다 채우면 미리 생기는 다음 회차 포함)의 결제 표시
    const lastIds = Object.values(Object.fromEntries(cy.data.map((c) => [c.student_id, c.id])));
    const pay = isTeacher && lastIds.length ? await supabase.from('cycle_payments').select('cycle_id, paid').in('cycle_id', lastIds) : none;
    if (pay.error) { showToast('불러오지 못했어요. 새로고침해 주세요.'); return; }

    const units = await loadUnits(students, cy.data);
    if (!units) { showToast('불러오지 못했어요. 새로고침해 주세요.'); return; }

    setData({
      students,
      session,
      units,
      attendance: Object.fromEntries(att.data.map((a) => [a.student_id, a.status])),
      cycles: cy.data,
      makeups: mk.data,
      sentReports: new Set((rp.data ?? []).filter((r) => r.status === 'sent').map((r) => r.cycle_id)),
      missedStatus: Object.fromEntries((ma.data ?? []).map((a) => [`${a.session_id}:${a.student_id}`, a.status])),
      paid: Object.fromEntries((pay.data ?? []).map((r) => [r.cycle_id, r.paid])),
    });
  }, [classId, date, showToast, isTeacher]);

  useEffect(() => { setData(null); load(); }, [load]);

  const current = classes.find((c) => c.id === classId);
  const isToday = date === toISODate(new Date());

  const view = useMemo(() => {
    if (!data) return null;
    const lastCycle = {};
    const payCycle = {}; // 결제는 진짜 마지막 회차 기준(반 관리와 같음)
    for (const c of data.cycles) payCycle[c.student_id] = c;
    // 다 채우면 다음 회차가 비어 있는 채로 미리 생긴다(결제용). 다음 수업 전까지는 다 채운 회차를 보여준다.
    for (const c of data.cycles) if (c.counted > 0 || !lastCycle[c.student_id]) lastCycle[c.student_id] = c;
    const unsent = data.cycles.filter((c) => c.counted >= c.length && !data.sentReports.has(c.id));
    const names = (list) => [...new Set(list.map((c) => data.students.find((s) => s.id === c.student_id)?.name).filter(Boolean))];
    // 빠진 수업 없이 더 하는 추가 보강(아직 안 한 것)을 날짜별로
    const extras = {};
    for (const m of data.makeups) {
      if (m.missed_session_id || m.status !== 'scheduled') continue;
      (extras[`${m.date}|${m.time ?? ''}|${m.counts}`] ??= []).push(m);
    }
    return {
      lastCycle,
      payCycle,
      extras: Object.entries(extras).sort(([a], [b]) => a.localeCompare(b)),
      finishingToday: names(unsent.filter((c) => c.last_date === date)),
      finishedBefore: names(unsent.filter((c) => c.last_date !== date)),
    };
  }, [data, date]);

  async function run(promise, okText) {
    setBusy(true);
    const { data: result, error } = await promise;
    setBusy(false);
    if (error) { showToast(errorText(error)); return { ok: false }; }
    if (okText) showToast(typeof okText === 'function' ? okText(result) : okText);
    await load();
    return { ok: true, data: result };
  }

  function markAll(status) {
    const marked = Object.keys(data.attendance).length > 0;
    const label = status === 'present' ? '모두 출석' : '모두 휴강';
    if (marked && !window.confirm(`이미 체크한 출결이 있어요. ${label}으로 다시 체크할까요?`)) return;
    run(
      supabase.rpc('mark_class_attendance', { p_class_id: classId, p_date: date, p_status: status }),
      status === 'present' ? '전원 출석으로 체크했어요.' : '전체 휴강으로 체크했어요.',
    );
  }

  // 이미 선택된 버튼을 다시 누르면 그 학생의 이날 출결을 지운다(잘못 누른 것 되돌리기).
  async function setOne(studentId, status) {
    if (!data.session) return;
    if (data.attendance[studentId] !== status) {
      run(supabase.from('attendance').upsert({ session_id: data.session.id, student_id: studentId, status }));
      return;
    }
    const pending = data.makeups.filter((m) => m.student_id === studentId && m.missed_session_id === data.session.id && m.status === 'scheduled');
    if (pending.length && !window.confirm('이 학생에게 잡힌 보강도 같이 취소돼요. 출결을 지울까요?')) return;
    if (pending.length) {
      const r = await run(supabase.from('makeups').delete().in('id', pending.map((m) => m.id)));
      if (!r.ok) return;
    }
    run(
      supabase.from('attendance').delete().eq('session_id', data.session.id).eq('student_id', studentId),
      '출결을 지웠어요. 다시 골라 주세요.',
    );
  }

  // 수업 진행·전체 휴강을 잘못 눌렀을 때: 이날 출결과 아직 안 한 보강을 모두 지운다.
  async function clearAll() {
    if (!window.confirm(`${shortDate(date)} 출결을 모두 지울까요? 이날 잡힌 보강(아직 안 한 것)도 같이 취소돼요.`)) return;
    const r = await run(supabase.from('makeups').delete().eq('missed_session_id', data.session.id).eq('status', 'scheduled'));
    if (!r.ok) return;
    run(supabase.from('attendance').delete().eq('session_id', data.session.id), '이날 출결을 모두 지웠어요.');
  }

  function classMakeup() {
    run(
      supabase.rpc('schedule_class_makeup', { p_session_id: data.session.id, p_date: makeupDate, p_time: makeupTime || null }),
      (n) => (n > 0 ? `${n}명에게 ${monthDay(makeupDate)}${atTime(makeupTime)} 보강을 잡았어요.` : '결석이나 휴강인 학생이 없어서 잡을 보강이 없어요.'),
    ).then((r) => { if (r.ok) { setMakeupDate(''); setMakeupTime(''); } });
  }

  // 추가 보강: 빠진 수업 없이 반 전체에 더 하는 수업. 회차에는 들어가지 않는다.
  function classExtra() {
    const time = extraTime || null;
    const already = new Set(data.makeups
      .filter((m) => !m.missed_session_id && m.status === 'scheduled' && m.date === extraDate && hhmm(m.time) === hhmm(time))
      .map((m) => m.student_id));
    const rows = data.students.filter((s) => !already.has(s.id)).map((s) => ({ student_id: s.id, date: extraDate, time, counts: extraCounts }));
    if (rows.length === 0) { showToast('이 날짜에 모두 추가 보강이 이미 잡혀 있어요.'); return; }
    const group = crypto.randomUUID();
    run(
      supabase.from('makeups').insert(rows.map((r) => ({ ...r, group_id: group }))),
      `${rows.length}명에게 ${monthDay(extraDate)}${atTime(time)} 추가 보강을 잡았어요.${extraCounts ? ' (회차 포함)' : ''}`,
    ).then((r) => { if (r.ok) { setExtraDate(''); setExtraTime(''); setExtraCounts(false); } });
  }

  function cancelExtras(label, list) {
    if (!window.confirm(`${label} 추가 보강 ${list.length}명을 모두 취소할까요?`)) return;
    run(supabase.from('makeups').delete().in('id', list.map((m) => m.id)), `${label} 추가 보강을 취소했어요.`);
  }

  if (classes.length === 0) {
    return (
      <>
        <Head date={date} setDate={setDate} />
        <div className="placeholder"><p>먼저 학생 · 반 관리에서 반을 만들어 주세요.</p></div>
      </>
    );
  }

  return (
    <>
      <Head date={date} setDate={setDate} />

      <div className="pills">
        {classes.map((c) => (
          <button key={c.id} className={`pill${c.id === classId ? ' on' : ''}`} onClick={() => setClassId(c.id)}>
            {[c.name, c.schedule, `${c.cycle_length}회차 기준`].filter(Boolean).join(' · ')}
          </button>
        ))}
      </div>

      {current && data && (
        <>
          <div className="card session-card">
            <div className="session-text">
              <div className="t16">{current.name} {isToday ? '오늘 수업' : `${shortDate(date)} 수업`}</div>
              <div className="sub13">수업 진행을 누르면 전원 출석으로 체크돼요. 결석이나 개인 휴강만 아래에서 바꿔 주세요.</div>
              <div className="sub12">잘못 눌렀으면 선택된 버튼을 한 번 더 누르면 지워져요.</div>
            </div>
            <button className="btn big primary" disabled={busy || data.students.length === 0} onClick={() => markAll('present')}>수업 진행 · 전체 출석</button>
            <button className="btn big" disabled={busy || data.students.length === 0} onClick={() => markAll('canceled')}>전체 휴강</button>
            {Object.keys(data.attendance).length > 0 && (
              <button className="btn sm ghost" disabled={busy} onClick={clearAll}>이날 출결 지우기</button>
            )}
            <div className="divider" />
            <div className="session-text">
              <div className="t15">반 전체 보강</div>
              <div className="sub13">
                {data.session
                  ? '날짜를 고르고 보강 잡기를 누르면 이 반 학생 모두의 홈에 보강 일정이 떠요.'
                  : '먼저 수업 진행이나 전체 휴강을 눌러 이날 출결을 체크해 주세요.'}
              </div>
            </div>
            <div className="date-time">
              <input type="date" className="date-big" aria-label="반 전체 보강 날짜" value={makeupDate}
                min={date} onChange={(e) => setMakeupDate(e.target.value)} disabled={!data.session} />
              <input type="time" className="date-big" aria-label="반 전체 보강 시간 (선택)" value={makeupTime}
                onChange={(e) => setMakeupTime(e.target.value)} disabled={!data.session} />
            </div>
            <button className="btn big outline-blue" disabled={busy || !data.session || !makeupDate} onClick={classMakeup}>보강 잡기</button>
            <div className="divider" />
            <div className="session-text">
              <div className="t15">추가 보강</div>
              <div className="sub13">빠진 수업 없이 더 하는 수업이에요. [회차에 포함]을 체크하면 보강 완료 때 회차 1회로 세고, 안 하면 회차에 안 들어가요.</div>
              {view.extras.map(([key, list]) => {
                const label = `${monthDay(list[0].date)}${atTime(list[0].time)}`;
                return (
                  <div key={key} className="extra-line">
                    <span className="sub13">{label} 추가 보강{list[0].counts ? ' (회차 포함)' : ''} · {list.length}명</span>
                    <button className="btn sm ghost" disabled={busy} onClick={() => cancelExtras(label, list)}>취소</button>
                  </div>
                );
              })}
            </div>
            <div className="date-time">
              <input type="date" className="date-big" aria-label="반 전체 추가 보강 날짜" value={extraDate}
                onChange={(e) => setExtraDate(e.target.value)} />
              <input type="time" className="date-big" aria-label="반 전체 추가 보강 시간 (선택)" value={extraTime}
                onChange={(e) => setExtraTime(e.target.value)} />
              <label className={`check${extraCounts ? ' on' : ''}`}>
                <input type="checkbox" checked={extraCounts} onChange={(e) => setExtraCounts(e.target.checked)} />회차에 포함
              </label>
            </div>
            <button className="btn big outline-blue" disabled={busy || !extraDate || data.students.length === 0} onClick={classExtra}>반 전체 추가 보강</button>
          </div>

          {(view.finishingToday.length > 0 || view.finishedBefore.length > 0) && (
            <div className="banner">
              <div>
                {view.finishingToday.length > 0 && (
                  <>{isToday ? '오늘' : shortDate(date)} 수업으로 <b>{view.finishingToday.join(', ')}</b> 학생이 {current.cycle_length}회차를 마쳐요. </>
                )}
                {view.finishedBefore.length > 0 && (
                  <><b>{view.finishedBefore.join(', ')}</b> 학생이 회차를 마쳤어요. </>
                )}
                총평을 확인하고 보내 주세요.
              </div>
              {isTeacher && <Link to="/admin/reports" className="banner-btn">총평 보러 가기</Link>}
            </div>
          )}

          <div className="table-wrap">
            <table className="t att-t">
              <thead>
                <tr>
                  <th scope="col" style={{ width: '13%' }}>이름</th>
                  <th scope="col" style={{ width: '25%' }}>오늘 출결</th>
                  <th scope="col" style={{ width: '25%' }}>개별 보강</th>
                  <th scope="col" style={{ width: '22%' }}>회차 진행</th>
                  <th scope="col" style={{ width: '15%' }}>상태</th>
                  {isTeacher && <th scope="col" style={{ width: '12%' }}>결제</th>}
                </tr>
              </thead>
              <tbody>
                {data.students.length === 0 && (
                  <tr><td colSpan={isTeacher ? 6 : 5} className="empty">이 반에 학생이 없어요. 학생 · 반 관리에서 추가해 주세요.</td></tr>
                )}
                {data.students.map((s) => (
                  <StudentRow
                    key={s.id}
                    student={s}
                    date={date}
                    session={data.session}
                    status={data.attendance[s.id]}
                    cycle={view.lastCycle[s.id]}
                    dotTips={dotTips(view.lastCycle[s.id], s.carry_in, data.units[s.id])}
                    reportSent={view.lastCycle[s.id] ? data.sentReports.has(view.lastCycle[s.id].id) : false}
                    makeups={data.makeups.filter((m) => m.student_id === s.id)}
                    missedStatus={data.missedStatus}
                    busy={busy}
                    onStatus={(st) => setOne(s.id, st)}
                    pay={isTeacher && view.payCycle[s.id] ? { cycle: view.payCycle[s.id], paid: data.paid[view.payCycle[s.id].id] === true } : null}
                    run={run}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div className="note">
            출석과 결석은 회차에 포함되고, 휴강만 빠져요. 보강은 반 전체로 잡거나 학생별로 체크하고 날짜를 고를 수 있어요. 잡힌 보강은 해당 학생·학부모 화면에 보여요. 초등 반은 10회차, 중등 반은 8회차를 채우면 총평 대상으로 넘어가요.
            휴강을 대신한 보강은 [보강 완료]를 누를 때 회차에 들어가요. 추가 보강은 [회차에 포함]을 체크한 것만 보강 완료 때 회차에 들어가요.
            처음 등록할 때는 회차 진행의 점을 눌러 학생마다 지금 몇 회차인지 맞춰 주세요. 그다음부터는 수업 진행을 누를 때마다 각자의 횟수에서 이어서 세요.
          </div>
        </>
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}

// 회차 점에 마우스를 올렸을 때 보일 날짜: 지금 회차에 든 수업·보강을 회차 계산과 같은 순서로 모은다.
// 지금 회차는 학생의 마지막 묶음(비어 있는 다음 회차는 빼고)이라, 그 묶음 시작일 이후 것 중 뒤에서 counted개가 곧 그 회차의 것이다.
async function loadUnits(students, cycles) {
  const last = {};
  for (const c of cycles) if (c.counted > 0 || !last[c.student_id]) last[c.student_id] = c;
  const firsts = Object.values(last).map((c) => c.first_date).filter(Boolean).sort();
  const out = Object.fromEntries(students.map((s) => [s.id, []]));
  if (firsts.length === 0) return out;
  const from = firsts[0];
  const ids = students.map((s) => s.id);
  const [at, mk] = await Promise.all([
    supabase.from('attendance').select('student_id, session_id, status, sessions!inner(date)')
      .in('student_id', ids).in('status', ['present', 'absent']).gte('sessions.date', from),
    supabase.from('makeups').select('id, student_id, date, missed_session_id, counts')
      .in('student_id', ids).eq('status', 'done').gte('date', from),
  ]);
  if (at.error || mk.error) return null;
  const missedIds = [...new Set(mk.data.map((m) => m.missed_session_id).filter(Boolean))];
  let canceled = new Set();
  if (missedIds.length) {
    const ma = await supabase.from('attendance').select('session_id, student_id')
      .in('session_id', missedIds).in('student_id', ids).eq('status', 'canceled');
    if (ma.error) return null;
    canceled = new Set(ma.data.map((a) => `${a.session_id}:${a.student_id}`));
  }
  const all = [
    ...at.data.map((a) => ({ sid: a.student_id, d: a.sessions.date, k: 0, ref: a.session_id, label: a.status === 'present' ? '출석' : '결석' })),
    ...mk.data
      .filter((m) => (m.missed_session_id ? canceled.has(`${m.missed_session_id}:${m.student_id}`) : m.counts))
      .map((m) => ({ sid: m.student_id, d: m.date, k: 1, ref: m.id, label: m.missed_session_id ? '보강' : '추가 보강' })),
  ].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.k - b.k || (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0)));
  for (const u of all) out[u.sid]?.push(u);
  return out;
}

function dotTips(cycle, carryIn, units = []) {
  if (!cycle) return [];
  const carry = cycle.seq === 1 ? Math.min(carryIn ?? 0, cycle.counted) : 0;
  const fromApp = Math.max(cycle.counted - carry, 0);
  const mine = units.slice(Math.max(units.length - fromApp, 0));
  return Array.from({ length: cycle.length }, (_, i) => {
    if (i >= cycle.counted) return '아직 안 함';
    if (i < carry) return '앱 쓰기 전 회차';
    const u = mine[i - carry];
    return u ? `${dayShort(u.d)} ${u.label}` : '날짜 기록 없음';
  });
}

function Head({ date, setDate }) {
  return (
    <div className="page-head-row">
      <div className="page-head">
        <div className="sub">{longDate(date)}</div>
        <h1>출결</h1>
        <NotToday date={date} setDate={setDate} />
      </div>
      <div className="head-tools">
        <input type="date" className="date-pill" aria-label="날짜 바꾸기" value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)} />
        <div className="tag-pill">선생님 · 조교 공용 화면</div>
      </div>
    </div>
  );
}

function StudentRow({ student, date, session, status, cycle, dotTips: tips, reportSent, makeups, missedStatus, busy, onStatus, run, pay }) {
  const own = session ? makeups.find((m) => m.missed_session_id === session.id && m.status !== 'missed') : null;
  const [checking, setChecking] = useState(false);
  const [addingExtra, setAddingExtra] = useState(false);
  const [ownTime, setOwnTime] = useState('');
  const [extraDate, setExtraDate] = useState('');
  const [extraTime, setExtraTime] = useState('');
  const [extraCounts, setExtraCounts] = useState(false);
  const canMakeup = status === 'absent' || status === 'canceled';
  const checked = Boolean(own) || checking;
  const due = makeups.filter((m) => m.status === 'scheduled' && m.date <= date);
  const upcoming = makeups.filter((m) => m.status === 'scheduled' && m.date > date && m.id !== own?.id);
  const missedLabel = (m) => {
    const st = missedStatus[`${m.missed_session_id}:${m.student_id}`];
    if (!m.missed_session_id) return '추가';
    return m.missed?.date ? `${shortDate(m.missed.date)} ${st === 'absent' ? '결석' : '휴강'}분` : '보강';
  };

  function closeExtra() { setAddingExtra(false); setExtraDate(''); setExtraTime(''); setExtraCounts(false); }
  const extraName = (m) => (m.counts ? '추가 보강(회차 포함)' : '추가 보강');

  async function addExtra() {
    if (!extraDate) return;
    const time = extraTime || null;
    if (makeups.some((m) => !m.missed_session_id && m.status === 'scheduled' && m.date === extraDate && hhmm(m.time) === hhmm(time))) {
      closeExtra();
      return;
    }
    const r = await run(
      supabase.from('makeups').insert({ student_id: student.id, date: extraDate, time, counts: extraCounts }),
      `${student.name} 학생 ${monthDay(extraDate)}${atTime(time)} 추가 보강을 잡았어요.${extraCounts ? ' (회차 포함)' : ''}`,
    );
    if (r.ok) closeExtra();
  }

  function cancelExtra(m) {
    if (!window.confirm(`${student.name} 학생의 ${monthDay(m.date)}${atTime(m.time)} 추가 보강을 취소할까요?`)) return;
    run(supabase.from('makeups').delete().eq('id', m.id), '추가 보강을 취소했어요.');
  }

  async function changeOwnDate(value) {
    if (!value) return;
    if (own) {
      if (own.status === 'scheduled' && own.date !== value) {
        await run(supabase.from('makeups').update({ date: value }).eq('id', own.id), `${monthDay(value)}로 보강 날짜를 바꿨어요.`);
      }
    } else {
      const r = await run(
        supabase.from('makeups').insert({ student_id: student.id, missed_session_id: session.id, date: value, time: ownTime || null }),
        `${student.name} 학생 ${monthDay(value)}${atTime(ownTime)} 보강을 잡았어요.`,
      );
      if (r.ok) { setChecking(false); setOwnTime(''); }
    }
  }

  // 보강 시간은 선택. 보강이 잡혀 있으면 바로 바꾸고, 아직이면 날짜 고를 때 같이 저장
  function changeOwnTime(value) {
    if (!own) { setOwnTime(value); return; }
    if (own.status !== 'scheduled' || hhmm(own.time) === value) return;
    run(
      supabase.from('makeups').update({ time: value || null }).eq('id', own.id),
      value ? `보강 시간을 ${value}로 바꿨어요.` : '보강 시간을 지웠어요.',
    );
  }

  function toggleCheck(on) {
    if (on) { setChecking(true); return; }
    setChecking(false);
    if (own && own.status === 'scheduled' && window.confirm(`${student.name} 학생의 ${monthDay(own.date)} 보강을 취소할까요?`)) {
      run(supabase.from('makeups').delete().eq('id', own.id), '보강을 취소했어요.');
    }
  }

  // 상태 칸
  let chip = <span className="plain">진행 중</span>;
  if (cycle && cycle.counted >= cycle.length) {
    chip = reportSent ? <span className="plain">총평 보냄</span> : <span className="chip blue">총평 대상</span>;
  } else if (status === 'canceled') {
    chip = <span className="chip gray">개인 휴강</span>;
  } else if (status === 'absent') {
    chip = <span className="chip orange">{own ? '결석 · 보강 예정' : '결석'}</span>;
  }

  return (
    <tr>
      <th scope="row">{student.name}</th>
      <td>
        <div className="seg3" aria-label={`${student.name} 오늘 출결`}>
          {['present', 'absent', 'canceled'].map((st) => (
            <button key={st} className={status === st ? `on ${st}` : ''} disabled={!session || busy}
              onClick={() => onStatus(st)}>{STATUS_LABEL[st]}</button>
          ))}
        </div>
      </td>
      <td>
        <div className="makeup-cell">
          {own?.status === 'done' ? (
            <span className="sub13">{monthDay(own.date)}{atTime(own.time)} 보강 완료</span>
          ) : (
            <div className="makeup-line">
              <label className={`check${checked ? ' on' : ''}`}>
                <input type="checkbox" checked={checked} disabled={!canMakeup || busy}
                  onChange={(e) => toggleCheck(e.target.checked)} />보강
              </label>
              {checked && (
                <>
                  <input type="date" className={`date-sm${own ? ' set' : ''}`} aria-label="보강 날짜"
                    value={own?.date ?? ''} min={date} onChange={(e) => changeOwnDate(e.target.value)} />
                  <input type="time" className={`date-sm${own?.time ? ' set' : ''}`} aria-label="보강 시간 (선택)"
                    value={own ? hhmm(own.time) : ownTime} onChange={(e) => changeOwnTime(e.target.value)} />
                </>
              )}
            </div>
          )}
          {due.map((m) => (
            <div key={m.id} className="due">
              <span>{monthDay(m.date)}{atTime(m.time)} {m.missed_session_id ? `보강 · ${missedLabel(m)}` : extraName(m)}</span>
              <div className="row-actions">
                <button className="btn sm paid" disabled={busy}
                  onClick={() => run(supabase.from('makeups').update({ status: 'done' }).eq('id', m.id), '보강 완료로 체크했어요.')}>보강 완료</button>
                <button className="btn sm ghost" disabled={busy}
                  onClick={() => window.confirm('못 온 보강으로 처리할까요? 홈의 보강 일정 카드가 사라져요.') &&
                    run(supabase.from('makeups').update({ status: 'missed' }).eq('id', m.id), '못 온 보강으로 처리했어요.')}>못 옴</button>
              </div>
            </div>
          ))}
          {upcoming.map((m) => (
            <div key={m.id} className="sub12 upcoming-line">
              {monthDay(m.date)}{atTime(m.time)} {m.missed_session_id ? `보강 예정 · ${missedLabel(m)}` : `${extraName(m)} 예정`}
              {!m.missed_session_id && (
                <button className="link-btn" disabled={busy} onClick={() => cancelExtra(m)}>취소</button>
              )}
            </div>
          ))}
          {addingExtra ? (
            <div className="makeup-line wrap">
              <input type="date" className="date-sm" aria-label={`${student.name} 추가 보강 날짜`} autoFocus
                value={extraDate} onChange={(e) => setExtraDate(e.target.value)} />
              <input type="time" className="date-sm" aria-label={`${student.name} 추가 보강 시간 (선택)`}
                value={extraTime} onChange={(e) => setExtraTime(e.target.value)} />
              <label className={`check${extraCounts ? ' on' : ''}`}>
                <input type="checkbox" checked={extraCounts} onChange={(e) => setExtraCounts(e.target.checked)} />회차에 포함
              </label>
              <button className="btn sm outline-blue" disabled={busy || !extraDate} onClick={addExtra}>잡기</button>
              <button className="link-btn" onClick={closeExtra}>닫기</button>
            </div>
          ) : (
            <button className="link-btn" disabled={busy} onClick={() => setAddingExtra(true)}>+ 추가 보강</button>
          )}
        </div>
      </td>
      <td>
        {cycle ? (
          <div className="dots-wrap">
            {cycle.seq === 1 && !reportSent ? (
              <div className="dots editable">
                {Array.from({ length: cycle.length }, (_, i) => {
                  const filled = i < Math.min(cycle.counted, cycle.length);
                  // 마지막으로 채워진 점을 다시 누르면 하나 줄인다
                  const target = i + 1 === cycle.counted ? i : i + 1;
                  return (
                    <button key={i} className={filled ? 'on' : ''} disabled={busy} data-tip={tips[i]}
                      aria-label={`${student.name} ${i + 1}번째: ${tips[i]}. 눌러서 지금 ${target}회차로 맞추기`}
                      onClick={() => run(
                        supabase.rpc('set_carry_in', { p_student_id: student.id, p_position: target }),
                        `${student.name} 학생을 ${target}/${cycle.length}회로 맞췄어요.`,
                      )} />
                  );
                })}
              </div>
            ) : (
              <div className="dots">
                {Array.from({ length: cycle.length }, (_, i) => (
                  <span key={i} className={i < Math.min(cycle.counted, cycle.length) ? 'on' : ''} data-tip={tips[i]} />
                ))}
              </div>
            )}
            <b>{Math.min(cycle.counted, cycle.length)} / {cycle.length}</b>
          </div>
        ) : '—'}
      </td>
      <td>{chip}</td>
      {pay && <PayCell student={student} pay={pay} busy={busy} run={run} />}
    </tr>
  );
}

// 오늘이 아닌 날짜를 보고 있으면 눈에 띄게 알린다(지난 날짜에 잘못 찍는 일 막기)
export function NotToday({ date, setDate }) {
  const today = toISODate(new Date());
  if (date === today) return null;
  return (
    <div className="date-warn" role="status">
      오늘이 아닌 <b>{dayShort(date)}</b> 기록을 보고 있어요.
      <button className="link-btn" onClick={() => setDate(today)}>오늘로 가기</button>
    </div>
  );
}

// 결제 칸(선생님만): 회차를 다 채우면 다음 회차가 생기면서 [결제 필요]. 누르면 결제 완료(반 관리와 같은 표시).
function PayCell({ student, pay, busy, run }) {
  const { cycle, paid } = pay;
  const due = !paid && cycle.seq > 1; // 앱에서 한 회차를 넘긴 학생의 새 회차
  function toggle() {
    if (paid && !window.confirm(`${student.name} 학생의 ${cycleRange(cycle)} 결제 완료를 취소할까요?`)) return;
    run(
      supabase.from('cycle_payments').upsert({ cycle_id: cycle.id, paid: !paid, updated_at: new Date().toISOString() }),
      paid ? `${student.name} 미결제로 바꿨어요.` : `${student.name} 결제 완료로 바꿨어요.`,
    );
  }
  return (
    <td>
      <div className="pay-cell">
        <button className={`btn sm ${paid ? 'paid' : due ? 'due' : 'unpaid'}`} aria-pressed={paid} disabled={busy} onClick={toggle}>
          {paid ? '결제 완료' : due ? '결제 필요' : '미결제'}
        </button>
        <span className="cell-sub">{cycleRange(cycle)}</span>
      </div>
    </td>
  );
}
