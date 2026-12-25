FROM node:22-alpine AS builder
ARG APP=offers_app
WORKDIR /app/${APP}
COPY ${APP}/package*.json ./
RUN npm ci --no-audit --no-fund
COPY ${APP}/ ./
COPY offers_app/junoscript-vite.mjs /app/offers_app/junoscript-vite.mjs
COPY offers_app/src/ /app/offers_app/src/
COPY client_app/src/ /app/client_app/src/
RUN npm run build
RUN mv dist /app/dist

FROM nginx:alpine
COPY offers_app/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist/ /usr/share/nginx/html/offers-app/
