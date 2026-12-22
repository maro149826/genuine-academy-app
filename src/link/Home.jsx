// 기준 시안: genuine-design/05_학생학부모_홈.html, 09_학생학부모_보강있을때홈.html
import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { atTime, cycleRange, dayShort, longDate, shortDate } from '../lib/format';
import { BottomNav, Chevron } from './ui';
import { currentCycle, num, vocabParts } from './model';

const REPORT_NOTICE_DAYS = 14;

export default function Home({ view, h }) {
  const cycle = currentCycle(view);
  const latest = view.latest;
  const lesson = latest && view.lessons.find((l) => l.session_id === latest.session_id);
  const away = lesson?.attendance === 'absent' || lesson?.attendance === 'canceled';
  const rec = lesson?.record;

  // 총평 도착 알림: 학부모 링크, 보낸 지 2주 안
  const newest = view.reports[0];
  const newestCycle = newest && view.cycles.find((c) => c.id === newest.cycle_id);
  const showReport = newestCycle && (Date.now() - new Date(newest.sent_at).getTime()) / 86400000 <= REPORT_NOTICE_DAYS;

  return (
    <div className="m-page">
      <div className="m-body gap16">
        <div className="m-top">
          <div className="brand m-brand">GENUINE<span>.</span></div>
          <div className="m-sub13">{view.class?.name}</div>
        </div>

        <div className="stack10 pt4">
          <h1 className="m-h1">{view.student.name}</h1>
          {cycle && (
            <>
              <div className="row-between m-sub13">
                <span>이번 회차</span><span className="b text">{cycle.length}회 중 {cycle.counted}회</span>
              </div>
              <div className="m-progress" style={{ gridTemplateColumns: `repeat(${cycle.length}, minmax(0, 1fr))` }}>
                {Array.from({ length: cycle.length }, (_, i) => <span key={i} className={i < cycle.counted ? 'on' : ''} />)}
              </div>
            </>
          )}
        </div>

        {(view.notices ?? []).map((n) => <Notice key={n.date} notice={n} />)}

        {view.makeups.map((m) => (
          <div key={m.id} className="m-makeup">
            <div className="m-makeup-head">
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16" /><path d="M9 3v4" /><path d="M15 3v4" /></svg>
              <span>보강 일정</span>
            </div>
            <div className="m-makeup-date">{longDate(m.date)}{atTime(m.time)}</div>
            <div className="m-makeup-text">
              {m.missed_date
                ? `${shortDate(m.missed_date)} ${m.missed_status === 'canceled' ? '휴강' : '결석'}한 수업 보강이에요.${m.missed_progress ? ` 놓친 진도: ${m.missed_progress}` : ''}`
                : m.counts ? '추가 보강 수업이에요. 회차에 포함돼요.' : '추가 보강 수업이에요.'}
            </div>
          </div>
        ))}

        {showReport && (
          <Link to={`/s/report/${newestCycle.id}${h}`} className="m-dark-link">
            <span className="stack2">
              <span className="m-t15 b">{cycleRange(newestCycle)} 총평이 도착했어요</span>
              <span className="m-sub13 light">그래프와 {newestCycle.length}회 동안의 기록</span>
            </span>
            <Chevron />
          </Link>
        )}

        {!latest && <div className="m-card m-empty">아직 수업 기록이 없어요. 수업이 끝나면 여기에 진도와 숙제가 보여요.</div>}

        {latest && (
          <div className="m-card stack8">
            <div className="row-between baseline">
              <div className="m-t16">오늘 배운 진도</div>
              <div className="m-sub13">{dayShort(latest.date)}{away ? ` · ${lesson.attendance === 'absent' ? '결석' : '휴강'}` : ''}</div>
            </div>
            <div className={`m-t15 lh16${away ? ' m-sub' : ''}`}>{latest.progress || (lesson?.attendance === 'canceled' ? '휴강이었어요.' : '진도 기록이 아직 없어요.')}</div>
          </div>
        )}

        {latest && (latest.homework.length > 0 || latest.vocab_homework || rec?.vocab_next) && (
          <Homework latest={latest} vocabNext={rec?.vocab_next} />
        )}

        {rec && !away && <Results lesson={lesson} rec={rec} />}

        {rec?.comment && (
          <div className="m-comment">
            <div className="m-comment-label">선생님 코멘트</div>
            <div className="m-t15 lh16">{rec.comment}</div>
          </div>
        )}
      </div>
      <BottomNav view={view} h={h} active="home" />
    </div>
  );
}

// 숙제 체크는 이 휴대폰에만 저장된다(선생님 화면과는 상관없음)
function Homework({ latest, vocabNext }) {
  // 단어 범위를 적어 줬으면 맨 위에, 범위를 굵게
  const items = vocabNext
    ? [{ text: '단어 ', strong: vocabNext, tail: ' 외우기', note: '다음 시간 시험' }, ...latest.homework.map((t) => ({ text: t }))]
    : [...latest.homework.map((t) => ({ text: t })), ...(latest.vocab_homework ? [{ text: '단어 외우기', note: '다음 시간 시험' }] : [])];
  const key = `genuine-hw:${latest.session_id}`;
  const [done, setDone] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) ?? []; } catch { return []; }
  });
  const toggle = (i) => {
    const next = done.includes(i) ? done.filter((x) => x !== i) : [...done, i];
    setDone(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* 저장 못 해도 화면은 그대로 */ }
  };
  return (
    <div className="m-card stack4">
      <div className="row-between baseline pb6">
        <div className="m-t16">다음 시간까지 숙제</div>
        {latest.homework_due && <div className="m-sub13">{dayShort(latest.homework_due)}</div>}
      </div>
      {items.map((it, i) => (
        <button key={i} type="button" role="checkbox" aria-checked={done.includes(i)} className={`m-hw${done.includes(i) ? ' done' : ''}`} onClick={() => toggle(i)}>
          <span className="box">
            {done.includes(i) && <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg>}
          </span>
          <span className="m-t15">{it.text}{it.strong && <b className="m-hw-strong">{it.strong}</b>}{it.tail}{it.note && <span className="m-sub13"> · {it.note}</span>}</span>
        </button>
      ))}
    </div>
  );
}

function Results({ lesson, rec }) {
  const v = vocabParts(rec);
  const rows = [];
  if (rec.homework_done != null) rows.push(['지난 숙제', <DoneChip key="h" done={rec.homework_done} />]);
  if (rec.review_done != null) rows.push(['오답 정리', <DoneChip key="r" done={rec.review_done} />]);
  if (v) {
    rows.push(['단어시험', (
      <span key="v" className="m-inline">
        <span className={`m-t15 b${v.retested ? ' orange' : ''}`}>{v.score}</span>
        {v.result && <span className={`m-chip ${v.passed ? 'blue' : 'orange-soft'}`}>{v.result}</span>}
      </span>
    )]);
  }
  if (lesson.test_name && rec.test_score != null) {
    rows.push([lesson.test_name, (
      <span key="t" className="m-t15 b">{num(rec.test_score)}점 <span className="m-sub13 normal">/ {num(lesson.test_max)}{lesson.test_class_avg != null ? ` · 반 평균 ${num(lesson.test_class_avg)}` : ''}</span></span>
    )]);
  }
  if (rows.length === 0) return null;
  return (
    <div className="m-card stack4">
      <div className="m-t16 pb6">오늘 결과</div>
      {rows.map(([label, value]) => (
        <div key={label} className="m-result-row">
          <span className="m-sub14">{label}</span>
          {value}
        </div>
      ))}
    </div>
  );
}

function DoneChip({ done }) {
  return <span className={`m-chip ${done ? 'blue' : 'orange'}`}>{done ? '해옴' : '안 해옴'}</span>;
}

// 반 공지: 처음엔 두 줄만. 넘치면 [더보기]로 글 길이만큼 펼친다.
function Notice({ notice }) {
  const bodyRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (el && !open) setLong(el.scrollHeight > el.clientHeight + 1);
  }, [notice.body, open]);

  return (
    <div className="m-board">
      <div className="m-board-head">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9 9 0 0 1 0 13" /></svg>
        <span>반 공지</span>
        <span className="m-board-date">{dayShort(notice.date)}</span>
      </div>
      <div ref={bodyRef} className={`m-board-body${open ? ' open' : ''}`}>{notice.body}</div>
      {(long || open) && (
        <button className="m-board-more" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? '접기' : '더보기'}
        </button>
      )}
    </div>
  );
}
