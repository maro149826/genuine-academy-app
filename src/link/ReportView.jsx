// 기준 시안: genuine-design/08_학생학부모_총평.html
// 학부모 링크의 총평 화면. 선생님 총평(03)의 "학부모 화면 미리보기"에서도 같은 화면을 쓴다.
import Radar, { radarAverage, radarAxes, radarValues } from '../components/Radar';
import { cycleRange, monthDay } from '../lib/format';
import { metricLines } from '../lib/reportText';

export default function ReportView({ name, className, cycle, report, back }) {
  const lines = metricLines(report.metrics, report.class_avg);
  const paragraphs = (report.body ?? '').split(/\n+/).map((p) => p.trim()).filter(Boolean);
  return (
    <div className="m-page">
      <div className="m-body gap16">
        <div className="m-top">
          {back}
          <div className="brand m-brand">GENUINE<span>.</span></div>
        </div>
        <div className="stack4">
          <div className="m-sub14">{[className, cycle.last_date && `${monthDay(cycle.last_date)} 마감`].filter(Boolean).join(' · ')}</div>
          <h1 className="m-h1">{name} {cycleRange(cycle)} 총평</h1>
        </div>

        <div className="m-card m-radar">
          <Radar values={radarValues(report.metrics)} average={radarAverage(report.class_avg, report.metrics)} axes={radarAxes(report.metrics)} label={`${name} 학생 5개 항목 방사형 그래프`} />
          <div className="m-legend">
            <span><i className="me" />{name}</span>
            <span><i className="avg" />반 평균</span>
          </div>
          <div className="m-sub12">항목마다 100점 만점으로 바꾼 값이에요</div>
        </div>

        <div className="m-card m-list">
          {lines.map(([label, value, extra], i) => (
            <div key={i} className="m-list-row">
              <span className="m-sub">{label}</span>
              <span className="b">{value}{extra && <span className="m-extra"> {extra}</span>}</span>
            </div>
          ))}
        </div>

        <div className="m-card stack10">
          <div className="m-t16">총평</div>
          {paragraphs.map((p, i) => <p key={i} className="m-report-p">{p}</p>)}
          <div className="m-sub13">— 담당 선생님</div>
        </div>

        <div className="m-sub12 center">{name} 학생과 보호자만 볼 수 있는 화면이에요.</div>
      </div>
    </div>
  );
}
