FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

COPY sql ./sql
COPY data ./data
COPY public ./public
COPY src ./src
COPY scripts ./scripts

ENV PORT=8000
EXPOSE 8000

CMD ["node", "src/server.js"]

