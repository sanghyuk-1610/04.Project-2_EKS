import React, { useCallback, useMemo, useRef, useState } from 'react';
import { getArgoCDStatus, getCiStatus, getDeployments, getHpa, getNodes, getPods } from '../api';
import StackDiagram from '../diagrams/StackDiagram';
import { COMPONENTS, DECISIONS, DETAILS, deployDiagram, networkDiagram, requestDiagram } from '../diagrams/architecture';
import { Box, KeyValue, MockTag, SheetHead } from '../components/ui';
import usePolling from '../hooks/usePolling';
import { CI_LABEL, capacityLabel, shortNode, shortSha } from '../lib/format';

const INTERVAL = 15;

const TABS = [
  { id: 'request', code: 'A-01', label: '요청 흐름', build: requestDiagram },
  { id: 'network', code: 'A-02', label: '네트워크 배치', build: networkDiagram },
  { id: 'deploy', code: 'A-03', label: '배포 흐름', build: deployDiagram },
];

const FIRST_SELECTED = { request: 'alb', network: 'nat', deploy: 'actions' };

const value = (r, fallback) => (r.status === 'fulfilled' ? r.value.data : fallback);

const readyOf = (pods, app) => {
  const list = pods.filter((p) => p.app === app);
  if (!list.length) return null;
  const ready = list.filter((p) => p.status === 'Running' && !String(p.ready || '').startsWith('0/')).length;
  return `Ready ${ready}/${list.length}`;
};

// K8s API 조회 결과 -> 다이어그램 노드의 live 줄
function liveLabels(data) {
  const { nodes, pods, hpa, ci, argocd, deployments } = data;
  const byZone = {};
  nodes.forEach((n) => {
    const z = (byZone[n.zone] = byZone[n.zone] || { total: 0, spot: 0 });
    z.total += 1;
    if (n.capacityType === 'spot') z.spot += 1;
  });
  const zoneLabel = (z) => (z ? `노드 ${z.total}대${z.spot ? `, Spot ${z.spot}` : ''}` : '노드 없음');
  const backendDep = deployments.find((d) => d.name === 'backend');
  return {
    request: {
      frontend: readyOf(pods, 'frontend'),
      backend: hpa ? `Pod ${hpa.currentReplicas}, CPU ${hpa.currentCpuPercent}%` : readyOf(pods, 'backend'),
      redis: readyOf(pods, 'redis'),
    },
    network: {
      'ap-northeast-2a': nodes.length ? zoneLabel(byZone['ap-northeast-2a']) : undefined,
      'ap-northeast-2c': nodes.length ? zoneLabel(byZone['ap-northeast-2c']) : undefined,
      'ap-northeast-2d': nodes.length ? zoneLabel(byZone['ap-northeast-2d']) : undefined,
    },
    deploy: {
      actions: ci?.runNumber ? `#${ci.runNumber} ${CI_LABEL[ci.result] || ci.result}` : undefined,
      argocd: argocd ? `${argocd.syncStatus}, ${argocd.healthStatus}` : undefined,
      workload: backendDep ? `태그 ${shortSha(backendDep.imageTag)}` : undefined,
    },
  };
}

// 선택한 노드의 실시간 정보 (있는 것만)
function liveRows(id, data) {
  const { nodes, pods, hpa, ci, argocd } = data;
  switch (id) {
    case 'nodes':
      return nodes.map((n) => [
        shortNode(n.name),
        `${n.role === 'System' ? '시스템' : `Karpenter ${n.nodePool}`}, ${n.instanceType}, ${capacityLabel(n.capacityType)}, ${n.zone}`,
      ]);
    case 'frontend':
    case 'backend':
    case 'redis':
      return pods.filter((p) => p.app === id).map((p) => [p.name, `${p.status}, Ready ${p.ready}, ${p.podIP}`])
        .concat(id === 'backend' && hpa ? [['HPA', `${hpa.currentReplicas}개 (범위 ${hpa.minReplicas}~${hpa.maxReplicas}), CPU ${hpa.currentCpuPercent}% / 목표 ${hpa.targetCpuPercent}%`]] : []);
    case 'actions':
      return ci?.runNumber
        ? [['마지막 실행', `#${ci.runNumber} ${CI_LABEL[ci.result] || ci.result}, ${ci.duration || ''}`], ['커밋', `${shortSha(ci.commitSha)} ${ci.commitMessage || ''}`]]
        : [];
    case 'argocd':
      return argocd ? [['상태', `${argocd.syncStatus}, ${argocd.healthStatus}`], ['리비전', shortSha(argocd.revision)]] : [];
    default:
      return [];
  }
}

export default function Architecture() {
  const [tab, setTab] = useState('request');
  const [selected, setSelected] = useState(FIRST_SELECTED);
  const [data, setData] = useState({ nodes: [], pods: [], hpa: null, ci: null, argocd: null, deployments: [] });
  const tabRefs = useRef({});

  const load = useCallback(async () => {
    const r = await Promise.allSettled([getNodes(), getPods('app'), getHpa(), getCiStatus(), getArgoCDStatus(), getDeployments()]);
    setData({
      nodes: value(r[0], []),
      pods: value(r[1], []),
      hpa: value(r[2], null),
      ci: value(r[3], null),
      argocd: value(r[4], null),
      deployments: value(r[5], []),
    });
  }, []);
  const { updatedAt, loading, refresh } = usePolling(load, INTERVAL * 1000);

  const live = useMemo(() => liveLabels(data), [data]);
  const current = TABS.find((t) => t.id === tab);
  const diagram = useMemo(() => current.build(live[tab]), [current, live, tab]);
  const selectedId = selected[tab];
  const detail = DETAILS[selectedId];
  const rows = liveRows(selectedId, data);

  // 탭 키보드 이동 (왼쪽, 오른쪽 화살표)
  const onTabKey = (e) => {
    const i = TABS.findIndex((t) => t.id === tab);
    let next = null;
    if (e.key === 'ArrowRight') next = TABS[(i + 1) % TABS.length];
    if (e.key === 'ArrowLeft') next = TABS[(i - 1 + TABS.length) % TABS.length];
    if (next) {
      e.preventDefault();
      setTab(next.id);
      tabRefs.current[next.id]?.focus();
    }
  };

  return (
    <>
      <SheetHead
        code={current.code}
        title={current.label}
        lead="AWS 리소스와 클러스터가 어떻게 이어지는지 도면 세 장으로 봅니다. 그림의 아이콘을 누르면 오른쪽에 설정값이 나옵니다."
        updatedAt={updatedAt}
        loading={loading}
        onRefresh={refresh}
        interval={INTERVAL}
      />

      <div className="tabs" role="tablist" aria-label="아키텍처 도면" onKeyDown={onTabKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            ref={(el) => { tabRefs.current[t.id] = el; }}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            className="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
          >
            <span className="mono">{t.code}</span>{t.label}
          </button>
        ))}
      </div>

      <div className="sheet-grid" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        <div className="sheet-main">
          <StackDiagram
            diagram={diagram}
            selected={selectedId}
            onSelect={(id) => setSelected((s) => ({ ...s, [tab]: id }))}
          />
        </div>

        <aside className="sheet-rail" aria-label="부품 상세와 결정">
          <Box id="part" title={detail?.title || '부품 상세'} actions={rows.length ? <MockTag data={data.nodes} /> : null}>
            {detail ? (
              <>
                <p className="subtle" style={{ marginBottom: 12, fontSize: 13 }}>{detail.desc}</p>
                <KeyValue items={detail.specs} />
                {rows.length > 0 && (
                  <>
                    <h3 className="label" style={{ margin: '16px 0 8px' }}>지금 클러스터</h3>
                    <KeyValue items={rows.map(([k, v]) => [<span className="mono">{k}</span>, v])} />
                  </>
                )}
              </>
            ) : (
              <p className="muted">그림에서 아이콘을 누르면 이 자리에 설정값이 나옵니다.</p>
            )}
          </Box>

          <Box id="decisions" title="이 도면에 담긴 결정">
            <dl className="decisions">
              {DECISIONS[tab].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </Box>
        </aside>

        <div className="sheet-under">
          <Box
            id="components"
            title="클러스터 안 구성 요소"
            desc="핵심 애드온은 EKS 관리형 애드온으로, 나머지는 ArgoCD app-of-apps로 설치합니다. AWS 권한이 필요한 7개만 Pod Identity로 자기 Role을 받습니다."
            flush
          >
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">구성 요소</th>
                    <th scope="col">Namespace</th>
                    <th scope="col">설치</th>
                    <th scope="col">배치</th>
                    <th scope="col">AWS 권한</th>
                  </tr>
                </thead>
                <tbody>
                  {COMPONENTS.map((c) => (
                    <tr key={c.name}>
                      <td>{c.name}</td>
                      <td className="mono subtle">{c.ns}</td>
                      <td className="subtle">{c.install}</td>
                      <td className="subtle">{c.place}</td>
                      <td>{c.aws === '없음' ? <span className="muted">없음</span> : c.aws}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Box>
        </div>
      </div>
    </>
  );
}
