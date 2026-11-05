import axios from 'axios';

// 로컬 개발(npm start)에서는 REACT_APP_API_URL=http://localhost:8080/api 로 Backend를 직접 부름
// 클러스터에서는 같은 도메인의 /api 를 ALB가 Backend로 보냄
const api = axios.create({
  baseURL: process.env.REACT_APP_API_URL || '/api',
  timeout: 15000,
});

// 서버가 내려준 error 메시지를 우선 사용 (502, 400 응답 본문의 {"error": ...})
export const errorMessage = (e) =>
  e?.response?.data?.error || e?.response?.data?.message || e?.message || '요청에 실패했습니다.';

// ── 방문자 ──
export const createVisitor = (name, purpose) => api.post('/visitors', { name, purpose });
export const getVisitors = () => api.get('/visitors');
export const getVisitorStats = () => api.get('/visitors/stats');

// ── 주문 (RDS 쓰기, 읽기) ──
export const createOrder = () => api.post('/orders');
export const getOrders = () => api.get('/orders');
export const createBulkOrders = (count = 1000) => api.post(`/orders/bulk?count=${count}`);

// ── 상품 (Redis 캐시) ──
export const getProductsFromDb = () => api.get('/products/db');
export const getProductsCached = () => api.get('/products');
export const clearProductCache = () => api.delete('/products/cache');
export const getCacheInfo = () => api.get('/products/cache/info');

// ── 쿠버네티스 ──
export const getNodes = () => api.get('/infra/nodes');
export const getPods = (namespace = 'app') => api.get('/infra/pods', { params: { namespace } });
export const getHpa = () => api.get('/infra/hpa');
export const deletePod = (namespace, podName) => api.post('/infra/pods/delete', { namespace, podName });
export const startLoad = () => api.post('/infra/load/start');
export const stopLoad = () => api.post('/infra/load/stop');
export const getLoadStatus = () => api.get('/infra/load/status');
export const getDeployments = () => api.get('/infra/deployments');
export const getEvents = (limit = 20) => api.get('/infra/events', { params: { limit } });
export const getPodMetrics = () => api.get('/infra/metrics');
export const getTimeline = () => api.get('/infra/timeline');
export const getClusterInfo = () => api.get('/infra/cluster');
export const getSecrets = () => api.get('/infra/secrets');
export const getDependencies = () => api.get('/infra/dependencies');

// ── 요청 처리 Pod ──
export const getWhoami = () => api.get('/whoami');

// ── Probe ──
export const setLivenessFail = () => api.post('/test/probe/liveness/fail');
export const setLivenessPass = () => api.post('/test/probe/liveness/pass');
export const setReadinessFail = () => api.post('/test/probe/readiness/fail');
export const setReadinessPass = () => api.post('/test/probe/readiness/pass');
export const getProbeStatus = () => api.get('/test/probe/status');

// ── 배포 파이프라인 (CI는 도구와 무관한 /ci 경로) ──
export const getCiStatus = () => api.get('/pipeline/ci');
export const triggerCi = () => api.post('/pipeline/ci/trigger');
export const getArgoCDStatus = () => api.get('/pipeline/argocd');
export const triggerArgoCD = () => api.post('/pipeline/argocd/sync');
