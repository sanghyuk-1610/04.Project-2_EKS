import React, { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  getArgoCDStatus, getCiStatus, getHpa, getNodes, getPods, getProbeStatus, getVisitorStats, getVisitors,
} from '../api';
import ClusterMap from '../components/ClusterMap';
import { KeyValue, MockTag, PageHead, Panel, Section, Status, EmptyRow } from '../components/ui';
import usePolling from '../hooks/usePolling';
import { CI_LABEL, ciTone, dateTime, shortSha, timeAgo, toneOf } from '../lib/format';

const INTERVAL = 10;

const value = (r, fallback) => (r.status === 'fulfilled' ? r.value.data : fallback);

// app=frontend 같은 Pod 묶음의 상태 요약 (Ready 수 / 전체)
function workload(pods, app) {
  const list = pods.filter((p) => p.app === app);
  const ready = list.filter((p) => p.status === 'Running' && !String(p.ready || '').startsWith('0/')).length;
  const tone = list.length === 0 ? 'bad' : ready === list.length ? 'ok' : 'warn';
  return { tone, label: list.length ? `Ready ${ready}/${list.length}` : 'Pod 없음' };
}

export default function Overview() {
  const [data, setData] = useState({
    nodes: [], pods: [], hpa: null, probes: {}, ci: null, argocd: null, visitors: [], stats: null, dbOk: null,
  });

  const load = useCallback(async () => {
    const r = await Promise.allSettled([
      getNodes(), getPods('app'), getHpa(), getProbeStatus(), getCiStatus(), getArgoCDStatus(),
      getVisitors(), getVisitorStats(),
    ]);
    setData({
      nodes: value(r[0], []),
      pods: value(r[1], []),
      hpa: value(r[2], null),
      probes: value(r[3], {}),
      ci: value(r[4], null),
      argocd: value(r[5], null),
      visitors: value(r[6], []),
      stats: value(r[7], null),
      // 방문 기록 조회가 되면 RDS 연결이 살아 있는 것
      dbOk: r[6].status === 'fulfilled',
    });
  }, []);

  const { updatedAt, loading, refresh } = usePolling(load, INTERVAL * 1000);
  const { nodes, pods, hpa, probes, ci, argocd, visitors, stats, dbOk } = data;

  const spot = nodes.filter((n) => n.capacityType === 'spot').length;
  const system = nodes.filter((n) => n.role === 'System').length;
  const readyPods = pods.filter((p) => p.status === 'Running' && !String(p.ready || '').startsWith('0/')).length;
  const fe = workload(pods, 'frontend');
  const be = workload(pods, 'backend');
  const redis = workload(pods, 'redis');

  return (
    <>
      <PageHead
        title="개요"
        lead="지금 클러스터에 떠 있는 노드와 Pod, 서비스 상태, 최근 배포를 한 화면에서 봅니다."
        updatedAt={updatedAt}
        loading={loading}
        onRefresh={refresh}
        interval={INTERVAL}
      />

      <div className="facts" role="list">
        <div className="fact" role="listitem">
          <div className="fact-label">노드</div>
          <div className="fact-value">{nodes.length}대</div>
          <div className="fact-note">시스템 {system}대, Spot {spot}대</div>
        </div>
        <div className="fact" role="listitem">
          <div className="fact-label">app Pod</div>
          <div className="fact-value">{readyPods}/{pods.length}</div>
          <div className="fact-note">Ready / 전체</div>
        </div>
        <div className="fact" role="listitem">
          <div className="fact-label">backend Pod (HPA)</div>
          <div className="fact-value">{hpa?.currentReplicas ?? '-'}</div>
          <div className="fact-note">
            {hpa ? `범위 ${hpa.minReplicas}~${hpa.maxReplicas}, CPU ${hpa.currentCpuPercent}%` : '불러오는 중'}
          </div>
        </div>
        <div className="fact" role="listitem">
          <div className="fact-label">방문자</div>
          <div className="fact-value">{stats ? `${stats.total}명` : '-'}</div>
          <div className="fact-note">{stats ? `오늘 ${stats.today}명` : '불러오는 중'}</div>
        </div>
      </div>

      <Section
        id="cluster"
        title="노드와 Pod 배치"
        desc="AZ별로 노드를 나누고 각 노드에 올라간 app 네임스페이스 Pod를 표시합니다."
        actions={
          <>
            <div className="legend" aria-label="범례">
              <span className="legend-item"><span className="legend-swatch" />On-Demand</span>
              <span className="legend-item"><span className="legend-swatch legend-swatch-spot" />Spot</span>
            </div>
            <MockTag data={nodes} />
          </>
        }
      >
        <div className="panel">
          <ClusterMap nodes={nodes} pods={pods} />
        </div>
      </Section>

      <div className="cols cols-wide-left">
        <Section id="services" title="서비스 상태">
          <div className="panel table-wrap">
            <table className="table">
              <thead>
                <tr><th scope="col">구성 요소</th><th scope="col">구성</th><th scope="col">위치</th><th scope="col">상태</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td>Frontend</td><td className="subtle">React, Nginx</td><td className="subtle">Karpenter default</td>
                  <td><Status tone={fe.tone}>{fe.label}</Status></td>
                </tr>
                <tr>
                  <td>Backend</td><td className="subtle">Spring Boot, HPA 2~10</td><td className="subtle">Karpenter default</td>
                  <td><Status tone={be.tone}>{be.label}</Status></td>
                </tr>
                <tr>
                  <td>Redis</td><td className="subtle">StatefulSet, EBS 5Gi</td><td className="subtle">Karpenter stateful</td>
                  <td><Status tone={redis.tone}>{redis.label}</Status></td>
                </tr>
                <tr>
                  <td>MySQL</td><td className="subtle">RDS db.t4g.micro</td><td className="subtle">ap-northeast-2a</td>
                  <td>
                    {dbOk === null ? <Status>확인 중</Status>
                      : <Status tone={dbOk ? 'ok' : 'bad'}>{dbOk ? '연결됨' : '응답 없음'}</Status>}
                  </td>
                </tr>
                <tr>
                  <td>Liveness Probe</td><td className="subtle mono">/healthz</td><td className="subtle">backend</td>
                  <td><Status tone={probes.livenessFailMode ? 'bad' : 'ok'}>{probes.livenessFailMode ? '실패 모드' : '정상'}</Status></td>
                </tr>
                <tr>
                  <td>Readiness Probe</td><td className="subtle mono">/readyz</td><td className="subtle">backend</td>
                  <td><Status tone={probes.readinessFailMode ? 'warn' : 'ok'}>{probes.readinessFailMode ? '실패 모드' : '정상'}</Status></td>
                </tr>
              </tbody>
            </table>
          </div>
        </Section>

        <Section
          id="delivery"
          title="최근 배포"
          actions={<><MockTag data={ci} /><Link className="foot-link" to="/app/cicd">배포 파이프라인 보기</Link></>}
        >
          <div className="panel">
            <div className="panel-body">
              <h3 className="panel-title" style={{ marginBottom: 10 }}>GitHub Actions</h3>
              {ci ? (
                <KeyValue items={[
                  ['결과', <Status tone={ciTone(ci.result)}>{CI_LABEL[ci.result] || ci.result}</Status>],
                  ci.runNumber && ['실행', `#${ci.runNumber}, ${timeAgo(ci.startedAt)}`],
                  ci.commitSha && ['커밋', <><span className="mono">{shortSha(ci.commitSha)}</span> <span className="subtle">{ci.commitMessage}</span></>],
                  ci.duration && ['소요 시간', ci.duration],
                ]} />
              ) : <p className="muted">불러오는 중</p>}
            </div>
            <div className="panel-body" style={{ borderTop: '1px solid var(--rule-soft)' }}>
              <h3 className="panel-title" style={{ marginBottom: 10 }}>ArgoCD</h3>
              {argocd ? (
                <KeyValue items={[
                  ['동기화', <Status tone={toneOf(argocd.syncStatus)}>{argocd.syncStatus}</Status>],
                  ['상태', <Status tone={toneOf(argocd.healthStatus)}>{argocd.healthStatus}</Status>],
                  ['리비전', <span className="mono">{shortSha(argocd.revision)}</span>],
                  argocd.lastSyncedAt && ['마지막 Sync', `${timeAgo(argocd.lastSyncedAt)} (${dateTime(argocd.lastSyncedAt)})`],
                ]} />
              ) : <p className="muted">불러오는 중</p>}
            </div>
          </div>
        </Section>
      </div>

      <Section id="visitors" title="최근 방문자" desc="입장할 때 남긴 이름과 방문 목적은 RDS visitors 테이블에 저장됩니다.">
        <div className="panel table-wrap">
          <table className="table">
            <thead>
              <tr><th scope="col">이름</th><th scope="col">방문 목적</th><th scope="col">방문 시각</th></tr>
            </thead>
            <tbody>
              {visitors.slice().reverse().slice(0, 6).map((v) => (
                <tr key={v.id}>
                  <td>{v.name}</td>
                  <td className="subtle">{v.purpose}</td>
                  <td className="subtle nowrap">{dateTime(v.visitedAt)}</td>
                </tr>
              ))}
              {visitors.length === 0 && <EmptyRow colSpan={3}>아직 방문 기록이 없습니다.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}
