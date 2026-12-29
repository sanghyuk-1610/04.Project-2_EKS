import React from 'react';
import ICONS from './icons';
import { Status } from '../components/ui';

/*
  stack-diagram 스킬의 HTML 템플릿을 React로 옮긴 렌더러
  - 좌표 규칙은 스킬의 references/geometry.md 를 따름
    node 상자 = 132 x 100 (타일 60 x 60 + 이름 + 역할), left = cx - 66
    가로 간격 >= 140, 그룹 좌우 = 바깥 노드 cx -+ 90, 그룹 위 = 첫 타일 top - 60, 아래 >= 마지막 타일 top + 150
  - AWS 영역은 AWS 그리기 규칙 : 서비스 아이콘은 타일 없이(bare), 그룹은 각진 외곽선, 화살표는 한 색 + 열린 화살촉
  - 노드를 누르면 onSelect(id) -> 페이지가 상세 정보를 보여줌
  - 개요 도면용 : callout(리소스 상태 번호), live({ text, tone } 이면 상태 점), chips(인스턴스 칩, 점선 = Spot)
*/

const GROUP_ICON = {
  aws: 'awscloud',
  region: 'region',
  vpc: 'vpc',
  public: 'pubsub',
  private: 'privsub',
};

function Group({ g }) {
  const icon = g.icon || GROUP_ICON[g.kind];
  return (
    <div
      className={`dg-group dg-${g.kind}`}
      style={{ left: g.left, top: g.top, width: g.width, height: g.height }}
    >
      <div className="dg-glabel">
        {icon && <img src={ICONS[icon]} alt="" />}
        <span>{g.label}</span>
      </div>
    </div>
  );
}

function Live({ live }) {
  if (!live) return null;
  if (typeof live === 'string') return <span className="dg-live"><span>{live}</span></span>;
  return <span className="dg-live"><span><Status tone={live.tone}>{live.text}</Status></span></span>;
}

function Node({ n, selected, onSelect }) {
  const tile = n.tile || 'bare';
  const content = (
    <>
      <span className={`dg-tile dg-tile-${tile}`}>
        <img src={ICONS[n.icon]} alt="" />
        {n.callout && <span className="callout dg-callout" aria-label={`리소스 ${n.callout}`}>{n.callout}</span>}
      </span>
      <span className="dg-name"><span>{n.name}</span></span>
      {n.role && <span className="dg-role"><span>{n.role}</span></span>}
      <Live live={n.live} />
      {n.chips?.length > 0 && (
        <span className="dg-chips">
          {n.chips.map((c) => (
            <span key={c.title} className={`chip${c.spot ? ' chip-spot' : ''}`} title={c.title}>
              {c.label} <b>{c.n}</b>
            </span>
          ))}
        </span>
      )}
    </>
  );
  const style = { left: n.cx - (n.width || 132) / 2, top: n.top, width: n.width || 132 };
  if (!onSelect) return <div className="dg-node" style={style}>{content}</div>;
  return (
    <button
      type="button"
      className={`dg-node dg-node-btn${selected ? ' is-selected' : ''}`}
      style={style}
      aria-pressed={selected}
      onClick={() => onSelect(n.id)}
    >
      {content}
    </button>
  );
}

export default function StackDiagram({ diagram, selected, onSelect, hideCaption }) {
  const { width, height, groups, nodes, edges, title } = diagram;
  const caption = hideCaption ? null : diagram.caption;
  return (
    <figure className="dg-figure">
      <div className="dg-scroller">
        <div className="dg-canvas" style={{ width, height }}>
          {groups.map((g) => <Group key={g.id} g={g} />)}

          <svg className="dg-edges" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
            <defs>
              <marker id="dg-open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M1 1 L9 5 L1 9" fill="none" stroke="context-stroke" strokeWidth="1.5" />
              </marker>
            </defs>
            {edges.map((e, i) => (
              <path key={`p${i}`} className={`dg-edge dg-edge-${e.kind || 'main'}`} d={e.d} markerEnd={e.noArrow ? undefined : 'url(#dg-open)'} />
            ))}
            {edges.filter((e) => e.label).map((e, i) => (
              <text key={`t${i}`} className="dg-elabel" x={e.label.x} y={e.label.y} textAnchor={e.label.anchor || 'middle'}>
                {e.label.text}
              </text>
            ))}
          </svg>

          {nodes.map((n) => (
            <Node key={n.key || n.id} n={n} selected={selected === n.id} onSelect={onSelect} />
          ))}
        </div>
      </div>
      {caption ? (
        <figcaption className="dg-caption">
          <span className="visually-hidden">{title}. </span>
          {caption}
        </figcaption>
      ) : (
        <figcaption className="visually-hidden">{title}</figcaption>
      )}
    </figure>
  );
}
