// 기준 시안: genuine-design/06_학생학부모_지난기록.html
import { Link, useSearchParams } from 'react-router-dom';
import { atTime, cycleRange, dayShort, monthDay } from '../lib/format';
import { BottomNav, Chevron } from './ui';
import { cycleSummary, findReport, lessonsByCycle, num, score100, vocabParts } from './model';

const CHIP_COUNT = 3; // 진행 중 + 최근 2개

export default function Records({ view, h }) {
  const [params] = useSearchParams();
  const byCycle = lessonsByCycle(view);
  // 다 채우면 미리 생기는 빈 다음 회차는 수업이 생길 때까지 숨긴다
  const all = [...view.cycles].reverse();
  const shown = all.filter((c) => c.counted > 0 || byCycle.get(c.id).length > 0);
  const newestFirst = shown.length ? shown : all.slice(0, 1);
  const withLessons = newestFirst.filter((c) => byCycle.get(c.id).length > 0);
  const selected = newestFirst.find((c) => c.id === params.get('cycle')) ?? withLessons[0] ?? newestFirst[0];

  const chips = newestFirst.slice(0, CHIP_COUNT);
  if (selected && !chips.includes(selected)) chips.push(selected);
  const isParent = view.role === 'parent';

  return (
    <div className="m-page">
      <div className="m-body gap14">
        <div className="m-top">
          <div className="brand m-brand">GENUINE<span>.</span></div>
          <div className="m-sub13">{[view.student.name, view.class?.name].filter(Boolean).join(' · ')}</div>
        </div>
        <h1 className="m-h1">지난 기록</h1>

        {!selected && <div className="m-card m-empty">아직 수업 기록이 없어요.</div>}

        {selected && (
          <>
            <div className="m-chips">
              {chips.map((c) => {
                const finished = c.counted >= c.length;
                const sub = finished
                  ? `${c.last_date ? `${monthDay(c.last_date)} 마감` : '마감'}${isParent && c.report_sent_at ? ' · 총평 있음' : ''}`
                  : `진행 중 · ${c.counted}/${c.length}`;
                return (
                  <Link key={c.id} to={`/s/records?cycle=${c.id}${h}`} replace className={`m-cycle-chip${c.id === selected.id ? ' on' : ''}`}
                    aria-current={c.id === selected.id ? 'true' : undefined}>
                    <span className="t">{cycleRange(c)}</span><span className="s">{sub}</span>
                  </Link>
                );
              })}
              {view.cycles.length > CHIP_COUNT && <Link to={`/s/cycles?cycle=${selected.id}${h}`} className="m-cycle-chip all">전체 보기</Link>}
            </div>

            <CycleDetail cycle={selected} lessons={byCycle.get(selected.id)} report={isParent ? findReport(view, selected.id) : null} h={h} />
          </>
        )}
      </div>
      <BottomNav view={view} h={h} active="records" />
    </div>
  );
}

function CycleDetail({ cycle, lessons, report, h }) {
  const sum = cycleSummary(lessons);
  return (
    <>
      <div className="m-t14 b pt4">{cycleRange(cycle)} 수업별 기록</div>
      {lessons.length === 0 ? (
        <div className="m-card m-empty">이 회차에는 앱에 기록된 수업이 없어요.</div>
      ) : (
        <>
          <div className="m-tiles">
            <div><span>출석</span><b>{sum.counted ? `${sum.attended}/${sum.counted}` : '—'}</b></div>
            <div><span>숙제</span><b>{sum.hwChecked ? `${sum.hwDone}/${sum.hwChecked}` : '—'}</b></div>
            <div><span>단어 정답률</span><b>{sum.vocabPct == null ? '—' : `${sum.vocabPct}%`}</b></div>
          </div>
          <div className="m-card m-lessons">
            {lessons.map((l) => <LessonRow key={l.session_id} l={l} />)}
          </div>
        </>
      )}
      {report && (
        <Link to={`/s/report/${cycle.id}${h}`} className="m-dark-link">
          <span className="stack2">
            <span className="m-t15 b">{cycleRange(cycle)} 총평 보기</span>
            <span className="m-sub13 light">{monthDay(cycle.last_date)} 마감</span>
          </span>
          <Chevron />
        </Link>
      )}
    </>
  );
}

function LessonRow({ l }) {
  const r = l.record;
  const chips = [];
  const extra = l.attendance === 'extra';
  if (extra) chips.push([`추가 보강${atTime(l.makeup?.time)} · 회차 포함`, 'blue']);
  if (l.attendance === 'absent' || l.attendance === 'canceled') {
    const word = l.attendance === 'absent' ? '결석' : '휴강';
    if (l.makeup) {
      chips.push([`${word} · ${monthDay(l.makeup.date)}${atTime(l.makeup.time)} 보강${l.makeup.status === 'done' ? '' : ' 예정'}`, 'gray']);
    } else {
      chips.push([word, l.attendance === 'absent' ? 'orange' : 'gray']);
    }
  }
  if (r?.homework_done != null) chips.push([r.homework_done ? '숙제 해옴' : '숙제 안 해옴', r.homework_done ? 'blue' : 'orange']);
  if (r?.review_done != null) chips.push([r.review_done ? '오답 정리 해옴' : '오답 정리 안 해옴', r.review_done ? 'blue' : 'orange']);
  const v = vocabParts(r);
  if (v) {
    const text = v.result ? (v.retested ? `단어 ${v.score} → ${v.result}` : `단어 ${v.score} · ${v.result}`) : `단어 ${v.score}`;
    chips.push([text, v.failed ? 'orange' : v.retested ? 'orange-soft' : 'gray']);
  }
  if (r?.vocab_next) chips.push([`단어 외우기 ${r.vocab_next}`, 'gray']);
  if (l.test_name && r?.test_score != null) chips.push([`${l.test_name} ${score100(r.test_score, l.test_max) ?? num(r.test_score)}점`, 'gray']);

  return (
    <div className="m-lesson">
      <div className="m-lesson-no">
        <span className="b">{l.no != null ? `${l.no}회` : '—'}</span>
        <span className="m-sub12">{dayShort(l.date)}</span>
      </div>
      <div className="m-lesson-main">
        <div className={`m-t15 m500${l.progress ? '' : ' m-sub'}`}>{l.progress || (extra ? '추가 보강 수업' : '진도 기록 없음')}</div>
        {chips.length > 0 && (
          <div className="m-chip-row">
            {chips.map(([text, tone]) => <span key={text} className={`m-chip sm ${tone}`}>{text}</span>)}
          </div>
        )}
        {r?.comment && <div className="m-lesson-comment">{r.comment}</div>}
      </div>
    </div>
  );
}
