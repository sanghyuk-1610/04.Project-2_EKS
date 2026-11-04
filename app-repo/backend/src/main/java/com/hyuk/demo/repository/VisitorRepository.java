package com.hyuk.demo.repository;

import com.hyuk.demo.entity.Visitor;
import org.springframework.data.jpa.repository.JpaRepository;

public interface VisitorRepository extends JpaRepository<Visitor, Long> {}
