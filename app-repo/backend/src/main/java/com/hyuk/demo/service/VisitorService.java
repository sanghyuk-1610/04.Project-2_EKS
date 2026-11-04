package com.hyuk.demo.service;

import com.hyuk.demo.entity.Visitor;
import com.hyuk.demo.repository.VisitorRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class VisitorService {

    private final VisitorRepository visitorRepository;

    public Visitor save(String name, String purpose) {
        Visitor visitor = new Visitor();
        visitor.setName(name);
        visitor.setPurpose(purpose);
        return visitorRepository.save(visitor);
    }

    public List<Visitor> findAll() {
        return visitorRepository.findAll();
    }

    // 방문 통계 (총 방문 / 오늘 방문 / 목적별 집계)
    public Map<String, Object> stats() {
        List<Visitor> all = visitorRepository.findAll();
        Map<String, Long> byPurpose = all.stream()
            .collect(Collectors.groupingBy(Visitor::getPurpose, LinkedHashMap::new, Collectors.counting()));
        long today = all.stream()
            .filter(v -> v.getVisitedAt() != null
                && v.getVisitedAt().toLocalDate().equals(LocalDate.now()))
            .count();

        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("total", all.size());
        stats.put("today", today);
        stats.put("byPurpose", byPurpose);
        return stats;
    }
}
