import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { STATE_LABEL, hhmm, hhmmss } from '../lib/format';

/*
  최근 30분 타임라인 (시안 C의 타임라인을 B 도면 스타일로)
  - 위 : 서비스 4줄 + 배포 2줄. 칸 색 = 그 10초의 상태
  - 아래 : backend CPU, backend Pod 수, 노드 수. 위와 같은 시간축 (축 하나에 측정값 하나)
  - 세로 점선 = 사건. 번호는 사건 기록 표의 번호와 같음 (그림의 번호 = 표의 번호, 도면 방식)
  - 마우스를 올리면 그 시각의 값 전체, 사건 번호에 올리면 사건 내용
*/

export const LANES = [
  { key: 'fe', label: 'Frontend' },
  { key: 'be', label: 'Backend' },
  { key: 'rd', label: 'Redis' },
  { key: 'db', label: 'RDS MySQL' },
  { key: 'ar', label: 'ArgoCD' },
  { key: 'ci', label: 'GitHub Actions' },
];
const SERVICE_LANES = 4;

function useWidth(ref) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setWidth(Math.round(el.getBoundingClientRect().width));
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

// 같은 상태가 이어지는 칸을 하나로 (10초 넘게 비면 끊음)
export function runsOf(samples, key, stepMs) {
  const out = [];
  let cur = null;
  for (const s of samples) {
    const state = s[key];
    if (!state) {
      if (cur) out.push(cur);
      cur = null;
    } else if (cur && cur.state === state && s.t - cur.last <= stepMs * 1.6) {
      cur.last = s.t;
    } else {
      if (cur) out.push(cur);
      cur = { state, start: s.t, last: s.t };
    }
  }
  if (cur) out.push(cur);
  return out.map((r) => ({ state: r.state, start: r.start, end: r.last + stepMs }));
}

// 사건 라벨 너비 추정 (한글 11px, 영문, 숫자 6.3px)
const textWidth = (text, size = 11) =>
  [...String(text)].reduce((w, ch) => w + (/[가-힣]/.test(ch) ? size : ch === ' ' ? size * 0.32 : size * 0.58), 0);

// 합친 표시는 번호 범위를 둥근 상자에 씀
const markLabel = (m) => (m.events.length > 1 ? `${m.events[0].n}-${m.events[m.events.length - 1].n}` : String(m.events[0].n));
const markWidth = (m) => (m.events.length > 1 ? markLabel(m).length * 6.2 + 12 : 18);
function markHalf(m) {
  return markWidth(m) / 2;
}
const markX = (m) => (m.events.length > 1 ? (m.events[0].x + m.events[m.events.length - 1].x) / 2 : m.x);

function findSample(samples, t, stepMs) {
  let lo = 0;
  let hi = samples.length - 1;
  let hit = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= t) {
      hit = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (hit < 0) return null;
  const s = samples[hit];
  return t - s.t < stepMs * 1.6 ? s : null;
}

const fmtValue = (v, unit) => (v == null ? '-' : `${v}${unit}`);

export default function Timeline({ data, target = 60, maxReplicas = 10, activeId, onActive }) {
  const wrapRef = useRef(null);
  const width = useWidth(wrapRef);
  const clipId = `tl-clip-${useId().replace(/:/g, '')}`;
  const [hover, setHover] = useState(null);

  const samples = useMemo(() => (data?.samples || []).slice().sort((a, b) => a.t - b.t), [data]);
  const now = data?.now || Date.now();
  const from = data?.from || now - 30 * 60000;
  const stepMs = (data?.stepSeconds || 10) * 1000;

  const g = useMemo(() => {
    const compact = width < 640;
    const L = compact ? 92 : 132;
    const X0 = L;
    const X1 = Math.max(L + 40, width - 6);
    const span = now - from;
    const x = (t) => X0 + ((t - from) / span) * (X1 - X0);

    const ROW_Y = [11, 33];
    const LANE_TOP = 62;
    const laneY = (i) => LANE_TOP + i * 24 + (i >= SERVICE_LANES ? 10 : 0);
    const lanesEnd = laneY(LANES.length - 1) + 14;

    const maxPods = Math.max(maxReplicas, ...samples.map((s) => s.pods || 0));
    const maxNodes = Math.max(...samples.map((s) => s.nodes || 0), 3);
    const nodeTop = Math.max(4, Math.ceil((maxNodes + 1) / 2) * 2);
    const specs = [
      { key: 'cpu', name: 'backend CPU', unit: '%', h: 84, max: 100, ticks: [0, 50, 100], ref: target },
      { key: 'pods', name: 'backend Pod', unit: '개', h: 60, max: maxPods, ticks: [0, Math.round(maxPods / 2), maxPods], step: true },
      { key: 'nodes', name: '노드', unit: '대', h: 46, max: nodeTop, ticks: [0, nodeTop / 2, nodeTop], step: true },
    ];
    let next = lanesEnd + 26;
    const charts = specs.map((c) => {
      const top = next;
      const bottom = top + c.h;
      next = bottom + 24;
      return { ...c, top, bottom, y: (v) => bottom - (v / c.max) * c.h };
    });
    const AXIS_Y = charts[charts.length - 1].bottom + 6;
    return { compact, L, X0, X1, x, ROW_Y, LANE_TOP, laneY, lanesEnd, charts, AXIS_Y, H: AXIS_Y + 22 };
  }, [width, now, from, samples, target, maxReplicas]);

  const lanes = useMemo(() => LANES.map((l) => ({ ...l, runs: runsOf(samples, l.key, stepMs) })), [samples, stepMs]);

  // 사건 : 번호 (왼쪽부터 1), 표시(원) 배치는 2줄, 라벨은 자리가 있을 때만
  // 두 줄 다 막히면 가까운 표시에 합쳐서 번호 범위(11-14)로 보여줌. 사건마다 세로선은 따로 그림
  const { events, marks } = useMemo(() => {
    const list = (data?.events || [])
      .filter((e) => e.t >= from && e.t <= now)
      .sort((a, b) => a.t - b.t)
      .map((e, i) => ({ ...e, n: i + 1, x: g.x(e.t) }));
    const GAP = 15;
    const marks = [];
    const lastInRow = [null, null];
    const extent = (m) => (m.side === 'right' ? m.x + GAP + m.w : m.x + markHalf(m));
    list.forEach((e) => {
      const free = (r) => !lastInRow[r] || e.x - 10 >= extent(lastInRow[r]) + 4;
      const row = [0, 1].find(free);
      if (row === undefined) {
        const near = lastInRow.filter(Boolean).sort((a, b) => Math.abs(a.x - e.x) - Math.abs(b.x - e.x))[0];
        near.events.push(e);
        near.side = null;
        e.row = near.row;
        return;
      }
      const prev = lastInRow[row];
      const m = { key: e.id, x: e.x, row, events: [e], w: textWidth(e.label) };
      const leftLimit = prev ? extent(prev) + 6 : 0;
      if (g.compact) m.side = null;
      else if (e.x + GAP + m.w <= width) m.side = 'right';
      else if (e.x - GAP - m.w >= leftLimit) m.side = 'left';
      else m.side = null;
      e.row = row;
      marks.push(m);
      lastInRow[row] = m;
    });
    return { events: list, marks };
  }, [data, from, now, g, width]);

  const paths = useMemo(() => g.charts.map((c) => {
    let d = '';
    let prev = null;
    samples.forEach((s) => {
      const v = s[c.key];
      if (v == null) {
        prev = null;
        return;
      }
      const gap = !prev || s.t - prev.t > stepMs * 1.6;
      if (c.step) {
        d += gap ? `M${g.x(s.t).toFixed(1)} ${c.y(v).toFixed(1)}` : ` V${c.y(v).toFixed(1)}`;
        d += ` H${g.x(s.t + stepMs).toFixed(1)}`;
      } else {
        const px = g.x(s.t + stepMs / 2).toFixed(1);
        d += `${gap ? 'M' : ' L'}${px} ${c.y(v).toFixed(1)}`;
      }
      prev = s;
    });
    return d;
  }), [g, samples, stepMs]);

  const ticks = useMemo(() => {
    const every = (g.compact ? 10 : 5) * 60000;
    const list = [];
    for (let t = Math.ceil(from / every) * every; t <= now; t += every) {
      if (g.x(t) < g.X1 - 34) list.push(t);
    }
    return list;
  }, [from, now, g]);

  const last = samples[samples.length - 1];
  const summary = lanes.map((l) => {
    const r = l.runs[l.runs.length - 1];
    const notOk = l.runs.filter((x) => x.state !== 'ok' && x.state !== 'idle').reduce((sum, x) => sum + (x.end - x.start), 0);
    return `${l.label} 지금 ${STATE_LABEL[r?.state] || '기록 없음'}${notOk > 0 ? `, 정상이 아니었던 시간 ${Math.max(1, Math.round(notOk / 60000))}분` : ''}`;
  }).join('. ');

  const onMove = (ev) => {
    const rect = ev.currentTarget.ownerSVGElement.getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const py = ev.clientY - rect.top;
    const t = from + ((px - g.X0) / (g.X1 - g.X0)) * (now - from);
    const s = findSample(samples, t, stepMs);
    const near = events.filter((e) => s && e.t >= s.t - stepMs && e.t < s.t + stepMs * 2);
    setHover(s ? { px: g.x(s.t + stepMs / 2), py, sample: s, near } : null);
  };

  const showMark = (m) => {
    setHover({ px: markX(m), py: g.ROW_Y[m.row] + 14, mark: m });
    onActive?.(m.events[0].id);
  };
  const hideMark = () => {
    setHover(null);
    onActive?.(null);
  };

  const tipLeft = hover ? (hover.px + 14 + 224 > width ? hover.px - 14 - 224 : hover.px + 14) : 0;
  const tipTop = hover ? Math.max(0, Math.min(hover.py - 10, g.H - 230)) : 0;

  return (
    <div className="tl" ref={wrapRef}>
      {width > 0 && (
        <svg width={width} height={g.H} viewBox={`0 0 ${width} ${g.H}`} role="img" aria-label={`최근 30분 서비스별 상태와 사건. ${summary}. 사건 내용은 아래 사건 기록 표에 있습니다.`}>
          <defs>
            <clipPath id={clipId}>
              <rect x={g.X0} y={0} width={g.X1 - g.X0} height={g.H} />
            </clipPath>
          </defs>

          {/* 시간 눈금 세로선 */}
          {ticks.map((t) => (
            <line key={`v${t}`} className="tl-grid" x1={g.x(t)} x2={g.x(t)} y1={g.LANE_TOP - 12} y2={g.AXIS_Y} />
          ))}

          {/* 상태 줄 */}
          {lanes.map((l, i) => {
            const y = g.laneY(i);
            return (
              <g key={l.key}>
                <text className="tl-lane" x={0} y={y + 4}>{l.label}</text>
                <line className="tl-none" x1={g.X0} x2={g.X1} y1={y} y2={y} />
                <g clipPath={`url(#${clipId})`}>
                  {l.runs.map((r) => (
                    <rect
                      key={`${l.key}${r.start}`}
                      className={`tl-${r.state}`}
                      x={g.x(r.start) + 1}
                      y={y - 6}
                      width={Math.max(1.5, g.x(r.end) - g.x(r.start) - 2)}
                      height={12}
                    />
                  ))}
                </g>
              </g>
            );
          })}
          {samples.length === 0 && (
            <text className="tl-empty" x={(g.X0 + g.X1) / 2} y={g.laneY(2) + 14}>
              기록이 쌓이는 중입니다. 10초마다 한 칸씩 채워집니다.
            </text>
          )}

          {/* 측정값 차트 */}
          {g.charts.map((c, i) => (
            <g key={c.key}>
              <text className="tl-name" x={0} y={c.top + 10}>{c.name}</text>
              <text className="tl-value" x={0} y={c.top + 28}>{fmtValue(last?.[c.key], c.unit)}</text>
              {c.ticks.map((v) => (
                <line key={v} className={v === 0 ? 'tl-axis' : 'tl-grid'} x1={g.X0} x2={g.X1} y1={c.y(v)} y2={c.y(v)} />
              ))}
              {c.ref && <line className="tl-ref" x1={g.X0} x2={g.X1} y1={c.y(c.ref)} y2={c.y(c.ref)} />}
              <path className="tl-line" d={paths[i]} clipPath={`url(#${clipId})`} />
            </g>
          ))}

          {/* 시간 축 */}
          {ticks.map((t) => (
            <text key={`t${t}`} className="tl-tick" x={g.x(t)} y={g.AXIS_Y + 15} textAnchor="middle">{hhmm(t)}</text>
          ))}
          <text className="tl-tick" x={g.X1} y={g.AXIS_Y + 15} textAnchor="end">지금</text>

          {/* 마우스 위치의 값 */}
          <rect
            x={g.X0}
            y={g.LANE_TOP - 14}
            width={g.X1 - g.X0}
            height={g.AXIS_Y - g.LANE_TOP + 14}
            fill="transparent"
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
          />
          {hover?.sample && <line className="tl-cross" x1={hover.px} x2={hover.px} y1={g.LANE_TOP - 12} y2={g.AXIS_Y} pointerEvents="none" />}

          {/* 사건 : 세로선은 사건마다, 표시는 줄마다 */}
          {events.map((e) => (
            <line
              key={`l${e.id}`}
              className={`tl-ev${activeId === e.id ? ' is-active' : ''}`}
              x1={e.x}
              x2={e.x}
              y1={g.ROW_Y[e.row] + 9}
              y2={g.AXIS_Y}
              pointerEvents="none"
            />
          ))}
          {/* 눈금 글자는 사건 선 위에 (선이 글자를 가리지 않게) */}
          {g.charts.map((c) => (
            <g key={`y${c.key}`} pointerEvents="none">
              {c.ticks.filter((v) => v > 0).map((v) => (
                <text key={v} className="tl-ytick" x={g.X0 + 4} y={c.y(v) - 3}>{v}{c.unit === '%' ? '%' : ''}</text>
              ))}
              {c.ref && <text className="tl-reflabel" x={g.X1 - 4} y={c.y(c.ref) - 4} textAnchor="end">목표 {c.ref}%</text>}
            </g>
          ))}
          {marks.map((m) => {
            const cy = g.ROW_Y[m.row];
            const cx = markX(m);
            const w = markWidth(m);
            const active = m.events.some((e) => e.id === activeId);
            return (
              <g key={m.key}>
                <g className={`tl-mark${active ? ' is-active' : ''}`} onPointerEnter={() => showMark(m)} onPointerLeave={hideMark} onPointerDown={() => showMark(m)}>
                  <rect x={cx - w / 2 - 5} y={cy - 14} width={w + 10} height={28} fill="transparent" stroke="none" />
                  {m.events.length > 1
                    ? <rect className="tl-pill" x={cx - w / 2} y={cy - 9} width={w} height={18} rx={9} />
                    : <circle cx={cx} cy={cy} r={9} />}
                  <text x={cx} y={cy}>{markLabel(m)}</text>
                </g>
                {m.side && (
                  <text className="tl-evlabel" x={m.side === 'right' ? m.x + 15 : m.x - 15} y={cy + 4} textAnchor={m.side === 'right' ? 'start' : 'end'} pointerEvents="none">
                    {m.events[0].label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}

      {hover && (
        <div className="tl-tip" style={{ left: tipLeft + 14, top: tipTop + 8 }} aria-hidden="true">
          {hover.mark ? (
            hover.mark.events.map((e, i) => (
              <div key={e.id} className={i ? 'tl-tip-ev' : undefined}>
                <div className="tl-tip-time">{hhmmss(e.t)}, {e.source === 'dashboard' ? '대시보드에서 실행' : '클러스터에서 감지'}</div>
                <div><span className="mono">{e.n}</span> {e.label}</div>
                {e.detail && <div className="subtle">{e.detail}</div>}
              </div>
            ))
          ) : (
            <>
              <div className="tl-tip-time">{hhmmss(hover.sample.t)} ~ {hhmmss(hover.sample.t + stepMs)}</div>
              {LANES.map((l) => {
                const state = hover.sample[l.key];
                return (
                  <div className="tl-tip-row" key={l.key}>
                    <span>{l.label}</span>
                    <span className={`status status-${state || 'idle'}`}>
                      <span className="status-dot" />
                      {STATE_LABEL[state] || '기록 없음'}
                    </span>
                  </div>
                );
              })}
              <div className="tl-tip-row" style={{ marginTop: 4 }}><span>backend CPU</span><span className="mono">{fmtValue(hover.sample.cpu, '%')}</span></div>
              <div className="tl-tip-row"><span>backend Pod</span><span className="mono">{fmtValue(hover.sample.pods, '개')}</span></div>
              <div className="tl-tip-row"><span>노드</span><span className="mono">{fmtValue(hover.sample.nodes, '대')}</span></div>
              {hover.near.length > 0 && (
                <div className="tl-tip-ev">
                  {hover.near.map((e) => <div key={e.id}><span className="mono">{e.n}</span> {e.label}</div>)}
                </div>
              )}
            </>
          )}
        </div>
      )}

      <div className="tl-legend" aria-hidden="true" style={{ margin: '4px -14px 0' }}>
        <span><i className="tl-sw tl-sw-fill" style={{ background: 'var(--ok)' }} />정상</span>
        <span><i className="tl-sw" style={{ background: 'var(--warn)' }} />주의</span>
        <span><i className="tl-sw" style={{ background: 'var(--bad)' }} />장애</span>
        <span><i className="tl-sw" style={{ background: 'var(--busy)' }} />진행 중 (빌드, Sync, 새 Pod)</span>
        <span><i className="tl-sw" style={{ background: 'var(--idle)' }} />실행 없음</span>
        <span><i className="tl-sw tl-sw-none" />기록 없음</span>
        <span><i className="tl-sw-ev" />사건 (번호는 사건 기록 표)</span>
      </div>
    </div>
  );
}
