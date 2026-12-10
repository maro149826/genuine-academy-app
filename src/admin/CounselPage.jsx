// 상담 일정·상담 일지 (선생님만). 시안이 없는 화면이라 다른 선생님 화면과 같은 모양으로 만든다.
// 일지를 안 적은 오늘 이후 상담 → "다가오는 상담", 나머지 → "상담 일지".
// 신규 상담: 아직 등록 안 한 학생. 이름·연락처·학년/학교를 적고, 등록하면 학생에게 연결할 수 있다.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { digits, errorText, formatPhone, longToday, shortDate, toISODate } from '../lib/format';
import { useToast } from '../lib/useToast';

const hhmm = (t) => (t ? t.slice(0, 5) : '');

function dayWord(iso, today) {
  if (iso === today) return '오늘';
  const t = new Date(`${today}T00:00:00`);
  t.setDate(t.getDate() + 1);
  if (iso === toISODate(t)) return '내일';
  return null;
}

export default function CounselPage() {
  const [params, setParams] = useSearchParams();
  const filter = params.get('student') ?? '';
  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState({});
  const [items, setItems] = useState(null);
  const [toast, showToast] = useToast();
  const today = toISODate(new Date());

  const load = useCallback(async () => {
    const [s, c, k] = await Promise.all([
      supabase.from('students').select('id, name, class_id, status').order('name'),
      supabase.from('classes').select('id, name').order('name'),
      supabase.from('counselings').select('id, student_id, date, time, note, prospect_name, prospect_phone, prospect_school').order('date').order('time', { nullsFirst: true }),
    ]);
    if (s.error || c.error || k.error) {
      showToast(errorText(s.error || c.error || k.error));
      setItems([]);
      return;
    }
    setStudents(s.data);
    setClasses(Object.fromEntries(c.data.map((x) => [x.id, x.name])));
    setItems(k.data);
  }, [showToast]);

  useEffect(() => { load(); }, [load]);

  const byId = useMemo(() => Object.fromEntries(students.map((s) => [s.id, s])), [students]);
  const who = (k) => {
    const s = byId[k.student_id];
    if (!s) return [k.prospect_name, '신규 상담', k.prospect_school].filter(Boolean).join(' · ');
    return [s.name, s.status === 'approved' ? classes[s.class_id] : '퇴원', k.prospect_name ? '신규 상담에서 등록' : null].filter(Boolean).join(' · ');
  };

  const shown = (items ?? []).filter((k) => !filter || (filter === 'new' ? !k.student_id : k.student_id === filter));
  const upcoming = shown.filter((k) => !k.note && k.date >= today);
  const logs = shown.filter((k) => k.note || k.date < today).reverse();

  async function run(query, done) {
    const { error } = await query;
    if (error) { showToast(errorText(error)); return false; }
    if (done) showToast(done);
    await load();
    return true;
  }

  return (
    <>
      <div className="page-head-row">
        <div className="page-head">
          <div className="sub">{longToday()}</div>
          <h1>상담</h1>
        </div>
        <div className="head-tools">
          <StudentSelect students={students} classes={classes} value={filter} allLabel="전체 상담" withNew
            onChange={(v) => setParams(v ? { student: v } : {}, { replace: true })} />
        </div>
      </div>

      <div className="manage-cols">
        <section className="counsel-left">
          <NewCounsel students={students} classes={classes} defaultStudent={filter} today={today}
            onSave={(row, done) => run(supabase.from('counselings').insert(row), done)} />
        </section>

        <section className="counsel-right">
          {items === null ? (
            <div className="placeholder"><p>불러오는 중…</p></div>
          ) : (
            <>
              <div className="section-label">다가오는 상담 · {upcoming.length}건</div>
              {upcoming.length === 0 && <div className="card note">잡혀 있는 상담이 없어요.</div>}
              {upcoming.map((k) => (
                <CounselItem key={k.id} k={k} who={who(k)} today={today} onRun={run} students={students} classes={classes} />
              ))}

              <div className="section-label" style={{ marginTop: 12 }}>상담 일지 · {logs.length}건</div>
              {logs.length === 0 && <div className="card note">아직 적은 상담 일지가 없어요.</div>}
              {logs.map((k) => (
                <CounselItem key={k.id} k={k} who={who(k)} today={today} onRun={run} students={students} classes={classes} />
              ))}
            </>
          )}
        </section>
      </div>

      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}

function StudentSelect({ students, classes, value, onChange, allLabel, id, withNew = false }) {
  const groups = {};
  for (const s of students) {
    const key = s.status === 'approved' ? (classes[s.class_id] ?? '반 없음') : '퇴원한 학생';
    (groups[key] ??= []).push(s);
  }
  const order = Object.keys(groups).sort((a, b) => (a === '퇴원한 학생') - (b === '퇴원한 학생') || a.localeCompare(b, 'ko'));
  return (
    <select id={id} className={`select${value ? '' : ' placeholder'}`} value={value} onChange={(e) => onChange(e.target.value)} aria-label="학생 고르기">
      <option value="">{allLabel}</option>
      {withNew && <option value="new">신규 상담만</option>}
      {order.map((g) => (
        <optgroup key={g} label={g}>
          {groups[g].map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

function NewCounsel({ students, classes, defaultStudent, today, onSave }) {
  const [kind, setKind] = useState('student'); // 'student' | 'new'
  const [student, setStudent] = useState(defaultStudent === 'new' ? '' : defaultStudent);
  const [pName, setPName] = useState('');
  const [pPhone, setPPhone] = useState('');
  const [pSchool, setPSchool] = useState('');
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (defaultStudent === 'new') setKind('new');
    else if (defaultStudent) { setKind('student'); setStudent(defaultStudent); }
  }, [defaultStudent]);

  const ready = kind === 'student' ? Boolean(student) : Boolean(pName.trim());

  async function save() {
    if (!ready) return;
    setBusy(true);
    const who = kind === 'student'
      ? { student_id: student }
      : { student_id: null, prospect_name: pName.trim(), prospect_phone: digits(pPhone) || null, prospect_school: pSchool.trim() || null };
    const ok = await onSave(
      { ...who, date, time: time || null, note: note.trim() || null },
      note.trim() ? '상담 일지를 저장했어요.' : '상담 일정을 잡았어요.',
    );
    setBusy(false);
    if (ok) { setTime(''); setNote(''); setPName(''); setPPhone(''); setPSchool(''); }
  }

  return (
    <div className="card stack12">
      <div className="t16">상담 잡기 · 일지 쓰기</div>
      <div className="seg2 counsel-kind" role="group" aria-label="상담 대상">
        <button className={kind === 'student' ? 'on yes' : ''} onClick={() => setKind('student')}>재원생</button>
        <button className={kind === 'new' ? 'on yes' : ''} onClick={() => setKind('new')}>신규 상담</button>
      </div>
      {kind === 'student' ? (
        <label className="field" htmlFor="c-student">학생
          <StudentSelect id="c-student" students={students.filter((s) => s.status === 'approved')} classes={classes}
            value={student} onChange={setStudent} allLabel="학생을 골라 주세요" />
        </label>
      ) : (
        <ProspectFields name={pName} phone={pPhone} school={pSchool}
          onChange={(p) => { if ('name' in p) setPName(p.name); if ('phone' in p) setPPhone(p.phone); if ('school' in p) setPSchool(p.school); }} />
      )}
      <div className="counsel-when">
        <label className="field">날짜<input type="date" className="input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <label className="field">시간 (선택)<input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></label>
      </div>
      <label className="field">상담 일지 (선택)
        <textarea className="input counsel-note" value={note} onChange={(e) => setNote(e.target.value)}
          placeholder="이미 한 상담이면 바로 적어 두세요. 비워 두면 일정만 잡혀요." />
      </label>
      <button className="btn primary" style={{ height: 44 }} disabled={!ready || busy} onClick={save}>
        {busy ? '저장 중…' : note.trim() ? '일지 저장' : '상담 잡기'}
      </button>
    </div>
  );
}

function CounselItem({ k, who, today, onRun, students, classes }) {
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(k.date);
  const [time, setTime] = useState(hhmm(k.time));
  const [note, setNote] = useState(k.note ?? '');
  const [pName, setPName] = useState(k.prospect_name ?? '');
  const [pPhone, setPPhone] = useState(formatPhone(k.prospect_phone ?? ''));
  const [pSchool, setPSchool] = useState(k.prospect_school ?? '');
  const [linkTo, setLinkTo] = useState('');
  const [busy, setBusy] = useState(false);
  const isNew = !k.student_id;
  const word = dayWord(k.date, today);
  const overdue = !k.note && k.date < today;

  function start() {
    setDate(k.date); setTime(hhmm(k.time)); setNote(k.note ?? '');
    setPName(k.prospect_name ?? ''); setPPhone(formatPhone(k.prospect_phone ?? '')); setPSchool(k.prospect_school ?? ''); setLinkTo('');
    setEditing(true);
  }

  async function save() {
    if (isNew && !pName.trim()) return;
    setBusy(true);
    const patch = { date, time: time || null, note: note.trim() || null };
    if (isNew) Object.assign(patch, { prospect_name: pName.trim(), prospect_phone: digits(pPhone) || null, prospect_school: pSchool.trim() || null });
    if (isNew && linkTo) patch.student_id = linkTo;
    const ok = await onRun(
      supabase.from('counselings').update(patch).eq('id', k.id),
      '저장했어요.',
    );
    setBusy(false);
    if (ok) setEditing(false);
  }

  function remove() {
    if (!window.confirm(`${shortDate(k.date)} ${who.split(' · ')[0]} 상담을 지울까요? 적은 일지도 같이 지워져요.`)) return;
    onRun(supabase.from('counselings').delete().eq('id', k.id), '상담을 지웠어요.');
  }

  return (
    <div className={`card counsel-item${word === '오늘' && !k.note ? ' today' : ''}`}>
      <div className="row-between wrap">
        <div className="stack2">
          <div className="t16">
            {word && <span className="counsel-day">{word}</span>}
            {shortDate(k.date)}{k.time ? ` ${hhmm(k.time)}` : ''}
          </div>
          <div className="sub13">{who}{isNew && k.prospect_phone ? ` · ${formatPhone(k.prospect_phone)}` : ''}</div>
        </div>
        {!editing && (
          <div className="head-tools">
            <button className="btn sm" onClick={start}>{k.note ? '고치기' : '일지 쓰기'}</button>
            <button className="btn sm ghost" onClick={remove}>지우기</button>
          </div>
        )}
      </div>

      {!editing && k.note && <div className="counsel-text">{k.note}</div>}
      {!editing && overdue && <div className="counsel-missing">상담 일지를 아직 안 적었어요.</div>}

      {editing && (
        <div className="stack12" style={{ marginTop: 14 }}>
          {isNew && (
            <>
              <ProspectFields name={pName} phone={pPhone} school={pSchool}
                onChange={(p) => { if ('name' in p) setPName(p.name); if ('phone' in p) setPPhone(p.phone); if ('school' in p) setPSchool(p.school); }} />
              <label className="field">등록했으면 학생과 연결 (선택)
                <StudentSelect students={students.filter((s) => s.status === 'approved')} classes={classes}
                  value={linkTo} onChange={setLinkTo} allLabel="연결 안 함" />
              </label>
            </>
          )}
          <div className="counsel-when">
            <label className="field">날짜<input type="date" className="input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
            <label className="field">시간 (선택)<input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></label>
          </div>
          <label className="field">상담 일지
            <textarea className="input counsel-note" value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
          </label>
          <div className="head-tools">
            <button className="btn primary" style={{ height: 40 }} disabled={busy || (isNew && !pName.trim())} onClick={save}>{busy ? '저장 중…' : '저장'}</button>
            <button className="btn sm ghost" onClick={() => setEditing(false)}>취소</button>
          </div>
        </div>
      )}
    </div>
  );
}

function ProspectFields({ name, phone, school, onChange }) {
  return (
    <>
      <label className="field">이름<input className="input" value={name} onChange={(e) => onChange({ name: e.target.value })} placeholder="상담 받을 학생 이름" /></label>
      <div className="counsel-when">
        <label className="field">연락처 (선택)<input className="input" inputMode="tel" value={phone}
          onChange={(e) => onChange({ phone: e.target.value })} onBlur={(e) => onChange({ phone: formatPhone(e.target.value) })} placeholder="010-0000-0000" /></label>
        <label className="field">학년 · 학교 (선택)<input className="input" value={school} onChange={(e) => onChange({ school: e.target.value })} placeholder="예: 중1 · 제뉴인중" /></label>
      </div>
    </>
  );
}
