import React, { useCallback, useRef, useState } from 'react';
import {
  deletePod, errorMessage, getDeployments, getEvents, getHpa, getLoadStatus, getNodes, getPodMetrics, getPods,
  getProbeStatus, getWhoami, setLivenessFail, setLivenessPass, setReadinessFail, setReadinessPass, startLoad, stopLoad,
} from '../api';
import TrendChart from '../components/TrendChart';
import { ActionButton, Bar, EmptyRow, KeyValue, MockTag, Notice, PageHead, Section, Status } from '../components/ui';
import usePolling from '../hooks/usePolling';
import { capacityLabel, clock, dateTime, shortNode, shortPod, shortSha, timeAgo, toneOf } from '../lib/format';

const INTERVAL = 5;
const HISTORY = 36; // 5초 x 36 = 최근 3분
const DELETABLE = ['frontend', 'backend'];
// 명세의 컨테이너 limit (사용량 막대의 기준)
const LIMITS = { frontend: { cpu: 300, mem: 256 }, backend: { cpu: 500, mem: 1024 }, redis: { cpu: 300, mem: 512 } };

const value = (r, fallback) => (r.status === 'fulfilled' ? r.value.data : fallback);
const appOf = (podName) => (podName || '').split('-')[0];

const podTone = (p) => (p.status === 'Running' && String(p.ready || '').startsWith('0/') ? 'warn' : toneOf(p.status));

export default function K8sFeatures() {
  const [d, setD] = useState({
    hpa: null, pods: [], nodes: [], load: false, probes: {}, deployments: [], events: [], metrics: [],
  });
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState({});
  const [result, setResult] = useState({});
  const [lb, setLb] = useState(null);
  const lbRunning = useRef(false);

  const load = useCallback(async () => {
    const r = await Promise.allSettled([
      getHpa(), getPods('app'), getNodes(), getLoadStatus(), getProbeStatus(), getDeployments(), getEvents(15), getPodMetrics(),
    ]);
    const hpa = value(r[0], null);
    setD({
      hpa,
      pods: value(r[1], []),
      nodes: value(r[2], []),
      load: value(r[3], {}).running || false,
      probes: value(r[4], {}),
      deployments: value(r[5], []),
      events: value(r[6], []),
      metrics: value(r[7], []),
    });
    if (hpa) {
      setHistory((h) => [...h.slice(-(HISTORY - 1)), { time: clock(new Date()), cpu: hpa.currentCpuPercent || 0, pods: hpa.currentReplicas || 0 }]);
    }
  }, []);
  const { updatedAt, loading, refresh } = usePolling(load, INTERVAL * 1000);

  const act = async (key, fn, after) => {
    setBusy((b) => ({ ...b, [key]: true }));
    setResult((x) => ({ ...x, [key]: null }));
    try {
      const res = await fn();
      setResult((x) => ({ ...x, [key]: { ok: true, msg: res.data?.message || '요청을 보냈습니다.' } }));
    } catch (e) {
      setResult((x) => ({ ...x, [key]: { ok: false, msg: errorMessage(e) } }));
    } finally {
      setBusy((b) => ({ ...b, [key]: false }));
      setTimeout(refresh, after || 300);
    }
  };

  // /api/whoami 12번 -> 어떤 Pod가 응답했는지 집계
  const runLb = async () => {
    if (lbRunning.current) return;
    lbRunning.current = true;
    setBusy((b) => ({ ...b, lb: true }));
    const counts = {};
    let total = 0;
    try {
      for (let i = 0; i < 12; i += 1) {
        const res = await getWhoami();
        const pod = res.data.podName || 'unknown';
        counts[pod] = (counts[pod] || 0) + 1;
        total += 1;
        setLb({ counts: { ...counts }, total });
      }
    } catch (e) {
      setResult((x) => ({ ...x, lb: { ok: false, msg: errorMessage(e) } }));
    } finally {
      lbRunning.current = false;
      setBusy((b) => ({ ...b, lb: false }));
    }
  };

  const { hpa, pods, nodes, probes, deployments, events, metrics } = d;
  const target = hpa?.targetCpuPercent || 60;
  const karpenter = nodes.filter((n) => n.role === 'Karpenter');
  const spot = karpenter.filter((n) => n.capacityType === 'spot').length;

  return (
    <>
      <PageHead
        title="쿠버네티스"
        lead="버튼으로 클러스터를 직접 움직여 보고, 쿠버네티스가 어떻게 반응하는지 확인합니다."
        updatedAt={updatedAt}
        loading={loading}
        onRefresh={refresh}
        interval={INTERVAL}
      />

      <Section
        id="autoscaling"
        title="오토스케일링"
        desc={`부하를 걸면 backend CPU가 목표(${target}%)를 넘고 HPA가 Pod를 늘립니다. 노드에 자리가 모자라면 Karpenter가 노드를 추가합니다. 부하를 멈추면 HPA 안정화 시간(5분)이 지난 뒤 줄어듭니다.`}
        actions={
          <>
            <MockTag data={hpa} />
            <ActionButton variant="primary" busy={busy.start} disabled={d.load} onClick={() => act('start', startLoad)}>부하 시작</ActionButton>
            <ActionButton busy={busy.stop} disabled={!d.load} onClick={() => act('stop', stopLoad)}>부하 중지</ActionButton>
          </>
        }
      >
        <div className="panel">
          <div className="split">
            <div className="panel-body stack-gap">
              <div>
                <div className="chart-title">backend CPU 사용률</div>
                <TrendChart data={history} dataKey="cpu" unit="%" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} reference={{ value: target, label: `목표 ${target}%` }} ariaLabel="최근 3분 backend CPU 사용률 추이" />
              </div>
              <div>
                <div className="chart-title">backend Pod 수</div>
                <TrendChart data={history} dataKey="pods" step domain={[0, hpa?.maxReplicas || 10]} ticks={[0, 2, 4, 6, 8, 10].filter((t) => t <= (hpa?.maxReplicas || 10))} height={120} ariaLabel="최근 3분 backend Pod 수 추이" />
              </div>
              {history.length < 2 && <p className="muted" style={{ fontSize: 12 }}>몇 초 뒤부터 추이가 그려집니다.</p>}
            </div>
            <div className="panel-body">
              <KeyValue items={[
                ['부하', <Status tone={d.load ? 'warn' : 'idle'}>{d.load ? '부하 거는 중' : '대기'}</Status>],
                ['CPU', hpa ? `${hpa.currentCpuPercent}% (목표 ${target}%)` : null],
                ['backend Pod', hpa ? `현재 ${hpa.currentReplicas}, 희망 ${hpa.desiredReplicas}` : null],
                ['HPA 범위', hpa ? `${hpa.minReplicas} ~ ${hpa.maxReplicas}` : null],
                ['Karpenter 노드', `${karpenter.length}대 (Spot ${spot})`],
              ]} />
              <Notice result={result.start} />
              <Notice result={result.stop} />
            </div>
          </div>
        </div>
      </Section>

      <Section
        id="self-healing"
        title="자가 복구"
        desc="frontend나 backend Pod를 지우면 ReplicaSet이 바로 새 Pod를 만듭니다. 새 이름의 Pod가 5~10초 안에 나타납니다."
        actions={<MockTag data={pods} />}
      >
        <div className="panel table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Pod</th><th scope="col">상태</th><th scope="col">Ready</th><th scope="col" className="num">재시작</th>
                <th scope="col">노드</th><th scope="col">Pod IP</th><th scope="col">생성</th><th scope="col"><span className="visually-hidden">작업</span></th>
              </tr>
            </thead>
            <tbody>
              {pods.map((p) => (
                <tr key={p.name}>
                  <td className="mono" title={p.name}>{shortPod(p.name)}</td>
                  <td><Status tone={podTone(p)}>{p.status}</Status></td>
                  <td className="mono">{p.ready}</td>
                  <td className="mono num">{p.restarts ?? 0}</td>
                  <td className="mono subtle" title={p.nodeName}>{shortNode(p.nodeName)}</td>
                  <td className="mono subtle">{p.podIP}</td>
                  <td className="subtle nowrap">{timeAgo(p.createdAt)}</td>
                  <td className="num">
                    {DELETABLE.includes(p.app) && (
                      <ActionButton size="sm" variant="danger" busy={busy[`del-${p.name}`]}
                        onClick={() => act(`del-${p.name}`, () => deletePod(p.namespace, p.name), 1500)}
                        aria-label={`${p.name} Pod 삭제`}>
                        Pod 삭제
                      </ActionButton>
                    )}
                  </td>
                </tr>
              ))}
              {pods.length === 0 && <EmptyRow colSpan={8}>app 네임스페이스에 Pod가 없습니다.</EmptyRow>}
            </tbody>
          </table>
        </div>
        {Object.entries(result).filter(([k]) => k.startsWith('del-')).slice(-1).map(([k, r]) => <Notice key={k} result={r} />)}
      </Section>

      <Section
        id="probes"
        title="Probe"
        desc="실패 모드는 이 요청을 처리한 backend Pod 하나에만 켜집니다. 어느 Pod인지는 아래 자가 복구 표의 Ready와 재시작 수로 확인할 수 있습니다."
      >
        <div className="cols cols-2">
          <div className="panel"><div className="panel-body">
            <div className="probe-state">
              <h3 className="panel-title">Liveness</h3>
              <Status tone={probes.livenessFailMode ? 'bad' : 'ok'}>{probes.livenessFailMode ? '실패 모드' : '정상'}</Status>
            </div>
            <KeyValue items={[
              ['확인 주소', <span className="mono">GET /healthz</span>],
              ['실패하면', '컨테이너를 재시작합니다. 재시작 수가 올라갑니다.'],
            ]} />
            <div className="btn-row">
              <ActionButton variant="danger" busy={busy.lf} onClick={() => act('lf', setLivenessFail)}>실패 모드 켜기</ActionButton>
              <ActionButton busy={busy.lp} onClick={() => act('lp', setLivenessPass)}>정상으로 되돌리기</ActionButton>
            </div>
            <Notice result={result.lf || result.lp} />
          </div></div>
          <div className="panel"><div className="panel-body">
            <div className="probe-state">
              <h3 className="panel-title">Readiness</h3>
              <Status tone={probes.readinessFailMode ? 'warn' : 'ok'}>{probes.readinessFailMode ? '실패 모드' : '정상'}</Status>
            </div>
            <KeyValue items={[
              ['확인 주소', <span className="mono">GET /readyz</span>],
              ['실패하면', 'Service와 ALB 대상에서 빠집니다. Pod는 살아 있지만 Ready가 0/1이 됩니다.'],
            ]} />
            <div className="btn-row">
              <ActionButton variant="danger" busy={busy.rf} onClick={() => act('rf', setReadinessFail)}>실패 모드 켜기</ActionButton>
              <ActionButton busy={busy.rp} onClick={() => act('rp', setReadinessPass)}>정상으로 되돌리기</ActionButton>
            </div>
            <Notice result={result.rf || result.rp} />
          </div></div>
        </div>
      </Section>

      <Section
        id="load-balancing"
        title="로드밸런싱"
        desc="/api/whoami를 12번 불러서 어떤 backend Pod가 응답했는지 셉니다. ALB가 Pod IP로 바로 나눠 보내는지 확인할 수 있습니다."
        actions={<ActionButton busy={busy.lb} busyLabel={`보내는 중 ${lb?.total || 0}/12`} onClick={runLb}>요청 12번 보내기</ActionButton>}
      >
        <div className="panel table-wrap">
          <table className="table">
            <thead><tr><th scope="col">응답한 Pod</th><th scope="col" style={{ width: '50%' }}>비율</th><th scope="col" className="num">횟수</th></tr></thead>
            <tbody>
              {lb && Object.entries(lb.counts).map(([pod, n]) => (
                <tr key={pod}>
                  <td className="mono">{shortPod(pod)}</td>
                  <td><Bar value={n} max={lb.total} label={`${pod} ${n}회`} /></td>
                  <td className="num">{n}회 ({Math.round((n / lb.total) * 100)}%)</td>
                </tr>
              ))}
              {!lb && <EmptyRow colSpan={3}>요청 12번 보내기를 누르면 결과가 나옵니다.</EmptyRow>}
            </tbody>
          </table>
        </div>
        <Notice result={result.lb} />
      </Section>

      <div className="cols cols-2">
        <Section id="deployments" title="배포 버전" actions={<MockTag data={deployments} />}>
          <div className="panel table-wrap">
            <table className="table">
              <thead><tr><th scope="col">Deployment</th><th scope="col">이미지 태그</th><th scope="col">Ready</th><th scope="col">상태</th></tr></thead>
              <tbody>
                {deployments.map((dep) => (
                  <tr key={dep.name}>
                    <td>{dep.name}</td>
                    <td className="mono">{shortSha(dep.imageTag, 12)}</td>
                    <td className="mono">{dep.ready}/{dep.desired}</td>
                    <td>{dep.rollingUpdate ? <Status tone="busy">Rolling Update</Status> : <Status tone="ok">안정</Status>}</td>
                  </tr>
                ))}
                {deployments.length === 0 && <EmptyRow colSpan={4}>Deployment가 없습니다.</EmptyRow>}
              </tbody>
            </table>
          </div>
        </Section>

        <Section id="usage" title="리소스 사용량" desc="metrics-server 값을 컨테이너 limit과 비교합니다." actions={<MockTag data={metrics} />}>
          <div className="panel table-wrap">
            <table className="table">
              <thead><tr><th scope="col">Pod</th><th scope="col">CPU</th><th scope="col">메모리</th></tr></thead>
              <tbody>
                {metrics.map((m) => {
                  const lim = LIMITS[appOf(m.podName)] || { cpu: 500, mem: 1024 };
                  return (
                    <tr key={m.podName}>
                      <td className="mono">{shortPod(m.podName)}</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Bar value={m.cpuMilli} max={lim.cpu} label={`CPU ${m.cpuMilli}m / ${lim.cpu}m`} />
                          <span className="mono nowrap" style={{ fontSize: 12 }}>{m.cpuMilli}m</span>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Bar value={m.memoryMi} max={lim.mem} label={`메모리 ${m.memoryMi}Mi / ${lim.mem}Mi`} />
                          <span className="mono nowrap" style={{ fontSize: 12 }}>{m.memoryMi}Mi</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {metrics.length === 0 && <EmptyRow colSpan={3}>metrics-server 값이 아직 없습니다.</EmptyRow>}
              </tbody>
            </table>
          </div>
        </Section>
      </div>

      <Section id="nodes" title="노드" desc="시스템 노드그룹은 관리 컴포넌트를, Karpenter 노드는 앱 Pod를 맡습니다." actions={<MockTag data={nodes} />}>
        <div className="panel table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">노드</th><th scope="col">역할</th><th scope="col">용량</th><th scope="col">인스턴스</th>
                <th scope="col">AZ</th><th scope="col">상태</th><th scope="col">kubelet</th><th scope="col">생성</th>
              </tr>
            </thead>
            <tbody>
              {nodes.map((n) => (
                <tr key={n.name}>
                  <td className="mono" title={n.name}>{shortNode(n.name)}</td>
                  <td>{n.role === 'System' ? '시스템 노드그룹' : `Karpenter ${n.nodePool || ''}`}</td>
                  <td>{n.capacityType === 'spot' ? <span className="tag tag-spot">Spot</span> : <span className="tag">{capacityLabel(n.capacityType) || '알 수 없음'}</span>}</td>
                  <td className="mono subtle">{n.instanceType}</td>
                  <td className="mono subtle">{n.zone}</td>
                  <td><Status tone={toneOf(n.status)}>{n.status}</Status></td>
                  <td className="mono subtle">{n.kubeletVersion}</td>
                  <td className="subtle nowrap">{timeAgo(n.createdAt)}</td>
                </tr>
              ))}
              {nodes.length === 0 && <EmptyRow colSpan={8}>노드 정보를 불러오는 중입니다.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="events" title="이벤트" desc="Pod 삭제나 Probe 실패 뒤에 쿠버네티스가 한 일(Killing, Scheduled, Started)이 여기에 남습니다." actions={<MockTag data={events} />}>
        <div className="panel table-wrap">
          <table className="table">
            <thead><tr><th scope="col">시각</th><th scope="col">유형</th><th scope="col">이유</th><th scope="col">대상</th><th scope="col">메시지</th></tr></thead>
            <tbody>
              {events.map((ev, i) => (
                <tr key={`${ev.object}-${ev.reason}-${i}`}>
                  <td className="subtle nowrap">{dateTime(ev.timestamp)}</td>
                  <td><Status tone={ev.type === 'Warning' ? 'warn' : 'idle'}>{ev.type}</Status></td>
                  <td>{ev.reason}</td>
                  <td className="mono subtle">{ev.object}</td>
                  <td className="subtle" style={{ fontSize: 12.5 }}>{ev.message}</td>
                </tr>
              ))}
              {events.length === 0 && <EmptyRow colSpan={5}>최근 이벤트가 없습니다.</EmptyRow>}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}
