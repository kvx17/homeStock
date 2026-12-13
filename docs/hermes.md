# Hermes + HomeStock MCP

HomeStock exposes a **Streamable HTTP MCP** server so [Hermes](https://github.com/NousResearch/hermes-agent) (or any MCP client) on another LAN machine can manage shopping, stock (including barcodes), products, and house items as a normal household member.

## 1. Create a personal access token

1. Sign in to HomeStock as any household member.
2. Open **Settings → Agent access**.
3. Name the token (e.g. `Hermes`) and click **Create token**.
4. Copy the `hs_live_…` value **once** — it is not shown again.

The token authenticates as you, for the active household, with member scopes (`read`, `shopping:write`, `stock:write`, `items:write`). Admin-only routes (members, invites, markets admin, export, etc.) stay blocked.

Revoke the token from the same Settings section when finished.

## 2. Run the MCP server

On the HomeStock host (same machine as the API, or reachable to it):

```bash
pnpm --filter @homestock/shared build
pnpm --filter @homestock/mcp build
MCP_HOST=0.0.0.0 MCP_PORT=3100 HOMESTOCK_API_URL=http://127.0.0.1:3000/api \
  pnpm --filter @homestock/mcp start
```

Defaults: listen `0.0.0.0:3100`, API `http://127.0.0.1:3000/api`.

MCP URL for clients: `http://<homestock-host>:3100/mcp`

**Do not** publish port 3100 beyond your LAN or Tailscale. Prefer firewall rules or bind to a LAN IP only if needed.

### systemd (optional)

Run MCP beside the API on the HomeStock host (adjust paths/user):

```ini
# /etc/systemd/system/homestock-mcp.service
[Unit]
Description=HomeStock MCP (Hermes)
After=network.target homestock-api.service

[Service]
Type=simple
WorkingDirectory=/opt/homestock/apps/mcp
Environment=MCP_HOST=0.0.0.0
Environment=MCP_PORT=3100
Environment=HOMESTOCK_API_URL=http://127.0.0.1:3000/api
ExecStart=/usr/bin/node dist/main.js
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Then: `systemctl enable --now homestock-mcp`

## 3. Configure Hermes

On the Hermes PC, put the PAT in the environment (do not commit it):

```bash
export HOMESTOCK_TOKEN='hs_live_…'
```

In `~/.hermes/config.yaml`:

```yaml
mcp_servers:
  homestock:
    url: "http://192.168.x.x:3100/mcp"
    headers:
      Authorization: "Bearer ${HOMESTOCK_TOKEN}"
    supports_parallel_tool_calls: true
```

Replace `192.168.x.x` with the HomeStock host’s LAN address.

Smoke-test:

```bash
hermes mcp test homestock
```

## 4. Example prompts

- “What’s on the shopping list?”
- “What expires in the next 7 days?”
- “Where is flour?”
- “Add barcode 8594001234567 to the pantry.”
- “Mark milk as bought.”
- “Weekly kitchen briefing” (uses the `weekly_kitchen_briefing` prompt)

## 5. Tools and resources

**Read:** `get_shopping_list`, `get_alerts`, `find`, `get_product`, `list_stock_in_place`, `list_containers`

**Write:** shopping CRUD / check / bought / shortages; `add_stock` (barcode); `consume_stock`; `update_lot`; product create/update/`lookup_barcode`; house item CRUD

**Resources:** `homestock://shopping`, `homestock://inbox`

**Prompt:** `weekly_kitchen_briefing`

The MCP process does not store your token — it forwards the `Authorization` header from each Hermes request to the Nest API.
