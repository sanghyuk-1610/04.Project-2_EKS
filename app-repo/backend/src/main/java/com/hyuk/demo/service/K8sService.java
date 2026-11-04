package com.hyuk.demo.service;

import io.fabric8.kubernetes.api.model.*;
import io.fabric8.kubernetes.api.model.autoscaling.v2.HorizontalPodAutoscaler;
import io.fabric8.kubernetes.api.model.autoscaling.v2.MetricSpec;
import io.fabric8.kubernetes.api.model.autoscaling.v2.MetricStatus;
import io.fabric8.kubernetes.api.model.metrics.v1beta1.PodMetrics;
import io.fabric8.kubernetes.client.KubernetesClient;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class K8sService {

    // 대시보드에서 삭제를 허용하는 앱 (Self-Healing 테스트 대상)
    private static final Set<String> DELETABLE_APPS = Set.of("frontend", "backend");

    private final KubernetesClient k8sClient;
    private final LoadTestService loadTestService;

    @Value("${app.mode:local}")
    private String appMode;

    // 앱이 배포된 namespace (조회 기본값, 삭제 허용 범위)
    @Value("${app.k8s.namespace:app}")
    private String appNamespace;

    private boolean isLocal() {
        return "local".equals(appMode);
    }

    // ───── Node ─────
    // EKS는 컨트롤 플레인 노드가 보이지 않음 -> 시스템 노드그룹과 Karpenter 노드만 조회됨
    public List<Map<String, Object>> getNodes() {
        if (isLocal()) return mockNodes();
        try {
            return k8sClient.nodes().list().getItems().stream()
                .map(this::toNodeView)
                .sorted(Comparator.comparing((Map<String, Object> m) -> String.valueOf(m.get("zone")))
                    .thenComparing(m -> String.valueOf(m.get("role"))))
                .collect(Collectors.toList());
        } catch (Exception e) {
            log.error("K8s Node 조회 실패: {}", e.getMessage());
            return mockNodes();
        }
    }

    private Map<String, Object> toNodeView(Node node) {
        Map<String, String> labels = Optional.ofNullable(node.getMetadata().getLabels()).orElse(Map.of());
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", node.getMetadata().getName());
        m.put("role", nodeRole(labels));
        m.put("nodePool", nodePool(labels));
        m.put("capacityType", capacityType(labels));
        m.put("instanceType", labels.get("node.kubernetes.io/instance-type"));
        m.put("zone", labels.get("topology.kubernetes.io/zone"));
        m.put("internalIp", internalIp(node));
        m.put("status", nodeStatus(node));
        m.put("kubeletVersion", node.getStatus().getNodeInfo().getKubeletVersion());
        m.put("createdAt", node.getMetadata().getCreationTimestamp());
        return m;
    }

    // 시스템 노드그룹은 role=system 라벨, Karpenter 노드는 karpenter.sh/nodepool 라벨로 구분
    private String nodeRole(Map<String, String> labels) {
        if ("system".equals(labels.get("role"))) return "System";
        if (labels.containsKey("karpenter.sh/nodepool")) return "Karpenter";
        return "Worker";
    }

    // 관리형 노드그룹 이름 또는 Karpenter NodePool 이름
    private String nodePool(Map<String, String> labels) {
        String pool = labels.get("karpenter.sh/nodepool");
        return pool != null ? pool : labels.get("eks.amazonaws.com/nodegroup");
    }

    // Karpenter : spot / on-demand, 관리형 노드그룹 : SPOT / ON_DEMAND -> 표기를 spot / on-demand 로 통일
    private String capacityType(Map<String, String> labels) {
        String ct = labels.get("karpenter.sh/capacity-type");
        if (ct == null) ct = labels.get("eks.amazonaws.com/capacityType");
        return ct == null ? null : ct.toLowerCase(Locale.ROOT).replace('_', '-');
    }

    private String internalIp(Node node) {
        if (node.getStatus().getAddresses() == null) return null;
        return node.getStatus().getAddresses().stream()
            .filter(a -> "InternalIP".equals(a.getType()))
            .map(NodeAddress::getAddress)
            .findFirst().orElse(null);
    }

    private String nodeStatus(Node node) {
        if (node.getStatus().getConditions() == null) return "Unknown";
        return node.getStatus().getConditions().stream()
            .filter(c -> "Ready".equals(c.getType()))
            .map(c -> "True".equals(c.getStatus()) ? "Ready" : "NotReady")
            .findFirst().orElse("Unknown");
    }

    // ───── Pod ─────
    public List<Map<String, Object>> getPods(String namespace) {
        if (isLocal()) return mockPods();
        String ns = namespace != null ? namespace : appNamespace;
        try {
            return k8sClient.pods().inNamespace(ns).list().getItems().stream()
                .map(this::toPodView)
                .sorted(Comparator.comparing(m -> String.valueOf(m.get("name"))))
                .collect(Collectors.toList());
        } catch (Exception e) {
            log.error("K8s Pod 조회 실패: {}", e.getMessage());
            return mockPods();
        }
    }

    private Map<String, Object> toPodView(Pod pod) {
        Map<String, String> labels = Optional.ofNullable(pod.getMetadata().getLabels()).orElse(Map.of());
        List<ContainerStatus> statuses = Optional.ofNullable(pod.getStatus().getContainerStatuses()).orElse(List.of());
        int total = pod.getSpec().getContainers().size();
        long readyCount = statuses.stream().filter(s -> Boolean.TRUE.equals(s.getReady())).count();
        int restarts = statuses.stream().mapToInt(s -> s.getRestartCount() != null ? s.getRestartCount() : 0).sum();

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", pod.getMetadata().getName());
        m.put("namespace", pod.getMetadata().getNamespace());
        m.put("app", appLabel(labels, pod.getMetadata().getName()));
        m.put("status", podStatus(pod, statuses));
        m.put("ready", readyCount + "/" + total);
        m.put("restarts", restarts);
        m.put("podIP", pod.getStatus().getPodIP());
        m.put("nodeName", pod.getSpec().getNodeName());
        m.put("image", pod.getSpec().getContainers().get(0).getImage());
        m.put("createdAt", pod.getMetadata().getCreationTimestamp());
        return m;
    }

    private String appLabel(Map<String, String> labels, String podName) {
        String app = labels.getOrDefault("app", labels.get("app.kubernetes.io/name"));
        if (app != null) return app;
        int idx = podName.indexOf('-');
        return idx > 0 ? podName.substring(0, idx) : podName;
    }

    // kubectl get pods 의 STATUS 열과 같은 규칙 (Terminating, CrashLoopBackOff 등을 그대로 보여줌)
    private String podStatus(Pod pod, List<ContainerStatus> statuses) {
        if (pod.getMetadata().getDeletionTimestamp() != null) return "Terminating";
        for (ContainerStatus s : statuses) {
            ContainerState state = s.getState();
            if (state == null) continue;
            if (state.getWaiting() != null && state.getWaiting().getReason() != null) return state.getWaiting().getReason();
            if (state.getTerminated() != null && state.getTerminated().getReason() != null) return state.getTerminated().getReason();
        }
        return pod.getStatus().getPhase();
    }

    // ───── HPA ─────
    public Map<String, Object> getHpa(String namespace) {
        if (isLocal()) return mockHpa();
        try {
            List<HorizontalPodAutoscaler> hpaList =
                k8sClient.autoscaling().v2().horizontalPodAutoscalers()
                    .inNamespace(namespace).list().getItems();
            if (hpaList.isEmpty()) return mockHpa();

            HorizontalPodAutoscaler hpa = hpaList.get(0);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("name", hpa.getMetadata().getName());
            m.put("minReplicas", hpa.getSpec().getMinReplicas());
            m.put("maxReplicas", hpa.getSpec().getMaxReplicas());
            m.put("currentReplicas", hpa.getStatus().getCurrentReplicas());
            m.put("desiredReplicas", hpa.getStatus().getDesiredReplicas());
            m.put("currentCpuPercent", currentCpu(hpa));
            m.put("targetCpuPercent", targetCpu(hpa));
            return m;
        } catch (Exception e) {
            log.error("HPA 조회 실패: {}", e.getMessage());
            return mockHpa();
        }
    }

    private int currentCpu(HorizontalPodAutoscaler hpa) {
        List<MetricStatus> metrics = hpa.getStatus().getCurrentMetrics();
        if (metrics == null) return 0;
        return metrics.stream()
            .filter(ms -> ms.getResource() != null && ms.getResource().getCurrent() != null)
            .map(ms -> ms.getResource().getCurrent().getAverageUtilization())
            .filter(Objects::nonNull)
            .findFirst().orElse(0);
    }

    // HPA spec의 CPU 목표값 (못 읽으면 명세값 60)
    private int targetCpu(HorizontalPodAutoscaler hpa) {
        List<MetricSpec> metrics = hpa.getSpec().getMetrics();
        if (metrics == null) return 60;
        return metrics.stream()
            .filter(ms -> ms.getResource() != null && "cpu".equals(ms.getResource().getName())
                && ms.getResource().getTarget() != null)
            .map(ms -> ms.getResource().getTarget().getAverageUtilization())
            .filter(Objects::nonNull)
            .findFirst().orElse(60);
    }

    // ───── Pod 삭제 (Self-Healing 테스트) ─────
    // 공개 대시보드라서 앱 namespace의 frontend, backend Pod만 허용 (RBAC과 별개로 앱에서도 한 번 더 막음)
    public Map<String, Object> deletePod(String namespace, String podName) {
        if (podName == null || podName.isBlank()) {
            throw new IllegalArgumentException("삭제할 Pod 이름이 없습니다.");
        }
        if (namespace != null && !appNamespace.equals(namespace)) {
            throw new IllegalArgumentException(appNamespace + " namespace의 Pod만 삭제할 수 있습니다.");
        }
        if (isLocal()) {
            if (!DELETABLE_APPS.contains(appLabel(Map.of(), podName))) {
                throw new IllegalArgumentException("frontend, backend Pod만 삭제할 수 있습니다.");
            }
            return Map.of("deleted", podName, "message", "[LOCAL] " + podName + " 삭제 요청을 받았습니다. 실제 클러스터에서는 ReplicaSet이 새 Pod를 만듭니다.");
        }
        Pod pod = k8sClient.pods().inNamespace(appNamespace).withName(podName).get();
        if (pod == null) {
            throw new IllegalArgumentException(podName + " Pod를 찾을 수 없습니다.");
        }
        Map<String, String> labels = Optional.ofNullable(pod.getMetadata().getLabels()).orElse(Map.of());
        if (!DELETABLE_APPS.contains(appLabel(labels, podName))) {
            throw new IllegalArgumentException("frontend, backend Pod만 삭제할 수 있습니다.");
        }
        k8sClient.pods().inNamespace(appNamespace).withName(podName).delete();
        return Map.of("deleted", podName, "message", podName + " 삭제 완료. ReplicaSet이 새 Pod를 만듭니다.");
    }

    // ───── Deployment (배포 버전, Rolling Update 상태) ─────
    public List<Map<String, Object>> getDeployments(String namespace) {
        if (isLocal()) return mockDeployments();
        try {
            return k8sClient.apps().deployments().inNamespace(namespace).list().getItems()
                .stream().map(dep -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    int desired = dep.getSpec().getReplicas() != null ? dep.getSpec().getReplicas() : 0;
                    int updated = dep.getStatus().getUpdatedReplicas() != null ? dep.getStatus().getUpdatedReplicas() : 0;
                    int ready = dep.getStatus().getReadyReplicas() != null ? dep.getStatus().getReadyReplicas() : 0;
                    int available = dep.getStatus().getAvailableReplicas() != null ? dep.getStatus().getAvailableReplicas() : 0;
                    String image = dep.getSpec().getTemplate().getSpec().getContainers().get(0).getImage();
                    m.put("name", dep.getMetadata().getName());
                    m.put("image", image);
                    m.put("imageTag", imageTag(image));
                    m.put("desired", desired);
                    m.put("updated", updated);
                    m.put("ready", ready);
                    m.put("available", available);
                    m.put("rollingUpdate", updated < desired || ready < desired);
                    return m;
                }).collect(Collectors.toList());
        } catch (Exception e) {
            log.error("Deployment 조회 실패: {}", e.getMessage());
            return mockDeployments();
        }
    }

    private String imageTag(String image) {
        int slash = image.lastIndexOf('/');
        int colon = image.lastIndexOf(':');
        return colon > slash ? image.substring(colon + 1) : "latest";
    }

    // ───── Event (Self-Healing, Probe 테스트 확인용) ─────
    public List<Map<String, Object>> getEvents(String namespace, int limit) {
        if (isLocal()) return mockEvents();
        try {
            return k8sClient.v1().events().inNamespace(namespace).list().getItems().stream()
                .sorted(Comparator.comparing(
                    (Event ev) -> ev.getLastTimestamp() != null
                        ? ev.getLastTimestamp()
                        : ev.getMetadata().getCreationTimestamp(),
                    Comparator.nullsFirst(Comparator.naturalOrder())).reversed())
                .limit(limit)
                .map(ev -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("type", ev.getType());
                    m.put("reason", ev.getReason());
                    m.put("object", ev.getInvolvedObject().getKind() + "/" + ev.getInvolvedObject().getName());
                    m.put("message", ev.getMessage());
                    m.put("timestamp", ev.getLastTimestamp() != null
                        ? ev.getLastTimestamp()
                        : ev.getMetadata().getCreationTimestamp());
                    m.put("count", ev.getCount());
                    return m;
                }).collect(Collectors.toList());
        } catch (Exception e) {
            log.error("Event 조회 실패: {}", e.getMessage());
            return mockEvents();
        }
    }

    // ───── Pod 리소스 사용량 (metrics-server) ─────
    public List<Map<String, Object>> getPodMetrics(String namespace) {
        if (isLocal()) return mockPodMetrics();
        try {
            List<PodMetrics> metrics = k8sClient.top().pods().metrics(namespace).getItems();
            return metrics.stream().map(pm -> {
                Map<String, Object> m = new LinkedHashMap<>();
                long cpuMilli = 0;
                long memoryMi = 0;
                for (var c : pm.getContainers()) {
                    Quantity cpu = c.getUsage().get("cpu");
                    Quantity mem = c.getUsage().get("memory");
                    if (cpu != null)
                        cpuMilli += Quantity.getAmountInBytes(cpu).multiply(BigDecimal.valueOf(1000)).longValue();
                    if (mem != null)
                        memoryMi += Quantity.getAmountInBytes(mem).divide(BigDecimal.valueOf(1024 * 1024), 0, RoundingMode.HALF_UP).longValue();
                }
                m.put("podName", pm.getMetadata().getName());
                m.put("cpuMilli", cpuMilli);
                m.put("memoryMi", memoryMi);
                return m;
            }).collect(Collectors.toList());
        } catch (Exception e) {
            log.error("Pod Metrics 조회 실패 (metrics-server 확인): {}", e.getMessage());
            return mockPodMetrics();
        }
    }

    // ───── Mock 데이터 ─────
    // local 모드와 prod에서 K8s API 호출이 실패했을 때(RBAC 미설정 등) 사용
    // - 모든 항목에 mock=true -> UI가 실제 데이터와 구분
    // - 값은 Project2 명세 기준 (Private Subnet 10.0.16.0/20, 10.0.32.0/20, 10.0.48.0/20)
    // - 부하 테스트를 켜면 HPA 확장 -> backend Pod 증가 -> Karpenter 노드 추가를 흉내냄 (로컬 화면 확인용)

    private static final int MOCK_MIN_REPLICAS = 2;
    private static final int MOCK_MAX_REPLICAS = 10;
    private static final int MOCK_SCALE_UP_SECONDS = 15;   // 부하 중 15초마다 1개 증가
    private static final int MOCK_SCALE_DOWN_SECONDS = 20; // 부하 중단 후 20초마다 1개 감소
    private static final String MOCK_KUBELET = "v1.34.1-eks-mock"; // 02-6에서 클러스터 버전 확정 후 맞춤

    private record MockNode(String name, String zone, String role, String pool, String capacity, String type) {}

    private static final List<MockNode> MOCK_BASE_NODES = List.of(
        new MockNode("ip-10-0-21-114.ap-northeast-2.compute.internal", "ap-northeast-2a", "System", "system", "on-demand", "t3.large"),
        new MockNode("ip-10-0-37-201.ap-northeast-2.compute.internal", "ap-northeast-2c", "System", "system", "on-demand", "t3.large"),
        new MockNode("ip-10-0-18-77.ap-northeast-2.compute.internal", "ap-northeast-2a", "Karpenter", "default", "spot", "c6i.large"),
        new MockNode("ip-10-0-52-139.ap-northeast-2.compute.internal", "ap-northeast-2d", "Karpenter", "default", "spot", "m6i.large"),
        new MockNode("ip-10-0-40-12.ap-northeast-2.compute.internal", "ap-northeast-2c", "Karpenter", "stateful", "on-demand", "m5.large")
    );

    // backend가 5개 이상으로 늘면 Karpenter가 default 노드를 하나 더 띄운 것으로 표시
    private static final MockNode MOCK_SCALED_NODE =
        new MockNode("ip-10-0-33-58.ap-northeast-2.compute.internal", "ap-northeast-2c", "Karpenter", "default", "spot", "c5.large");

    private int simulatedReplicas() {
        long now = System.currentTimeMillis();
        long started = loadTestService.getLoadStartedAt();
        if (loadTestService.isLoadRunning()) {
            int up = (int) ((now - started) / 1000 / MOCK_SCALE_UP_SECONDS);
            return Math.min(MOCK_MAX_REPLICAS, MOCK_MIN_REPLICAS + up);
        }
        long stopped = loadTestService.getLoadStoppedAt();
        if (stopped == 0 || started == 0) return MOCK_MIN_REPLICAS;
        int atStop = Math.min(MOCK_MAX_REPLICAS, MOCK_MIN_REPLICAS + (int) ((stopped - started) / 1000 / MOCK_SCALE_UP_SECONDS));
        int down = (int) ((now - stopped) / 1000 / MOCK_SCALE_DOWN_SECONDS);
        return Math.max(MOCK_MIN_REPLICAS, atStop - down);
    }

    private List<MockNode> mockNodeList() {
        List<MockNode> nodes = new ArrayList<>(MOCK_BASE_NODES);
        if (simulatedReplicas() >= 5) nodes.add(MOCK_SCALED_NODE);
        return nodes;
    }

    private List<Map<String, Object>> mockNodes() {
        String created = OffsetDateTime.now().minusDays(1).toString();
        return mockNodeList().stream().map(n -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("name", n.name());
            m.put("role", n.role());
            m.put("nodePool", n.pool());
            m.put("capacityType", n.capacity());
            m.put("instanceType", n.type());
            m.put("zone", n.zone());
            m.put("internalIp", nodeIpFromName(n.name()));
            m.put("status", "Ready");
            m.put("kubeletVersion", MOCK_KUBELET);
            m.put("createdAt", n == MOCK_SCALED_NODE ? OffsetDateTime.now().minusMinutes(1).toString() : created);
            m.put("mock", true);
            return m;
        }).collect(Collectors.toList());
    }

    // ip-10-0-18-77.ap-northeast-2.compute.internal -> 10.0.18.77
    private static String nodeIpFromName(String name) {
        String host = name.split("\\.")[0];
        return host.startsWith("ip-") ? host.substring(3).replace('-', '.') : null;
    }

    private static final String[] BACKEND_SUFFIX = {"h4n2s", "p8r6t", "x2k7m", "b9w4c", "f6t1z", "q3j8v", "m5d2r", "c7y9n", "s1g6k", "v8e3w"};

    private List<Map<String, Object>> mockPods() {
        List<MockNode> defaults = mockNodeList().stream().filter(n -> "default".equals(n.pool())).toList();
        List<Map<String, Object>> pods = new ArrayList<>();
        String created = OffsetDateTime.now().minusHours(3).toString();

        pods.add(mockPod("frontend-5d8c9b7f4-k2x9p", "frontend", defaults.get(0), 36, created, true));
        pods.add(mockPod("frontend-5d8c9b7f4-w7m3q", "frontend", defaults.get(1), 8, created, true));

        int replicas = simulatedReplicas();
        for (int i = 0; i < replicas; i++) {
            MockNode node = defaults.get(i % defaults.size());
            String podCreated = i < MOCK_MIN_REPLICAS ? created : OffsetDateTime.now().minusSeconds(30L * (replicas - i)).toString();
            // Readiness 실패 모드면 첫 backend Pod를 0/1 로 표시 (Service Endpoint에서 빠지는 상태)
            boolean ready = !(i == 0 && loadTestService.isReadinessFailMode());
            pods.add(mockPod("backend-7b9f6c5d8-" + BACKEND_SUFFIX[i], "backend", node, 200 + i * 7, podCreated, ready));
        }

        MockNode stateful = mockNodeList().stream().filter(n -> "stateful".equals(n.pool())).findFirst().orElseThrow();
        pods.add(mockPod("redis-0", "redis", stateful, 150, created, true));
        return pods;
    }

    private Map<String, Object> mockPod(String name, String app, MockNode node, int hostOctet, String created, boolean ready) {
        String[] ip = nodeIpFromName(node.name()).split("\\.");
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", name);
        m.put("namespace", appNamespace);
        m.put("app", app);
        m.put("status", "Running");
        m.put("ready", ready ? "1/1" : "0/1");
        m.put("restarts", 0);
        // VPC CNI : Pod IP도 노드와 같은 Private Subnet 대역에서 받음
        m.put("podIP", ip[0] + "." + ip[1] + "." + ip[2] + "." + (hostOctet % 250 + 3));
        m.put("nodeName", node.name());
        m.put("image", "123456789012.dkr.ecr.ap-northeast-2.amazonaws.com/" + ("redis".equals(app) ? "redis:7-alpine" : app + ":a1b2c3d"));
        m.put("createdAt", created);
        m.put("mock", true);
        return m;
    }

    private Map<String, Object> mockHpa() {
        int replicas = simulatedReplicas();
        Random rand = new Random();
        int cpu = loadTestService.isLoadRunning()
            ? 78 + rand.nextInt(14)
            : (replicas > MOCK_MIN_REPLICAS ? 22 + rand.nextInt(8) : 9 + rand.nextInt(7));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", "backend");
        m.put("minReplicas", MOCK_MIN_REPLICAS);
        m.put("maxReplicas", MOCK_MAX_REPLICAS);
        m.put("currentReplicas", replicas);
        m.put("desiredReplicas", loadTestService.isLoadRunning() ? Math.min(MOCK_MAX_REPLICAS, replicas + 1) : replicas);
        m.put("currentCpuPercent", cpu);
        m.put("targetCpuPercent", 60);
        m.put("mock", true);
        return m;
    }

    private List<Map<String, Object>> mockDeployments() {
        int replicas = simulatedReplicas();
        List<Map<String, Object>> list = new ArrayList<>();
        list.add(mockDeployment("frontend", 2));
        list.add(mockDeployment("backend", replicas));
        return list;
    }

    private Map<String, Object> mockDeployment(String name, int replicas) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("name", name);
        m.put("image", "123456789012.dkr.ecr.ap-northeast-2.amazonaws.com/" + name + ":a1b2c3d");
        m.put("imageTag", "a1b2c3d");
        m.put("desired", replicas);
        m.put("updated", replicas);
        m.put("ready", replicas);
        m.put("available", replicas);
        m.put("rollingUpdate", false);
        m.put("mock", true);
        return m;
    }

    private List<Map<String, Object>> mockEvents() {
        List<Map<String, Object>> list = new ArrayList<>();
        OffsetDateTime now = OffsetDateTime.now();
        String[][] data = {
            {"Normal",  "Scheduled",        "Pod/backend-7b9f6c5d8-h4n2s",  "Successfully assigned app/backend-7b9f6c5d8-h4n2s to ip-10-0-18-77.ap-northeast-2.compute.internal"},
            {"Normal",  "Pulled",           "Pod/backend-7b9f6c5d8-h4n2s",  "Container image \"123456789012.dkr.ecr.ap-northeast-2.amazonaws.com/backend:a1b2c3d\" already present on machine"},
            {"Normal",  "Started",          "Pod/backend-7b9f6c5d8-h4n2s",  "Started container backend"},
            {"Normal",  "SuccessfulCreate", "ReplicaSet/backend-7b9f6c5d8", "Created pod: backend-7b9f6c5d8-h4n2s"},
            {"Warning", "Unhealthy",        "Pod/backend-7b9f6c5d8-p8r6t",  "Readiness probe failed: HTTP probe failed with statuscode: 503"},
            {"Normal",  "SuccessfulRescale", "HorizontalPodAutoscaler/backend", "New size: 2; reason: All metrics below target"},
        };
        for (int i = 0; i < data.length; i++) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("type", data[i][0]);
            m.put("reason", data[i][1]);
            m.put("object", data[i][2]);
            m.put("message", data[i][3]);
            m.put("timestamp", now.minusSeconds(40L * i).toString());
            m.put("count", 1);
            m.put("mock", true);
            list.add(m);
        }
        return list;
    }

    private List<Map<String, Object>> mockPodMetrics() {
        Random rand = new Random();
        boolean load = loadTestService.isLoadRunning();
        return mockPods().stream().map(pod -> {
            String app = String.valueOf(pod.get("app"));
            int cpu = switch (app) {
                case "backend" -> load ? 380 + rand.nextInt(110) : 90 + rand.nextInt(40);
                case "frontend" -> 6 + rand.nextInt(8);
                default -> 4 + rand.nextInt(5);
            };
            int mem = switch (app) {
                case "backend" -> 430 + rand.nextInt(60);
                case "frontend" -> 28 + rand.nextInt(10);
                default -> 12 + rand.nextInt(6);
            };
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("podName", pod.get("name"));
            m.put("cpuMilli", cpu);
            m.put("memoryMi", mem);
            m.put("mock", true);
            return m;
        }).collect(Collectors.toList());
    }
}
