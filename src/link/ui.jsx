// 학생·학부모 화면 공통: 아래 메뉴, 화살표
import { Link } from 'react-router-dom';

export function BottomNav({ view, h, active }) {
  const items = [
    { key: 'home', to: `/s${h}`, label: '홈', icon: <path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" /> },
    { key: 'records', to: `/s/records${h}`, label: '지난 기록', icon: <><path d="M5 20V10" /><path d="M12 20V4" /><path d="M19 20v-7" /></> },
    { key: 'tests', to: `/s/tests${h}`, label: '시험', icon: <><path d="M4 19l5-6 4 3 7-9" /><path d="M15 7h5v5" /></> },
  ];
  if (view.role === 'parent') {
    items.push({ key: 'report', to: `/s/report${h}`, label: '총평', icon: <><path d="M12 3l8 5v8l-8 5-8-5V8z" /><path d="M12 8l4 2.5v3L12 16l-4-2.5v-3z" /></> });
  }
  return (
    <nav className="m-nav" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((it) => (
        <Link key={it.key} to={it.to} className={it.key === active ? 'on' : ''} aria-current={it.key === active ? 'page' : undefined}>
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{it.icon}</svg>
          {it.label}
        </Link>
      ))}
    </nav>
  );
}

export function Chevron({ left = false }) {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d={left ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
    </svg>
  );
}
