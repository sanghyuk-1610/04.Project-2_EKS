import React, { Suspense, lazy, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Login from './pages/Login';
import Layout from './components/Layout';
import Overview from './pages/Overview';
import K8sFeatures from './pages/K8sFeatures';
import DataLayer from './pages/DataLayer';
import CiCd from './pages/CiCd';
import './index.css';

// 아키텍처 페이지는 다이어그램 아이콘(약 100KB)을 포함해서 열 때만 내려받음
const Architecture = lazy(() => import('./pages/Architecture'));

function App() {
  const [loggedIn, setLoggedIn] = useState(!!sessionStorage.getItem('visitor'));

  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/" element={<Login onLogin={() => setLoggedIn(true)} />} />
        <Route path="/app" element={loggedIn ? <Layout /> : <Navigate to="/" />}>
          <Route index element={<Navigate to="/app/overview" />} />
          <Route path="overview" element={<Overview />} />
          <Route
            path="architecture"
            element={
              <Suspense fallback={<p className="muted">아키텍처 그림을 불러오는 중</p>}>
                <Architecture />
              </Suspense>
            }
          />
          <Route path="k8s" element={<K8sFeatures />} />
          <Route path="data" element={<DataLayer />} />
          <Route path="cicd" element={<CiCd />} />
        </Route>
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
