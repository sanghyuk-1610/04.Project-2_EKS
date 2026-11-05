import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  deletePod, errorMessage, getEvents, getHpa, getLoadStatus, getNodes, getPodMetrics, getPods, getProbeStatus, getTimeline,
  getWhoami, setLivenessFail, setReadinessFail, startLoad, stopLoad,
} from '../api';
import ClusterMap, { podTone } from '../components/ClusterMap';
import Timeline from '../components/Timeline';
import { ActionButton, Bar, Box, Callout, EmptyRow, MockTag, Notice, SheetHead, Status } from '../components/ui';
import usePolling from '../hooks/usePolling';
import { eventText, shortObject } from '../lib/events';
import { byCreated, hhmmss, mmss, shortNode, shortPod, timeAgo } from '../lib/format';

const INTERVAL = 5;
const DELETABLE = ['frontend', 'backend'];
// 명세의 컨테이너 limit (사용량 막대의 기준)
const LIMITS = { frontend: { cpu: 300, mem: 256 }, backend: { cpu: 500, mem: 1024 }, redis: { cpu: 300, mem: 512 } };

const value = (r, fallback) => (r.status === 'fulfilled' ? r.value.data : fallback);
const appOf = (podName) => (podName || '').split('-')[0];

// 1초마다 다시 그림 (부하 남은 시간)
function useTicker(active) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [active]);
}

export default function K8sFeatures() {
  const [d, setD] = useState({
    hpa: null, pods: [], nodes: [], load: { running: false }, probes: {}, events: [], metrics: [],
  });
  const [timeline, setTimeline] = useState(null);
  const [busy, setBusy] = useState({});
  const [result, setResult] = useState(null);
  const [podResult, setPodResult] = useState(null);
  const [lb, setLb] = useState(null);
  const [active, setActive] = useState(null);
  const lbRunning = useRef(false);

  const load = useCallback(async () => {
    const r = await Promise.allSettled([
      getHpa(), getPods('app'), getNodes(), getLoadStatus(), getProbeStatus(), getEvents(12), getPodMetrics(),
    ]);
    setD({
      hpa: value(r[0], null),
      pods: value(r[1], []),
      nodes: value(r[2], []),
      load: value(r[3], { running: false }),
      probes: value(r[4], {}),
      events: value(r[5], []),
      metrics: value(r[6], []),
    });
  }, []);
  const { updatedAt, loading, refresh } = usePolling(load, INTERVAL * 1000);

  const loadTimeline = useCallback(async () => {
    try {
      const res = await getTimeline();
      setTimeline(res.data);
    } catch (e) {
      setTimeline((t) => ({ ...(t || {}), error: errorMessage(e) }));
    }
  }, []);
  const tl = usePolling(loadTimeline, 10_000);

  useTicker(d.load.running);

  const act = async (key, fn, setter = setResult) => {
    setBusy((b) => ({ ...b, [key]: true }));
    setter(null);
    try {
      const res = await fn();
      setter({ ok: true, msg: res.data?.message || '요청을 보냈습니다.' });
    } catch (e) {
      setter({ ok: false, msg: errorMessage(e) });
    } finally {
      setBusy((b) => ({ ...b, [key]: false }));
      setTimeout(() => { refresh(); tl.refresh(); }, 400);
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
      setLb((x) => ({ ...(x || { counts: {}, total: 0 }), error: errorMessage(e) }));
    } finally {
      lbRunning.current = false;
      setBusy((b) => ({ ...b, lb: false }));
    }
  };

  const { hpa, pods, nodes, probes, events, metrics } = d;
  const target = hpa?.targetCpuPercent || 60;
  const loadMinutes = Math.round((d.load.durationSeconds || 300) / 60);
  const failSeconds = probes.readinessFailSeconds || 60;
  const oldest = pods.filter((p) => p.app === 'backend' && p.status === 'Running').sort(byCreated)[0];

  // 사건 번호 : 타임라인과 같은 규칙 (30분 안, 오래된 것부터 1)
  const numbered = useMemo(() => {
    if (!timeline?.events) return [];
    return timeline.events
      .filter((e) => e.t >= timeline.from && e.t <= timeline.now)
      .sort((a, b) => a.t - b.t)
      .map((e, i) => ({ ...e, n: i + 1 }))
      .reverse();
  }, [timeline]);

  return (
    <>
      <SheetHead
        code="K-01"
        title="쿠버네티스 동작"
        lead="버튼으로 클러스터를 움직이고, 쿠버네티스가 어떻게 반응했는지 최근 30분 기록으로 봅니다."
        updatedAt={updatedAt}
        loading={loading}
        onRefresh={() => { refresh(); tl.refresh(); }}
        interval={INTERVAL}
        extra={<MockTag data={[pods, timeline ? [timeline] : []]} />}
      />

      <div className="stack">
        <Box
          id="timeline"
          title="최근 30분"
          desc="10초에 한 칸씩 기록합니다. 세로 점선은 사건이고 번호는 사건 기록 표와 같습니다. 마우스를 올리면 그 시각의 값이 보입니다."
          flush
        >
          {timeline?.error && <div className="notice notice-bad" style={{ margin: '12px 14px 0' }}>{timeline.error}</div>}
          <Timeline data={timeline} target={target} maxReplicas={hpa?.maxReplicas || 10} activeId={active} onActive={setActive} />
        </Box>

        <div className="grid grid-wide">
          <Box
            id="run"
            title="바로 실행"
            desc="누른 버튼은 위 타임라인에 사건으로 남습니다."
            flush
            foot={result ? <Notice result={result} /> : 'Probe 실패는 요청을 받은 backend Pod 하나에만 적용됩니다. 어느 Pod였는지는 사건 기록의 대상 칸에 나옵니다.'}
          >
            <ul className="runs">
              <li className="run">
                <ActionButton variant="primary" busy={busy.start} disabled={d.load.running} onClick={() => act('start', startLoad)}>부하 시작</ActionButton>
                <p className="run-desc">
                  {d.load.running && d.load.endsAt
                    ? <><Status tone="busy">부하 거는 중, {mmss(d.load.endsAt - Date.now())} 남음</Status><br /></>
                    : null}
                  모든 backend Pod에 {loadMinutes}분 동안 CPU 부하를 겁니다. CPU가 목표({target}%)를 넘으면 HPA가 Pod를 늘리고, 노드 자리가 모자라면 Karpenter가 노드를 추가합니다.
                </p>
              </li>
              <li className="run">
                <ActionButton busy={busy.stop} disabled={!d.load.running} onClick={() => act('stop', stopLoad)}>부하 중지</ActionButton>
                <p className="run-desc">바로 멈춥니다. Pod는 HPA 안정화 시간(5분)이 지난 뒤에 줄어듭니다.</p>
              </li>
              <li className="run">
                <ActionButton variant="danger" busy={busy.del} disabled={!oldest} onClick={() => act('del', () => deletePod(oldest.namespace, oldest.name))}>
                  backend Pod 하나 삭제
                </ActionButton>
                <p className="run-desc">
                  가장 오래된 backend Pod{oldest ? <> (<span className="mono">{shortPod(oldest.name)}</span>)</> : ''}를 지웁니다. ReplicaSet이 바로 새 Pod를 만듭니다.
                </p>
              </li>
              <li className="run">
                <ActionButton busy={busy.rf} onClick={() => act('rf', setReadinessFail)}>Readiness {failSeconds}초 실패</ActionButton>
                <p className="run-desc">Pod 하나가 {failSeconds}초 동안 Ready에서 빠집니다. ALB 대상에서 제외됐다가 자동으로 돌아옵니다. Pod는 재시작하지 않습니다.</p>
              </li>
              <li className="run">
                <ActionButton busy={busy.lf} onClick={() => act('lf', setLivenessFail)}>Liveness 실패</ActionButton>
                <p className="run-desc">Pod 하나의 Liveness가 실패합니다. kubelet이 컨테이너를 재시작하고 재시작 수가 올라갑니다.</p>
              </li>
            </ul>
          </Box>

          <Box id="happenings" title="사건 기록" desc="최근 30분, 최신순. 행에 마우스를 올리면 타임라인에서 그 사건이 진하게 보입니다." flush className="box-scroll">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th scope="col">번호</th><th scope="col">시각</th><th scope="col">사건</th><th scope="col">대상, 내용</th><th scope="col">출처</th></tr>
                </thead>
                <tbody>
                  {numbered.map((e) => (
                    <tr
                      key={e.id}
                      className={active === e.id ? 'is-active' : undefined}
                      onMouseEnter={() => setActive(e.id)}
                      onMouseLeave={() => setActive(null)}
                    >
                      <td><Callout n={e.n} /></td>
                      <td className="mono subtle nowrap">{hhmmss(e.t)}</td>
                      <td className="nowrap">{e.label}</td>
                      <td className="subtle">{e.detail}</td>
                      <td className="subtle nowrap">{e.source === 'dashboard' ? '대시보드' : '클러스터'}</td>
                    </tr>
                  ))}
                  {numbered.length === 0 && <EmptyRow colSpan={5}>최근 30분 동안 기록된 사건이 없습니다.</EmptyRow>}
                </tbody>
              </table>
            </div>
          </Box>
        </div>

        <Box
          id="placement"
          title="노드와 Pod 배치"
          desc="AZ별 노드와 그 위의 app Pod입니다. 점선 테두리는 Spot 노드, 회색은 관리 컴포넌트용 시스템 노드입니다."
          actions={<MockTag data={nodes} />}
          flush
        >
          <ClusterMap nodes={nodes} pods={pods} />
        </Box>

        <Box
          id="pods"
          title="Pod"
          desc="frontend, backend Pod를 지우면 ReplicaSet이 새 이름의 Pod를 5~10초 안에 만듭니다. ALB 대상은 LBC readiness gate 값입니다."
          actions={<MockTag data={pods} />}
          flush
          foot={podResult ? <Notice result={podResult} /> : null}
        >
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Pod</th><th scope="col">상태</th><th scope="col">Ready</th><th scope="col" className="num">재시작</th>
                  <th scope="col">ALB 대상</th><th scope="col">노드</th><th scope="col">Pod IP</th><th scope="col">생성</th>
                  <th scope="col"><span className="visually-hidden">작업</span></th>
                </tr>
              </thead>
              <tbody>
                {pods.map((p) => (
                  <tr key={p.name}>
                    <td className="mono" title={p.name}>{shortPod(p.name)}</td>
                    <td><Status tone={podTone(p)}>{p.status}</Status></td>
                    <td className="mono">{p.ready}</td>
                    <td className="mono num">{p.restarts ?? 0}</td>
                    <td>{p.targetHealth ? <Status tone={p.targetHealth === 'healthy' ? 'ok' : 'warn'}>{p.targetHealth}</Status> : <span className="muted">대상 아님</span>}</td>
                    <td className="mono subtle" title={p.nodeName}>{shortNode(p.nodeName)}</td>
                    <td className="mono subtle">{p.podIP}</td>
                    <td className="subtle nowrap">{timeAgo(p.createdAt)}</td>
                    <td className="num">
                      {DELETABLE.includes(p.app) && (
                        <ActionButton
                          size="sm"
                          variant="danger"
                          busy={busy[`del-${p.name}`]}
                          onClick={() => act(`del-${p.name}`, () => deletePod(p.namespace, p.name), setPodResult)}
                          aria-label={`${p.name} Pod 삭제`}
                        >
                          삭제
                        </ActionButton>
                      )}
                    </td>
                  </tr>
                ))}
                {pods.length === 0 && <EmptyRow colSpan={9}>app 네임스페이스에 Pod가 없습니다.</EmptyRow>}
              </tbody>
            </table>
          </div>
        </Box>

        <div className="grid grid-2">
          <Box
            id="lb"
            title="로드밸런싱"
            desc="/api/whoami를 12번 불러서 어떤 backend Pod가 응답했는지 셉니다. ALB가 Pod IP로 바로 나눠 보내는지 확인할 수 있습니다."
            actions={<ActionButton size="sm" busy={busy.lb} busyLabel={`보내는 중 ${lb?.total || 0}/12`} onClick={runLb}>요청 12번 보내기</ActionButton>}
            flush
            foot={lb?.error ? <Notice result={{ ok: false, msg: lb.error }} /> : null}
          >
            <table className="table">
              <thead><tr><th scope="col">응답한 Pod</th><th scope="col" style={{ width: '45%' }}>비율</th><th scope="col" className="num">횟수</th></tr></thead>
              <tbody>
                {lb && Object.entries(lb.counts).map(([pod, n]) => (
                  <tr key={pod}>
                    <td className="mono">{shortPod(pod)}</td>
                    <td><Bar value={n} max={lb.total} label={`${pod} ${n}회`} /></td>
                    <td className="num nowrap">{n}회 ({Math.round((n / lb.total) * 100)}%)</td>
                  </tr>
                ))}
                {!lb && <EmptyRow colSpan={3}>요청 12번 보내기를 누르면 결과가 나옵니다.</EmptyRow>}
              </tbody>
            </table>
          </Box>

          <Box id="usage" title="리소스 사용량" desc="metrics-server 값을 컨테이너 limit과 비교합니다." actions={<MockTag data={metrics} />} flush>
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
          </Box>
        </div>

        <Box
          id="k8s-events"
          title="쿠버네티스 이벤트"
          desc="Pod 삭제나 Probe 실패 뒤에 쿠버네티스가 한 일(Killing, Scheduled, Started)이 남습니다. 원문은 내용에 마우스를 올리면 보입니다."
          actions={<MockTag data={events} />}
          flush
        >
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th scope="col">시각</th><th scope="col">유형</th><th scope="col">이유</th><th scope="col">대상</th><th scope="col">내용</th></tr></thead>
              <tbody>
                {events.map((ev, i) => (
                  <tr key={`${ev.object}-${ev.reason}-${i}`}>
                    <td className="mono subtle nowrap">{ev.timestamp ? hhmmss(new Date(ev.timestamp).getTime()) : ''}</td>
                    <td><Status tone={ev.type === 'Warning' ? 'warn' : 'idle'}>{ev.type}</Status></td>
                    <td>{ev.reason}</td>
                    <td className="mono subtle">{shortObject(ev.object)}</td>
                    <td className="subtle" title={ev.message}>{eventText(ev)}</td>
                  </tr>
                ))}
                {events.length === 0 && <EmptyRow colSpan={5}>최근 이벤트가 없습니다.</EmptyRow>}
              </tbody>
            </table>
          </div>
        </Box>
      </div>
    </>
  );
}
