FROM node:22-alpine

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY api.jn host.js host.d.ts compilerGrpc.js *.proto ./

EXPOSE 3006
CMD ["npx", "junode", "api.jn"]
