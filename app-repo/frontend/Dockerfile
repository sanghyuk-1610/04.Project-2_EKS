# Stage 1: Build
FROM node:20-alpine AS builder
WORKDIR /app
# lock 파일 기준으로 설치 (npm ci) -> 빌드마다 같은 의존성 버전
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# Stage 2: Serve with Nginx
FROM nginx:alpine
COPY --from=builder /app/build /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
