// 상담 일정·상담 일지 (선생님만). 시안이 없는 화면이라 다른 선생님 화면과 같은 모양으로 만든다.
// 일지를 안 적은 오늘 이후 상담 → "다가오는 상담", 나머지 → "상담 일지".
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { errorText, longToday, shortDate, toISODate } from '../lib/format';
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
      supabase.from('counselings').select('id, student_id, date, time, note').order('date').order('time', { nullsFirst: true }),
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
  const who = (id) => {
    const s = byId[id];
    if (!s) return '';
    return [s.name, s.status === 'approved' ? classes[s.class_id] : '퇴원'].filter(Boolean).join(' · ');
  };

  const shown = (items ?? []).filter((k) => !filter || k.student_id === filter);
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
          <StudentSelect students={students} classes={classes} value={filter} allLabel="전체 학생"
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
                <CounselItem key={k.id} k={k} who={who(k.student_id)} today={today} onRun={run} />
              ))}

              <div className="section-label" style={{ marginTop: 12 }}>상담 일지 · {logs.length}건</div>
              {logs.length === 0 && <div className="card note">아직 적은 상담 일지가 없어요.</div>}
              {logs.map((k) => (
                <CounselItem key={k.id} k={k} who={who(k.student_id)} today={today} onRun={run} />
              ))}
            </>
          )}
        </section>
      </div>

      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}

function StudentSelect({ students, classes, value, onChange, allLabel, id }) {
  const groups = {};
  for (const s of students) {
    const key = s.status === 'approved' ? (classes[s.class_id] ?? '반 없음') : '퇴원한 학생';
    (groups[key] ??= []).push(s);
  }
  const order = Object.keys(groups).sort((a, b) => (a === '퇴원한 학생') - (b === '퇴원한 학생') || a.localeCompare(b, 'ko'));
  return (
    <select id={id} className={`select${value ? '' : ' placeholder'}`} value={value} onChange={(e) => onChange(e.target.value)} aria-label="학생 고르기">
      <option value="">{allLabel}</option>
      {order.map((g) => (
        <optgroup key={g} label={g}>
          {groups[g].map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

function NewCounsel({ students, classes, defaultStudent, today, onSave }) {
  const [student, setStudent] = useState(defaultStudent);
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (defaultStudent) setStudent(defaultStudent); }, [defaultStudent]);

  async function save() {
    if (!student) return;
    setBusy(true);
    const ok = await onSave(
      { student_id: student, date, time: time || null, note: note.trim() || null },
      note.trim() ? '상담 일지를 저장했어요.' : '상담 일정을 잡았어요.',
    );
    setBusy(false);
    if (ok) { setTime(''); setNote(''); }
  }

  return (
    <div className="card stack12">
      <div className="t16">상담 잡기 · 일지 쓰기</div>
      <label className="field" htmlFor="c-student">학생
        <StudentSelect id="c-student" students={students.filter((s) => s.status === 'approved')} classes={classes}
          value={student} onChange={setStudent} allLabel="학생을 골라 주세요" />
      </label>
      <div className="counsel-when">
        <label className="field">날짜<input type="date" className="input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <label className="field">시간 (선택)<input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></label>
      </div>
      <label className="field">상담 일지 (선택)
        <textarea className="input counsel-note" value={note} onChange={(e) => setNote(e.target.value)}
          placeholder="이미 한 상담이면 바로 적어 두세요. 비워 두면 일정만 잡혀요." />
      </label>
      <button className="btn primary" style={{ height: 44 }} disabled={!student || busy} onClick={save}>
        {busy ? '저장 중…' : note.trim() ? '일지 저장' : '상담 잡기'}
      </button>
    </div>
  );
}

function CounselItem({ k, who, today, onRun }) {
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(k.date);
  const [time, setTime] = useState(hhmm(k.time));
  const [note, setNote] = useState(k.note ?? '');
  const [busy, setBusy] = useState(false);
  const word = dayWord(k.date, today);
  const overdue = !k.note && k.date < today;

  function start() {
    setDate(k.date); setTime(hhmm(k.time)); setNote(k.note ?? ''); setEditing(true);
  }

  async function save() {
    setBusy(true);
    const ok = await onRun(
      supabase.from('counselings').update({ date, time: time || null, note: note.trim() || null }).eq('id', k.id),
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
          <div className="sub13">{who}</div>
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
          <div className="counsel-when">
            <label className="field">날짜<input type="date" className="input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
            <label className="field">시간 (선택)<input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></label>
          </div>
          <label className="field">상담 일지
            <textarea className="input counsel-note" value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
          </label>
          <div className="head-tools">
            <button className="btn primary" style={{ height: 40 }} disabled={busy} onClick={save}>{busy ? '저장 중…' : '저장'}</button>
            <button className="btn sm ghost" onClick={() => setEditing(false)}>취소</button>
          </div>
        </div>
      )}
    </div>
  );
}
