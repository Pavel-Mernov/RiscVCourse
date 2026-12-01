# syntax=docker/dockerfile:1
FROM node:22-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
ENV RISCVC_BUILD_STANDALONE=1
COPY package*.json ./
RUN --mount=type=cache,id=riscvcourse-npm,target=/root/.npm,sharing=locked \
    npm ci --prefer-offline --no-audit --no-fund --loglevel=http
COPY . .
ARG CONTEST_API_UPSTREAM
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
CMD ["node", "server.js"]
