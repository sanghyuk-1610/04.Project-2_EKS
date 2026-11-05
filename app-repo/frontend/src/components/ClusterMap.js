import React, { useEffect, useRef } from 'react';
import { Status } from './ui';
import { capacityLabel, shortNode, shortPod, timeAgo, toneOf } from '../lib/format';

// 명세 기준 AZ 순서 (VPC 서브넷 2a, 2c, 2d)
const ZONES = ['ap-northeast-2a', 'ap-northeast-2c', 'ap-northeast-2d'];

// 클러스터 밖 AWS 리소스 위치 (01-2 명세 : NAT 1개, RDS Single-AZ 모두 2a)
const AWS_IN_ZONE = {
  'ap-northeast-2a': [
    { name: 'NAT Gateway', note: 'Public 서브넷' },
    { name: 'RDS MySQL 8.4', note: 'Single-AZ' },
  ],
};

const NODE_ORDER = { System: 0, Karpenter: 1, Worker: 2 };
const POOL_ORDER = { system: 0, default: 1, stateful: 2 };

const sortNodes = (a, b) =>
  (NODE_ORDER[a.role] ?? 9) - (NODE_ORDER[b.role] ?? 9) ||
  (POOL_ORDER[a.nodePool] ?? 9) - (POOL_ORDER[b.nodePool] ?? 9) ||
  a.name.localeCompare(b.name);

// Pod 상태 : Running인데 Ready가 아니면(Readiness 실패) 주의로 표시
export const podTone = (pod) => {
  if (pod.status === 'Running' && pod.ready && pod.ready.startsWith('0/')) return 'warn';
  return toneOf(pod.status);
};

// 처음 화면에 있던 것은 그대로, 갱신 후 새로 생긴 노드, Pod만 표시 효과를 줌
function useNewNames(names) {
  const seen = useRef(null);
  const fresh = new Set();
  if (seen.current) names.forEach((n) => { if (!seen.current.has(n)) fresh.add(n); });
  useEffect(() => {
    if (names.length) seen.current = new Set(names);
  });
  return fresh;
}

// 1시간 안에 생긴 노드는 언제 생겼는지 보여줌 (Karpenter가 방금 띄운 노드 구분)
const recent = (iso) => iso && Date.now() - new Date(iso).getTime() < 3600_000;

function NodeBox({ node, pods, isNew, newPods }) {
  const system = node.role === 'System';
  const spot = node.capacityType === 'spot';
  const cls = ['node', system && 'node-system', spot && 'node-spot', isNew && 'node-new'].filter(Boolean).join(' ');
  return (
    <div className={cls}>
      <div className="node-head">
        <span className="node-name" title={node.name}>{shortNode(node.name)}</span>
        <Status tone={toneOf(node.status)}>{node.status}</Status>
      </div>
      <div className="node-meta">
        <span>{system ? '시스템 노드그룹' : `Karpenter ${node.nodePool || ''}`}</span>
        <span className="mono">{node.instanceType}</span>
        <span>{capacityLabel(node.capacityType)}</span>
        {!system && recent(node.createdAt) && <span>{timeAgo(node.createdAt)} 추가</span>}
      </div>
      {system ? (
        <div className="node-note">ArgoCD, Karpenter, LBC 같은 관리 Pod가 뜨는 노드</div>
      ) : pods.length ? (
        <div className="pods">
          {pods.map((p) => (
            <span
              key={p.name}
              className={`pod${newPods.has(p.name) ? ' pod-new' : ''}`}
              title={`${p.name}\n${p.status}, Ready ${p.ready || '-'}, IP ${p.podIP || '-'}`}
            >
              <span className={`status status-${podTone(p)}`}><span className="status-dot" aria-hidden="true" /></span>
              {shortPod(p.name)}
            </span>
          ))}
        </div>
      ) : (
        <div className="node-note">app Pod 없음</div>
      )}
    </div>
  );
}

export default function ClusterMap({ nodes, pods }) {
  const zones = [...new Set([...ZONES, ...nodes.map((n) => n.zone).filter(Boolean)])];
  const newNodes = useNewNames(nodes.map((n) => n.name));
  const newPods = useNewNames(pods.map((p) => p.name));

  return (
    <div className="cmap">
      {zones.map((zone) => {
        const zoneNodes = nodes.filter((n) => n.zone === zone).sort(sortNodes);
        const podCount = pods.filter((p) => zoneNodes.some((n) => n.name === p.nodeName)).length;
        return (
          <div className="cmap-zone" key={zone}>
            <div className="cmap-zone-head">
              <span className="cmap-zone-name">{zone}</span>
              <span className="cmap-zone-count">노드 {zoneNodes.length}, Pod {podCount}</span>
            </div>
            <div className="cmap-stack">
              {zoneNodes.map((node) => (
                <NodeBox
                  key={node.name}
                  node={node}
                  pods={pods.filter((p) => p.nodeName === node.name)}
                  isNew={newNodes.has(node.name)}
                  newPods={newPods}
                />
              ))}
              {zoneNodes.length === 0 && <div className="node-note">이 AZ에는 노드가 없습니다.</div>}
            </div>
            {AWS_IN_ZONE[zone] && (
              <div className="cmap-aws">
                {AWS_IN_ZONE[zone].map((r) => (
                  <div className="aws-res" key={r.name}>
                    <strong>{r.name}</strong>
                    <span>{r.note}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
