FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json ./
RUN npm install --ignore-scripts

COPY index.html vite.config.ts ./
COPY config ./config
COPY src ./src

RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV APP_HOST=127.0.0.1
ENV APP_PORT=3000

COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/config ./config
COPY --from=builder --chown=node:node /app/src/config.js ./src/config.js
COPY --from=builder --chown=node:node /app/src/errors.js ./src/errors.js
COPY --from=builder --chown=node:node /app/src/security.js ./src/security.js
COPY --chown=node:node package.json server.mjs ./

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.APP_PORT || 3000) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.mjs"]
