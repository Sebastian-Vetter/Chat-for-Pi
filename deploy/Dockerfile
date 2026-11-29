FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build && mkdir -p /data /workspaces /home/node/.pi/agent && chown -R node:node /data /workspaces /home/node/.pi
USER node
ENV PORT=3001 CHAT_DATA_DIR=/data CHAT_WORKSPACE=/workspaces
CMD ["node", "--import", "tsx", "server/index.ts"]
