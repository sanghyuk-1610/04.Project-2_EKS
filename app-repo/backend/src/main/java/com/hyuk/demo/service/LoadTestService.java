package com.hyuk.demo.service;

import lombok.Getter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

@Slf4j
@Service
public class LoadTestService {

    private final AtomicBoolean loadRunning = new AtomicBoolean(false);
    private final AtomicBoolean livenessFailMode = new AtomicBoolean(false);
    private final AtomicBoolean readinessFailMode = new AtomicBoolean(false);

    // 부하 시작, 중단 시각 (local 모드 Mock이 HPA 확장, 축소를 흉내낼 때 사용)
    private final AtomicLong loadStartedAt = new AtomicLong(0);
    private final AtomicLong loadStoppedAt = new AtomicLong(0);

    private ExecutorService executor;

    @Async
    public void startLoad() {
        if (loadRunning.get()) {
            log.info("[LOAD] 이미 부하 실행 중");
            return;
        }
        loadRunning.set(true);
        loadStartedAt.set(System.currentTimeMillis());
        loadStoppedAt.set(0);
        executor = Executors.newFixedThreadPool(4);
        log.info("[LOAD] CPU 부하 발생 시작");

        for (int i = 0; i < 4; i++) {
            executor.submit(() -> {
                while (loadRunning.get()) {
                    // CPU 스파이크: 소수 계산
                    double result = 0;
                    for (int j = 2; j < 100000; j++) {
                        result += Math.sqrt(j) * Math.log(j);
                    }
                }
            });
        }
    }

    public void stopLoad() {
        if (loadRunning.getAndSet(false)) {
            loadStoppedAt.set(System.currentTimeMillis());
        }
        if (executor != null) {
            executor.shutdownNow();
        }
        log.info("[LOAD] CPU 부하 중단");
    }

    public boolean isLoadRunning() {
        return loadRunning.get();
    }

    public long getLoadStartedAt() { return loadStartedAt.get(); }
    public long getLoadStoppedAt() { return loadStoppedAt.get(); }

    // Probe 실패 시뮬레이션
    public void setLivenessFail(boolean fail) {
        livenessFailMode.set(fail);
        log.info("[PROBE] Liveness 실패 모드: {}", fail);
    }

    public void setReadinessFail(boolean fail) {
        readinessFailMode.set(fail);
        log.info("[PROBE] Readiness 실패 모드: {}", fail);
    }

    public boolean isLivenessFailMode() { return livenessFailMode.get(); }
    public boolean isReadinessFailMode() { return readinessFailMode.get(); }
}
