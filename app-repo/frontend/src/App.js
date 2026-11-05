import React, { Suspense, lazy, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Login from './pages/Login';
import Layout from './components/Layout';
import K8sFeatures from './pages/K8sFeatures';
import DataLayer from './pages/DataLayer';
import CiCd from './pages/CiCd';
import './index.css';

// 개요, 아키텍처는 도면 아이콘(AWS 공식 아이콘, 약 100KB)을 써서 열 때만 내려받음 -> 입장 화면이 가벼움
const Overview = lazy(() => import('./pages/Overview'));
const Architecture = lazy(() => import('./pages/Architecture'));

const sheet = (el) => <Suspense fallback={<p className="muted">도면을 불러오는 중</p>}>{el}</Suspense>;

function App() {
  const [loggedIn, setLoggedIn] = useState(!!sessionStorage.getItem('visitor'));

  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/" element={<Login onLogin={() => setLoggedIn(true)} />} />
        <Route path="/app" element={loggedIn ? <Layout /> : <Navigate to="/" />}>
          <Route index element={<Navigate to="/app/overview" />} />
          <Route path="overview" element={sheet(<Overview />)} />
          <Route path="architecture" element={sheet(<Architecture />)} />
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
