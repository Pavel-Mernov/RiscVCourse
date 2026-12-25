FROM node:22-alpine AS builder
WORKDIR /app/offers_app
COPY offers_app/package*.json ./
RUN npm ci --no-audit --no-fund
COPY offers_app/ ./
COPY client_app/src/ /app/client_app/src/
RUN npm run build

FROM nginx:alpine
COPY offers_app/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/offers_app/dist/ /usr/share/nginx/html/offers-app/
