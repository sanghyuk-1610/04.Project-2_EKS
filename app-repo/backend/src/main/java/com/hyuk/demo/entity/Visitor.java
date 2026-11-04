package com.hyuk.demo.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import java.time.LocalDateTime;

@Entity
@Table(name = "visitors")
@Getter @Setter @NoArgsConstructor
public class Visitor {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 100)
    private String name;

    @Column(nullable = false, length = 255)
    private String purpose;

    @Column(name = "visited_at")
    private LocalDateTime visitedAt;

    @PrePersist
    public void prePersist() {
        this.visitedAt = LocalDateTime.now();
    }
}
