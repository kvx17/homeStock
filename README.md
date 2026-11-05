# HomeStock

Multi-household home inventory for food stock, shopping lists, nested containers, custom fields, barcode scanning, and a household map.

## Stack

- **API:** NestJS 11 + TypeScript + MongoDB driver (no ODM)
- **DB:** MongoDB 7 single-node replica set (transactions)
- **Web:** Vue 3 + Vite + Pinia + TanStack Table + Cytoscape
- **Edge:** Caddy (HTTPS + static) in production

## First-time install

Guided wizard (development or production), with prerequisite checks:

```bash
./scripts/install.sh
```

Useful flags:

```bash
./scripts/install.sh --check          # readiness report only
./scripts/install.sh --dev            # development path
./scripts/install.sh --prod           # production path
./scripts/install.sh --non-interactive  # defaults, no prompts
```

The installer calls `dev-up.sh` or `setup.sh` under the hood and does not rotate production secrets when `.setup-complete` already exists (resume).

## Production setup

```bash
./scripts/setup.sh
# or: ./scripts/install.sh --prod
```

The script generates secrets (including a random super-admin password), starts Mongo as a replica set, creates the app DB user, and builds/starts `api` + `caddy`.

Open `https://<hostname>` (default `homestock.home`). Trust Caddy’s local CA on phones so the camera scanner works.

Backups:

```bash
./scripts/backup.sh
```

## Development

Enable pnpm once (Node 22+ ships Corepack):

```bash
corepack enable && corepack prepare pnpm@9.15.0 --activate
```

Then either:

```bash
./scripts/install.sh --dev   # guided; or:
./scripts/dev-up.sh --app    # Mongo (no re-pull if image exists) + install + API/web
```

or step by step:

```bash
./scripts/dev-up.sh          # MongoDB + replica set + app user
pnpm install
pnpm --filter @homestock/shared build
pnpm dev                     # API :3000 + Vite :5173
```

`mongo:7.0.16` is only pulled when it is not already on the machine (`pull_policy: missing`).

Default seeded login after API start:

- Email: `admin@homestock.local`
- Password: `ChangeMeNow123!` (from `.env` / `SUPERADMIN_PASSWORD`)

## Features implemented

- Multi-household isolation, roles (super-admin / household admin / member), session cookies + CSRF header
- Rooms, nested containers (move with ancestor rewrite), House items + custom fields + sortable table
- Photo upload pipeline (client resize, sharp re-encode, thumb/card/original)
- Markets (Slovak presets), products, Open Food Facts / Beauty / Products lookup cache
- Stock lots + ledger, scan-to-add / increment, shopping list, expiry & low-stock inbox
- Universal search, graph map, QR public codes (`/s/:code`), NFC write/read when available
- Household export JSON, audit log, EN/SK UI, admin household/user password reset

## Layout

```
apps/api          NestJS API
apps/web          Vue client
apps/mcp          Streamable HTTP MCP (Hermes / LAN agents)
packages/shared   Zod schemas + barcode/search helpers
docker/           API, Caddy, Mongo helpers
scripts/          install.sh, setup.sh, backup.sh, dev-up.sh
```

## Hermes / MCP

Member-level agent access over LAN: create a PAT in **Settings → Agent access**, run `@homestock/mcp` on port 3100, point Hermes at `http://<host>:3100/mcp`. See [docs/hermes.md](docs/hermes.md).
