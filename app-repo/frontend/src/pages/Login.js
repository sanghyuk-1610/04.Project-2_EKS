import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createVisitor } from '../api';

const REPO_URL = 'https://github.com/sanghyuk-1610/04.Project-2_EKS';

const PURPOSES = ['포트폴리오 검토', '면접 준비', '기술 검토', '채용 담당자', '기타'];

const TRY = [
  '부하를 걸어 Pod와 노드가 늘어나는지 보기',
  'Pod를 지우고 다시 만들어지는지 보기',
  'Redis 캐시와 RDS 응답 시간 비교하기',
  '코드가 배포되는 단계 확인하기',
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
          <h1 className="login-title">kubeadm에서 EKS로 옮긴 쇼핑몰 인프라</h1>
          <p className="login-lead">
            직접 만든 kubeadm 클러스터에서 운영하던 서비스를 Amazon EKS로 옮겼습니다.
            실제 클러스터의 상태를 보고, 부하 테스트와 Pod 복구를 실행해 볼 수 있습니다.
          </p>

          <section className="box login-try" aria-labelledby="try-title">
            <div className="box-head"><h2 className="box-title" id="try-title">해볼 수 있는 것</h2></div>
            <ul>
              {TRY.map((t) => <li key={t}>{t}</li>)}
            </ul>
          </section>

          <table className="table titleblock box" style={{ marginTop: 16 }}>
            <tbody>
              <tr><td>만든 사람</td><td>김상혁</td></tr>
              <tr><td>GitHub</td><td><a className="link" href={REPO_URL} target="_blank" rel="noreferrer">sanghyuk-1610/04.Project-2_EKS</a></td></tr>
              <tr><td>인프라</td><td>Amazon EKS, Karpenter, Terraform (레이어별 state)</td></tr>
              <tr><td>배포</td><td>GitHub Actions (OIDC), ArgoCD (app-of-apps)</td></tr>
              <tr><td>애플리케이션</td><td>React, Spring Boot, RDS MySQL 8.4, Redis 7</td></tr>
              <tr><td>확인 결과</td><td>클러스터 재구축 20분 10초, 부하 테스트 169,667건 중 실패 0건</td></tr>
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
