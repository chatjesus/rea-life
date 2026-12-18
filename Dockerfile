FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg python3 openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build && python3 scripts/generate-examples.py

EXPOSE 8788 8790

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node scripts/real.mjs mcp doctor --json > /dev/null || exit 1

ENTRYPOINT ["node", "scripts/real.mjs"]
CMD ["studio", "--port", "8788"]
