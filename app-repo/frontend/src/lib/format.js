// 화면 표시용 변환 함수 모음

// ip-10-0-18-77.ap-northeast-2.compute.internal -> ip-10-0-18-77
export const shortNode = (name) => (name ? name.split('.')[0] : '');

// ap-northeast-2a -> 2a
export const shortZone = (zone) => (zone ? zone.replace(/^.*-(\d[a-z])$/, '$1') : '');

// backend-7b9f6c5d8-h4n2s -> backend-h4n2s (ReplicaSet 해시 생략, StatefulSet 이름은 그대로)
export const shortPod = (name) => {
  if (!name) return '';
  const m = /^(.*)-[a-z0-9]{8,10}-([a-z0-9]{5})$/.exec(name);
  return m ? `${m[1]}-${m[2]}` : name;
};

export const shortSha = (sha, n = 7) => (sha ? String(sha).slice(0, n) : '');

// 이미지 태그와 커밋 SHA 비교 (짧은 SHA, 긴 SHA 둘 다 허용)
export const sameCommit = (a, b) => {
  if (!a || !b) return false;
  const x = String(a).toLowerCase();
  const y = String(b).toLowerCase();
  return x.length >= 7 && y.length >= 7 && (x.startsWith(y) || y.startsWith(x));
};

const pad = (n) => String(n).padStart(2, '0');

export const clock = (date) =>
  date ? `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` : '';

export const dateTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).replace('T', ' ').slice(0, 16);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const timeAgo = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const sec = Math.round((Date.now() - d.getTime()) / 1000);
  if (Number.isNaN(sec)) return '';
  if (sec < 45) return '방금';
  if (sec < 3600) return `${Math.round(sec / 60)}분 전`;
  if (sec < 86400) return `${Math.round(sec / 3600)}시간 전`;
  return `${Math.round(sec / 86400)}일 전`;
};

// 쿠버네티스, GitHub, ArgoCD 상태 문자열 -> 화면 톤 (ok, warn, bad, busy, idle)
const TONES = {
  ok: ['running', 'ready', 'synced', 'healthy', 'success', 'succeeded', 'completed', 'bound', 'normal'],
  busy: ['pending', 'containercreating', 'podinitializing', 'running_ci', 'queued', 'progressing', 'in_progress'],
  warn: ['outofsync', 'warning', 'suspended', 'missing', 'cancelled', 'skipped', 'unknown_sync'],
  bad: ['failed', 'failure', 'error', 'crashloopbackoff', 'imagepullbackoff', 'errimagepull', 'degraded', 'notready', 'oomkilled', 'timed_out'],
};

export const toneOf = (status) => {
  const s = String(status || '').toLowerCase();
  for (const [tone, list] of Object.entries(TONES)) if (list.includes(s)) return tone;
  return 'idle';
};

// GitHub Actions result (SUCCESS, FAILURE, RUNNING ...) -> 톤
export const ciTone = (result) => {
  switch (result) {
    case 'SUCCESS': return 'ok';
    case 'RUNNING':
    case 'QUEUED': return 'busy';
    case 'FAILURE':
    case 'TIMED_OUT':
    case 'STARTUP_FAILURE': return 'bad';
    case 'CANCELLED':
    case 'SKIPPED': return 'warn';
    default: return 'idle';
  }
};

export const CI_LABEL = {
  SUCCESS: '성공',
  FAILURE: '실패',
  RUNNING: '실행 중',
  QUEUED: '대기 중',
  CANCELLED: '취소됨',
  SKIPPED: '건너뜀',
  TIMED_OUT: '시간 초과',
  NO_RUNS: '실행 기록 없음',
};

export const capacityLabel = (ct) => (ct === 'spot' ? 'Spot' : ct === 'on-demand' ? 'On-Demand' : ct || '');

export const formatNumber = (n) => (typeof n === 'number' ? n.toLocaleString('ko-KR') : n ?? '');

// epoch ms -> 14:05, 14:05:10
export const hhmm = (ms) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const hhmmss = (ms) => clock(new Date(ms));

// 남은 시간 4:05
export const mmss = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
};

// v1.34.1-eks-113cf36 -> 1.34
export const minorVersion = (v) => {
  const m = /^v?(\d+\.\d+)/.exec(v || '');
  return m ? m[1] : null;
};

// 타임라인, 리소스 상태에서 쓰는 상태 이름 (색과 같이 글자로도 보여줌)
export const STATE_LABEL = {
  ok: '정상',
  warn: '주의',
  bad: '장애',
  busy: '진행 중',
  idle: '실행 없음',
};

// 가장 오래된 것부터 (삭제 대상 고르기 등)
export const byCreated = (a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
