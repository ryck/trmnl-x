# Build from the project root:  docker compose -f server/compose.yaml up -d --build
FROM node:24-slim
LABEL org.opencontainers.image.source="https://github.com/ryck/trmnl-x" \
      org.opencontainers.image.description="BYOS server + dashboard renderer for the TRMNL X e-ink display"
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-inter ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production CHROME_PATH=/usr/bin/chromium PUPPETEER_SKIP_DOWNLOAD=1
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --omit=dev

COPY render.mjs style.css compliments.json ./
COPY icons icons
COPY server/index.mjs server/
RUN mkdir -p out .cache server/data /home/node/.config/trmnl && chown -R node:node /app /home/node

USER node
EXPOSE 4322
CMD ["node", "server/index.mjs"]
