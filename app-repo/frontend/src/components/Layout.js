import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { getNodes, getWhoami } from '../api';
import { shortPod } from '../lib/format';

const NAV = [
  { path: '/app/overview', label: '개요' },
  { path: '/app/architecture', label: '아키텍처' },
  { path: '/app/k8s', label: '쿠버네티스' },
  { path: '/app/data', label: '데이터' },
  { path: '/app/cicd', label: '배포 파이프라인' },
];

// kubelet v1.34.1-eks-113cf36 -> 1.34
const clusterVersion = (nodes) => {
  const v = nodes.find((n) => n.kubeletVersion)?.kubeletVersion;
  const m = /^v?(\d+\.\d+)/.exec(v || '');
  return m ? m[1] : null;
};

export default function Layout() {
  const navigate = useNavigate();
  const visitor = JSON.parse(sessionStorage.getItem('visitor') || '{}');
  const [servedBy, setServedBy] = useState(null);
  const [version, setVersion] = useState(null);

  useEffect(() => {
    getWhoami().then((r) => setServedBy(r.data)).catch(() => {});
    getNodes().then((r) => setVersion(clusterVersion(r.data))).catch(() => {});
  }, []);

  const leave = () => {
    sessionStorage.removeItem('visitor');
    navigate('/');
  };

  return (
    <div className="shell">
      <aside className="sidebar" aria-label="대시보드 메뉴">
        <div className="context">
          <div className="context-name">hyuk-eks</div>
          <dl className="context-meta">
            <dt>리전</dt>
            <dd>ap-northeast-2</dd>
            <dt>EKS</dt>
            <dd>{version ? `v${version}` : '확인 중'}</dd>
            {servedBy?.mode === 'local' && (
              <>
                <dt>모드</dt>
                <dd>로컬 실행 (Mock 데이터)</dd>
              </>
            )}
          </dl>
        </div>

        <nav className="nav">
          {NAV.map(({ path, label }) => (
            <NavLink key={path} to={path} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div>
            <div className="foot-label">방문자</div>
            <div className="foot-value">{visitor.name || '이름 없음'}</div>
            {visitor.purpose && <div className="foot-label">{visitor.purpose}</div>}
          </div>
          {servedBy && (
            <div title={`요청을 처리한 Backend Pod : ${servedBy.podName} (${servedBy.podIP})`}>
              <div className="foot-label">이 화면을 처리한 Backend Pod</div>
              <div className="mono truncate" style={{ fontSize: 12 }}>{shortPod(servedBy.podName)}</div>
            </div>
          )}
          <div className="foot-row">
            <a className="foot-link" href="/swagger-ui.html" target="_blank" rel="noreferrer">API 문서</a>
            <button type="button" className="btn btn-sm" onClick={leave}>나가기</button>
          </div>
        </div>
      </aside>

      <main className="main" id="main">
        <div className="page">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
