import React, { useCallback, useMemo, useState } from 'react';
import {
  getArgoCDStatus, getCiStatus, getClusterInfo, getDependencies, getDeployments, getEvents, getNodes, getPods, getSecrets, getWhoami,
} from '../api';
import StackDiagram from '../diagrams/StackDiagram';
import { networkDiagram } from '../diagrams/architecture';
import { podTone } from '../components/ClusterMap';
import { Box, Callout, EmptyRow, MockTag, SheetHead, Status } from '../components/ui';
import usePolling from '../hooks/usePolling';
import { eventText, shortObject } from '../lib/events';
import { hhmmss, minorVersion, shortPod, shortSha } from '../lib/format';

const INTERVAL = 10;
const ZONES = ['ap-northeast-2a', 'ap-northeast-2c', 'ap-northeast-2d'];
const POOL_ORDER = { system: 0, default: 1, stateful: 2 };
const PULL_ERRORS = ['ErrImagePull', 'ImagePullBackOff', 'InvalidImageName'];

const value = (r, fallback) => (r.status === 'fulfilled' ? r.value.data : fallback);
const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => (d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hhmmss(d.getTime())}` : '');

// AZ 하나의 노드 요약 : 도면의 EC2 아래 글자와 인스턴스 칩, 리소스 상태 10~12번
function zoneSummary(nodes, zone) {
  const list = nodes.filter((n) => n.zone === zone);
  const spot = list.filter((n) => n.capacityType === 'spot').length;
  const notReady = list.filter((n) => n.status !== 'Ready').length;
  const groups = {};
  list.forEach((n) => {
    // 관리형 노드그룹 이름(hyuk-eks-system)은 칩에 안 들어가서 역할 이름으로 표시
    const pool = n.role === 'System' ? 'system' : n.nodePool || 'node';
    const spotNode = n.capacityType === 'spot';
    const k = `${pool}${spotNode ? '-spot' : ''}`;
    groups[k] = groups[k] || { label: pool, n: 0, spot: spotNode, title: `${pool} ${spotNode ? 'Spot' : 'On-Demand'}` };
    groups[k].n += 1;
  });
  const chips = Object.values(groups).sort((a, b) => (POOL_ORDER[a.label] ?? 9) - (POOL_ORDER[b.label] ?? 9) || a.spot - b.spot);
  return {
    count: list.length,
    text: list.length ? `노드 ${list.length}대${spot ? `, Spot ${spot}` : ''}` : '노드 없음',
    state: list.length ? `${list.length}대${spot ? `, Spot ${spot}` : ''}` : '없음',
    tone: !list.length ? 'idle' : notReady ? 'warn' : 'ok',
    chips,
  };
}

// 리소스 상태 : 상태 점이 있는 행만 실시간 확인값, 없는 행은 설계값 (backend에 AWS 권한이 없어서)
function resourceRows(d, local) {
  const { cluster, pods, deployments, secrets, ci, deps } = d;
  const appPods = pods.filter((p) => p.app === 'frontend' || p.app === 'backend');
  // readiness gate는 Pod가 만들어질 때만 붙음 -> ALB 연결 전에 만들어진 Pod(첫 배포)에는 없어서 Pod Ready로 대신 판단
  const gated = appPods.length > 0 && appPods.every((p) => p.targetHealth);
  const healthy = appPods.filter((p) => (p.targetHealth ? p.targetHealth === 'healthy' : podTone(p) === 'ok')).length;
  const pullFailed = pods.some((p) => PULL_ERRORS.includes(p.status));
  const tags = [...new Set(deployments.map((x) => shortSha(x.imageTag)))];
  const readySecrets = secrets.filter((s) => s.ready).length;
  const zones = ZONES.map((z) => zoneSummary(d.nodes, z));
  const rds = deps?.rds;

  const live = (tone, state, source) => ({ tone, state, source });
  const fixed = (state, source) => ({ tone: null, state, source });

  return [
    {
      no: 1, name: 'Amazon EKS', where: '리전, 컨트롤 플레인',
      ...(!cluster ? live('idle', '확인 중')
        : cluster.reachable ? live('ok', `API 응답 v${minorVersion(cluster.version) || '?'}`, 'K8s API /version 응답')
          : live('bad', '응답 없음', 'K8s API /version 호출 실패')),
    },
    { no: 2, name: 'Amazon S3', where: '리전, Gateway Endpoint', ...fixed('Loki, ECR 레이어', 'Terraform data 레이어 설계값') },
    {
      no: 3, name: 'Amazon ECR', where: '리전',
      ...(!pods.length ? live('idle', '확인 중')
        : pullFailed ? live('bad', 'pull 실패', 'Pod 상태 ImagePullBackOff')
          : live('ok', tags.length === 1 ? `태그 ${tags[0]}` : 'pull 정상', '실행 중인 Pod의 이미지 pull 상태')),
    },
    {
      no: 4, name: 'Secrets Manager', where: '리전, ESO가 읽음',
      ...(!secrets.length ? live('idle', '확인 중')
        : live(readySecrets === secrets.length ? 'ok' : readySecrets ? 'warn' : 'bad', `동기화 ${readySecrets}/${secrets.length}`, 'ExternalSecret Ready 조건')),
    },
    { no: 5, name: 'CloudWatch Logs', where: '리전', ...fixed('control plane 로그', 'api, audit, authenticator 7일') },
    { no: 6, name: 'AWS IAM', where: '리전', ...fixed('Pod Identity 8개', 'Terraform eks 레이어 설계값') },
    {
      no: 7, name: 'ALB', where: 'Public 서브넷 3개',
      ...(!appPods.length ? live('idle', '확인 중')
        : live(healthy === appPods.length ? 'ok' : healthy ? 'warn' : 'bad',
          gated ? `대상 ${healthy}/${appPods.length} healthy` : `Pod ${healthy}/${appPods.length} Ready`,
          gated ? 'LBC readiness gate 조건 (target-health)' : 'ALB 연결 전에 만들어진 Pod가 있어 Pod Ready 조건으로 표시')),
    },
    {
      no: 8, name: 'NAT Gateway', where: '2a Public',
      ...(!ci ? live('idle', '확인 중')
        : !ci.mock || local ? live('ok', '외부 통신 정상', 'backend -> api.github.com 응답으로 확인')
          : live('warn', 'GitHub API 응답 없음', 'backend -> api.github.com 호출 실패')),
    },
    {
      no: 9, name: 'RDS MySQL 8.4', where: '2a Private, Single-AZ',
      ...(!rds ? live('idle', '확인 중')
        : rds.ok ? live('ok', `연결됨 ${rds.ms}ms`, 'backend에서 SELECT 1')
          : live('bad', '응답 없음', 'backend에서 SELECT 1 실패')),
    },
    ...zones.map((z, i) => ({
      no: 10 + i, name: 'EKS 노드', where: `${ZONES[i].slice(-2)} Private`,
      ...(d.nodes.length ? live(z.tone, z.state, 'K8s Node 목록 (Ready 조건)') : live('idle', '확인 중')),
    })),
  ];
}

export default function Overview() {
  const [d, setD] = useState({
    nodes: [], pods: [], argocd: null, ci: null, deployments: [], events: [], cluster: null, secrets: [], deps: null, whoami: null,
  });

  const load = useCallback(async () => {
    const r = await Promise.allSettled([
      getNodes(), getPods('app'), getArgoCDStatus(), getCiStatus(), getDeployments(), getEvents(6),
      getClusterInfo(), getSecrets(), getDependencies(), getWhoami(),
    ]);
    setD({
      nodes: value(r[0], []),
      pods: value(r[1], []),
      argocd: value(r[2], null),
      ci: value(r[3], null),
      deployments: value(r[4], []),
      events: value(r[5], []),
      cluster: value(r[6], null),
      secrets: value(r[7], []),
      deps: value(r[8], null),
      whoami: value(r[9], null),
    });
  }, []);
  const { updatedAt, loading, refresh } = usePolling(load, INTERVAL * 1000);

  const local = d.whoami?.mode === 'local';
  const diagram = useMemo(() => {
    const live = {};
    if (d.nodes.length) ZONES.forEach((z) => { live[z] = zoneSummary(d.nodes, z); });
    return networkDiagram(live, { callouts: true });
  }, [d.nodes]);
  const bom = resourceRows(d, local);
  const tag = d.deployments.find((x) => x.name === 'backend')?.imageTag;

  return (
    <>
      <SheetHead
        title="네트워크 배치와 지금 상태"
        lead="AWS 리소스가 어느 서브넷에 있는지와 지금 상태를 한 장으로 봅니다. 그림의 번호는 오른쪽 리소스 상태의 번호입니다."
        updatedAt={updatedAt}
        loading={loading}
        onRefresh={refresh}
        interval={INTERVAL}
        extra={<MockTag data={[d.nodes, d.pods, d.ci ? [d.ci] : []]} />}
      />

      <div className="sheet-grid">
        <div className="sheet-main">
          <StackDiagram diagram={diagram} hideCaption />
        </div>

        <aside className="sheet-rail" aria-label="리소스 상태와 배포 정보">
          <Box id="bom" title="리소스 상태" flush foot={(
            <div className="legend">
              <span><i className="sw" />On-Demand</span>
              <span><i className="sw sw-dash" />Spot</span>
              <span><Status tone="ok">정상</Status></span>
              <span><Status tone="warn">주의</Status></span>
              <span>점 없음 = 설계값</span>
            </div>
          )}>
            <table className="table bom">
              <tbody>
                {bom.map((row) => (
                  <tr key={row.no}>
                    <td className="no"><Callout n={row.no} /></td>
                    <td>
                      <div className="nm">{row.name}</div>
                      <div className="wh">{row.where}</div>
                    </td>
                    <td className="st" title={row.source}>
                      {row.tone ? <Status tone={row.tone}>{row.state}</Status> : <span className="fixed">{row.state}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Box>

          <Box id="titleblock" title="배포 정보" flush>
            <table className="table titleblock">
              <tbody>
                <tr><td>프로젝트</td><td className="big">hyuk-eks</td></tr>
                <tr><td>리전</td><td className="mono">ap-northeast-2</td></tr>
                <tr><td>클러스터</td><td className="mono">{d.cluster?.version ? `EKS v${minorVersion(d.cluster.version)}` : '확인 중'}</td></tr>
                <tr><td>리비전</td><td className="mono">{d.argocd ? `${shortSha(d.argocd.revision)} (ArgoCD ${d.argocd.syncStatus})` : '확인 중'}</td></tr>
                <tr><td>이미지</td><td className="mono">{tag ? `${shortSha(tag)}${d.ci?.runNumber ? ` (GHA #${d.ci.runNumber})` : ''}` : '확인 중'}</td></tr>
                <tr><td>처리 Pod</td><td className="mono" title="이 화면의 마지막 요청을 처리한 backend Pod">{d.whoami ? shortPod(d.whoami.podName) : '확인 중'}</td></tr>
                <tr><td>갱신</td><td className="mono">{stamp(updatedAt)}</td></tr>
              </tbody>
            </table>
          </Box>
        </aside>

        <div className="sheet-under">
          <Box id="events" title="최근 이벤트" flush>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th scope="col">시각</th><th scope="col">유형</th><th scope="col">이유</th><th scope="col">대상</th><th scope="col">내용</th></tr>
                </thead>
                <tbody>
                  {d.events.map((ev, i) => (
                    <tr key={`${ev.object}-${ev.reason}-${i}`}>
                      <td className="mono subtle nowrap">{ev.timestamp ? hhmmss(new Date(ev.timestamp).getTime()) : ''}</td>
                      <td><Status tone={ev.type === 'Warning' ? 'warn' : 'idle'}>{ev.type}</Status></td>
                      <td>{ev.reason}</td>
                      <td className="mono subtle">{shortObject(ev.object)}</td>
                      <td className="subtle" title={ev.message}>{eventText(ev)}</td>
                    </tr>
                  ))}
                  {d.events.length === 0 && <EmptyRow colSpan={5}>최근 이벤트가 없습니다.</EmptyRow>}
                </tbody>
              </table>
            </div>
          </Box>
        </div>
      </div>
    </>
  );
}
