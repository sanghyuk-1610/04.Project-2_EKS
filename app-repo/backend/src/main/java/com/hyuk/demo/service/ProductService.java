package com.hyuk.demo.service;

import com.hyuk.demo.entity.Product;
import com.hyuk.demo.repository.ProductRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

@Slf4j
@Service
@RequiredArgsConstructor
public class ProductService {

    private final ProductRepository productRepository;
    private final RedisTemplate<String, Object> redisTemplate;

    // 항상 DB에서 직접 조회 (Cache Miss 시뮬레이션용)
    public List<Product> findAllFromDb() {
        log.info("[DB] 상품 목록 DB 직접 조회");
        return productRepository.findAll();
    }

    // Redis Cache 사용 (첫 호출 Miss → 이후 Hit)
    @Cacheable(value = "products", key = "'all'")
    public List<Product> findAllCached() {
        log.info("[CACHE MISS] Redis 캐시 없음 → DB 조회");
        return productRepository.findAll();
    }

    // Cache 초기화
    @CacheEvict(value = "products", allEntries = true)
    public void clearCache() {
        log.info("[CACHE CLEAR] Redis 캐시 삭제");
    }

    public boolean isCached() {
        Boolean hasKey = redisTemplate.hasKey("products::all");
        return Boolean.TRUE.equals(hasKey);
    }

    // 캐시 키 상태 조회 (키 존재 여부 + TTL)
    public Map<String, Object> cacheInfo() {
        Map<String, Object> info = new LinkedHashMap<>();
        boolean cached = isCached();
        info.put("cached", cached);
        info.put("key", "products::all");
        if (cached) {
            Long ttl = redisTemplate.getExpire("products::all", TimeUnit.SECONDS);
            info.put("ttlSeconds", ttl != null ? ttl : -1);
        } else {
            info.put("ttlSeconds", -2);
        }
        return info;
    }

    // 초기 상품 데이터 세팅
    public void initProducts() {
        if (productRepository.count() == 0) {
            List<Product> products = List.of(
                createProduct("MacBook Pro 14", 3500000, 10),
                createProduct("iPhone 15 Pro", 1550000, 25),
                createProduct("AirPods Pro 2", 350000, 50),
                createProduct("iPad Air 5", 900000, 15),
                createProduct("Galaxy S24 Ultra", 1800000, 20),
                createProduct("LG OLED TV 55", 2200000, 8),
                createProduct("Sony PS5", 750000, 5),
                createProduct("Nintendo Switch", 360000, 30)
            );
            productRepository.saveAll(products);
            log.info("[INIT] 초기 상품 데이터 {} 건 생성", products.size());
        }
    }

    private Product createProduct(String name, int price, int stock) {
        Product p = new Product();
        p.setName(name);
        p.setPrice(price);
        p.setStock(stock);
        return p;
    }
}
