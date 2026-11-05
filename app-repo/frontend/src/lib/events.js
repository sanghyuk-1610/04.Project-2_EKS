// 쿠버네티스 Event 메시지를 화면용 한국어로 바꿈 (원문은 title로 남김)
// 자주 나오는 reason만 바꾸고, 모르는 것은 원문 그대로 보여줌
import { shortNode, shortPod } from './format';

const RULES = [
  ['Scheduled', /assigned \S+\/\S+ to (\S+)/, (m) => `${shortNode(m[1])} 에 배치`],
  ['Nominated', /schedule on: (\S+)/, (m) => `Karpenter가 ${m[1]} 에 배정`],
  ['Pulled', /already present/, () => '노드에 있는 이미지 사용'],
  ['Pulled', /Successfully pulled/, () => '이미지 pull 완료'],
  ['Pulling', /./, () => '이미지 pull 시작'],
  ['Created', /./, () => '컨테이너 생성'],
  ['Started', /./, () => '컨테이너 시작'],
  ['Killing', /./, () => '컨테이너 종료'],
  ['Unhealthy', /Readiness probe failed.*?(\d{3})?$/, (m) => `Readiness probe 실패${m[1] ? ` (${m[1]})` : ''}`],
  ['Unhealthy', /Liveness probe failed.*?(\d{3})?$/, (m) => `Liveness probe 실패${m[1] ? ` (${m[1]})` : ''}`],
  ['Unhealthy', /Startup probe failed/, () => 'Startup probe 실패'],
  ['SuccessfulRescale', /New size: (\d+); reason: All metrics below target/, (m) => `${m[1]}개로 축소, 모든 지표가 목표 미만`],
  ['SuccessfulRescale', /New size: (\d+); reason: cpu/, (m) => `${m[1]}개로 확장, CPU 사용률이 목표 초과`],
  ['SuccessfulRescale', /New size: (\d+)/, (m) => `${m[1]}개로 조정`],
  ['SuccessfulCreate', /Created pod: (\S+)/, (m) => `Pod 생성 ${shortPod(m[1])}`],
  ['SuccessfulDelete', /Deleted pod: (\S+)/, (m) => `Pod 삭제 ${shortPod(m[1])}`],
  ['ScalingReplicaSet', /Scaled up replica set (\S+) to (\d+)/, (m) => `ReplicaSet ${m[2]}개로 확장`],
  ['ScalingReplicaSet', /Scaled down replica set (\S+) to (\d+)/, (m) => `ReplicaSet ${m[2]}개로 축소`],
  ['BackOff', /./, () => '재시작 대기 (CrashLoopBackOff)'],
  ['FailedScheduling', /./, () => '배치할 노드 없음 (Karpenter가 노드를 만드는 중일 수 있음)'],
];

export function eventText(ev) {
  const msg = ev?.message || '';
  for (const [reason, re, fmt] of RULES) {
    if (ev?.reason !== reason) continue;
    const m = re.exec(msg);
    if (m) return fmt(m);
  }
  return msg;
}

// Pod/backend-7b9f6c5d8-p8r6t -> Pod/backend-p8r6t
export const shortObject = (object) => {
  const [kind, name] = String(object || '').split('/');
  return name ? `${kind}/${kind === 'Pod' ? shortPod(name) : name}` : object;
};
