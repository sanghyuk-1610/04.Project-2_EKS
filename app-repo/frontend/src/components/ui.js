import React from 'react';
import { clock } from '../lib/format';
import { isMock } from './MockBadge';

// 상태 표시 : 색 점 + 글자 (색만으로 의미를 전달하지 않음)
export function Status({ tone = 'idle', children, title }) {
  return (
    <span className={`status status-${tone}`} title={title}>
      <span className="status-dot" aria-hidden="true" />
      {children}
    </span>
  );
}

// 백엔드가 실제 API 대신 Mock 데이터를 돌려줬을 때만 표시
export function MockTag({ data }) {
  const list = Array.isArray(data) && data.length && Array.isArray(data[0]) ? data : [data];
  if (!list.some((d) => isMock(d))) return null;
  return (
    <span className="tag tag-mock" title="실제 API에 연결하지 못해 예시 데이터를 보여줍니다. 로컬 실행이면 정상입니다.">
      Mock 데이터
    </span>
  );
}

// 도면 번호 원
export function Callout({ n, title }) {
  return <span className="callout" title={title}>{n}</span>;
}

// 버튼 작업 결과 (성공, 실패)
export function Notice({ result }) {
  if (!result) return null;
  return (
    <div className={`notice ${result.ok ? 'notice-ok' : 'notice-bad'}`} role="status">
      {result.msg}
    </div>
  );
}

export function ActionButton({ busy, busyLabel, children, variant, size, disabled, className, ...props }) {
  const cls = ['btn', variant && `btn-${variant}`, size && `btn-${size}`, className].filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} {...props} disabled={busy || disabled} aria-busy={busy || undefined}>
      {busy && <span className="spinner" aria-hidden="true" />}
      {busy && busyLabel ? busyLabel : children}
    </button>
  );
}

// 도면 머리 : 도면번호 + 제목 + 설명, 오른쪽에 갱신 정보
export function SheetHead({ code, title, lead, updatedAt, onRefresh, loading, interval, extra }) {
  return (
    <header className="sheet-head">
      <div>
        <h1 className="sheet-title">
          {code && <span className="sheet-code">{code}</span>}
          {title}
        </h1>
        {lead && <p className="sheet-lead">{lead}</p>}
      </div>
      <div className="refresh">
        {extra}
        {onRefresh && (
          <>
            <span>
              {interval ? `${interval}초마다 갱신` : '수동 갱신'}
              {updatedAt && <>, 마지막 {clock(updatedAt)}</>}
            </span>
            <ActionButton size="sm" busy={loading} onClick={onRefresh}>새로고침</ActionButton>
          </>
        )}
      </div>
    </header>
  );
}

// 도면의 칸 : 머리줄(제목, 설명, 버튼) + 내용
export function Box({ id, title, desc, actions, children, flush, className, foot }) {
  return (
    <section className={`box${className ? ` ${className}` : ''}`} aria-labelledby={id ? `${id}-title` : undefined}>
      {(title || actions) && (
        <div className="box-head">
          <div>
            {title && <h2 className="box-title" id={id ? `${id}-title` : undefined}>{title}</h2>}
            {desc && <p className="box-desc">{desc}</p>}
          </div>
          {actions && <div className="box-actions">{actions}</div>}
        </div>
      )}
      {flush ? children : <div className="box-body">{children}</div>}
      {foot && <div className="box-foot">{foot}</div>}
    </section>
  );
}

export function KeyValue({ items }) {
  return (
    <dl className="kv">
      {items.filter(Boolean).map(([k, v], i) => (
        <React.Fragment key={typeof k === 'string' ? k : i}>
          <dt>{k}</dt>
          <dd>{v ?? <span className="muted">없음</span>}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

export function EmptyRow({ colSpan, children }) {
  return (
    <tr className="table-empty">
      <td colSpan={colSpan}>{children}</td>
    </tr>
  );
}

// 가로 막대 (표 안에서 크기 비교용, 한 가지 색)
export function Bar({ value, max, label, color }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className="bar" role="img" aria-label={label}>
      <div className="bar-fill" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}
