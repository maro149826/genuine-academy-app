// 방사형 그래프 5축 (03·08 시안의 SVG 좌표 그대로). 값은 0~100, 기록 없는 축(null)은 꼭짓점을 빼고 그린다.
const CX = 150;
const CY = 150;
const R = 110;
const ANGLES = [-90, -18, 54, 126, 198].map((d) => (d * Math.PI) / 180);
const LABEL_POS = [
  { x: 150, y: 24, anchor: 'middle' },
  { x: 262, y: 104, anchor: 'start' },
  { x: 222, y: 262, anchor: 'middle' },
  { x: 78, y: 262, anchor: 'middle' },
  { x: 38, y: 104, anchor: 'end' },
];
// 예전 총평(024 전)은 오답 정리·시험 축, 새 총평은 어휘·어법·독해 축
export const OLD_AXES = ['출석', '숙제', '단어 정답률', '오답 정리', '시험'];
export const AXES = ['출석', '숙제', '어휘', '어법', '독해'];
export const isNewReport = (m) => Boolean(m && 'grammar' in m);

const pt = (i, v) => {
  const r = (R * Math.max(0, Math.min(100, v))) / 100;
  return `${(CX + r * Math.cos(ANGLES[i])).toFixed(1)},${(CY + r * Math.sin(ANGLES[i])).toFixed(1)}`;
};
const ring = (v) => ANGLES.map((_, i) => pt(i, v)).join(' ');
const shape = (values) => values.map((v, i) => (v == null ? null : pt(i, v))).filter(Boolean).join(' ');

export default function Radar({ values, average, label, axes = AXES }) {
  const showAvg = average && average.filter((v) => v != null).length >= 3;
  const showMine = values.filter((v) => v != null).length >= 3;
  return (
    <svg role="img" aria-label={label} width="340" height="300" viewBox="-20 0 340 290" style={{ maxWidth: '100%', height: 'auto' }}>
      <polygon points={ring(100)} fill="none" stroke="#E6E8EC" />
      <polygon points={ring(66)} fill="none" stroke="#E6E8EC" />
      <polygon points={ring(33)} fill="none" stroke="#E6E8EC" />
      {ANGLES.map((_, i) => {
        const [x, y] = pt(i, 100).split(',');
        return <line key={i} x1={CX} y1={CY} x2={x} y2={y} stroke="#E6E8EC" />;
      })}
      {showAvg && <polygon points={shape(average)} fill="none" stroke="#8A919C" strokeWidth="2" strokeDasharray="5 4" />}
      {showMine && <polygon points={shape(values)} fill="#1D5FD6" fillOpacity="0.16" stroke="#1D5FD6" strokeWidth="2.5" />}
      {axes.map((name, i) => (
        <text key={name} x={LABEL_POS[i].x} y={LABEL_POS[i].y} textAnchor={LABEL_POS[i].anchor}
          fontSize="13" fontWeight="700" fill={values[i] == null ? '#8A919C' : '#15171C'}>
          {name} {values[i] == null ? '—' : Math.round(values[i])}
        </text>
      ))}
    </svg>
  );
}

// 총평 수치(metrics) → 그래프 값 배열
const toNum = (v) => (v == null ? null : Number(v));
export const radarValues = (m) => (isNewReport(m)
  ? [m.attendance?.pct, m.homework?.pct, m.vocab?.pct, m.grammar?.pct, m.reading?.pct]
  : [m?.attendance?.pct, m?.homework?.pct, m?.vocab?.pct, m?.review?.pct, m?.test?.pct]).map(toNum);
export const radarAverage = (a, m) => (isNewReport(m)
  ? [a?.attendance, a?.homework, a?.vocab, a?.grammar, a?.reading]
  : [a?.attendance, a?.homework, a?.vocab, a?.review, a?.test]).map(toNum);
export const radarAxes = (m) => (isNewReport(m) ? AXES : OLD_AXES);
