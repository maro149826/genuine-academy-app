import { Navigate, Route, Routes } from 'react-router-dom';
import AdminApp from './admin/AdminApp';
import Login from './admin/Login';
import LinkApp from './link/LinkApp';

export default function App() {
  return (
    <Routes>
      <Route path="/admin/login" element={<Login />} />
      <Route path="/admin/*" element={<AdminApp />} />
      {/* 학생·학부모 전용 링크: /s#토큰 */}
      <Route path="/s/*" element={<LinkApp />} />
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  );
}
