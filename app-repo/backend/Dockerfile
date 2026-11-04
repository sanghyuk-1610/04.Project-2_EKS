# Stage 1: Build
FROM maven:3.9-eclipse-temurin-17 AS builder
WORKDIR /app
COPY pom.xml .
RUN mvn dependency:go-offline -q
COPY src ./src
RUN mvn package -DskipTests -q

# Stage 2: Run (eclipse-temurin:17-jre — ARM/AMD64 모두 지원)
FROM eclipse-temurin:17-jre
WORKDIR /app
# JVM 기본 시간대 = 한국 (방문, 주문 시각을 LocalDateTime으로 저장 -> 컨테이너 기본값 UTC면 9시간 어긋남)
# JDBC URL의 serverTimezone=Asia/Seoul 과 맞춤
ENV TZ=Asia/Seoul
RUN groupadd -r appgroup && useradd -r -g appgroup appuser
USER appuser
COPY --from=builder /app/target/*.jar app.jar
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
