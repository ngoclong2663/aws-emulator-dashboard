FROM node:22-bookworm-slim
# Prisma's engines need OpenSSL.
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends openssl ca-certificates >/dev/null && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm install --frozen-lockfile
COPY . .
RUN pnpm build
ENTRYPOINT ["./entrypoint.sh"]
CMD ["serve"]
