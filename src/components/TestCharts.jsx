// 시험 그래프 (선생님 '시험 분석', 학생·학부모 '시험' 탭 공용)
// 색은 총평 방사형 그래프와 같다: 학생 = 파랑 실선, 반 평균 = 회색 점선.
import { useState } from 'react';
import { STATUS } from '../lib/testStats';

const BLUE = '#1D5FD6';
const GRAY = '#8A919C';
const GRID = '#EEF0F3';
const PAD = { l: 34, r: 18, t: 14, b: 30 };
const md = (iso) => { const [, m, d] = iso.split('-'); return `${Number(m)}/${Number(d)}`; };
const r0 = (v) => Math.round(v);

// 점수 추이: points = [{ date, name, score, max, pct, avg }]
export function ScoreTrend({ points, label = '점수', avgLabel = '반 평균', narrow = false, unit = '점', note = '100점 기준으로 바꾼 점수예요.' }) {
  const W = narrow ? 380 : 640; // 휴대폰에서는 좁은 캔버스로 그려 글자가 작아지지 않게
  const H = narrow ? 200 : 220;
  const [hover, setHover] = useState(null);
  if (points.length === 0) return <div className="chart-empty">아직 기록이 없어요.</div>;
  const pw = W - PAD.l - PAD.r;
  const ph = H - PAD.t - PAD.b;
  const n = points.length;
  const x = (i) => PAD.l + (n === 1 ? pw / 2 : (i * pw) / (n - 1));
  const y = (v) => PAD.t + ((100 - Math.max(0, Math.min(100, v))) / 100) * ph;
  const hasAvg = points.some((p) => p.avg != null);
  const line = (key) => points.map((p, i) => (p[key] == null ? null : `${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`)).filter(Boolean).join(' ');
  const step = Math.max(1, Math.ceil(n / 8)); // 날짜 글자는 8개 정도까지만
  const pick = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    let best = 0;
    for (let i = 1; i < n; i += 1) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    setHover(best);
  };
  const hp = hover == null ? null : points[hover];

  return (
    <div className="chart">
      <div className="chart-legend">
        <span><i className="solid" />{label}</span>
        {hasAvg && <span><i className="dashed" />{avgLabel}</span>}
      </div>
      <div className="chart-box">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label} 추이 그래프, 시험 ${n}개`} onMouseMove={pick} onClick={pick} onMouseLeave={() => setHover(null)}>
          {[0, 50, 100].map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke={GRID} />
              <text x={PAD.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill={GRAY}>{v}</text>
            </g>
          ))}
          {points.map((p, i) => (i % step === 0 || i === n - 1) && (
            <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill={GRAY}>{md(p.date)}</text>
          ))}
          {hp && <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={PAD.t + ph} stroke="#C9CDD4" />}
          {hasAvg && <polyline points={line('avg')} fill="none" stroke={GRAY} strokeWidth="2" strokeDasharray="5 4" />}
          {n > 1 && <polyline points={line('pct')} fill="none" stroke={BLUE} strokeWidth="2" strokeLinejoin="round" />}
          {points.map((p, i) => (
            <circle key={i} cx={x(i)} cy={y(p.pct)} r={hover === i ? 5.5 : 4} fill={BLUE} stroke="#fff" strokeWidth="2" />
          ))}
          <rect x={PAD.l} y={0} width={pw} height={H} fill="transparent" />
        </svg>
        {hp && (
          <div className={`chart-tip${x(hover) > W * 0.6 ? ' left' : ''}`} style={{ left: `${(x(hover) / W) * 100}%` }}>
            <div className="tip-head">{md(hp.date)} · {hp.name}</div>
            <div>{label} <b>{r0(hp.pct)}{unit}</b> <span className="tip-sub">({fmt(hp.score)}/{fmt(hp.max)})</span></div>
            {hp.avg != null && <div>{avgLabel} <b>{r0(hp.avg)}{unit}</b></div>}
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>{label} 추이 (100점 기준)</caption>
        <thead><tr><th>날짜</th><th>시험</th><th>{label}</th><th>{avgLabel}</th></tr></thead>
        <tbody>
          {points.map((p, i) => <tr key={i}><td>{p.date}</td><td>{p.name}</td><td>{r0(p.pct)}</td><td>{p.avg == null ? '-' : r0(p.avg)}</td></tr>)}
        </tbody>
      </table>
      <div className="chart-note">{note} 점을 누르거나 마우스를 올리면 자세히 보여요.</div>
    </div>
  );
}

const fmt = (v) => (Number.isInteger(Number(v)) ? String(Number(v)) : String(Math.round(Number(v) * 10) / 10));

// 항목별 정답률 막대: rows = [{ key, name, pct, correct, total, recentPct, status }]
export function TopicBars({ rows }) {
  if (rows.length === 0) return <div className="chart-empty">항목이 붙은 시험 문항이 아직 없어요.</div>;
  return (
    <div className="tbars">
      {rows.map((r) => {
        const st = STATUS[r.status] ?? STATUS.mid;
        return (
          <div key={r.key} className="tbar-row" title={r.recentPct != null ? `최근 ${Math.min(8, r.total)}문항 정답률 ${r0(r.recentPct)}%` : undefined}>
            <span className="tbar-name">{r.name}</span>
            <span className="tbar-track"><span className="tbar-fill" style={{ width: `${Math.max(2, r.pct ?? 0)}%` }} /></span>
            <span className="tbar-val">{r0(r.pct ?? 0)}% <span className="tip-sub">{r.correct}/{r.total}</span></span>
            <span className={`st-chip ${st.cls}`}>{st.label}</span>
          </div>
        );
      })}
    </div>
  );
}
