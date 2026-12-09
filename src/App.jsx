import { Navigate, Route, Routes } from 'react-router-dom';
import AdminApp from './admin/AdminApp';
import Login from './admin/Login';

export default function App() {
  return (
    <Routes>
      <Route path="/admin/login" element={<Login />} />
      <Route path="/admin/*" element={<AdminApp />} />
      {/* 학생·학부모 전용 링크(/s#토큰)는 6단계에서 만든다 */}
      <Route path="/s" element={<main className="placeholder"><p className="brand">GENUINE<span>.</span></p><p>화면을 준비하고 있어요.</p></main>} />
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  );
}
