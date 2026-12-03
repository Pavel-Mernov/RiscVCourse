FROM node:26-alpine

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY api.jn host.js host.d.ts compilerGrpc.js *.proto ./

EXPOSE 3006
CMD ["node_modules/.bin/junode", "api.jn"]
