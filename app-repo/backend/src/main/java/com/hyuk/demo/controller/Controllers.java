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

    @GetMapping
    public ResponseEntity<Map<String, Object>> getAll() {
        long start = System.currentTimeMillis();
        List<Order> orders = orderService.findAll();
        long elapsed = System.currentTimeMillis() - start;
        return ResponseEntity.ok(Map.of("orders", orders, "count", orders.size(), "elapsedMs", elapsed));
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
            return ResponseEntity.ok(k8sService.deletePod(body.get("namespace"), body.get("podName")));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(502).body(Map.of("error", "Pod 삭제 실패: " + e.getMessage()));
        }
    }

    @PostMapping("/load/start")
    public ResponseEntity<Map<String, String>> startLoad() {
        loadTestService.startLoad();
        return ResponseEntity.ok(Map.of("message", "CPU 부하 시작. HPA 스케일 아웃을 관찰하세요."));
    }

    @PostMapping("/load/stop")
    public ResponseEntity<Map<String, String>> stopLoad() {
        loadTestService.stopLoad();
        return ResponseEntity.ok(Map.of("message", "CPU 부하 중단. Scale Down은 5분 후 시작됩니다."));
    }

    @GetMapping("/load/status")
    public ResponseEntity<Map<String, Object>> loadStatus() {
        return ResponseEntity.ok(Map.of("running", loadTestService.isLoadRunning()));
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

    @PostMapping("/liveness/fail")
    public ResponseEntity<Map<String, String>> livenessFail() {
        loadTestService.setLivenessFail(true);
        return ResponseEntity.ok(Map.of("message", "Liveness 실패 모드 ON. K8s가 Pod를 재시작합니다."));
    }

    @PostMapping("/liveness/pass")
    public ResponseEntity<Map<String, String>> livenessPass() {
        loadTestService.setLivenessFail(false);
        return ResponseEntity.ok(Map.of("message", "Liveness 정상 모드 복구"));
    }

    @PostMapping("/readiness/fail")
    public ResponseEntity<Map<String, String>> readinessFail() {
        loadTestService.setReadinessFail(true);
        return ResponseEntity.ok(Map.of("message", "Readiness 실패 모드 ON. Endpoint에서 제거됩니다."));
    }

    @PostMapping("/readiness/pass")
    public ResponseEntity<Map<String, String>> readinessPass() {
        loadTestService.setReadinessFail(false);
        return ResponseEntity.ok(Map.of("message", "Readiness 정상 모드 복구"));
    }

    @GetMapping("/status")
    public ResponseEntity<Map<String, Object>> status() {
        return ResponseEntity.ok(Map.of(
            "livenessFailMode", loadTestService.isLivenessFailMode(),
            "readinessFailMode", loadTestService.isReadinessFailMode()
        ));
    }
}

// ──────────── CI/CD Pipeline ────────────
@RestController
@RequestMapping("/api/pipeline")
@RequiredArgsConstructor
class PipelineController {
    private final PipelineService pipelineService;

    // CI 도구와 무관한 경로 (/ci) -> CI 도구가 바뀌어도 Frontend 수정 없음
    @GetMapping("/ci")
    public ResponseEntity<Map<String, Object>> getCi() {
        return ResponseEntity.ok(pipelineService.getCiStatus());
    }

    @PostMapping("/ci/trigger")
    public ResponseEntity<Map<String, Object>> triggerCi() {
        try {
            return ResponseEntity.ok(pipelineService.triggerCi());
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
            return ResponseEntity.ok(pipelineService.triggerArgoCDSync());
        } catch (PipelineException e) {
            return ResponseEntity.status(502).body(Map.of("error", e.getMessage()));
        }
    }
}
