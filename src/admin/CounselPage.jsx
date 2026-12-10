// 상담 (선생님만). 시안이 없는 화면이라 다른 선생님 화면과 같은 모양으로 만든다.
//   상담 일정: 이름 · 기존/신규 · 날짜 · 시간으로 잡는다. 일지를 안 적은 상담이 여기 남는다.
//   상담 일지: 학생(이름)별로 모아서 그 학생과의 상담 일지를 본다.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { errorText, longToday, shortDate, toISODate } from '../lib/format';
import { useToast } from '../lib/useToast';

const hhmm = (t) => (t ? t.slice(0, 5) : '');
const when = (k) => `${shortDate(k.date)}${k.time ? ` ${hhmm(k.time)}` : ''}`;

export default function CounselPage() {
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState(null);
  const [names, setNames] = useState([]);
  const [toast, showToast] = useToast();
  const today = toISODate(new Date());

  const load = useCallback(async () => {
    const [k, s] = await Promise.all([
      supabase.from('counselings').select('id, name, is_new, date, time, note').order('date').order('time', { nullsFirst: true }),
      supabase.from('students').select('name').eq('status', 'approved').order('name'),
    ]);
    if (k.error) { showToast(errorText(k.error)); setItems([]); return; }
    setItems(k.data);
    setNames(s.data?.map((x) => x.name) ?? []);
  }, [showToast]);

  useEffect(() => { load(); }, [load]);

  async function run(query, done) {
    const { error } = await query;
    if (error) { showToast(errorText(error)); return false; }
    if (done) showToast(done);
    await load();
    return true;
  }

  const list = items ?? [];
  const scheduled = list.filter((k) => !k.note);

  // 상담 일지: 이름별로 묶기(최근 상담 순)
  const people = useMemo(() => {
    const m = new Map();
    for (const k of list) {
      const p = m.get(k.name) ?? { name: k.name, isNew: k.is_new, items: [], last: '' };
      p.items.push(k);
      if (k.date >= p.last) { p.last = k.date; p.isNew = k.is_new; }
      m.set(k.name, p);
    }
    return [...m.values()].sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : a.name.localeCompare(b.name, 'ko')));
  }, [list]);

  const selectedName = params.get('name') ?? people[0]?.name ?? null;
  const selected = people.find((p) => p.name === selectedName) ?? null;
  const select = (name) => setParams({ name }, { replace: true });

  return (
    <>
      <div className="page-head-row">
        <div className="page-head">
          <div className="sub">{longToday()}</div>
          <h1>상담</h1>
        </div>
      </div>

      <NewCounsel names={names} today={today} defaultName={params.get('name') ?? ''}
        onSave={(row) => run(supabase.from('counselings').insert(row), '상담 일정을 잡았어요.')} />

      <section className="stack12">
      <div className="section-label">상담 일정 · {scheduled.length}건</div>
      {items === null ? (
        <div className="placeholder"><p>불러오는 중…</p></div>
      ) : scheduled.length === 0 ? (
        <div className="card note">잡혀 있는 상담이 없어요. 위에서 상담 일정을 잡아 주세요.</div>
      ) : (
        <div className="card counsel-list">
          {scheduled.map((k) => (
            <CounselRow key={k.id} k={k} today={today} onRun={run} showName />
          ))}
        </div>
      )}
      </section>

      <section className="stack12">
      <div className="section-label">상담 일지</div>
      {people.length === 0 ? (
        <div className="card note">아직 상담 기록이 없어요.</div>
      ) : (
        <div className="manage-cols">
          <section className="counsel-people card">
            {people.map((p) => (
              <button key={p.name} className={`counsel-person${p.name === selectedName ? ' on' : ''}`} onClick={() => select(p.name)}>
                <span className="b">{p.name}</span>
                <span className={`counsel-kind-chip${p.isNew ? ' new' : ''}`}>{p.isNew ? '신규' : '기존'}</span>
                <span className="sub12">{p.items.filter((k) => k.note).length}건</span>
              </button>
            ))}
          </section>
          <section className="counsel-detail">
            {selected && (
              <div className="card">
                <div className="row-between wrap" style={{ alignItems: 'center' }}>
                  <div className="t16">{selected.name} 상담 일지</div>
                  <button className="btn sm" onClick={() => run(
                    supabase.from('counselings').insert({ name: selected.name, is_new: selected.isNew, date: today }),
                    '오늘 상담을 추가했어요. 아래에서 일지를 적어 주세요.',
                  )}>+ 오늘 상담 추가</button>
                </div>
                <div className="counsel-list" style={{ marginTop: 8 }}>
                  {[...selected.items].reverse().map((k) => (
                    <CounselRow key={k.id} k={k} today={today} onRun={run} />
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}
      </section>

      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}

function NewCounsel({ names, today, defaultName, onSave }) {
  const [name, setName] = useState(defaultName);
  const [isNew, setIsNew] = useState(false);
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!name.trim()) return;
    setBusy(true);
    const ok = await onSave({ name: name.trim(), is_new: isNew, date, time: time || null });
    setBusy(false);
    if (ok) { setName(''); setTime(''); setIsNew(false); }
  }

  return (
    <div className="card counsel-form">
      <label className="field">이름
        <input className="input" list="counsel-names" value={name} onChange={(e) => setName(e.target.value)} placeholder="학생 이름" />
        <datalist id="counsel-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      </label>
      <div className="field">구분
        <div className="seg2 counsel-kind" role="group" aria-label="기존 학생인지 신규인지">
          <button className={!isNew ? 'on yes' : ''} onClick={() => setIsNew(false)}>기존</button>
          <button className={isNew ? 'on yes' : ''} onClick={() => setIsNew(true)}>신규</button>
        </div>
      </div>
      <label className="field">날짜<input type="date" className="input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
      <label className="field">시간 (선택)<input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></label>
      <button className="btn primary counsel-add" disabled={!name.trim() || busy} onClick={save}>{busy ? '저장 중…' : '상담 잡기'}</button>
    </div>
  );
}

function CounselRow({ k, today, onRun, showName = false }) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(k.note ?? '');
  const [date, setDate] = useState(k.date);
  const [time, setTime] = useState(hhmm(k.time));
  const [busy, setBusy] = useState(false);
  const label = k.date === today ? '오늘' : k.date < today && !k.note ? '일지 안 씀' : null;

  function open() { setNote(k.note ?? ''); setDate(k.date); setTime(hhmm(k.time)); setEditing(true); }

  async function save() {
    setBusy(true);
    const ok = await onRun(
      supabase.from('counselings').update({ note: note.trim() || null, date, time: time || null }).eq('id', k.id),
      note.trim() ? '상담 일지를 저장했어요.' : '저장했어요.',
    );
    setBusy(false);
    if (ok) setEditing(false);
  }

  function remove() {
    if (!window.confirm(`${when(k)} ${k.name} 상담을 지울까요? 적은 일지도 같이 지워져요.`)) return;
    onRun(supabase.from('counselings').delete().eq('id', k.id), '상담을 지웠어요.');
  }

  return (
    <div className="counsel-row">
      <div className="counsel-row-head">
        <span className="counsel-when-text">{when(k)}</span>
        {label && <span className={`counsel-label${label === '오늘' ? ' today' : ''}`}>{label}</span>}
        {showName && <><span className="b">{k.name}</span><span className={`counsel-kind-chip${k.is_new ? ' new' : ''}`}>{k.is_new ? '신규' : '기존'}</span></>}
        {!editing && (
          <span className="counsel-actions">
            <button className="btn sm" onClick={open}>{k.note ? '고치기' : '일지 쓰기'}</button>
            <button className="btn sm ghost" onClick={remove}>지우기</button>
          </span>
        )}
      </div>
      {!editing && k.note && <div className="counsel-text">{k.note}</div>}
      {editing && (
        <div className="stack10" style={{ marginTop: 10 }}>
          <div className="counsel-when">
            <label className="field">날짜<input type="date" className="input" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
            <label className="field">시간 (선택)<input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></label>
          </div>
          <label className="field">상담 일지
            <textarea className="input counsel-note" value={note} onChange={(e) => setNote(e.target.value)} autoFocus placeholder="상담 내용을 적어 주세요." />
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
