package com.hyuk.demo.service;

import com.hyuk.demo.entity.Order;
import com.hyuk.demo.repository.OrderRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;

@Service
@RequiredArgsConstructor
public class OrderService {

    private final OrderRepository orderRepository;
    private final Random random = new Random();

    private static final String[] PRODUCTS = {
        "MacBook Pro", "iPhone 15", "AirPods Pro", "iPad Air",
        "Galaxy S24", "LG OLED TV", "Sony PS5", "Nintendo Switch"
    };

    public Order createOne() {
        Order order = new Order();
        order.setProductName(PRODUCTS[random.nextInt(PRODUCTS.length)]);
        order.setQuantity(random.nextInt(5) + 1);
        return orderRepository.save(order);
    }

    @Transactional
    public int createBulk(int count) {
        List<Order> orders = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            Order order = new Order();
            order.setProductName(PRODUCTS[random.nextInt(PRODUCTS.length)]);
            order.setQuantity(random.nextInt(5) + 1);
            orders.add(order);
        }
        orderRepository.saveAll(orders);
        return count;
    }

    public List<Order> findRecent() {
        return orderRepository.findTop8ByOrderByIdDesc();
    }

    public long count() {
        return orderRepository.count();
    }
}
