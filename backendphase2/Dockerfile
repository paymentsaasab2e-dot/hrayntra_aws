# Phase 2 backend = CRM/Recruitment + People API (one image).
# Build context: ./backendphase2  (see docker-compose.example.yml)
# People is prepared by scripts/ensure-hrms-module.mjs — no separate HRMS image.

FROM node:22-bookworm-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    tesseract-ocr \
    graphicsmagick \
    ghostscript \
    ca-certificates \
    python3 \
    make \
    g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
COPY prisma ./prisma
COPY hrms-backend/package*.json ./hrms-backend/
COPY hrms-backend/prisma ./hrms-backend/prisma
COPY hrms-backend/tsconfig.json ./hrms-backend/tsconfig.json
COPY scripts/ensure-hrms-module.mjs ./scripts/ensure-hrms-module.mjs

RUN npm config set legacy-peer-deps true \
  && SKIP_HRMS_PREPARE=1 npm install --legacy-peer-deps \
  && npx prisma generate

COPY . .

RUN SKIP_HRMS_PREPARE=1 npm install --legacy-peer-deps \
  && npx prisma generate \
  && DATABASE_URL=mongodb://127.0.0.1:27017/hrms_docker_build node scripts/ensure-hrms-module.mjs \
  && test -f hrms-backend/dist/server.js \
  && test -d node_modules/.prisma/hrms-client \
  && echo "Phase 2 + People API ready"

ENV NODE_ENV=production
ENV RUNNING_IN_DOCKER=1
EXPOSE 5001

CMD ["node", "src/server.js"]
