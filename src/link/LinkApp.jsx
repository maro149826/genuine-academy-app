// 학생·학부모 전용 링크: /s#토큰
// 학생 링크와 학부모 링크는 같은 화면이고, 총평(08)만 학부모 링크에 보인다.
import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { linkClient } from './linkClient';
import Home from './Home';
import Records from './Records';
import Cycles from './Cycles';
import Tests from './Tests';
import ReportView from './ReportView';
import { findReport } from './model';
import { BottomNav, Chevron } from './ui';

const KEY = 'genuine-link-token';

function useToken() {
  const { hash } = useLocation();
  return useMemo(() => {
    const fromHash = decodeURIComponent(hash.replace(/^#/, '')).trim();
    if (fromHash) {
      sessionStorage.setItem(KEY, fromHash);
      return fromHash;
    }
    return sessionStorage.getItem(KEY) ?? '';
  }, [hash]);
}

export default function LinkApp() {
  const token = useToken();
  const { pathname } = useLocation();
  const [state, setState] = useState({ status: 'loading' });

  useEffect(() => {
    if (!token) { setState({ status: 'blocked' }); return undefined; }
    let alive = true;
    setState((s) => (s.status === 'ok' ? s : { status: 'loading' }));
    linkClient(token).rpc('link_view').then(({ data, error }) => {
      if (!alive) return;
      if (error) setState({ status: 'error' });
      else if (!data) setState({ status: 'blocked' });
      else setState({ status: 'ok', view: data });
    });
    return () => { alive = false; };
  }, [token]);

  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  if (state.status === 'loading') return <Notice text="불러오고 있어요…" />;
  if (state.status === 'blocked') {
    return <Notice title="열 수 없는 링크예요" text="링크가 바뀌었거나 더 이상 쓸 수 없어요. 선생님께 새 링크를 받아 주세요." />;
  }
  if (state.status === 'error') {
    return <Notice title="잠시 후 다시 열어 주세요" text="인터넷 연결을 확인하고 새로고침해 주세요." />;
  }

  const view = state.view;
  const h = `#${token}`;
  const isParent = view.role === 'parent';
  return (
    <Routes>
      <Route index element={<Home view={view} h={h} />} />
      <Route path="records" element={<Records view={view} h={h} />} />
      <Route path="cycles" element={<Cycles view={view} h={h} />} />
      <Route path="tests" element={<Tests view={view} h={h} token={token} />} />
      <Route path="report" element={isParent ? <ReportRoute view={view} h={h} /> : <Navigate to={`/s${h}`} replace />} />
      <Route path="report/:cycleId" element={isParent ? <ReportRoute view={view} h={h} /> : <Navigate to={`/s${h}`} replace />} />
      <Route path="*" element={<Navigate to={`/s${h}`} replace />} />
    </Routes>
  );
}

function ReportRoute({ view, h }) {
  const { cycleId } = useParams();
  const report = cycleId ? findReport(view, cycleId) : view.reports[0];
  const cycle = report && view.cycles.find((c) => c.id === report.cycle_id);
  if (!report || !cycle) {
    return (
      <div className="m-page">
        <div className="m-body gap16">
          <div className="m-top"><div className="brand m-brand">GENUINE<span>.</span></div><div className="m-sub13">{view.class?.name}</div></div>
          <h1 className="m-h1">총평</h1>
          <div className="m-card m-empty">아직 도착한 총평이 없어요. 회차를 마치면 선생님이 보내 드려요.</div>
        </div>
        <BottomNav view={view} h={h} active="report" />
      </div>
    );
  }
  return (
    <ReportView name={view.student.name} className={view.class?.name} cycle={cycle} report={report}
      back={<Link to={`/s${h}`} className="m-back" aria-label="홈으로"><Chevron left />홈</Link>} />
  );
}

function Notice({ title, text }) {
  return (
    <div className="m-page">
      <div className="m-notice">
        <div className="brand m-brand">GENUINE<span>.</span></div>
        {title && <div className="m-t16">{title}</div>}
        <div className="m-sub14">{text}</div>
      </div>
    </div>
  );
}
