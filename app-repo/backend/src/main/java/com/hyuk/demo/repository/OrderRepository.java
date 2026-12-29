package com.hyuk.demo.repository;

import com.hyuk.demo.entity.Order;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface OrderRepository extends JpaRepository<Order, Long> {

    // 최근 주문 8건 (id 내림차순, PK 인덱스 사용)
    List<Order> findTop8ByOrderByIdDesc();
}
