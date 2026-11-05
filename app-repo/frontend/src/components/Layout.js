import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { getWhoami } from '../api';

const NAV = [
  { path: '/app/overview', label: '개요' },
  { path: '/app/architecture', label: '아키텍처' },
  { path: '/app/k8s', label: '쿠버네티스' },
  { path: '/app/data', label: '데이터' },
  { path: '/app/cicd', label: '배포 파이프라인' },
];

export default function Layout() {
  const navigate = useNavigate();
  const visitor = JSON.parse(sessionStorage.getItem('visitor') || '{}');
  const [mode, setMode] = useState(null);

  useEffect(() => {
    getWhoami().then((r) => setMode(r.data.mode)).catch(() => {});
  }, []);

  const leave = () => {
    sessionStorage.removeItem('visitor');
    navigate('/');
  };

  return (
    <>
      <header className="top">
        <Link className="brand" to="/app/overview">hyuk-eks<small>인프라 데모</small></Link>
        <nav className="nav" aria-label="대시보드 메뉴">
          {NAV.map(({ path, label }) => (
            <NavLink key={path} to={path} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="top-meta">
          {mode === 'local' && (
            <span className="tag tag-mock hide-sm" title="로컬 실행입니다. 쿠버네티스, GitHub Actions, ArgoCD 값은 Mock 데이터입니다.">로컬 실행</span>
          )}
          <a className="link hide-sm" href="/swagger-ui.html" target="_blank" rel="noreferrer">API 문서</a>
          <span>방문자 <b>{visitor.name || '이름 없음'}</b></span>
          <button type="button" className="btn btn-sm" onClick={leave}>나가기</button>
        </div>
      </header>

      <main className="page" id="main">
        <Outlet />
      </main>
    </>
  );
}
