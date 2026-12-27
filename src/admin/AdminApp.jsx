import { useState } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useStaff } from './useStaff';
import ManagePage from './ManagePage';
import AttendancePage from './AttendancePage';
import RecordsPage from './RecordsPage';
import ReportsPage from './ReportsPage';
import CounselPage from './CounselPage';
import TestsPage from './TestsPage';
import { downloadBackup, LAST_BACKUP_KEY } from './backup';

// 조교: 출결, 반별 수업 기록, 시험 분석까지만. 총평·상담·학생 반 관리는 선생님만.
const MENU = [
  { to: 'attendance', label: '출결', teacherOnly: false },
  { to: 'records', label: '반별 수업 기록', teacherOnly: false },
  { to: 'tests', label: '시험 분석', teacherOnly: false },
  { to: 'reports', label: '총평', teacherOnly: true },
  { to: 'counsel', label: '상담', teacherOnly: true },
  { to: 'manage', label: '학생 · 반 관리', teacherOnly: true },
];

function Coming({ step }) {
  return <div className="placeholder"><p>{step}단계에서 만들 화면이에요.</p></div>;
}

export default function AdminApp() {
  const { status, staff } = useStaff();

  if (status === 'loading') return <div className="placeholder"><p>불러오는 중…</p></div>;
  if (status === 'signed-out') return <Navigate to="/admin/login" replace />;
  if (status === 'not-staff') {
    return (
      <main className="login">
        <div className="card login-card">
          <div className="brand">GENUINE<span>.</span></div>
          <h1>등록되지 않은 계정이에요</h1>
          <p className="note">선생님이 이 계정을 선생님·조교로 등록해야 쓸 수 있어요.</p>
          <button className="btn" onClick={() => supabase.auth.signOut()}>로그아웃</button>
        </div>
      </main>
    );
  }

  const isTeacher = staff.role === 'teacher';
  const teacherOnly = (el) => (isTeacher ? el : <Navigate to="/admin/attendance" replace />);

  return (
    <div className="admin">
      <nav className="admin-nav">
        <div className="brand">GENUINE<span>.</span></div>
        {MENU.filter((m) => isTeacher || !m.teacherOnly).map((m) => (
          <NavLink key={m.to} to={`/admin/${m.to}`} className={({ isActive }) => (isActive ? 'active' : '')}>
            {m.label}
          </NavLink>
        ))}
        {isTeacher && <BackupButton />}
        <div className="nav-foot">
          <span>{staff.name} · {isTeacher ? '선생님' : '조교'}</span>
          <button onClick={() => supabase.auth.signOut()}>로그아웃</button>
        </div>
      </nav>
      <main className="admin-main">
        <Routes>
          <Route index element={<Navigate to="attendance" replace />} />
          <Route path="attendance" element={<AttendancePage isTeacher={isTeacher} />} />
          <Route path="records" element={<RecordsPage />} />
          <Route path="tests" element={<TestsPage />} />
          <Route path="reports" element={teacherOnly(<ReportsPage />)} />
          <Route path="counsel" element={teacherOnly(<CounselPage />)} />
          <Route path="manage" element={teacherOnly(<ManagePage />)} />
          <Route path="*" element={<Navigate to="attendance" replace />} />
        </Routes>
      </main>
    </div>
  );
}

// 데이터 백업 버튼: 누르면 모든 기록이 담긴 파일 하나를 내려받는다. 마지막으로 받은 날을 보여준다(이 브라우저 기준).
function BackupButton() {
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState(() => localStorage.getItem(LAST_BACKUP_KEY));
  const days = last ? Math.floor((Date.now() - new Date(last).getTime()) / 86400000) : null;

  async function run() {
    setBusy(true);
    try {
      const counts = await downloadBackup();
      setLast(localStorage.getItem(LAST_BACKUP_KEY));
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      window.alert(`백업 파일을 내려받았어요. (기록 ${total.toLocaleString('ko-KR')}줄)\n컴퓨터의 '다운로드' 폴더에 있어요. 구글 드라이브 같은 안전한 곳에 옮겨 두세요.`);
    } catch (err) {
      window.alert(`백업하지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.\n(${err.message})`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="backup-box">
      <button disabled={busy} onClick={run}>{busy ? '백업 중…' : '데이터 백업 받기'}</button>
      <span className={days == null || days >= 30 ? 'due' : ''}>
        {days == null ? '아직 백업한 적 없어요' : days === 0 ? '오늘 백업했어요' : `마지막 백업 ${days}일 전`}
      </span>
    </div>
  );
}
