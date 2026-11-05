import React, { useCallback, useState } from 'react';
import { errorMessage, getArgoCDStatus, getCiStatus, getDeployments, triggerArgoCD, triggerCi } from '../api';
import { ActionButton, Box, Callout, EmptyRow, KeyValue, MockTag, Notice, SheetHead, Status } from '../components/ui';
import usePolling from '../hooks/usePolling';
import { CI_LABEL, ciTone, dateTime, sameCommit, shortSha, timeAgo, toneOf } from '../lib/format';

const INTERVAL = 10;
const ARGOCD_URL = 'https://argocd.hyuk-1610.com';

const value = (r, fallback) => (r.status === 'fulfilled' ? r.value.data : fallback);

const CI_YAML = `# .github/workflows/ci.yml (요약)
on:
  push:
    branches: [main]
    paths: ['app-repo/**']
  workflow_dispatch: {}          # 대시보드의 워크플로 실행 버튼

permissions:
  id-token: write                # OIDC 토큰 발급
  contents: write                # config-repo 태그 commit

steps:
  - configure-aws-credentials    # role: hyuk-eks-gha-ecr-push
  - amazon-ecr-login
  - docker build, push           # frontend, backend : 커밋 SHA 태그
  - kustomize edit set image     # config-repo/overlays/prod
  - git commit, push             # config-repo/** 만 바뀜 -> 재실행 없음`;

const ARGO_YAML = `# ArgoCD Application (요약)
metadata:
  name: project1-prod-app
  namespace: argocd
spec:
  source:
    repoURL: git@github.com:sanghyuk-1610/04.Project-2_EKS.git
    targetRevision: main
    path: config-repo/overlays/prod
  destination:
    namespace: app
  syncPolicy:
    automated: { prune: true, selfHeal: true }
    syncOptions: [CreateNamespace=true]`;

// 단계별 상태 계산 (CI 결과, ArgoCD 상태, Deployment 상태)
function stepsOf(ci, argocd, deployments) {
  const r = ci?.result;
  const built = r === 'SUCCESS';
  const ciStep = (i) => {
    if (!ci || r === 'NO_RUNS') return 'idle';
    if (built) return 'ok';
    if (r === 'RUNNING' || r === 'QUEUED') return i === 1 ? 'busy' : i < 1 ? 'ok' : 'idle';
    if (r === 'FAILURE' || r === 'TIMED_OUT') return i === 1 ? 'bad' : i < 1 ? 'ok' : 'idle';
    return i === 0 ? 'ok' : 'warn';
  };
  const syncTone = !argocd ? 'idle'
    : argocd.operationPhase === 'Running' ? 'busy'
      : toneOf(argocd.syncStatus);
  const rolling = deployments.some((d) => d.rollingUpdate);
  const rolloutTone = !deployments.length ? 'idle' : rolling ? 'busy' : 'ok';
  return [
    { title: 'main에 push', where: 'app-repo', tone: ciStep(0), detail: ci?.commitSha ? shortSha(ci.commitSha) : null, mono: true },
    { title: '이미지 빌드', where: 'GitHub Actions', tone: ciStep(1), detail: ci?.runNumber ? `#${ci.runNumber} ${CI_LABEL[r] || r}` : null },
    { title: 'ECR에 push', where: 'OIDC Role', tone: ciStep(2), detail: built ? '커밋 SHA 태그' : null },
    { title: '이미지 태그 변경', where: 'config-repo', tone: ciStep(3), detail: built ? 'kustomize edit' : null },
    { title: 'Sync', where: 'ArgoCD', tone: syncTone, detail: argocd ? `${argocd.syncStatus}, ${argocd.healthStatus}` : null },
    { title: 'Rolling Update', where: 'EKS', tone: rolloutTone, detail: rolling ? '새 Pod로 교체 중' : deployments.length ? '모든 Pod Ready' : null },
  ];
}

const TONE_LABEL = { ok: '완료', busy: '진행 중', bad: '실패', warn: '확인 필요', idle: '대기' };

export default function CiCd() {
  const [ci, setCi] = useState(null);
  const [argocd, setArgocd] = useState(null);
  const [deployments, setDeployments] = useState([]);
  const [busy, setBusy] = useState({});
  const [result, setResult] = useState({});

  const load = useCallback(async () => {
    const r = await Promise.allSettled([getCiStatus(), getArgoCDStatus(), getDeployments()]);
    setCi(value(r[0], null));
    setArgocd(value(r[1], null));
    setDeployments(value(r[2], []));
  }, []);
  const { updatedAt, loading, refresh } = usePolling(load, INTERVAL * 1000);

  const act = async (key, fn) => {
    setBusy((b) => ({ ...b, [key]: true }));
    setResult((x) => ({ ...x, [key]: null }));
    try {
      const res = await fn();
      setResult((x) => ({ ...x, [key]: { ok: true, msg: res.data?.message || '요청을 보냈습니다.' } }));
    } catch (e) {
      setResult((x) => ({ ...x, [key]: { ok: false, msg: errorMessage(e) } }));
    } finally {
      setBusy((b) => ({ ...b, [key]: false }));
      setTimeout(refresh, 1500);
    }
  };

  const steps = stepsOf(ci, argocd, deployments);

  return (
    <>
      <SheetHead
        code="P-01"
        title="배포 파이프라인"
        lead="main에 push한 코드가 클러스터에 올라가기까지의 상태를 봅니다. 워크플로 실행과 ArgoCD Sync를 여기서 요청할 수 있습니다."
        updatedAt={updatedAt}
        loading={loading}
        onRefresh={refresh}
        interval={INTERVAL}
        extra={<MockTag data={[ci ? [ci] : [], argocd ? [argocd] : []]} />}
      />

      <div className="stack">
        <Box id="flow" title="배포 순서" desc="1~4단계는 GitHub Actions가, 5~6단계는 클러스터 안의 ArgoCD가 합니다. CI는 클러스터에 접근하지 않습니다." flush>
          <ol className="steps">
            {steps.map((st, i) => (
              <li className="step" key={st.title}>
                <Callout n={i + 1} />
                <div className="step-title">{st.title}</div>
                <div className="step-where">{st.where}</div>
                <div style={{ marginTop: 8 }}><Status tone={st.tone}>{TONE_LABEL[st.tone]}</Status></div>
                {st.detail && <div className={`step-detail${st.mono ? ' mono' : ''}`}>{st.detail}</div>}
              </li>
            ))}
          </ol>
        </Box>

        <div className="grid grid-2">
          <Box
            id="ci"
            title="GitHub Actions"
            desc="워크플로 실행은 workflow_dispatch로 main 브랜치를 다시 빌드합니다."
            actions={<ActionButton variant="primary" size="sm" busy={busy.ci} busyLabel="요청하는 중" onClick={() => act('ci', triggerCi)}>워크플로 실행</ActionButton>}
            foot={result.ci ? <Notice result={result.ci} /> : null}
          >
            {ci ? (
              <KeyValue items={[
                ['워크플로', <span className="mono">{ci.workflow} ({ci.branch})</span>],
                ['최근 실행', ci.runNumber ? <><Status tone={ciTone(ci.result)}>{CI_LABEL[ci.result] || ci.result}</Status> <span className="subtle">#{ci.runNumber}</span></> : CI_LABEL.NO_RUNS],
                ci.commitSha && ['커밋', <><span className="mono">{shortSha(ci.commitSha)}</span> {ci.commitMessage}</>],
                ci.actor && ['실행', `${ci.actor}, ${ci.event === 'workflow_dispatch' ? '수동 실행' : ci.event}`],
                ci.startedAt && ['시작', `${timeAgo(ci.startedAt)} (${dateTime(ci.startedAt)})`],
                ci.duration && ['소요 시간', ci.duration],
                ci.pageUrl && ['기록', <a className="link" href={ci.pageUrl} target="_blank" rel="noreferrer">GitHub에서 실행 기록 보기</a>],
              ]} />
            ) : <p className="muted">불러오는 중</p>}
          </Box>

          <Box
            id="argocd"
            title="ArgoCD"
            desc="Sync 실행은 토큰 없이 K8s API로 Application CR에 operation을 넣습니다."
            actions={<ActionButton variant="primary" size="sm" busy={busy.sync} busyLabel="요청하는 중" onClick={() => act('sync', triggerArgoCD)}>Sync 실행</ActionButton>}
            foot={result.sync ? <Notice result={result.sync} /> : null}
          >
            {argocd ? (
              <KeyValue items={[
                ['Application', <span className="mono">{argocd.namespace}/{argocd.name}</span>],
                ['동기화', <Status tone={toneOf(argocd.syncStatus)}>{argocd.syncStatus}</Status>],
                ['상태', <Status tone={toneOf(argocd.healthStatus)}>{argocd.healthStatus}</Status>],
                ['리비전', <span className="mono">{shortSha(argocd.revision)}</span>],
                argocd.lastSyncedAt && ['마지막 Sync', `${timeAgo(argocd.lastSyncedAt)} (${argocd.operationPhase || '결과 없음'})`],
                argocd.reconciledAt && ['마지막 비교', timeAgo(argocd.reconciledAt)],
                ['화면', <a className="link" href={ARGOCD_URL} target="_blank" rel="noreferrer">ArgoCD 열기</a>],
              ]} />
            ) : <p className="muted">불러오는 중</p>}
          </Box>
        </div>

        <Box
          id="versions"
          title="배포된 버전"
          desc="클러스터에서 돌고 있는 이미지 태그가 GitHub Actions 마지막 빌드의 커밋과 같은지 비교합니다."
          actions={<MockTag data={deployments} />}
          flush
        >
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th scope="col">Deployment</th><th scope="col">실행 중인 태그</th><th scope="col">마지막 빌드 커밋</th><th scope="col">Ready</th><th scope="col">결과</th></tr>
              </thead>
              <tbody>
                {deployments.map((dep) => {
                  const latest = sameCommit(dep.imageTag, ci?.commitSha);
                  return (
                    <tr key={dep.name}>
                      <td>{dep.name}</td>
                      <td className="mono">{shortSha(dep.imageTag, 12)}</td>
                      <td className="mono subtle">{ci?.commitSha ? shortSha(ci.commitSha) : '없음'}</td>
                      <td className="mono">{dep.ready}/{dep.desired}</td>
                      <td>
                        {dep.rollingUpdate ? <Status tone="busy">배포 중</Status>
                          : latest ? <Status tone="ok">마지막 빌드가 배포됨</Status>
                            : <Status tone="warn">이전 빌드</Status>}
                      </td>
                    </tr>
                  );
                })}
                {deployments.length === 0 && <EmptyRow colSpan={5}>Deployment 정보를 불러오는 중입니다.</EmptyRow>}
              </tbody>
            </table>
          </div>
        </Box>

        <Box id="config" title="설정 요약">
          <div className="grid grid-2">
            <pre className="code" aria-label="GitHub Actions 워크플로 요약">{CI_YAML}</pre>
            <pre className="code" aria-label="ArgoCD Application 요약">{ARGO_YAML}</pre>
          </div>
        </Box>
      </div>
    </>
  );
}
