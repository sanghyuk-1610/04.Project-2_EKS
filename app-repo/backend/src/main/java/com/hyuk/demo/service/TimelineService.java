package com.hyuk.demo.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.net.InetAddress;
import java.time.Duration;
import java.util.*;

/**
 * 쿠버네티스 페이지의 "최근 30분" 타임라인 기록
 *
 * - 10초마다 서비스별 상태(정상, 주의, 장애, 진행 중), backend CPU, Pod 수, 노드 수를 한 칸씩 기록
 * - 기록은 Redis에 둠 : backend가 HPA로 2~10개라서 Pod 메모리에 두면 요청마다 다른 기록을 보게 됨.
 *   Pod가 새로 떠도 같은 기록을 보고, Redis PVC 덕분에 backend 재시작에도 남음
 * - 10초 칸마다 SET NX 잠금 -> backend가 여러 개여도 한 칸은 한 Pod만 기록 (K8s API 호출도 한 번)
 * - 사건 : 대시보드 버튼(부하, Pod 삭제, Probe, 배포 요청)은 컨트롤러가 바로 남기고,
 *          HPA 확장, 노드 추가/제거, 새 빌드, 새 리비전은 직전 기록과 비교해서 남김
 * - prod에서 K8s, GitHub, ArgoCD 조회가 실패하면(Mock으로 대체된 값) 그 칸은 비워 둠 -> 화면에 "기록 없음"
 */
@Slf4j
@Service
public class TimelineService {

    static final int STEP_SECONDS = 10;
    static final int WINDOW_SECONDS = 30 * 60;
    private static final int KEEP_SECONDS = 40 * 60;
    // 같은 방향의 Pod 수 변화가 이 시간 안에 이어지면 사건 하나로 합침 (2 -> 3 -> 4 를 "2 -> 4" 로)
    private static final long SCALE_MERGE_MILLIS = 120_000;

    private static final String SAMPLES = "dash:timeline:samples";
    private static final String EVENTS = "dash:timeline:events";
    private static final String LAST = "dash:timeline:last";
    private static final String LOCK = "dash:timeline:lock:";

    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};

    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;
    private final K8sService k8sService;
    private final PipelineService pipelineService;
    private final DependencyService dependencyService;
    private final String podName;

    @Value("${app.mode:local}")
    private String appMode;

    @Value("${app.k8s.namespace:app}")
    private String appNamespace;

    public TimelineService(StringRedisTemplate redis, ObjectMapper mapper, K8sService k8sService,
                           PipelineService pipelineService, DependencyService dependencyService) {
        this.redis = redis;
        this.mapper = mapper;
        this.k8sService = k8sService;
        this.pipelineService = pipelineService;
        this.dependencyService = dependencyService;
        this.podName = hostName();
    }

    private boolean isLocal() {
        return "local".equals(appMode);
    }

    // ───── 조회 ─────

    public Map<String, Object> timeline() {
        long now = System.currentTimeMillis();
        long from = now - WINDOW_SECONDS * 1000L;
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("now", now);
        m.put("from", from);
        m.put("stepSeconds", STEP_SECONDS);
        try {
            m.put("samples", read(SAMPLES, from - STEP_SECONDS * 1000L, now));
            m.put("events", read(EVENTS, from, now));
        } catch (Exception e) {
            log.warn("타임라인 조회 실패: {}", e.getMessage());
            m.put("samples", List.of());
            m.put("events", List.of());
            m.put("error", "Redis에서 기록을 읽지 못했습니다.");
        }
        if (isLocal()) m.put("mock", true);
        return m;
    }

    private List<Map<String, Object>> read(String key, long min, long max) {
        Set<String> raw = redis.opsForZSet().rangeByScore(key, min, max);
        if (raw == null) return List.of();
        List<Map<String, Object>> list = new ArrayList<>(raw.size());
        for (String json : raw) {
            Map<String, Object> item = parse(json);
            if (item != null) list.add(item);
        }
        return list;
    }

    // ───── 대시보드 버튼 사건 ─────

    public void record(String kind, String label, String detail) {
        long now = System.currentTimeMillis();
        try {
            add(EVENTS, MockScenario.event(now, kind, label, detail == null ? "" : detail, "dashboard"), now);
        } catch (Exception e) {
            // 기록 실패가 버튼 동작을 막지 않게 함
            log.warn("사건 기록 실패 ({}): {}", label, e.getMessage());
        }
    }

    // ───── 10초 기록 ─────

    @Scheduled(initialDelay = 3_000, fixedRate = STEP_SECONDS * 1000L)
    public void sample() {
        long now = System.currentTimeMillis();
        long slot = now / 1000 / STEP_SECONDS;
        try {
            Boolean mine = redis.opsForValue().setIfAbsent(LOCK + slot, podName, Duration.ofSeconds(STEP_SECONDS * 3L));
            if (!Boolean.TRUE.equals(mine)) return;
            if (isLocal()) seedIfEmpty(now);

            Snapshot cur = collect(slot * STEP_SECONDS * 1000L);
            add(SAMPLES, cur.sample, cur.t);
            deriveEvents(cur);

            long cutoff = now - KEEP_SECONDS * 1000L;
            redis.opsForZSet().removeRangeByScore(SAMPLES, Double.NEGATIVE_INFINITY, cutoff);
            redis.opsForZSet().removeRangeByScore(EVENTS, Double.NEGATIVE_INFINITY, cutoff);
        } catch (Exception e) {
            log.debug("타임라인 기록 건너뜀: {}", e.getMessage());
        }
    }

    private record Snapshot(long t, Map<String, Object> sample, Integer pods,
                            List<Map<String, Object>> nodes, String argoRevision,
                            Object ciRun, String ciResult) {}

    private Snapshot collect(long t) {
        boolean local = isLocal();
        Map<String, String> lanes = k8sService.workloadStates();
        Map<String, Object> hpa = k8sService.getHpa(appNamespace);
        List<Map<String, Object>> nodeList = k8sService.getNodes();
        Map<String, Object> argo = pipelineService.getArgoCDStatus();
        Map<String, Object> ci = pipelineService.getCiStatus();
        Map<String, Object> deps = dependencyService.check();

        // prod에서 Mock으로 대체된 값은 기록하지 않음
        boolean hpaReal = local || !isMock(hpa);
        boolean nodesReal = local || nodeList.isEmpty() || !isMock(nodeList.get(0));
        boolean argoReal = local || !isMock(argo);
        boolean ciReal = local || !isMock(ci);

        Integer pods = hpaReal ? asInt(hpa.get("currentReplicas")) : null;

        Map<String, Object> s = new LinkedHashMap<>();
        s.put("t", t);
        s.put("fe", lanes.get("frontend"));
        s.put("be", lanes.get("backend"));
        s.put("rd", lanes.get("redis"));
        s.put("db", DependencyService.ok(deps, "rds") ? "ok" : "bad");
        s.put("ar", argoReal ? argoState(argo) : null);
        s.put("ci", ciReal ? ciState(ci) : null);
        s.put("cpu", hpaReal ? asInt(hpa.get("currentCpuPercent")) : null);
        s.put("pods", pods);
        s.put("nodes", nodesReal ? nodeList.size() : null);

        List<Map<String, Object>> nodes = null;
        if (nodesReal) {
            nodes = new ArrayList<>();
            for (Map<String, Object> n : nodeList) {
                Map<String, Object> brief = new LinkedHashMap<>();
                brief.put("name", n.get("name"));
                brief.put("type", n.get("instanceType"));
                brief.put("pool", n.get("nodePool"));
                brief.put("spot", "spot".equals(n.get("capacityType")));
                nodes.add(brief);
            }
        }
        return new Snapshot(t, s, pods, nodes,
            argoReal ? (String) argo.get("revision") : null,
            ciReal ? ci.get("runNumber") : null,
            ciReal ? (String) ci.get("result") : null);
    }

    // ArgoCD : Sync 진행 중이면 진행 중, Healthy + Synced 면 정상
    private static String argoState(Map<String, Object> argo) {
        String phase = String.valueOf(argo.get("operationPhase"));
        String health = String.valueOf(argo.get("healthStatus"));
        String sync = String.valueOf(argo.get("syncStatus"));
        if ("Running".equals(phase) || "Progressing".equals(health)) return "busy";
        if ("Degraded".equals(health)) return "bad";
        if ("Healthy".equals(health)) return "Synced".equals(sync) ? "ok" : "warn";
        return "warn";
    }

    // GitHub Actions : 마지막 실행의 결과가 다음 실행 전까지 이어짐
    private static String ciState(Map<String, Object> ci) {
        String result = String.valueOf(ci.get("result"));
        return switch (result) {
            case "RUNNING", "QUEUED" -> "busy";
            case "SUCCESS" -> "ok";
            case "FAILURE", "TIMED_OUT", "STARTUP_FAILURE" -> "bad";
            case "NO_RUNS" -> "idle";
            default -> "warn";
        };
    }

    // ───── 직전 기록과 비교해서 사건 남기기 ─────

    @SuppressWarnings("unchecked")
    private void deriveEvents(Snapshot cur) {
        Map<String, Object> last = parse(redis.opsForValue().get(LAST));
        Map<String, Object> scale = last != null ? (Map<String, Object>) last.get("scale") : null;

        // 공백이 1분을 넘으면(backend 전체 재시작 등) 비교하지 않음 -> 오래된 값과의 차이를 사건으로 남기지 않음
        if (last != null && cur.t - asLong(last.get("t")) <= 60_000) {
            scale = scaleEvent(last, cur, scale);
            nodeEvents((List<Map<String, Object>>) last.get("nodes"), cur);
            String rev = (String) last.get("argoRevision");
            if (rev != null && cur.argoRevision != null && !rev.equals(cur.argoRevision)) {
                cluster(cur.t, "deploy", "Sync " + shortSha(cur.argoRevision), "ArgoCD 새 리비전");
            }
            ciEvent(last, cur);
        }

        Map<String, Object> next = new LinkedHashMap<>();
        next.put("t", cur.t);
        next.put("pods", cur.pods);
        next.put("nodes", cur.nodes);
        next.put("argoRevision", cur.argoRevision);
        next.put("ciRun", cur.ciRun);
        next.put("ciResult", cur.ciResult);
        next.put("scale", scale);
        redis.opsForValue().set(LAST, json(next), Duration.ofSeconds(KEEP_SECONDS));
    }

    // HPA 확장, 축소 : 같은 방향으로 이어지면 앞 사건을 고쳐서 하나로 보여줌
    private Map<String, Object> scaleEvent(Map<String, Object> last, Snapshot cur, Map<String, Object> scale) {
        Integer before = asInt(last.get("pods"));
        if (before == null || cur.pods == null || before.equals(cur.pods)) return scale;
        int dir = Integer.signum(cur.pods - before);
        boolean merge = scale != null
            && asInt(scale.get("dir")) != null && asInt(scale.get("dir")) == dir
            && cur.t - asLong(scale.get("lastChange")) <= SCALE_MERGE_MILLIS;

        long start = merge ? asLong(scale.get("t")) : cur.t;
        int from = merge ? asInt(scale.get("from")) : before;
        if (merge && scale.get("member") != null) {
            redis.opsForZSet().remove(EVENTS, scale.get("member"));
        }
        String label = (dir > 0 ? "HPA 확장 " : "HPA 축소 ") + from + " -> " + cur.pods;
        String detail = dir > 0 ? "CPU 목표 초과" : "안정화 시간 경과";
        Map<String, Object> event = MockScenario.event(start, "scale", label, detail, "cluster");
        String member = json(event);
        redis.opsForZSet().add(EVENTS, member, start);

        Map<String, Object> next = new LinkedHashMap<>();
        next.put("t", start);
        next.put("from", from);
        next.put("dir", dir);
        next.put("lastChange", cur.t);
        next.put("member", member);
        return next;
    }

    private void nodeEvents(List<Map<String, Object>> before, Snapshot cur) {
        if (before == null || cur.nodes == null) return;
        Map<Object, Map<String, Object>> prev = new LinkedHashMap<>();
        before.forEach(n -> prev.put(n.get("name"), n));
        Map<Object, Map<String, Object>> now = new LinkedHashMap<>();
        cur.nodes.forEach(n -> now.put(n.get("name"), n));
        now.forEach((name, n) -> {
            if (!prev.containsKey(name)) cluster(cur.t, "node", "노드 추가 " + n.get("type"), nodeDetail(n));
        });
        prev.forEach((name, n) -> {
            if (!now.containsKey(name)) cluster(cur.t, "node", "노드 제거 " + n.get("type"), nodeDetail(n));
        });
    }

    private void ciEvent(Map<String, Object> last, Snapshot cur) {
        if (cur.ciRun == null) return;
        Object prevRun = last.get("ciRun");
        String prevResult = (String) last.get("ciResult");
        boolean running = "RUNNING".equals(cur.ciResult) || "QUEUED".equals(cur.ciResult);
        if (prevRun == null || !String.valueOf(prevRun).equals(String.valueOf(cur.ciRun))) {
            cluster(cur.t, "deploy", "#" + cur.ciRun + (running ? " 빌드 시작" : " " + ciLabel(cur.ciResult)), "GitHub Actions");
        } else if (("RUNNING".equals(prevResult) || "QUEUED".equals(prevResult)) && !running) {
            cluster(cur.t, "deploy", "#" + cur.ciRun + " " + ciLabel(cur.ciResult), "GitHub Actions");
        }
    }

    private static String ciLabel(String result) {
        return switch (String.valueOf(result)) {
            case "SUCCESS" -> "성공";
            case "FAILURE" -> "실패";
            case "CANCELLED" -> "취소";
            case "TIMED_OUT" -> "시간 초과";
            default -> String.valueOf(result);
        };
    }

    private void cluster(long t, String kind, String label, String detail) {
        add(EVENTS, MockScenario.event(t, kind, label, detail, "cluster"), t);
    }

    private static String nodeDetail(Map<String, Object> n) {
        String name = String.valueOf(n.get("name")).split("\\.")[0];
        String pool = n.get("pool") != null ? ", " + n.get("pool") : "";
        return name + pool + (Boolean.TRUE.equals(n.get("spot")) ? ", Spot" : "");
    }

    // ───── local 모드 예시 기록 ─────

    private void seedIfEmpty(long now) {
        long from = now - WINDOW_SECONDS * 1000L;
        Long count = redis.opsForZSet().count(SAMPLES, from, now);
        if (count != null && count > 6) return;
        long until = Math.min(now, MockScenario.T0) - STEP_SECONDS * 1000L;
        for (Map<String, Object> s : MockScenario.samples(from, until, STEP_SECONDS)) {
            add(SAMPLES, s, asLong(s.get("t")));
        }
        for (Map<String, Object> e : MockScenario.events()) {
            long t = asLong(e.get("t"));
            if (t >= from) add(EVENTS, e, t);
        }
        log.info("[TIMELINE] local 모드 예시 기록으로 최근 30분을 채움");
    }

    // ───── 공통 ─────

    private void add(String key, Map<String, Object> value, long score) {
        redis.opsForZSet().add(key, json(value), score);
    }

    private String json(Object value) {
        try {
            return mapper.writeValueAsString(value);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private Map<String, Object> parse(String json) {
        if (json == null) return null;
        try {
            return mapper.readValue(json, MAP);
        } catch (Exception e) {
            return null;
        }
    }

    private static boolean isMock(Map<String, Object> m) {
        return m != null && Boolean.TRUE.equals(m.get("mock"));
    }

    private static Integer asInt(Object v) {
        return v instanceof Number n ? n.intValue() : null;
    }

    private static long asLong(Object v) {
        return v instanceof Number n ? n.longValue() : 0L;
    }

    private static String shortSha(String sha) {
        return sha.length() > 7 ? sha.substring(0, 7) : sha;
    }

    private static String hostName() {
        try {
            return InetAddress.getLocalHost().getHostName();
        } catch (Exception e) {
            return "unknown";
        }
    }
}
