// 기준 시안: genuine-design/07_학생학부모_전체회차.html
import { Link, useSearchParams } from 'react-router-dom';
import { cycleRange, fromISODate, monthDay } from '../lib/format';
import { Chevron } from './ui';
import { cycleSummary, lessonsByCycle } from './model';

export default function Cycles({ view, h }) {
  const [params] = useSearchParams();
  const byCycle = lessonsByCycle(view);
  const finished = view.cycles.filter((c) => c.counted >= c.length).reverse();
  const isParent = view.role === 'parent';

  // 회차가 끝난 달로 묶는다
  const groups = [];
  for (const c of finished) {
    const d = c.last_date ? fromISODate(c.last_date) : null;
    const label = d ? `${d.getFullYear()}년 ${d.getMonth() + 1}월` : '날짜 기록 없음';
    const g = groups[groups.length - 1];
    if (g && g.label === label) g.items.push(c);
    else groups.push({ label, items: [c] });
  }

  return (
    <div className="m-page">
      <div className="m-body gap16 pb28">
        <div className="m-top">
          <Link to={`/s/records${params.get('cycle') ? `?cycle=${params.get('cycle')}` : ''}${h}`} className="m-back"><Chevron left />지난 기록</Link>
          <div className="m-sub13">{[view.student.name, view.class?.name].filter(Boolean).join(' · ')}</div>
        </div>
        <h1 className="m-h1">전체 회차</h1>

        {groups.length === 0 && <div className="m-card m-empty">아직 끝난 회차가 없어요.</div>}

        {groups.map((g) => (
          <div key={g.label} className="stack8">
            <div className="m-sub13 b">{g.label}</div>
            {g.items.map((c) => {
              const sum = cycleSummary(byCycle.get(c.id));
              const range = c.first_date ? `${monthDay(c.first_date)} – ${monthDay(c.last_date)}` : '앱 기록 전';
              return (
                <Link key={c.id} to={`/s/records?cycle=${c.id}${h}`} className={`m-cycle-row${c.id === params.get('cycle') ? ' on' : ''}`}>
                  <span className="stack2">
                    <span className="m-t15 b">{cycleRange(c)}</span>
                    <span className="m-sub12">{range}{sum.vocabPct != null ? ` · 단어 정답률 ${sum.vocabPct}%` : ''}</span>
                  </span>
                  {isParent && c.report_sent_at && <span className="m-has-report">총평 있음</span>}
                </Link>
              );
            })}
          </div>
        ))}

        <div className="m-sub12 lh16">회차가 끝난 달 기준으로 묶여요. 누르면 그 회차의 수업별 기록{isParent ? '과 총평' : ''}을 볼 수 있어요.</div>
      </div>
    </div>
  );
}
