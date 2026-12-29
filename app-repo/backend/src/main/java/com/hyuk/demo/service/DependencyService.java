package com.hyuk.demo.service;

import lombok.RequiredArgsConstructor;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.Map;

// RDS, Redis 연결 확인 (개요 리소스 상태, 타임라인 RDS 줄)
// - local 모드에서도 실제로 확인함 (docker compose의 MySQL, Redis)
// - 연결 대기 시간은 application.yml에서 짧게 잡음 (Hikari 5초, Redis 2초) -> 장애 때 화면이 오래 멈추지 않음
@Service
@RequiredArgsConstructor
public class DependencyService {

    private final JdbcTemplate jdbcTemplate;
    private final StringRedisTemplate redis;

    public Map<String, Object> check() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("rds", probe(() -> jdbcTemplate.queryForObject("SELECT 1", Integer.class)));
        m.put("redis", probe(() -> redis.execute((RedisCallback<String>) connection -> connection.ping())));
        return m;
    }

    private Map<String, Object> probe(Runnable call) {
        long start = System.nanoTime();
        Map<String, Object> m = new LinkedHashMap<>();
        try {
            call.run();
            m.put("ok", true);
        } catch (Exception e) {
            m.put("ok", false);
            m.put("error", e.getClass().getSimpleName());
        }
        m.put("ms", (System.nanoTime() - start) / 1_000_000);
        return m;
    }

    public static boolean ok(Map<String, Object> deps, String key) {
        Object v = deps.get(key);
        return v instanceof Map<?, ?> m && Boolean.TRUE.equals(m.get("ok"));
    }
}
