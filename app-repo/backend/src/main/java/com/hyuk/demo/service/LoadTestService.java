package com.hyuk.demo.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 부하 테스트, Probe 실패 시뮬레이션
 *
 * 부하 : 모든 backend Pod가 같이 CPU를 씀
 * - 시작 요청은 ALB가 고른 Pod 하나로 가므로, Pod 메모리 상태로는 "중지"가 다른 Pod로 가면 멈추지 않음
 * - 종료 시각을 Redis(dash:load, TTL)에 쓰고 Pod마다 2초마다 확인 -> 어느 Pod가 요청을 받아도 시작, 중지가 전체에 적용
 * - HPA가 새로 띄운 Pod도 바로 부하에 합류 -> HPA 최대치, Karpenter 노드 추가까지 이어짐
 * - 정해진 시간(기본 5분)이 지나면 TTL로 자동 중지 (켜 둔 채 잊어도 비용이 계속 나가지 않게)
 *
 * Probe : 요청을 받은 Pod 하나에만 적용 (Pod별 동작을 보여주는 게 목적)
 * - Readiness 실패는 60초 뒤 자동 복구 : 실패한 Pod는 Service, ALB 대상에서 빠져서 "정상으로" 요청이 그 Pod에 닿지 않음
 * - Liveness 실패는 kubelet이 컨테이너를 재시작하면 메모리 값이 초기화됨. 로컬(재시작 없음)을 위해 45초 뒤에도 풀림
 */
@Slf4j
@Service
public class LoadTestService {

    private static final String LOAD_KEY = "dash:load";
    private static final int THREADS = 4;
    private static final long LIVENESS_FAIL_MILLIS = 45_000;

    private final StringRedisTemplate redis;

    @Value("${app.load.duration-seconds:300}")
    private int loadSeconds;

    @Value("${app.probe.readiness-fail-seconds:60}")
    private int readinessFailSeconds;

    private final AtomicBoolean localRunning = new AtomicBoolean(false);
    private final AtomicLong readinessFailUntil = new AtomicLong(0);
    private final AtomicLong livenessFailUntil = new AtomicLong(0);

    // 이 Pod가 부하를 켠, 끈 시각 (local 모드 Mock이 HPA 확장, 축소를 흉내낼 때 사용)
    private final AtomicLong loadStartedAt = new AtomicLong(0);
    private final AtomicLong loadStoppedAt = new AtomicLong(0);

    // 클러스터 전체 부하 종료 시각 (Redis 값을 2초마다 반영). Redis가 안 되면 이 Pod만의 종료 시각
    private volatile long clusterEndsAt = 0;
    private volatile long localOnlyUntil = 0;

    private ExecutorService executor;

    public LoadTestService(StringRedisTemplate redis) {
        this.redis = redis;
    }

    // ───── 부하 ─────

    public long startLoad() {
        long endsAt = System.currentTimeMillis() + loadSeconds * 1000L;
        try {
            redis.opsForValue().set(LOAD_KEY, String.valueOf(endsAt), Duration.ofSeconds(loadSeconds));
            clusterEndsAt = endsAt;
        } catch (Exception e) {
            log.warn("[LOAD] Redis 기록 실패, 이 Pod에만 부하를 겁니다: {}", e.getMessage());
            localOnlyUntil = endsAt;
        }
        ensureRunning();
        return endsAt;
    }

    public void stopLoad() {
        try {
            redis.delete(LOAD_KEY);
        } catch (Exception e) {
            log.warn("[LOAD] Redis 삭제 실패: {}", e.getMessage());
        }
        clusterEndsAt = 0;
        localOnlyUntil = 0;
        ensureStopped();
    }

    // 다른 Pod가 받은 시작, 중지 요청을 2초 안에 반영
    @Scheduled(initialDelay = 2_000, fixedDelay = 2_000)
    public void syncLoad() {
        clusterEndsAt = readEndsAt();
        if (getLoadEndsAt() > System.currentTimeMillis()) ensureRunning();
        else ensureStopped();
    }

    private long readEndsAt() {
        try {
            String v = redis.opsForValue().get(LOAD_KEY);
            return v == null ? 0 : Long.parseLong(v);
        } catch (Exception e) {
            return 0;
        }
    }

    private synchronized void ensureRunning() {
        if (localRunning.get()) return;
        localRunning.set(true);
        loadStartedAt.set(System.currentTimeMillis());
        loadStoppedAt.set(0);
        executor = Executors.newFixedThreadPool(THREADS, r -> {
            Thread t = new Thread(r, "cpu-load");
            t.setDaemon(true);
            return t;
        });
        for (int i = 0; i < THREADS; i++) {
            executor.submit(() -> {
                while (localRunning.get() && !Thread.currentThread().isInterrupted()) {
                    double result = 0;
                    for (int j = 2; j < 100000; j++) {
                        result += Math.sqrt(j) * Math.log(j);
                    }
                    if (result < 0) log.trace("{}", result);
                }
            });
        }
        log.info("[LOAD] CPU 부하 시작");
    }

    private synchronized void ensureStopped() {
        if (!localRunning.getAndSet(false)) return;
        loadStoppedAt.set(System.currentTimeMillis());
        if (executor != null) executor.shutdownNow();
        log.info("[LOAD] CPU 부하 중단");
    }

    // 클러스터 전체 기준 (어느 Pod가 응답해도 같은 값)
    public boolean isLoadRunning() {
        long endsAt = Math.max(readEndsAt(), localOnlyUntil);
        return endsAt > System.currentTimeMillis();
    }

    public long getLoadEndsAt() {
        return Math.max(clusterEndsAt, localOnlyUntil);
    }

    public int getLoadSeconds() { return loadSeconds; }
    public long getLoadStartedAt() { return loadStartedAt.get(); }
    public long getLoadStoppedAt() { return loadStoppedAt.get(); }
    public boolean isLocalLoadRunning() { return localRunning.get(); }

    // ───── Probe ─────

    public void setLivenessFail(boolean fail) {
        livenessFailUntil.set(fail ? System.currentTimeMillis() + LIVENESS_FAIL_MILLIS : 0);
        log.info("[PROBE] Liveness 실패 모드: {}", fail);
    }

    public void setReadinessFail(boolean fail) {
        readinessFailUntil.set(fail ? System.currentTimeMillis() + readinessFailSeconds * 1000L : 0);
        log.info("[PROBE] Readiness 실패 모드: {} ({}초)", fail, readinessFailSeconds);
    }

    public boolean isLivenessFailMode() { return livenessFailUntil.get() > System.currentTimeMillis(); }
    public boolean isReadinessFailMode() { return readinessFailUntil.get() > System.currentTimeMillis(); }
    public long getReadinessFailUntil() { return readinessFailUntil.get(); }
    public int getReadinessFailSeconds() { return readinessFailSeconds; }
}
