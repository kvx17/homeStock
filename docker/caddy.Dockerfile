FROM node:22-bookworm-slim AS webbuild
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile || pnpm install
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @homestock/shared build && pnpm --filter @homestock/web build

FROM caddy:2.9-alpine
COPY --from=webbuild /app/apps/web/dist /srv
COPY docker/caddy/Caddyfile /etc/caddy/Caddyfile
