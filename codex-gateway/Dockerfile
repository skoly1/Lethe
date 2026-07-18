FROM node:22-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src

RUN mkdir -p /data && chown -R node:node /app /data
USER node

ENV LETHE_GATEWAY_HOST=0.0.0.0
ENV LETHE_GATEWAY_PORT=8788
ENV LETHE_CODEX_DATA_DIR=/data
ENV NODE_ENV=production
EXPOSE 8788

CMD ["npm", "start"]
