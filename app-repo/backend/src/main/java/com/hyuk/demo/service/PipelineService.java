package com.hyuk.demo.service;

import io.fabric8.kubernetes.api.model.GenericKubernetesResource;
import io.fabric8.kubernetes.client.KubernetesClient;
import io.fabric8.kubernetes.client.dsl.Resource;
import io.fabric8.kubernetes.client.dsl.base.PatchContext;
import io.fabric8.kubernetes.client.dsl.base.PatchType;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

// CI : GitHub Actions REST API / CD : ArgoCD Application CR (K8s API)
// - ArgoCD REST API 토큰은 ArgoCD를 재설치하면 무효가 됨 -> 재구축(RTO) 자동화가 깨져서 K8s API로 직접 조회, patch
// - Backend SA에 argocd namespace의 applications get, patch 권한 필요 (config-repo RBAC)
@Slf4j
@Service
public class PipelineService {

    private static final String GITHUB_API = "https://api.github.com";
    private static final String ARGOCD_API_VERSION = "argoproj.io/v1alpha1";
    private static final String ARGOCD_KIND = "Application";
    // GitHub API 호출 한도(토큰당 시간당 5,000회) 보호 : 여러 화면이 10초마다 조회해도 15초에 한 번만 호출
    private static final long CI_CACHE_MILLIS = 15_000;

    private final KubernetesClient k8sClient;
    private final RestTemplate restTemplate;

    @Value("${app.mode:local}")
    private String appMode;

    @Value("${app.github.owner:sanghyuk-1610}")
    private String githubOwner;

    @Value("${app.github.repo:04.Project-2_EKS}")
    private String githubRepo;

    // 워크플로 파일 이름 (.github/workflows/ci.yml)
    @Value("${app.github.workflow:ci.yml}")
    private String githubWorkflow;

    @Value("${app.github.branch:main}")
    private String githubBranch;

    // fine-grained PAT (이 repo만, Actions read/write). Secrets Manager hyuk-eks/github -> ExternalSecret github-secret
    @Value("${app.github.token:}")
    private String githubToken;

    @Value("${app.argocd.namespace:argocd}")
    private String argocdNamespace;

    // config-repo ArgoCD Application의 metadata.name
    @Value("${app.argocd.app:project1-prod-app}")
    private String argocdApp;

    private volatile Map<String, Object> ciCache;
    private volatile long ciCachedAt;

    public PipelineService(KubernetesClient k8sClient) {
        this.k8sClient = k8sClient;
        // 외부 API가 느려도 요청 스레드가 묶이지 않게 타임아웃 지정 (기본값은 무제한)
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(3_000);
        factory.setReadTimeout(5_000);
        this.restTemplate = new RestTemplate(factory);
    }

    private boolean isLocal() {
        return "local".equals(appMode);
    }

    // ───── GitHub Actions ─────

    private HttpHeaders githubHeaders() {
        HttpHeaders headers = new HttpHeaders();
        headers.set("Accept", "application/vnd.github+json");
        headers.set("X-GitHub-Api-Version", "2022-11-28");
        headers.set("User-Agent", "hyuk-eks-dashboard");
        if (!githubToken.isBlank()) headers.setBearerAuth(githubToken);
        return headers;
    }

    private String workflowUrl() {
        return GITHUB_API + "/repos/" + githubOwner + "/" + githubRepo + "/actions/workflows/" + githubWorkflow;
    }

    private String actionsPageUrl() {
        return "https://github.com/" + githubOwner + "/" + githubRepo + "/actions/workflows/" + githubWorkflow;
    }

    // main 브랜치 마지막 워크플로 실행
    @SuppressWarnings("unchecked")
    public Map<String, Object> getCiStatus() {
        if (isLocal()) return mockCi();
        Map<String, Object> cached = ciCache;
        if (cached != null && System.currentTimeMillis() - ciCachedAt < CI_CACHE_MILLIS) return cached;
        try {
            String url = workflowUrl() + "/runs?branch=" + githubBranch + "&per_page=1";
            ResponseEntity<Map> res = restTemplate.exchange(url, HttpMethod.GET, new HttpEntity<>(githubHeaders()), Map.class);
            List<Map<String, Object>> runs = (List<Map<String, Object>>) res.getBody().get("workflow_runs");

            Map<String, Object> m = new LinkedHashMap<>();
            m.put("workflow", githubWorkflow);
            m.put("branch", githubBranch);
            m.put("pageUrl", actionsPageUrl());
            if (runs == null || runs.isEmpty()) {
                m.put("result", "NO_RUNS");
            } else {
                Map<String, Object> run = runs.get(0);
                String status = (String) run.get("status");
                String conclusion = (String) run.get("conclusion");
                String startedAt = (String) run.getOrDefault("run_started_at", run.get("created_at"));
                Map<String, Object> commit = (Map<String, Object>) run.get("head_commit");
                Map<String, Object> actor = (Map<String, Object>) run.get("actor");

                m.put("runNumber", run.get("run_number"));
                m.put("status", status);
                m.put("conclusion", conclusion);
                m.put("result", ciResult(status, conclusion));
                m.put("startedAt", startedAt);
                m.put("duration", ciDuration(status, startedAt, (String) run.get("updated_at")));
                m.put("event", run.get("event"));
                m.put("commitSha", run.get("head_sha"));
                m.put("commitMessage", commit != null ? firstLine((String) commit.get("message")) : null);
                m.put("actor", actor != null ? actor.get("login") : null);
                m.put("url", run.get("html_url"));
            }
            ciCache = m;
            ciCachedAt = System.currentTimeMillis();
            return m;
        } catch (Exception e) {
            log.error("GitHub Actions 조회 실패: {}", e.getMessage());
            return mockCi();
        }
    }

    // workflow_dispatch 실행 요청 (워크플로에 on.workflow_dispatch 가 있어야 함)
    public Map<String, Object> triggerCi() {
        if (isLocal()) return Map.of("message", "[LOCAL] GitHub Actions 실행 요청 Mock");
        if (githubToken.isBlank()) {
            throw new PipelineException("GitHub 토큰이 없습니다. github-secret 연결을 확인하세요.", null);
        }
        try {
            restTemplate.exchange(workflowUrl() + "/dispatches", HttpMethod.POST,
                new HttpEntity<>(Map.of("ref", githubBranch), githubHeaders()), Void.class);
            ciCache = null; // 다음 조회 때 새 실행이 바로 보이도록 캐시 비움
            return Map.of("message", "GitHub Actions 실행을 요청했습니다. 몇 초 뒤 새 실행이 나타납니다.");
        } catch (Exception e) {
            log.error("GitHub Actions 실행 요청 실패: {}", e.getMessage());
            throw new PipelineException("GitHub Actions 실행 요청 실패: " + e.getMessage(), e);
        }
    }

    // 진행 중이면 RUNNING, 끝났으면 conclusion (SUCCESS, FAILURE, CANCELLED ...)
    private String ciResult(String status, String conclusion) {
        if (!"completed".equals(status)) return "queued".equals(status) || "waiting".equals(status) ? "QUEUED" : "RUNNING";
        return conclusion != null ? conclusion.toUpperCase() : "UNKNOWN";
    }

    private String ciDuration(String status, String startedAt, String updatedAt) {
        try {
            OffsetDateTime start = OffsetDateTime.parse(startedAt);
            OffsetDateTime end = "completed".equals(status) && updatedAt != null ? OffsetDateTime.parse(updatedAt) : OffsetDateTime.now();
            return formatSeconds(Duration.between(start, end).getSeconds());
        } catch (Exception e) {
            return null;
        }
    }

    private static String formatSeconds(long seconds) {
        if (seconds < 0) seconds = 0;
        return seconds >= 60 ? (seconds / 60) + "m " + (seconds % 60) + "s" : seconds + "s";
    }

    private static String firstLine(String text) {
        if (text == null) return null;
        int nl = text.indexOf('\n');
        return nl >= 0 ? text.substring(0, nl) : text;
    }

    // ───── ArgoCD (Application CR) ─────

    private Resource<GenericKubernetesResource> argocdApplication() {
        return k8sClient.genericKubernetesResources(ARGOCD_API_VERSION, ARGOCD_KIND)
            .inNamespace(argocdNamespace).withName(argocdApp);
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> getArgoCDStatus() {
        if (isLocal()) return mockArgoCD();
        try {
            GenericKubernetesResource app = argocdApplication().get();
            if (app == null) throw new IllegalStateException(argocdNamespace + "/" + argocdApp + " Application 없음");
            Map<String, Object> status = (Map<String, Object>) app.getAdditionalProperties().getOrDefault("status", Map.of());
            Map<String, Object> sync = (Map<String, Object>) status.getOrDefault("sync", Map.of());
            Map<String, Object> health = (Map<String, Object>) status.getOrDefault("health", Map.of());
            Map<String, Object> operation = (Map<String, Object>) status.get("operationState");

            Map<String, Object> m = new LinkedHashMap<>();
            m.put("name", argocdApp);
            m.put("namespace", argocdNamespace);
            m.put("syncStatus", sync.getOrDefault("status", "Unknown"));
            m.put("healthStatus", health.getOrDefault("status", "Unknown"));
            m.put("revision", sync.get("revision"));
            m.put("operationPhase", operation != null ? operation.get("phase") : null);
            m.put("lastSyncedAt", operation != null ? operation.get("finishedAt") : null);
            m.put("reconciledAt", status.get("reconciledAt"));
            return m;
        } catch (Exception e) {
            log.error("ArgoCD Application 조회 실패: {}", e.getMessage());
            return mockArgoCD();
        }
    }

    // Application CR에 operation 필드를 넣으면 ArgoCD 컨트롤러가 감지해서 Sync 실행 (argocd app sync 와 같은 효과)
    public Map<String, Object> triggerArgoCDSync() {
        if (isLocal()) return Map.of("message", "[LOCAL] ArgoCD Sync 요청 Mock");
        try {
            Resource<GenericKubernetesResource> resource = argocdApplication();
            GenericKubernetesResource app = resource.get();
            if (app == null) throw new IllegalStateException(argocdNamespace + "/" + argocdApp + " Application 없음");
            if (app.getAdditionalProperties().get("operation") != null) {
                return Map.of("message", "이미 Sync가 진행 중입니다.");
            }
            String patch = "{\"operation\":{\"initiatedBy\":{\"username\":\"dashboard\"},\"sync\":{\"syncStrategy\":{\"hook\":{}}}}}";
            resource.patch(PatchContext.of(PatchType.JSON_MERGE), patch);
            return Map.of("message", "ArgoCD Sync를 요청했습니다.");
        } catch (Exception e) {
            log.error("ArgoCD Sync 요청 실패: {}", e.getMessage());
            throw new PipelineException("ArgoCD Sync 요청 실패: " + e.getMessage(), e);
        }
    }

    // ───── Mock ─────
    // mock: true -> 실제 API 응답이 아니라 Mock 데이터임을 UI에서 구분

    private Map<String, Object> mockCi() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("workflow", githubWorkflow);
        m.put("branch", githubBranch);
        m.put("pageUrl", actionsPageUrl());
        m.put("runNumber", 42);
        m.put("status", "completed");
        m.put("conclusion", "success");
        m.put("result", "SUCCESS");
        // 시각은 앱 시작 시각 기준으로 고정 (타임라인 예시 기록의 #42 빌드와 같은 시각)
        m.put("startedAt", MockScenario.iso(MockScenario.CI_STARTED));
        m.put("duration", "2m 48s");
        m.put("event", "push");
        m.put("commitSha", MockScenario.CI_SHA);
        m.put("commitMessage", "feat: 노드 목록에 Karpenter NodePool 표시");
        m.put("actor", githubOwner);
        m.put("url", actionsPageUrl());
        m.put("mock", true);
        return m;
    }

    private Map<String, Object> mockArgoCD() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", argocdApp);
        m.put("namespace", argocdNamespace);
        m.put("syncStatus", "Synced");
        m.put("healthStatus", "Healthy");
        m.put("revision", MockScenario.REVISION);
        m.put("operationPhase", "Succeeded");
        m.put("lastSyncedAt", MockScenario.iso(MockScenario.SYNC_FINISHED));
        m.put("reconciledAt", OffsetDateTime.now().minusMinutes(2).toString());
        m.put("mock", true);
        return m;
    }
}
