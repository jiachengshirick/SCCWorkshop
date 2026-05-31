# Deploying to Alibaba Cloud ECS

This guide deploys the Voice of Customers BBS to a single **Alibaba Cloud ECS** instance behind an HTTPS reverse proxy. The app is one Node.js process; everything (web UI, REST, WebSocket, MCP) is served from it.

> **HTTPS is a hard prerequisite.** Remote MCP connectors (Claude Desktop / claude.ai, and most clients) require **HTTPS with a publicly trusted certificate**. So you need a **domain name pointing at the ECS public IP**. The easiest path is **Caddy** (automatic Let's Encrypt TLS) — covered below.

---

## 0. China specifics (read first)

- **ICP filing (备案):** A domain that resolves to a **mainland China** ECS and serves public HTTP(S) generally requires an ICP filing by law. For a short internal workshop, options that avoid this: use an ECS in a **Hong Kong / overseas region** (no ICP filing required), use a pre-filed company domain, or run on a closed network.
- **Fonts are self-hosted** (`public/fonts/`), so there is **no dependency on Google Fonts** (which is blocked/slow in mainland China). Nothing is fetched from external CDNs at runtime.

---

## 1. Provision the instance

- Image: **Ubuntu 22.04 LTS** or **Alibaba Cloud Linux 3**.
- Size: a 2 vCPU / 2–4 GB instance is plenty.
- Assign a **public IP** (or EIP).

**Security group — inbound rules:**

| Protocol | Port | Source | Why |
|----------|------|--------|-----|
| TCP | 22 | your IP only | SSH admin |
| TCP | 80 | 0.0.0.0/0 | HTTP (ACME challenge + redirect) |
| TCP | 443 | 0.0.0.0/0 | HTTPS (web + MCP + WebSocket) |

If the OS firewall is on, also allow it there (`sudo ufw allow 22,80,443/tcp`).

**DNS:** add an **A record** `voc.example.com → <ECS public IP>`.

---

## 2. Install Node.js 20 + build tools

`better-sqlite3` is a native module; it uses a prebuilt binary when available and otherwise compiles, so install a toolchain to be safe.

**Ubuntu:**
```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs build-essential python3 git
```

**Alibaba Cloud Linux / CentOS:**
```bash
curl -fsSL https://rpm.nodesource.com/setup_20.x | sudo bash -
sudo dnf install -y nodejs gcc-c++ make python3 git
```

Verify: `node -v` → v20.x (or newer).

---

## 3. Get the code & seed the database

```bash
sudo mkdir -p /opt/voc-bbs && sudo chown "$USER" /opt/voc-bbs
git clone <your-repo-url> /opt/voc-bbs      # or scp/rsync the project
cd /opt/voc-bbs

npm ci                                       # exact, reproducible install from package-lock.json
cp .env.example .env
# edit .env: set PUBLIC_BASE_URL, a strong SESSION_SECRET, and SCCA_ACCOUNT_PASSWORD
npm run seed                                 # builds voc.db (~270 mock comments)
```

Example `.env` for production:
```
PORT=3000
PUBLIC_BASE_URL=https://voc.example.com
SESSION_SECRET=<random-long-string>
DB_PATH=/opt/voc-bbs/voc.db
SCCA_ACCOUNT_COUNT=12
SCCA_ACCOUNT_PASSWORD=swire-voc-2026
SEED_RESET=false
```

---

## 4. Run it as a systemd service

Create `/etc/systemd/system/voc-bbs.service`:

```ini
[Unit]
Description=Voice of Customers BBS
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/voc-bbs
EnvironmentFile=/opt/voc-bbs/.env
ExecStart=/usr/bin/node src/server.js
Restart=always
RestartSec=3
# Optionally run as a non-root user you created:
# User=voc

[Install]
WantedBy=multi-user.target
```

> `ExecStart` path: confirm with `which node` (NodeSource installs to `/usr/bin/node`). `EnvironmentFile` loads `.env`, so no `--env-file` flag is needed here.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now voc-bbs
sudo systemctl status voc-bbs          # should be active (running)
curl -sS http://localhost:3000/api/health   # {"ok":true}
journalctl -u voc-bbs -f               # follow logs
```

---

## 5. Reverse proxy + HTTPS

### Option A — Caddy (recommended: automatic TLS)

Caddy fetches and renews a Let's Encrypt certificate automatically and proxies WebSocket and SSE (`/mcp`) transparently — no special config needed.

```bash
# Ubuntu install (https://caddyserver.com/docs/install)
sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update && sudo apt-get install -y caddy
```

`/etc/caddy/Caddyfile`:
```caddyfile
voc.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3000
}
```

If the public URL uses both the apex and `www` hostnames, include both names so Caddy obtains certificates for both:

```caddyfile
rickshi.com, www.rickshi.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3000
}
```

With the bundled one-shot script, run:

```bash
sudo env DOMAIN=rickshi.com CADDY_DOMAINS='rickshi.com, www.rickshi.com' bash deploy/setup.sh
```

```bash
sudo systemctl reload caddy
```

That's it — `https://voc.example.com/` and `https://voc.example.com/mcp` are live with TLS.

### Option B — nginx + certbot

`/etc/nginx/conf.d/voc.conf`:
```nginx
map $http_upgrade $connection_upgrade { default upgrade; '' close; }

server {
    listen 80;
    server_name voc.example.com;

    # web UI, REST, and the /ws WebSocket
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;       # WebSocket upgrade
        proxy_set_header Connection $connection_upgrade;
        proxy_read_timeout 3600s;
    }

    # MCP streamable HTTP / SSE — disable buffering, long timeouts
    location /mcp {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_cache off;
        chunked_transfer_encoding on;
        proxy_read_timeout 3600s;
    }
}
```

```bash
sudo nginx -t && sudo systemctl reload nginx
# obtain + install a certificate (rewrites the server block to 443):
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d voc.example.com
```

---

## 6. Verify the deployment

```bash
# health
curl -sS https://voc.example.com/api/health      # {"ok":true}

# MCP handshake — expect HTTP 200 + an mcp-session-id header + serverInfo
curl -sS -i -X POST https://voc.example.com/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"curl","version":"0"}}}' \
  | grep -iE 'HTTP/|mcp-session-id|serverInfo'
```

Then open `https://voc.example.com/` on the projector and connect an agent (see `README.md` → *Connecting an AI agent*).

---

## 7. Operations

```bash
# update to new code
cd /opt/voc-bbs && git pull && npm ci && sudo systemctl restart voc-bbs

# reseed (wipe + regenerate the mock data)
SEED_RESET=true npm run seed && sudo systemctl restart voc-bbs

# logs
journalctl -u voc-bbs -n 200 --no-pager
```

**Backups:** the only state is `voc.db`. Copy it to back up posts made during the workshop. For a clean slate before each session, reseed.
