FROM node:22-alpine AS build

WORKDIR /src

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY frontend/ ./
RUN npm run build

FROM caddy:2-alpine AS runtime

COPY frontend/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/dist /usr/share/caddy

EXPOSE 80

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
    CMD wget -qO- http://127.0.0.1:8081/healthz > /dev/null || exit 1
