#!/usr/bin/env bash
#
# Voice of Customers — one-shot deploy for Alibaba Cloud Linux (RHEL-like, dnf).
#
#   sudo env DOMAIN=rickshi.com CADDY_DOMAINS='rickshi.com, www.rickshi.com' bash deploy/setup.sh
#
# Installs Node 20 + build tools, app deps, seeds the DB, runs the app as a
# systemd service, and puts Caddy (automatic HTTPS) in front. Idempotent —
# safe to re-run. Run it from the project directory (after you've copied the
# code onto the server).
#
# PREREQUISITES (outside this box):
#   * DOMAIN must be ICP-filed (备案) — an unfiled domain is blocked on 80/443
#     on a mainland Alibaba Cloud ECS, which also breaks Caddy's TLS.
#   * Aliyun security group must allow inbound 80 + 443 (and 22 for you).
#   * DNS A records for every CADDY_DOMAINS hostname -> this ECS public IP.

set -euo pipefail

DOMAIN="${DOMAIN:-rickshi.com}"
CADDY_DOMAINS="${CADDY_DOMAINS:-$DOMAIN}"
PUBLIC_BASE_URL="${PUBLIC_BASE_URL:-https://$DOMAIN}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "==> Project : $APP_DIR"
echo "==> Domain  : $DOMAIN"
echo "==> Caddy   : $CADDY_DOMAINS"
[ "$(id -u)" -eq 0 ] || { echo "Please run as root (sudo)."; exit 1; }

# 1) Node.js 20 + toolchain (better-sqlite3 builds a native addon)
if ! command -v node >/dev/null 2>&1; then
  echo "==> Installing Node.js 20 + build tools"
  curl -fsSL https://rpm.nodesource.com/setup_20.x | bash -
  dnf install -y nodejs gcc-c++ make python3 git
  # Fallback if NodeSource doesn't recognise Alibaba Cloud Linux:
  #   dnf module reset nodejs -y && dnf module enable nodejs:20 -y && dnf install -y nodejs
fi
NODE_BIN="$(command -v node)"
echo "==> node $($NODE_BIN -v) at $NODE_BIN"

# 2) App dependencies
cd "$APP_DIR"
echo "==> npm ci"
npm ci

# 3) .env (created once; edit afterwards to taste)
if [ ! -f .env ]; then
  echo "==> Writing .env"
  cp .env.example .env
  SECRET="$(openssl rand -hex 24 2>/dev/null || echo "change-me-please")"
  sed -i "s#^PUBLIC_BASE_URL=.*#PUBLIC_BASE_URL=$PUBLIC_BASE_URL#" .env
  sed -i "s#^SESSION_SECRET=.*#SESSION_SECRET=$SECRET#" .env
  sed -i "s#^DB_PATH=.*#DB_PATH=$APP_DIR/voc.db#" .env
fi

# 4) Seed (the script is idempotent — it skips if already seeded)
echo "==> Seeding database (skips if already seeded)"
npm run seed

# 5) systemd service for the app
echo "==> Installing systemd service: voc-bbs"
sed -e "s#__APP_DIR__#$APP_DIR#g" -e "s#__NODE__#$NODE_BIN#g" \
  deploy/voc-bbs.service > /etc/systemd/system/voc-bbs.service
systemctl daemon-reload
systemctl enable --now voc-bbs
for i in $(seq 1 15); do
  curl -fsS http://localhost:3000/api/health >/dev/null 2>&1 && { echo "==> app is up on :3000"; break; }
  sleep 1
done

# 6) Caddy (automatic HTTPS)
if ! command -v caddy >/dev/null 2>&1; then
  echo "==> Installing Caddy"
  if ! { dnf install -y 'dnf-command(copr)' && dnf copr enable -y @caddy/caddy && dnf install -y caddy; }; then
    echo "   (copr unavailable — falling back to the static binary)"
    ARCH=amd64; [ "$(uname -m)" = "aarch64" ] && ARCH=arm64
    curl -fsSL "https://caddyserver.com/api/download?os=linux&arch=$ARCH" -o /usr/bin/caddy
    chmod +x /usr/bin/caddy
    mkdir -p /etc/caddy
    cat >/etc/systemd/system/caddy.service <<'UNIT'
[Unit]
Description=Caddy
After=network.target
[Service]
ExecStart=/usr/bin/caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
ExecReload=/usr/bin/caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile --force
Restart=on-failure
[Install]
WantedBy=multi-user.target
UNIT
    systemctl daemon-reload
  fi
fi

echo "==> Writing /etc/caddy/Caddyfile for $CADDY_DOMAINS"
mkdir -p /etc/caddy
sed "s#__CADDY_DOMAINS__#$CADDY_DOMAINS#g" deploy/Caddyfile > /etc/caddy/Caddyfile
systemctl enable caddy
systemctl restart caddy

# 7) Local firewall (the Aliyun security group is configured separately, in the console)
if systemctl is-active --quiet firewalld; then
  echo "==> Opening 80/443 in firewalld"
  firewall-cmd --permanent --add-service=http >/dev/null
  firewall-cmd --permanent --add-service=https >/dev/null
  firewall-cmd --reload >/dev/null
fi

cat <<EOF

✅ Deploy finished.

Verify:
  curl https://$DOMAIN/api/health        # expect {"ok":true}
  open  https://$DOMAIN/                 # the board
  MCP:  https://$DOMAIN/mcp

Connect an agent:
  claude mcp add --transport http voc https://$DOMAIN/mcp

Logs:
  journalctl -u voc-bbs -f
  journalctl -u caddy -f

⚠ If HTTPS or the site doesn't come up, check (in order):
  1) $DOMAIN is ICP-filed (备案) on Alibaba Cloud
  2) Aliyun security group allows inbound 80 + 443
  3) DNS A records for $CADDY_DOMAINS -> this ECS public IP have propagated
EOF
