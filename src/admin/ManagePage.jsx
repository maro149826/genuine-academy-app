// 기준 시안: genuine-design/04_선생님_학생반관리.html
// 시안과 다른 점: 가입 승인 대기 대신 선생님이 학생을 직접 추가(학생 추가 칸).
//   전용 링크를 학생용·학부모용으로 나눔(총평은 학부모 링크로만).
// 시안에 더한 것: 결제 열(선생님만, 진행 중인 회차 기준), 퇴원한 학생 목록과 삭제.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { cycleRange, digits, errorText, formatPhone, isPhone, monthDay } from '../lib/format';
import { useToast } from '../lib/useToast';

const linkUrl = (token) => `${window.location.origin}/s#${token}`;
const LINK_LABEL = { parent: '학부모 링크', student: '학생 링크' };

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt('아래 링크를 복사해 주세요.', text);
    return false;
  }
}

// 한 회차(초등 10회 · 중고등 8회) 수강료. 한 회차를 한 달로 보고 예상 월 매출을 낸다.
const FEE = { 초: 240000, 중: 300000, 고: 350000 };
const manwon = (won) => `${(won / 10000).toLocaleString('ko-KR')}만원`;

// 1000줄이 넘어도 다 받아 오기(Supabase는 한 번에 1000줄까지 준다)
async function fetchAll(make) {
  const size = 1000;
  const rows = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await make().range(from, from + size - 1);
    if (error) return { data: null, error };
    rows.push(...data);
    if (data.length < size) return { data: rows, error: null };
  }
}

export default function ManagePage() {
  const [classes, setClasses] = useState([]);
  const [students, setStudents] = useState([]);
  const [cycles, setCycles] = useState({}); // student_id → 진행 중(마지막) 회차
  const [payments, setPayments] = useState({}); // cycle_id → paid
  const [paidThisMonth, setPaidThisMonth] = useState([]); // 이번 달에 결제 완료로 바꾼 것들의 student_id
  const [selected, setSelected] = useState(null); // class id | 'new'
  const [loaded, setLoaded] = useState(false);
  const [toast, showToast] = useToast();

  const load = useCallback(async () => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const [c, s, cy, p] = await Promise.all([
      supabase.from('classes').select('id, name, schedule, cycle_length').order('name'),
      supabase.from('students').select('id, name, phone, parent_phone, class_id, status, created_at, withdrawn_at').order('name'),
      fetchAll(() => supabase.from('cycles').select('id, student_id, seq, start_no, length, counted').order('seq').order('id')),
      fetchAll(() => supabase.from('cycle_payments').select('cycle_id, paid, updated_at').order('cycle_id')),
    ]);
    const err = c.error || s.error || cy.error || p.error;
    if (err) {
      showToast('불러오지 못했어요. 새로고침해 주세요.');
      return;
    }
    setClasses(c.data);
    setStudents(s.data);
    const last = {};
    for (const row of cy.data) last[row.student_id] = row; // seq 오름차순 → 마지막이 남음
    setCycles(last);
    setPayments(Object.fromEntries(p.data.map((r) => [r.cycle_id, r.paid])));
    const owner = Object.fromEntries(cy.data.map((row) => [row.id, row.student_id]));
    setPaidThisMonth(p.data.filter((r) => r.paid && r.updated_at >= monthStart).map((r) => owner[r.cycle_id]).filter(Boolean));
    setSelected((cur) => cur ?? c.data[0]?.id ?? 'new');
    setLoaded(true);
  }, [showToast]);

  useEffect(() => { load(); }, [load]);

  const approved = students.filter((s) => s.status === 'approved');
  const countByClass = useMemo(() => {
    const m = {};
    for (const s of approved) m[s.class_id] = (m[s.class_id] ?? 0) + 1;
    return m;
  }, [approved]);
  // 학년별 인원: 반 이름 첫 글자(초·중·고)로 나눈다
  const byLevel = useMemo(() => {
    const m = { 초: 0, 중: 0, 고: 0, 기타: 0 };
    const nameOf = Object.fromEntries(classes.map((c) => [c.id, c.name]));
    for (const s of approved) {
      const k = (nameOf[s.class_id] ?? '')[0];
      m[k in m ? k : '기타'] += 1;
    }
    return m;
  }, [approved, classes]);
  // 이번 달 실제 매출: 이번 달에 [결제 완료]로 바꾼 회차마다 그 학생 반의 수강료
  const actual = useMemo(() => {
    const levelOf = Object.fromEntries(classes.map((c) => [c.id, (c.name ?? '')[0]]));
    const byId = Object.fromEntries(students.map((s) => [s.id, s]));
    let won = 0;
    for (const sid of paidThisMonth) won += FEE[levelOf[byId[sid]?.class_id]] ?? 0;
    return { won, count: paidThisMonth.length };
  }, [classes, students, paidThisMonth]);

  const current = classes.find((c) => c.id === selected);
  const roster = approved.filter((s) => s.class_id === selected);
  const withdrawn = students.filter((s) => s.status === 'withdrawn' && s.class_id === selected);

  async function run(promise, okText) {
    const { data, error } = await promise;
    if (error) {
      showToast(errorText(error));
      return { ok: false };
    }
    if (okText) showToast(okText);
    await load();
    return { ok: true, data };
  }

  if (!loaded) return <div className="placeholder"><p>불러오는 중…</p></div>;

  return (
    <>
      <div className="page-head">
        <div className="sub">반 {classes.length}개 · 학생 {approved.length}명</div>
        <h1>학생 · 반 관리</h1>
      </div>

      <div className="headcount">
        <div className="headcount-total">
          <span>총 재원생</span>
          <b>{approved.length}명</b>
        </div>
        {[['초', '초등'], ['중', '중등'], ['고', '고등'], ['기타', '기타']].map(([k, label]) => (
          (k !== '기타' || byLevel[k] > 0) && (
            <div key={k} className="headcount-item">
              <span>{label}</span>
              <b>{byLevel[k]}명</b>
              {FEE[k] && <small>{manwon(byLevel[k] * FEE[k])}</small>}
            </div>
          )
        ))}
        <div className="headcount-revenue">
          <span>예상 월 매출</span>
          <b>{manwon(['초', '중', '고'].reduce((sum, k) => sum + byLevel[k] * FEE[k], 0))}</b>
          <small>초등 24만 · 중등 30만 · 고등 35만 원 기준{byLevel['기타'] > 0 ? ' (기타 반 제외)' : ''}</small>
        </div>
        <div className="headcount-actual">
          <span>{new Date().getMonth() + 1}월 실제 매출</span>
          <b>{manwon(actual.won)}</b>
          <small>이번 달 결제 완료 {actual.count}건 · 매달 1일에 0부터</small>
        </div>
      </div>

      <div className="manage-cols">
        <section className="class-list">
          <div className="section-label">반</div>
          {classes.map((c) => (
            <button key={c.id} className={`class-card${c.id === selected ? ' active' : ''}`} onClick={() => setSelected(c.id)}>
              <b>{c.name}</b>
              <span>{[c.schedule, `${c.cycle_length}회차 기준`, `${countByClass[c.id] ?? 0}명`].filter(Boolean).join(' · ')}</span>
            </button>
          ))}
          <button className="add-class" onClick={() => setSelected('new')}>+ 반 만들기</button>
        </section>

        <section className="class-detail">
          {selected === 'new' ? (
            <ClassForm
              key="new"
              onCreate={async (values) => {
                const r = await run(supabase.from('classes').insert(values).select('id').single(), '반을 만들었어요.');
                if (r.ok) setSelected(r.data.id);
              }}
            />
          ) : current ? (
            <>
              <ClassForm
                key={current.id}
                klass={current}
                onSave={(patch) => {
                  if ('cycle_length' in patch && roster.length > 0 &&
                      !window.confirm(`회차 기준을 ${patch.cycle_length}회로 바꿀까요? 이 반 학생들의 진행 중인 회차에 바로 적용돼요.`)) {
                    return;
                  }
                  run(supabase.from('classes').update(patch).eq('id', current.id), '저장했어요.');
                }}
              />

              <AddStudent
                klass={current}
                onAdd={async (values) => {
                  const r = await run(supabase.rpc('add_student', { p_class_id: current.id, ...values }));
                  if (!r.ok) return false;
                  showToast(`${values.p_name} 학생을 추가했어요. 아래 표에서 학생 링크와 학부모 링크를 복사해 보내 주세요.`);
                  return true;
                }}
              />

              <div className="table-wrap">
                <table className="t roster-t">
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: '14%' }}>이름</th>
                      <th scope="col" style={{ width: '18%' }}>학부모 연락처 (직접 입력)</th>
                      <th scope="col" style={{ width: '24%' }}>전용 링크</th>
                      <th scope="col" style={{ width: '16%' }}>결제</th>
                      <th scope="col" style={{ width: '28%' }}>관리</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roster.length === 0 && (
                      <tr><td colSpan={5} className="empty">아직 이 반에 학생이 없어요.</td></tr>
                    )}
                    {roster.map((s) => (
                      <StudentRow
                        key={s.id}
                        student={s}
                        classes={classes}
                        cycle={cycles[s.id]}
                        paid={cycles[s.id] ? payments[cycles[s.id].id] === true : false}
                        run={run}
                        showToast={showToast}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="note">
                학생을 추가하면 학생 링크와 학부모 링크가 따로 만들어져요. 총평은 학부모 링크로만 보여요. 한쪽 링크를 새로 만들면 그쪽 예전 링크만 바로 막혀요. 퇴원 처리하면 학생 앱과 학부모 링크가 모두 막히고, 기록은 남아요.
              </div>

              {withdrawn.length > 0 && (
                <WithdrawnList students={withdrawn} run={run} />
              )}

              <DeleteClass klass={current} enrolled={roster.length} withdrawn={withdrawn.length}
                onDeleted={async (text) => { setSelected(null); showToast(text); await load(); }}
                onError={(error) => showToast(errorText(error))} />
            </>
          ) : null}
        </section>
      </div>

      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}

function AddStudent({ klass, onAdd }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const badPhone = phone !== '' && !isPhone(phone);
  const badParent = parentPhone !== '' && !isPhone(parentPhone);

  async function submit(e) {
    e.preventDefault();
    if (!name.trim() || badPhone || badParent) return;
    setBusy(true);
    const ok = await onAdd({ p_name: name.trim(), p_phone: digits(phone) || null, p_parent_phone: digits(parentPhone) || null });
    setBusy(false);
    if (ok) { setName(''); setPhone(''); setParentPhone(''); }
  }

  return (
    <form className="card class-form" onSubmit={submit}>
      <label className="field">{klass.name}에 학생 추가 · 이름
        <input className="input" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">학생 번호 (선택)
        <input className={`input${badPhone ? ' invalid' : ''}`} value={phone} inputMode="tel" placeholder="010-0000-0000" onChange={(e) => setPhone(e.target.value)} />
      </label>
      <label className="field">학부모 연락처 (선택)
        <input className={`input${badParent ? ' invalid' : ''}`} value={parentPhone} inputMode="tel" placeholder="010-0000-0000" onChange={(e) => setParentPhone(e.target.value)} />
      </label>
      <button className="btn primary" style={{ height: 44 }} disabled={!name.trim() || badPhone || badParent || busy}>추가</button>
    </form>
  );
}

function ClassForm({ klass, onSave, onCreate }) {
  const [name, setName] = useState(klass?.name ?? '');
  const [schedule, setSchedule] = useState(klass?.schedule ?? '');
  const [length, setLength] = useState(klass?.cycle_length ?? 8);
  const isNew = !klass;

  const saveText = (field, value) => {
    if (isNew) return;
    const v = value.trim();
    if (field === 'name' && !v) { setName(klass.name); return; }
    if (v !== klass[field]) onSave({ [field]: v });
  };

  return (
    <div className="card class-form">
      <label className="field">반 이름
        <input className="input" value={name} placeholder="예: 중2 B반"
          onChange={(e) => setName(e.target.value)} onBlur={() => saveText('name', name)} />
      </label>
      <label className="field">수업 시간
        <input className="input" value={schedule} placeholder="예: 화·목 6:00"
          onChange={(e) => setSchedule(e.target.value)} onBlur={() => saveText('schedule', schedule)} />
      </label>
      <div className="field">결제 회차 기준
        <div className="seg">
          {[8, 10].map((n) => (
            <button key={n} className={length === n ? 'on' : ''} onClick={() => {
              if (n === length) return;
              if (isNew) setLength(n);
              else onSave({ cycle_length: n });
            }}>{n}회</button>
          ))}
        </div>
      </div>
      {isNew && (
        <button className="btn primary" disabled={!name.trim()}
          onClick={() => onCreate({ name: name.trim(), schedule: schedule.trim(), cycle_length: length })}>
          반 만들기
        </button>
      )}
    </div>
  );
}

function StudentRow({ student, classes, cycle, paid, run, showToast }) {
  const [parentPhone, setParentPhone] = useState(formatPhone(student.parent_phone ?? ''));
  const [moving, setMoving] = useState(false);
  const [target, setTarget] = useState('');
  const invalid = parentPhone !== '' && !isPhone(parentPhone);

  async function saveParentPhone() {
    const d = digits(parentPhone);
    if (d === (student.parent_phone ?? '')) return;
    if (d !== '' && !isPhone(d)) { showToast('전화번호를 다시 확인해 주세요.'); return; }
    await run(supabase.from('students').update({ parent_phone: d || null }).eq('id', student.id), '학부모 연락처를 저장했어요.');
  }

  async function copyLink(role) {
    const { data, error } = await supabase.from('student_links').select('token')
      .eq('student_id', student.id).eq('role', role).maybeSingle();
    if (error || !data) { showToast('링크가 없어요. 새로 만들기를 눌러 주세요.'); return; }
    if (await copyText(linkUrl(data.token))) showToast(`${student.name} ${LINK_LABEL[role]}를 복사했어요.`);
  }

  async function regenerate(role) {
    if (!window.confirm(`${student.name} ${LINK_LABEL[role]}를 새로 만들까요? 예전 ${LINK_LABEL[role]}는 바로 막혀요.`)) return;
    const r = await run(supabase.rpc('regenerate_link', { p_student_id: student.id, p_role: role }));
    if (r.ok && await copyText(linkUrl(r.data))) showToast(`새 ${LINK_LABEL[role]}를 복사했어요.`);
  }

  return (
    <tr>
      <th scope="row">{student.name}{student.phone && <span className="cell-sub">{formatPhone(student.phone)}</span>}</th>
      <td>
        <input className={`input sm${invalid ? ' invalid' : ''}`} aria-label="학부모 연락처" placeholder="010-0000-0000"
          value={parentPhone} inputMode="tel"
          onChange={(e) => setParentPhone(e.target.value)} onBlur={saveParentPhone} />
      </td>
      <td>
        <div className="link-rows">
          {['parent', 'student'].map((role) => (
            <div key={role} className="row-actions">
              <span className="link-role">{role === 'parent' ? '학부모' : '학생'}</span>
              <button className="btn sm" onClick={() => copyLink(role)}>링크 복사</button>
              <button className="btn sm ghost" onClick={() => regenerate(role)}>새로 만들기</button>
            </div>
          ))}
        </div>
      </td>
      <td>
        {cycle ? (
          <>
            <button
              className={`btn sm ${paid ? 'paid' : 'unpaid'}`}
              aria-pressed={paid}
              onClick={() => run(
                supabase.from('cycle_payments').upsert({ cycle_id: cycle.id, paid: !paid, updated_at: new Date().toISOString() }),
                paid ? '미결제로 바꿨어요.' : '결제 완료로 바꿨어요.',
              )}
            >{paid ? '결제 완료' : '미결제'}</button>
            <span className="cell-sub">{cycleRange(cycle)} · {cycle.counted}/{cycle.length}</span>
          </>
        ) : '—'}
      </td>
      <td>
        {moving ? (
          <div className="row-actions">
            <select className={`select${target ? '' : ' placeholder'}`} style={{ height: 36 }} value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">옮길 반</option>
              {classes.filter((c) => c.id !== student.class_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <button className="btn sm" disabled={!target} onClick={async () => {
              const to = classes.find((c) => c.id === target);
              const r = await run(supabase.from('students').update({ class_id: target }).eq('id', student.id), `${to.name}으로 옮겼어요. 진행 중인 회차는 그대로 이어져요.`);
              if (r.ok) setMoving(false);
            }}>옮기기</button>
            <button className="btn sm ghost" onClick={() => { setMoving(false); setTarget(''); }}>취소</button>
          </div>
        ) : (
          <div className="row-actions">
            <Link className="btn sm" to={`/admin/counsel?name=${encodeURIComponent(student.name)}`}>상담</Link>
            <button className="btn sm" onClick={() => setMoving(true)} disabled={classes.length < 2}>반 옮기기</button>
            <button className="btn sm warn" onClick={() => {
              if (window.confirm(`${student.name} 학생을 퇴원 처리할까요? 학생 앱과 학부모 링크가 모두 막히고, 기록은 남아요.`)) {
                run(supabase.rpc('withdraw_student', { p_student_id: student.id }), '퇴원 처리했어요.');
              }
            }}>퇴원 처리</button>
          </div>
        )}
      </td>
    </tr>
  );
}

function WithdrawnList({ students, run }) {
  return (
    <div className="table-wrap">
      <table className="t">
        <thead>
          <tr>
            <th scope="col" style={{ width: '30%' }}>퇴원한 학생</th>
            <th scope="col" style={{ width: '40%' }}>퇴원일</th>
            <th scope="col" style={{ width: '30%' }}>관리</th>
          </tr>
        </thead>
        <tbody>
          {students.map((s) => (
            <tr key={s.id}>
              <th scope="row">{s.name}</th>
              <td>{s.withdrawn_at ? monthDay(s.withdrawn_at) : '—'}</td>
              <td>
                <button className="btn sm warn" onClick={() => {
                  if (window.confirm(`${s.name} 학생을 삭제할까요? 출결·수업 기록·총평이 모두 지워지고 되돌릴 수 없어요.`)) {
                    run(supabase.from('students').delete().eq('id', s.id), '삭제했어요.');
                  }
                }}>삭제</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// 반 삭제: 재원생이 없는 반만. 반 이름을 한 번 더 적어야 지워진다.
function DeleteClass({ klass, enrolled, withdrawn, onDeleted, onError }) {
  const [busy, setBusy] = useState(false);

  async function remove() {
    const lines = [
      `${klass.name} 반을 지울까요? 되돌릴 수 없어요.`,
      '이 반의 수업 기록(진도·숙제·출결)이 모두 지워져요.',
      enrolled > 0 ? `재원생 ${enrolled}명도 같이 지워지고, 학생·학부모 링크도 더 이상 열리지 않아요.` : null,
      withdrawn > 0 ? `퇴원생 ${withdrawn}명도 같이 지워져요.` : null,
      enrolled + withdrawn > 0 ? '지워지는 학생들의 회차·총평·결제 표시도 모두 사라져요.' : null,
      '상담 일지는 지우지 않아요.',
      '',
      '지우려면 반 이름을 똑같이 적어 주세요.',
    ].filter((l) => l !== null);
    const typed = window.prompt(lines.join('\n'));
    if (typed === null) return;
    if (typed.trim() !== klass.name) { window.alert('반 이름이 달라서 지우지 않았어요.'); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc('delete_class', { p_class_id: klass.id });
    setBusy(false);
    if (error) { onError(error); return; }
    onDeleted(`${klass.name} 반을 지웠어요.${data?.students ? ` (학생 ${data.students}명 포함)` : ''}`);
  }

  return (
    <div className="delete-class">
      <button className="btn sm warn" disabled={busy} onClick={remove}>반 삭제</button>
      <span className="sub12">반과 그 반 학생·기록이 모두 지워져요. 남길 학생은 먼저 다른 반으로 옮겨 주세요.</span>
    </div>
  );
}
