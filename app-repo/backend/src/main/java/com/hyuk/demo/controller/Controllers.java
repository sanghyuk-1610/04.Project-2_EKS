package com.hyuk.demo.controller;

import com.hyuk.demo.entity.*;
import com.hyuk.demo.service.*;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.*;

// ──────────── Health ────────────
@RestController
class HealthController {
    private final LoadTestService loadTestService;
    HealthController(LoadTestService l) { this.loadTestService = l; }

    @GetMapping("/healthz")
    public ResponseEntity<Map<String, String>> health() {
        if (loadTestService.isLivenessFailMode())
            return ResponseEntity.status(500).body(Map.of("status", "FAIL", "reason", "Liveness fail mode ON"));
        return ResponseEntity.ok(Map.of("status", "OK"));
    }

    @GetMapping("/readyz")
    public ResponseEntity<Map<String, String>> ready() {
        if (loadTestService.isReadinessFailMode())
            return ResponseEntity.status(503).body(Map.of("status", "NOT_READY", "reason", "Readiness fail mode ON"));
        return ResponseEntity.ok(Map.of("status", "READY"));
    }
}

// ──────────── Visitor ────────────
@RestController
@RequestMapping("/api/visitors")
@RequiredArgsConstructor
class VisitorController {
    private final VisitorService visitorService;

    @PostMapping
    public ResponseEntity<Visitor> create(@RequestBody Map<String, String> body) {
        return ResponseEntity.ok(visitorService.save(body.get("name"), body.get("purpose")));
    }

    @GetMapping
    public ResponseEntity<List<Visitor>> getAll() {
        return ResponseEntity.ok(visitorService.findAll());
    }

    @GetMapping("/stats")
    public ResponseEntity<Map<String, Object>> stats() {
        return ResponseEntity.ok(visitorService.stats());
    }
}

// ──────────── Orders ────────────
@RestController
@RequestMapping("/api/orders")
@RequiredArgsConstructor
class OrderController {
    private final OrderService orderService;

    @PostMapping
    public ResponseEntity<Map<String, Object>> createOne() {
        long start = System.currentTimeMillis();
        Order order = orderService.createOne();
        long elapsed = System.currentTimeMillis() - start;
        return ResponseEntity.ok(Map.of("order", order, "elapsedMs", elapsed));
    }

    // 최근 8건(최신순)과 전체 건수
    @GetMapping
    public ResponseEntity<Map<String, Object>> getRecent() {
        long start = System.currentTimeMillis();
        List<Order> orders = orderService.findRecent();
        long count = orderService.count();
        long elapsed = System.currentTimeMillis() - start;
        return ResponseEntity.ok(Map.of("orders", orders, "count", count, "elapsedMs", elapsed));
    }

    @PostMapping("/bulk")
    public ResponseEntity<Map<String, Object>> createBulk(@RequestParam(defaultValue = "1000") int count) {
        long start = System.currentTimeMillis();
        int created = orderService.createBulk(count);
        long elapsed = System.currentTimeMillis() - start;
        return ResponseEntity.ok(Map.of("created", created, "elapsedMs", elapsed));
    }
}

// ──────────── Products (Redis Cache) ────────────
@RestController
@RequestMapping("/api/products")
@RequiredArgsConstructor
class ProductController {
    private final ProductService productService;

    @GetMapping("/db")
    public ResponseEntity<Map<String, Object>> fromDb() {
        long start = System.currentTimeMillis();
        List<Product> products = productService.findAllFromDb();
        long elapsed = System.currentTimeMillis() - start;
        return ResponseEntity.ok(Map.of("products", products, "source", "DB", "elapsedMs", elapsed));
    }

    @GetMapping
    public ResponseEntity<Map<String, Object>> fromCache() {
        boolean wasCached = productService.isCached();
        long start = System.currentTimeMillis();
        List<Product> products = productService.findAllCached();
        long elapsed = System.currentTimeMillis() - start;
        return ResponseEntity.ok(Map.of(
            "products", products,
            "source", wasCached ? "CACHE_HIT" : "CACHE_MISS",
            "elapsedMs", elapsed,
            "cached", productService.isCached()
        ));
    }

    @DeleteMapping("/cache")
    public ResponseEntity<Map<String, String>> clearCache() {
        productService.clearCache();
        return ResponseEntity.ok(Map.of("message", "Cache cleared"));
    }

    @GetMapping("/cache/info")
    public ResponseEntity<Map<String, Object>> cacheInfo() {
        return ResponseEntity.ok(productService.cacheInfo());
    }
}

// ──────────── K8s Infra ────────────
@RestController
@RequestMapping("/api/infra")
@RequiredArgsConstructor
class InfraController {
    private final K8sService k8sService;
    private final LoadTestService loadTestService;
    private final TimelineService timelineService;
    private final DependencyService dependencyService;

    // 쿠버네티스 페이지 "최근 30분" (10초 간격 상태, 사건)
    @GetMapping("/timeline")
    public ResponseEntity<Map<String, Object>> timeline() {
        return ResponseEntity.ok(timelineService.timeline());
    }

    // EKS 버전, API 응답 여부
    @GetMapping("/cluster")
    public ResponseEntity<Map<String, Object>> cluster() {
        return ResponseEntity.ok(k8sService.getClusterInfo());
    }

    // ESO ExternalSecret 동기화 상태
    @GetMapping("/secrets")
    public ResponseEntity<List<Map<String, Object>>> secrets() {
        return ResponseEntity.ok(k8sService.getExternalSecrets());
    }

    // RDS, Redis 연결 확인
    @GetMapping("/dependencies")
    public ResponseEntity<Map<String, Object>> dependencies() {
        return ResponseEntity.ok(dependencyService.check());
    }

    @GetMapping("/nodes")
    public ResponseEntity<List<Map<String, Object>>> getNodes() {
        return ResponseEntity.ok(k8sService.getNodes());
    }

    @GetMapping("/pods")
    public ResponseEntity<List<Map<String, Object>>> getPods(
            @RequestParam(required = false) String namespace) {
        return ResponseEntity.ok(k8sService.getPods(namespace));
    }

    @GetMapping("/hpa")
    public ResponseEntity<Map<String, Object>> getHpa(
            @RequestParam(defaultValue = "app") String namespace) {
        return ResponseEntity.ok(k8sService.getHpa(namespace));
    }

    @PostMapping("/pods/delete")
    public ResponseEntity<Map<String, Object>> deletePod(@RequestBody Map<String, String> body) {
        try {
            Map<String, Object> result = k8sService.deletePod(body.get("namespace"), body.get("podName"));
            timelineService.record("action", "Pod 삭제", shortPod(body.get("podName")));
            return ResponseEntity.ok(result);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(502).body(Map.of("error", "Pod 삭제 실패: " + e.getMessage()));
        }
    }

    // 모든 backend Pod에 부하 (Redis로 공유, 정해진 시간 뒤 자동 중지)
    @PostMapping("/load/start")
    public ResponseEntity<Map<String, Object>> startLoad() {
        boolean already = loadTestService.isLoadRunning();
        long endsAt = loadTestService.startLoad();
        int minutes = loadTestService.getLoadSeconds() / 60;
        if (!already) timelineService.record("action", "부하 시작", "backend 전체, " + minutes + "분");
        return ResponseEntity.ok(Map.of(
            "message", "모든 backend Pod에 CPU 부하를 겁니다. " + minutes + "분 뒤 자동으로 멈춥니다.",
            "endsAt", endsAt));
    }

    @PostMapping("/load/stop")
    public ResponseEntity<Map<String, String>> stopLoad() {
        boolean running = loadTestService.isLoadRunning();
        loadTestService.stopLoad();
        if (running) timelineService.record("action", "부하 중지", "대시보드에서 중지");
        return ResponseEntity.ok(Map.of("message", "부하를 멈췄습니다. Pod는 HPA 안정화 시간(5분)이 지난 뒤 줄어듭니다."));
    }

    @GetMapping("/load/status")
    public ResponseEntity<Map<String, Object>> loadStatus() {
        boolean running = loadTestService.isLoadRunning();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("running", running);
        m.put("endsAt", running ? loadTestService.getLoadEndsAt() : null);
        m.put("durationSeconds", loadTestService.getLoadSeconds());
        return ResponseEntity.ok(m);
    }

    @GetMapping("/deployments")
    public ResponseEntity<List<Map<String, Object>>> getDeployments(
            @RequestParam(defaultValue = "app") String namespace) {
        return ResponseEntity.ok(k8sService.getDeployments(namespace));
    }

    @GetMapping("/events")
    public ResponseEntity<List<Map<String, Object>>> getEvents(
            @RequestParam(defaultValue = "app") String namespace,
            @RequestParam(defaultValue = "20") int limit) {
        return ResponseEntity.ok(k8sService.getEvents(namespace, limit));
    }

    @GetMapping("/metrics")
    public ResponseEntity<List<Map<String, Object>>> getPodMetrics(
            @RequestParam(defaultValue = "app") String namespace) {
        return ResponseEntity.ok(k8sService.getPodMetrics(namespace));
    }

    // backend-7b9f6c5d8-h4n2s -> backend-h4n2s (변경 기록용)
    static String shortPod(String name) {
        if (name == null) return "";
        return name.replaceFirst("^(.*)-[a-z0-9]{8,10}-([a-z0-9]{5})$", "$1-$2");
    }
}

// ──────────── System (요청 처리 Pod 확인 — 로드밸런싱 시연) ────────────
@RestController
@RequestMapping("/api/whoami")
class SystemController {
    @org.springframework.beans.factory.annotation.Value("${app.mode:local}")
    private String appMode;

    @GetMapping
    public ResponseEntity<Map<String, Object>> whoami() {
        Map<String, Object> m = new LinkedHashMap<>();
        String hostname;
        String podIP;
        try {
            java.net.InetAddress addr = java.net.InetAddress.getLocalHost();
            hostname = addr.getHostName();
            podIP = addr.getHostAddress();
        } catch (Exception e) {
            hostname = "unknown";
            podIP = "unknown";
        }
        long uptimeMs = java.lang.management.ManagementFactory.getRuntimeMXBean().getUptime();
        m.put("podName", hostname);
        m.put("podIP", podIP);
        m.put("mode", appMode);
        m.put("javaVersion", System.getProperty("java.version"));
        m.put("uptimeSeconds", uptimeMs / 1000);
        m.put("servedAt", java.time.OffsetDateTime.now().toString());
        return ResponseEntity.ok(m);
    }
}

// ──────────── Probe Test ────────────
@RestController
@RequestMapping("/api/test/probe")
@RequiredArgsConstructor
class ProbeTestController {
    private final LoadTestService loadTestService;
    private final TimelineService timelineService;

    // 요청을 받은 Pod 이름 (Probe 실패는 이 Pod 하나에만 적용)
    private static String self() {
        try {
            return InfraController.shortPod(java.net.InetAddress.getLocalHost().getHostName());
        } catch (Exception e) {
            return "unknown";
        }
    }

    @PostMapping("/liveness/fail")
    public ResponseEntity<Map<String, String>> livenessFail() {
        loadTestService.setLivenessFail(true);
        timelineService.record("action", "Liveness 실패", self());
        return ResponseEntity.ok(Map.of("message", self() + " 의 Liveness를 실패로 바꿨습니다. kubelet이 컨테이너를 재시작합니다."));
    }

    @PostMapping("/liveness/pass")
    public ResponseEntity<Map<String, String>> livenessPass() {
        loadTestService.setLivenessFail(false);
        return ResponseEntity.ok(Map.of("message", self() + " 의 Liveness를 정상으로 되돌렸습니다."));
    }

    @PostMapping("/readiness/fail")
    public ResponseEntity<Map<String, String>> readinessFail() {
        loadTestService.setReadinessFail(true);
        int seconds = loadTestService.getReadinessFailSeconds();
        timelineService.record("action", "Readiness 실패", self() + ", " + seconds + "초");
        return ResponseEntity.ok(Map.of("message",
            self() + " 가 " + seconds + "초 동안 Readiness에 실패합니다. ALB 대상에서 빠졌다가 자동으로 돌아옵니다."));
    }

    @PostMapping("/readiness/pass")
    public ResponseEntity<Map<String, String>> readinessPass() {
        loadTestService.setReadinessFail(false);
        return ResponseEntity.ok(Map.of("message", self() + " 의 Readiness를 정상으로 되돌렸습니다."));
    }

    @GetMapping("/status")
    public ResponseEntity<Map<String, Object>> status() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("pod", self());
        m.put("livenessFailMode", loadTestService.isLivenessFailMode());
        m.put("readinessFailMode", loadTestService.isReadinessFailMode());
        m.put("readinessFailSeconds", loadTestService.getReadinessFailSeconds());
        return ResponseEntity.ok(m);
    }
}

// ──────────── CI/CD Pipeline ────────────
@RestController
@RequestMapping("/api/pipeline")
@RequiredArgsConstructor
class PipelineController {
    private final PipelineService pipelineService;
    private final TimelineService timelineService;

    // CI 도구와 무관한 경로 (/ci) -> CI 도구가 바뀌어도 Frontend 수정 없음
    @GetMapping("/ci")
    public ResponseEntity<Map<String, Object>> getCi() {
        return ResponseEntity.ok(pipelineService.getCiStatus());
    }

    @PostMapping("/ci/trigger")
    public ResponseEntity<Map<String, Object>> triggerCi() {
        try {
            Map<String, Object> result = pipelineService.triggerCi();
            timelineService.record("action", "워크플로 실행 요청", "workflow_dispatch");
            return ResponseEntity.ok(result);
        } catch (PipelineException e) {
            return ResponseEntity.status(502).body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/argocd")
    public ResponseEntity<Map<String, Object>> getArgoCD() {
        return ResponseEntity.ok(pipelineService.getArgoCDStatus());
    }

    @PostMapping("/argocd/sync")
    public ResponseEntity<Map<String, Object>> triggerArgoCD() {
        try {
            Map<String, Object> result = pipelineService.triggerArgoCDSync();
            timelineService.record("action", "ArgoCD Sync 요청", "Application operation patch");
            return ResponseEntity.ok(result);
        } catch (PipelineException e) {
            return ResponseEntity.status(502).body(Map.of("error", e.getMessage()));
        }
    }
}
