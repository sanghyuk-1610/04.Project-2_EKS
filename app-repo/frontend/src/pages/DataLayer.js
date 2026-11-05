import React, { useCallback, useState } from 'react';
import {
  clearProductCache, createBulkOrders, createOrder, errorMessage, getCacheInfo, getOrders, getProductsCached,
  getProductsFromDb, getVisitorStats, getVisitors,
} from '../api';
import { ActionButton, Bar, Box, EmptyRow, KeyValue, Notice, SheetHead, Status } from '../components/ui';
import usePolling from '../hooks/usePolling';
import { dateTime, formatNumber } from '../lib/format';

const INTERVAL = 5;

// 조회 경로 3가지 : 범주형 색 1~3번 (dataviz 검증 팔레트), 행 이름을 같이 써서 색만으로 구분하지 않음
const PATHS = {
  db: { label: 'DB 직접', color: 'var(--series-1)' },
  miss: { label: '캐시 MISS', color: 'var(--series-2)' },
  hit: { label: '캐시 HIT', color: 'var(--series-3)' },
};

function Swatch({ color }) {
  return <span aria-hidden="true" style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: color, flexShrink: 0 }} />;
}

export default function DataLayer() {
  const [orders, setOrders] = useState([]);
  const [visitors, setVisitors] = useState([]);
  const [stats, setStats] = useState(null);
  const [cache, setCache] = useState(null);
  const [calls, setCalls] = useState([]);
  const [last, setLast] = useState({});
  const [busy, setBusy] = useState({});
  const [result, setResult] = useState({});

  const load = useCallback(async () => {
    const r = await Promise.allSettled([getCacheInfo(), getVisitorStats()]);
    if (r[0].status === 'fulfilled') setCache(r[0].value.data);
    if (r[1].status === 'fulfilled') setStats(r[1].value.data);
  }, []);
  const { updatedAt, loading, refresh } = usePolling(load, INTERVAL * 1000);

  const loadOrders = useCallback(() => getOrders().then((r) => setOrders(r.data.orders || [])).catch(() => {}), []);
  const loadVisitors = useCallback(() => getVisitors().then((r) => setVisitors(r.data)).catch(() => {}), []);
  usePolling(loadOrders, 0);
  usePolling(loadVisitors, 0);

  const run = async (key, fn, onOk) => {
    setBusy((b) => ({ ...b, [key]: true }));
    setResult((x) => ({ ...x, [key]: null }));
    try {
      const res = await fn();
      onOk?.(res.data);
    } catch (e) {
      setResult((x) => ({ ...x, [key]: { ok: false, msg: errorMessage(e) } }));
    } finally {
      setBusy((b) => ({ ...b, [key]: false }));
    }
  };

  const write = () => run('write', createOrder, (data) => {
    setLast((l) => ({ ...l, write: data.elapsedMs }));
    setResult((x) => ({ ...x, write: { ok: true, msg: `주문 1건을 썼습니다. ${data.order.productName} ${data.order.quantity}개, ${data.elapsedMs}ms` } }));
    loadOrders();
  });
  const read = () => run('read', getOrders, (data) => {
    setOrders(data.orders || []);
    setLast((l) => ({ ...l, read: data.elapsedMs, count: data.count }));
    setResult((x) => ({ ...x, read: { ok: true, msg: `주문 ${formatNumber(data.count)}건을 ${data.elapsedMs}ms에 읽었습니다.` } }));
  });
  const bulk = () => run('bulk', () => createBulkOrders(1000), (data) => {
    setLast((l) => ({ ...l, bulk: data.elapsedMs }));
    setResult((x) => ({ ...x, bulk: { ok: true, msg: `주문 ${formatNumber(data.created)}건을 한 트랜잭션으로 ${data.elapsedMs}ms에 썼습니다.` } }));
    loadOrders();
  });

  const record = (type, ms) => setCalls((c) => [...c.slice(-9), { type, ms, at: Date.now() }]);
  const readDb = () => run('db', getProductsFromDb, (data) => record('db', data.elapsedMs));
  const readCache = () => run('cache', getProductsCached, (data) => {
    record(data.source === 'CACHE_HIT' ? 'hit' : 'miss', data.elapsedMs);
    getCacheInfo().then((r) => setCache(r.data)).catch(() => {});
  });
  const clearCache = () => run('clear', clearProductCache, () => {
    setResult((x) => ({ ...x, clear: { ok: true, msg: '캐시를 비웠습니다. 다음 캐시 조회는 MISS로 DB를 읽습니다.' } }));
    getCacheInfo().then((r) => setCache(r.data)).catch(() => {});
  });

  const maxMs = Math.max(1, ...calls.map((c) => c.ms));
  const averages = Object.keys(PATHS).map((type) => {
    const list = calls.filter((c) => c.type === type);
    return { type, n: list.length, avg: list.length ? Math.round(list.reduce((s, c) => s + c.ms, 0) / list.length) : null };
  });
  const maxAvg = Math.max(1, ...averages.map((a) => a.avg || 0));
  const purposes = Object.entries(stats?.byPurpose || {}).sort((a, b) => b[1] - a[1]);
  const maxPurpose = Math.max(1, ...purposes.map(([, n]) => n));

  return (
    <>
      <SheetHead
        code="D-01"
        title="데이터"
        lead="RDS MySQL에 직접 쓰고 읽어 보고, Redis 캐시가 있을 때와 없을 때 응답 시간을 비교합니다."
        updatedAt={updatedAt}
        loading={loading}
        onRefresh={refresh}
        interval={INTERVAL}
      />

      <div className="stack">
        <Box
          id="rds"
          title="RDS MySQL"
          desc="주문 테이블에 쓰고 읽어서 RDS 응답 시간을 봅니다. 1,000건 쓰기는 한 트랜잭션으로 넣습니다."
          actions={
            <>
              <ActionButton variant="primary" size="sm" busy={busy.write} onClick={write}>주문 1건 쓰기</ActionButton>
              <ActionButton size="sm" busy={busy.read} onClick={read}>주문 조회</ActionButton>
              <ActionButton size="sm" busy={busy.bulk} busyLabel="쓰는 중" onClick={bulk}>1,000건 쓰기</ActionButton>
            </>
          }
          flush
        >
          <div className="split">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th scope="col" className="num">ID</th><th scope="col">상품</th><th scope="col" className="num">수량</th><th scope="col">주문 시각</th></tr></thead>
                <tbody>
                  {orders.slice(-8).reverse().map((o) => (
                    <tr key={o.id}>
                      <td className="mono num">{o.id}</td>
                      <td>{o.productName}</td>
                      <td className="num">{o.quantity}</td>
                      <td className="subtle nowrap">{dateTime(o.createdAt)}</td>
                    </tr>
                  ))}
                  {orders.length === 0 && <EmptyRow colSpan={4}>주문이 없습니다. 주문 1건 쓰기를 눌러 보세요.</EmptyRow>}
                </tbody>
              </table>
            </div>
            <div className="box-body">
              <KeyValue items={[
                ['전체 주문', `${formatNumber(orders.length)}건`],
                ['마지막 1건 쓰기', last.write != null ? `${last.write}ms` : '아직 없음'],
                ['마지막 조회', last.read != null ? `${last.read}ms (${formatNumber(last.count)}건)` : '아직 없음'],
                ['마지막 1,000건 쓰기', last.bulk != null ? `${last.bulk}ms` : '아직 없음'],
                ['연결 대상', 'demodb (DB_HOST = RDS 엔드포인트)'],
              ]} />
              <Notice result={result.write || result.read || result.bulk} />
            </div>
          </div>
        </Box>

        <Box
          id="cache"
          title="Redis 캐시"
          desc="같은 상품 목록을 DB에서 바로 읽을 때와 캐시로 읽을 때를 비교합니다. 캐시가 비어 있으면 첫 조회는 MISS로 DB를 읽고, 결과를 10분 동안 저장합니다."
          actions={
            <>
              <ActionButton size="sm" busy={busy.db} onClick={readDb}>DB에서 바로 읽기</ActionButton>
              <ActionButton variant="primary" size="sm" busy={busy.cache} onClick={readCache}>캐시로 읽기</ActionButton>
              <ActionButton size="sm" busy={busy.clear} onClick={clearCache}>캐시 비우기</ActionButton>
            </>
          }
          flush
        >
          <div className="split">
            <div className="box-body">
              <div className="chart-title">경로별 평균 응답 시간</div>
              <table className="table" style={{ marginBottom: 18 }}>
                <tbody>
                  {averages.map((a) => (
                    <tr key={a.type}>
                      <td style={{ width: 120 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Swatch color={PATHS[a.type].color} />{PATHS[a.type].label}</span>
                      </td>
                      <td>{a.avg != null ? <Bar value={a.avg} max={maxAvg} color={PATHS[a.type].color} label={`${PATHS[a.type].label} 평균 ${a.avg}ms`} /> : <span className="muted">기록 없음</span>}</td>
                      <td className="num nowrap" style={{ width: 110 }}>{a.avg != null ? `${a.avg}ms (${a.n}회)` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="chart-title">최근 조회 {calls.length ? `${calls.length}회` : ''}</div>
              <table className="table">
                <tbody>
                  {calls.slice().reverse().map((c) => (
                    <tr key={c.at}>
                      <td style={{ width: 120 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Swatch color={PATHS[c.type].color} />{PATHS[c.type].label}</span>
                      </td>
                      <td><Bar value={c.ms} max={maxMs} color={PATHS[c.type].color} label={`${PATHS[c.type].label} ${c.ms}ms`} /></td>
                      <td className="num" style={{ width: 110 }}>{c.ms}ms</td>
                    </tr>
                  ))}
                  {calls.length === 0 && <EmptyRow colSpan={3}>위 버튼으로 조회하면 응답 시간이 쌓입니다.</EmptyRow>}
                </tbody>
              </table>
            </div>
            <div className="box-body">
              <KeyValue items={[
                ['캐시 키', <span className="mono">{cache?.key || 'products::all'}</span>],
                ['상태', cache ? <Status tone={cache.cached ? 'ok' : 'idle'}>{cache.cached ? '저장됨' : '비어 있음'}</Status> : null],
                ['남은 시간', cache?.cached && cache.ttlSeconds >= 0 ? `${Math.floor(cache.ttlSeconds / 60)}분 ${cache.ttlSeconds % 60}초` : '없음'],
                ['다음 캐시 조회', cache ? (cache.cached ? 'HIT (Redis에서 바로 응답)' : 'MISS (DB를 읽고 저장)') : null],
                ['위치', 'Redis StatefulSet, Karpenter stateful 노드'],
              ]} />
              <Notice result={result.db || result.cache || result.clear} />
            </div>
          </div>
        </Box>

        <Box id="visitors" title="방문 기록" desc="입장할 때 남긴 이름과 방문 목적입니다. RDS visitors 테이블에 저장됩니다." flush>
          <div className="split">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th scope="col">이름</th><th scope="col">방문 목적</th><th scope="col">방문 시각</th></tr></thead>
                <tbody>
                  {visitors.slice().reverse().slice(0, 10).map((v) => (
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
            <div className="box-body">
              <div className="chart-title">방문 목적</div>
              <p className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
                {stats ? `전체 ${formatNumber(stats.total)}명, 오늘 ${formatNumber(stats.today)}명` : '불러오는 중'}
              </p>
              <table className="table">
                <tbody>
                  {purposes.map(([name, n]) => (
                    <tr key={name}>
                      <td style={{ width: 110 }}>{name}</td>
                      <td><Bar value={n} max={maxPurpose} label={`${name} ${n}명`} /></td>
                      <td className="num" style={{ width: 56 }}>{n}명</td>
                    </tr>
                  ))}
                  {purposes.length === 0 && <EmptyRow colSpan={3}>기록이 없습니다.</EmptyRow>}
                </tbody>
              </table>
            </div>
          </div>
        </Box>
      </div>
    </>
  );
}
