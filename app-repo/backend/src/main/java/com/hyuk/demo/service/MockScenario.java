package com.hyuk.demo.service;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * local 모드 Mock의 기준 시각과 최근 30분 예시 기록
 *
 * - Mock 응답의 시각(마지막 빌드, 마지막 Sync, 이벤트)을 앱 시작 시각 T0에 고정
 *   -> 타임라인 기록과 Mock 응답이 같은 이야기를 함 (시간이 지나면 자연스럽게 왼쪽으로 밀려남)
 * - Redis에 최근 기록이 없을 때만 TimelineService가 이 예시로 30분을 채움 (로컬에서 화면을 바로 확인하는 용도)
 * - prod 모드에서는 쓰지 않음
 *
 * 예시 흐름 (T0 기준) : 배포(#42 빌드 -> ArgoCD Sync -> Rolling Update) -> Pod 삭제(자가 복구)
 *   -> 부하 5분(HPA 2 -> 10, Karpenter 노드 추가) -> HPA 축소 -> Readiness 60초 실패 -> 빈 노드 정리
 */
final class MockScenario {

    private MockScenario() {}

    static final long T0 = System.currentTimeMillis();

    static final long CI_STARTED = T0 - min(24);
    static final long CI_FINISHED = CI_STARTED + sec(168); // 2m 48s
    static final long SYNC_STARTED = T0 - min(20) - sec(40);
    static final long SYNC_FINISHED = T0 - min(20) - sec(10);
    static final long ROLLOUT_END = SYNC_FINISHED + sec(50);
    static final long POD_DELETED = T0 - min(18);
    static final long LOAD_STARTED = T0 - min(15);
    static final long LOAD_STOPPED = T0 - min(10);
    static final long NODE_ADDED = LOAD_STARTED + sec(45);
    static final long SCALED_DOWN = LOAD_STOPPED + min(5);
    static final long READINESS_FAILED = T0 - min(3);
    static final long NODE_REMOVED = T0 - sec(90);

    static final String CI_SHA = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
    static final String REVISION = "9f2c1e7d4b8a6c3e5f7091a2b4c6d8e0f1a3b5c7";

    static long min(long m) { return m * 60_000; }
    static long sec(long s) { return s * 1_000; }

    static String iso(long epochMillis) {
        return OffsetDateTime.ofInstant(Instant.ofEpochMilli(epochMillis), ZoneId.systemDefault()).toString();
    }

    private static boolean within(long t, long from, long to) {
        return t >= from && t < to;
    }

    // ───── 타임라인 예시 기록 ─────

    // [from, to) 구간의 10초 간격 기록 (TimelineService 기록과 같은 형식)
    static List<Map<String, Object>> samples(long from, long to, int stepSeconds) {
        List<Map<String, Object>> list = new ArrayList<>();
        long step = stepSeconds * 1000L;
        for (long t = from - Math.floorMod(from, step); t < to; t += step) {
            long slot = t / step;
            Map<String, Object> s = new LinkedHashMap<>();
            s.put("t", t);
            s.put("fe", within(t, SYNC_FINISHED, ROLLOUT_END) ? "busy" : "ok");
            s.put("be", backendState(t));
            s.put("rd", "ok");
            s.put("db", "ok");
            s.put("ar", within(t, SYNC_STARTED, SYNC_FINISHED) ? "busy" : "ok");
            s.put("ci", within(t, CI_STARTED, CI_FINISHED) ? "busy" : "ok");
            s.put("cpu", cpuAt(t, slot));
            s.put("pods", replicasAt(t));
            s.put("nodes", within(t, NODE_ADDED, NODE_REMOVED) ? 6 : 5);
            list.add(s);
        }
        return list;
    }

    private static String backendState(long t) {
        if (within(t, READINESS_FAILED, READINESS_FAILED + sec(60))) return "warn";
        if (within(t, SYNC_FINISHED, ROLLOUT_END)) return "busy";
        if (within(t, POD_DELETED, POD_DELETED + sec(30))) return "busy";
        // 확장 직후 새 Pod가 Ready가 되기 전 (Karpenter 노드를 기다리는 Pod 포함)
        if (within(t, LOAD_STARTED + sec(15), NODE_ADDED + sec(60))) return "busy";
        return "ok";
    }

    private static int cpuAt(long t, long slot) {
        double noise = Math.sin(slot * 1.7) * 2.5 + Math.sin(slot * 0.37) * 1.5;
        if (within(t, LOAD_STARTED, LOAD_STARTED + sec(30))) return (int) Math.round(45 + noise);
        if (within(t, LOAD_STARTED + sec(30), LOAD_STOPPED)) return (int) Math.round(84 + noise * 1.6);
        if (within(t, LOAD_STOPPED, LOAD_STOPPED + sec(30))) return (int) Math.round(30 + noise);
        return (int) Math.round(11 + noise);
    }

    // HPA : 부하 중 15초마다 1개씩 최대 10개, 부하를 멈추면 안정화 5분 뒤 2개로
    private static int replicasAt(long t) {
        if (within(t, LOAD_STARTED, SCALED_DOWN)) {
            long upTo = Math.min(t, LOAD_STOPPED);
            return (int) Math.min(10, 2 + (upTo - LOAD_STARTED) / sec(15));
        }
        return 2;
    }

    static List<Map<String, Object>> events() {
        List<Map<String, Object>> list = new ArrayList<>();
        list.add(event(CI_STARTED, "deploy", "#42 빌드 시작", "push a1b2c3d", "cluster"));
        list.add(event(CI_FINISHED, "deploy", "#42 성공", "2m 48s", "cluster"));
        list.add(event(SYNC_FINISHED, "deploy", "Sync 9f2c1e7", "ArgoCD 자동 Sync", "cluster"));
        list.add(event(POD_DELETED, "action", "Pod 삭제", "backend-x2k7m", "dashboard"));
        list.add(event(LOAD_STARTED, "action", "부하 시작", "backend 전체, 5분", "dashboard"));
        list.add(event(LOAD_STARTED + sec(15), "scale", "HPA 확장 2 -> 10", "CPU 목표 60% 초과", "cluster"));
        list.add(event(NODE_ADDED, "node", "노드 추가 c5.large", "ip-10-0-33-58, default, Spot", "cluster"));
        list.add(event(LOAD_STOPPED, "action", "부하 중지", "5분이 지나 자동 중지", "dashboard"));
        list.add(event(SCALED_DOWN, "scale", "HPA 축소 10 -> 2", "안정화 5분 경과", "cluster"));
        list.add(event(READINESS_FAILED, "action", "Readiness 실패", "backend-p8r6t, 60초", "dashboard"));
        list.add(event(NODE_REMOVED, "node", "노드 제거 c5.large", "Karpenter가 빈 노드 정리", "cluster"));
        return list;
    }

    static Map<String, Object> event(long t, String kind, String label, String detail, String source) {
        Map<String, Object> e = new LinkedHashMap<>();
        e.put("id", Long.toString(t, 36) + "-" + Integer.toHexString((label + detail).hashCode() & 0xffff));
        e.put("t", t);
        e.put("kind", kind);
        e.put("label", label);
        e.put("detail", detail);
        e.put("source", source);
        return e;
    }
}
