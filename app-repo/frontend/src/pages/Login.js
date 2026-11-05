import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createVisitor } from '../api';

const PURPOSES = ['포트폴리오 검토', '면접 준비', '기술 검토', '채용 담당자', '기타'];

const TRY = [
  '부하를 걸어 HPA가 backend Pod를 늘리고, 자리가 모자라면 Karpenter가 노드를 추가하는 과정',
  'Pod를 지웠을 때 ReplicaSet이 새 Pod를 만드는 자가 복구',
  'Redis 캐시 조회와 RDS 직접 조회의 응답 시간 차이',
  'GitHub Actions 빌드부터 ArgoCD Sync까지 이어지는 배포',
];

export default function Login({ onLogin }) {
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !purpose) {
      setError('이름과 방문 목적을 모두 입력하세요.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await createVisitor(name.trim(), purpose);
      sessionStorage.setItem('visitor', JSON.stringify(res.data));
      onLogin();
      navigate('/app/overview');
    } catch {
      setError('서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login">
      <div className="login-grid">
        <div>
          <div className="brand">hyuk-eks<small>인프라 데모</small></div>
          <h1 className="login-title">kubeadm에서 EKS로 옮긴 서비스를 직접 움직여 보는 대시보드</h1>
          <p className="login-lead">
            kubeadm으로 운영하던 3-Tier 이커머스 서비스를 Amazon EKS로 옮겼습니다.
            이 화면은 실제 클러스터에 연결돼 있어서, 아래 동작을 버튼으로 실행하고 결과를 바로 확인할 수 있습니다.
          </p>

          <section className="box login-try" aria-labelledby="try-title">
            <div className="box-head"><h2 className="box-title" id="try-title">해볼 수 있는 것</h2></div>
            <ul>
              {TRY.map((t) => <li key={t}>{t}</li>)}
            </ul>
          </section>

          <table className="table titleblock box" style={{ marginTop: 16 }}>
            <tbody>
              <tr><td>인프라</td><td>Amazon EKS, Karpenter, Terraform (레이어별 state)</td></tr>
              <tr><td>배포</td><td>GitHub Actions (OIDC), ArgoCD (app-of-apps)</td></tr>
              <tr><td>애플리케이션</td><td>React, Spring Boot, RDS MySQL 8.4, Redis 7</td></tr>
            </tbody>
          </table>
        </div>

        <form className="box login-form" onSubmit={submit} noValidate>
          <div className="box-head">
            <div>
              <h2 className="box-title">방문자 등록</h2>
              <p className="box-desc">이름과 방문 목적은 방문 기록으로 RDS에 저장됩니다.</p>
            </div>
          </div>
          <div className="box-body">
            <div className="field">
              <label className="label" htmlFor="visitor-name">이름</label>
              <input
                id="visitor-name"
                className="input"
                type="text"
                autoComplete="name"
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={Boolean(error && !name.trim())}
                autoFocus
              />
            </div>

            <fieldset className="field" style={{ marginTop: 18, border: 0 }}>
              <legend className="label" style={{ marginBottom: 6 }}>방문 목적</legend>
              <div className="choices">
                {PURPOSES.map((p) => (
                  <label key={p} className="choice">
                    <input type="radio" name="purpose" value={p} checked={purpose === p} onChange={() => setPurpose(p)} />
                    {p}
                  </label>
                ))}
              </div>
            </fieldset>

            {error && <div className="notice notice-bad" role="alert">{error}</div>}

            <button type="submit" className="btn btn-primary login-submit" disabled={loading} aria-busy={loading || undefined}>
              {loading && <span className="spinner" aria-hidden="true" />}
              {loading ? '등록하는 중' : '대시보드 열기'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
