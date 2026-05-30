# Voice of Customers — BBS (Workshop Mock)

A mocked **"Voice of Customers"** feedback wall for a Swire Coca-Cola CIO-level **AI coding workshop**. Hundreds of realistic customer comments are pre-seeded across categories. During the workshop, each attendee points an AI agent (Claude Code / Claude Desktop) at a **remote MCP server** and says something like *"我的名字叫 Li Wei，帮我发一条消息：大家好"* — the comment is written and **flies across the big screen as a live danmaku bullet** in real time.

> ⚠️ **Mock environment** for an internal AI coding workshop. **Not** an official Swire Coca-Cola product. Branding is illustrative only.

It's a single Node.js process: web UI + REST API + WebSocket (live danmaku) + a remote **Streamable-HTTP MCP server**, all backed by SQLite. Deploys to one Alibaba Cloud ECS box — see [`DEPLOY.md`](./DEPLOY.md).

---

## What's inside

- **Live danmaku wall** — each posted comment flies right→left across the screen once, with a bright **LIVE** style. The wall stays quiet between posts (no constant auto-scrolling).
- **Dashboard** — totals, sentiment split, feedback-by-category, trending tags, top regions, average rating, "this week", and a live-viewer count.
- **Editorial feed** — newest-first, with author, role, category, star rating, product/region chips, tags, sentiment.
- **Remote MCP server** at `/mcp` with 7 tools (below). The headline flow is two calls: `sign_in(name)` then `post_comment(body)` — no password, no category required.
- **Daily check-in + forum points** — signed-in users (web button *or* MCP `check_in`) earn 10 points once per day; every connected screen pops an English "Check-in Successful!" celebration animation.
- **Accounts** — quick name-only join, username/password registration (`/register.html`), or pre-seeded `scca1`…`scca12`. Anonymous visitors can browse everything but can't post or check in.
- **~270 seeded comments**, ~40 personas + 12 ready SCCA workshop logins, 9 categories, deterministic content.

---

## Quick start (local)

Requires **Node.js 20+**.

```bash
npm install            # compiles better-sqlite3 (needs a C/C++ toolchain — see DEPLOY.md)
cp .env.example .env   # optional; sensible defaults are built in
npm run seed           # creates voc.db with ~270 mock comments
npm start              # http://localhost:3000   (MCP at http://localhost:3000/mcp)
```

Open `http://localhost:3000`. Run the tests with `npm test`.

To reseed from scratch: `SEED_RESET=true npm run seed`.

---

## The workshop run-book

1. **On the projector:** open `https://<your-domain>/` — the dashboard and feed are pre-loaded with hundreds of mock comments; the danmaku wall lights up the moment someone posts.
2. **Each attendee** connects their AI agent to the MCP endpoint `https://<your-domain>/mcp` (see below).
3. In their agent, they say: **"我的名字叫 〈name〉，帮我发一条消息：〈message〉"** (or *"My name is … , post a message: …"*).
4. The agent calls `sign_in` then `post_comment`. Within ~1 second the comment **flies across the big screen** as a red **LIVE** bullet and drops into the feed.
5. Encourage variations: rate a product, pick a category, post in Chinese or English, ask the agent for `get_stats`.

---

## Connecting an AI agent (MCP)

The server speaks **MCP over Streamable HTTP** at `/mcp`. Remote MCP connectors require **HTTPS** (see `DEPLOY.md`).

**Claude Code**
```bash
claude mcp add --transport http voc "https://<your-domain>/mcp"
# then, inside a session:
#   "我的名字叫 Li Wei，帮我发一条消息：大家好"
```

**Claude Desktop / claude.ai** → Settings → **Connectors** → **Add custom connector** → URL `https://<your-domain>/mcp`.

**Any stdio-only client** can bridge via `npx mcp-remote https://<your-domain>/mcp`.

**Pre-fill the login (optional).** Pass credentials as HTTP headers so the agent is signed in automatically — no `sign_in` call needed. The server reads `X-VOC-Username`+`X-VOC-Password` (verified login) or `X-VOC-Name` (passwordless) on connect and binds the session.

- Claude Code:
  ```bash
  claude mcp add --transport http voc http://localhost:3000/mcp \
    --header "X-VOC-Username: scca1" --header "X-VOC-Password: swire-voc-2026"
  ```
- Claude Desktop (`claude_desktop_config.json`) — note **no space after the colon** (an mcp-remote arg-parsing quirk):
  ```json
  {
    "mcpServers": {
      "voc": {
        "command": "npx",
        "args": [
          "mcp-remote", "http://localhost:3000/mcp",
          "--header", "X-VOC-Username:scca1",
          "--header", "X-VOC-Password:swire-voc-2026"
        ]
      }
    }
  }
  ```
  Passwordless variant: replace the two header args with `"--header", "X-VOC-Name:Li Wei"`.

> Credentials live in plaintext in a local config file — fine for this workshop mock (shared password), not for real secrets.

### MCP tools

| Tool | Arguments | What it does |
|------|-----------|--------------|
| `sign_in` | `name` *or* `username` + `password?` | **Quick:** pass `name` → passwordless join (creates the account if new). **Verified:** pass `username` + `password` → authenticates an existing account (e.g. `scca1` / the workshop password); if the username is new it's created with that password. Binds this session. |
| `post_comment` | `body`, `category?`, `rating?`, `product?`, `region?`, `tags?` | Posts feedback (broadcasts live). `category` defaults to **General**. Any language/Unicode. |
| `whoami` | — | Who this session is signed in as. |
| `check_in` | — | Daily check-in: awards 10 forum points (once/day) and pops the celebration animation on every connected screen. |
| `list_categories` | — | Categories + counts. |
| `list_recent_comments` | `category?`, `limit?` | Recent feedback. |
| `get_stats` | — | Dashboard statistics. |

---

## Accounts

- **Name-only (default):** `sign_in(name)` finds-or-creates an account by display name — perfect for the live demo. No password.
- **Pre-seeded workshop logins:** `scca1` … `scca12`, password **`swire-voc-2026`** (configurable via `SCCA_ACCOUNT_PASSWORD`). Usable on the web login page or via `sign_in(username, password)`.
- The web sign-in page (`/login.html`) offers both quick-join and password login.

---

## Configuration (env vars)

| Var | Default | Purpose |
|-----|---------|---------|
| `PORT` | `3000` | HTTP port |
| `PUBLIC_BASE_URL` | `http://localhost:<PORT>` | Shown in logs / footer |
| `SESSION_SECRET` | `dev-secret` | Reserved for session signing |
| `DB_PATH` | `./voc.db` | SQLite file path |
| `SCCA_ACCOUNT_COUNT` | `12` | Number of `sccaN` demo logins seeded |
| `SCCA_ACCOUNT_PASSWORD` | `swire-voc-2026` | Password for the `sccaN` logins |
| `SEED_RESET` | `false` | If `true`, `npm run seed` wipes & reseeds |

A `.env` file (copy from `.env.example`) is auto-loaded if present.

---

## Project layout

```
src/
  server.js          entry: http server + websocket + listen
  app.js             express app factory (static + /api + /mcp)
  db.js              sqlite schema + openDb
  auth.js            find-or-create, password sign-in, tokens
  comments-service.js  create/list/stats (shared by REST + MCP)
  realtime.js        event bus + websocket hub
  seed.js            deterministic mock data
  routes/            auth, categories, comments, stats
  mcp/               tools.js (pure logic) + server.js (streamable http)
  data/              personas + content fragments
public/              web UI (no build step) — board, login, danmaku, css, fonts
test/                node:test suites (auth, comments, stats, seed, realtime, mcp, e2e)
```

## Tests

```bash
npm test     # node --test — 19 tests across unit + integration + e2e
```

## Deployment

See [`DEPLOY.md`](./DEPLOY.md) for the Alibaba Cloud ECS guide (Caddy auto-TLS or nginx + certbot, systemd, security-group, HTTPS prerequisite).
