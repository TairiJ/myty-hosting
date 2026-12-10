FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund \
  && rm -rf node_modules/onnxruntime-node/bin/napi-v3/win32 \
            node_modules/onnxruntime-node/bin/napi-v3/darwin \
            node_modules/onnxruntime-node/bin/napi-v3/linux/arm64 \
            node_modules/onnxruntime-node/bin/napi-v3/linux/x64/*cuda* \
            node_modules/onnxruntime-node/bin/napi-v3/linux/x64/*tensorrt* || true

COPY sql ./sql
COPY data ./data
COPY public ./public
COPY src ./src
COPY scripts ./scripts

ENV PORT=8000
EXPOSE 8000

CMD ["node", "src/server.js"]

