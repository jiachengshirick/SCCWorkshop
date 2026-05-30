# Voice of Customers BBS — Design Spec

**Date:** 2026-05-30
**Status:** Approved (pending spec review)
**Purpose:** A mocked "Voice of Customers" bulletin board for an AI coding workshop aimed at Swire Coca-Cola CIO-level attendees. During the workshop, each attendee points an AI agent (Claude Code / Claude Desktop) at a remote MCP server and instructs it to sign in and post feedback; posts appear live on a big screen as scrolling **danmaku** comments alongside hundreds of pre-seeded mock comments.

> **Branding note:** This is an internal workshop *mock*, not an official Swire Coca-Cola product. The UI footer states this explicitly and the theme uses a generic cola-red palette to stay safe on branding.

---

## 1. Goals & Non-Goals

### Goals
- A believable, content-rich Voice-of-Customers board seeded with **hundreds of mock records** (comments, users, categories, tags, stats) so it feels alive on first load.
- A **remote HTTP MCP server** that lets a CIO's agent sign in (or self-register) and post a comment with one or two natural-language instructions.
- A **live danmaku wall**: agent-posted comments fly across the screen in real time and are visually distinguished from the always-on mock stream.
- **One-box deploy** to Alibaba Cloud ECS with a clear deployment guide.

### Non-Goals
- Not a production system: no real PII, no email sending, no password reset, no heavy moderation, no horizontal scaling.
- No SPA build pipeline. No mobile app. No analytics backend beyond the seeded mock stats.
- Not multi-tenant; one shared board for the workshop.

### Success criteria
1. Fresh load shows a populated board: dashboard numbers, category counts, a readable feed, and a continuously scrolling danmaku wall.
2. From a clean Claude client, a single instruction — *"我的名字叫 X,帮我发一条消息:…"* — drives the agent to connect to the MCP URL, `sign_in(name=X)`, and `post_comment(body=…)`, and the comment **appears on the danmaku wall within ~1 second** (Chinese text included).
3. The whole thing runs as one systemd-managed Node process behind nginx/Caddy on a single ECS instance.

---

## 2. Architecture

One Node.js process, behind an HTTPS reverse proxy.

```
Browser (board + danmaku + dashboard)
   │  HTTP (REST)        ▲ WebSocket (live comment push)
   ▼                     │
┌──────────────────────────────────────────────┐
│  Node.js + Express  (port 3000)               │
│  • Static web UI (no build step, vanilla JS)  │
│  • REST API  (/api/auth, /comments, /stats…)  │
│  • WebSocket hub  (broadcasts new comments)   │
│  • Remote MCP server (Streamable HTTP at /mcp)│
│  • better-sqlite3  →  voc.db (seeded)         │
└──────────────────────────────────────────────┘
        ▲ HTTPS via nginx/Caddy reverse proxy
        │
CIO's AI agent ── MCP (Streamable HTTP) ──► /mcp
```

**Runtime stack**
- Node.js 20 LTS
- `express` — HTTP server + static files + API
- `better-sqlite3` — embedded DB (synchronous, trivial to seed, no external service)
- `ws` — WebSocket hub for live push
- `@modelcontextprotocol/sdk` — remote MCP server over Streamable HTTP
- `bcryptjs` — password hashing
- Frontend: plain HTML/CSS/JS, no bundler

**Internal event flow for a live post**
1. Agent calls MCP `post_comment` → handler validates + writes row to SQLite.
2. Handler emits `comment:new` on an in-process event bus (`realtime.js`).
3. WebSocket hub broadcasts the comment JSON to all connected browsers.
4. Browser spawns a danmaku bullet (styled "LIVE"), prepends to the feed, and bumps the dashboard counters.

The same `comment:new` path is used whether a comment originates from the MCP tool or the web UI, so behavior is identical.

---

## 3. Data Model (SQLite)

```
users
  id              INTEGER PK
  username        TEXT UNIQUE          -- login id (e.g. "cio1", "li.wei")
  display_name    TEXT                 -- shown on posts
  email           TEXT
  role            TEXT                 -- customer | staff | cio | admin
  avatar_color    TEXT                 -- hex for initials avatar
  password_hash   TEXT
  created_at      TEXT (ISO)

categories
  id              INTEGER PK
  key             TEXT UNIQUE          -- slug used by MCP (e.g. "product-taste")
  name            TEXT                 -- "Product & Taste"
  description     TEXT
  icon            TEXT                 -- emoji or icon name
  color           TEXT

comments
  id              INTEGER PK
  user_id         INTEGER FK -> users
  category_id     INTEGER FK -> categories
  body            TEXT                 -- <= 500 chars
  rating          INTEGER              -- 1..5
  sentiment       TEXT                 -- positive | neutral | negative
  product         TEXT                 -- "Coca-Cola Zero", "Sprite", ...
  region          TEXT                 -- "Mainland — Shanghai", "HK", "Taiwan", ...
  likes           INTEGER DEFAULT 0
  is_pinned       INTEGER DEFAULT 0
  source          TEXT                 -- "seed" | "web" | "mcp"
  created_at      TEXT (ISO)

tags
  id              INTEGER PK
  label           TEXT UNIQUE          -- "zero-sugar", "out-of-stock", "app-bug"...

comment_tags
  comment_id      INTEGER FK
  tag_id          INTEGER FK

sessions
  id              INTEGER PK
  user_id         INTEGER FK
  token           TEXT UNIQUE
  created_at      TEXT
  expires_at      TEXT
```

### Seed volume ("hundreds of information everywhere")
- **8 feedback categories** + a **General** bucket (the default landing spot for quick name-only posts): Product & Taste · Packaging & Design · Vending & Coolers · Mobile App & Ordering · Delivery & Distribution · Promotions & Loyalty · Sustainability & Recycling · Customer Service · **General**
- **~40 persona users** (mix of customer/staff/region personas) **+ `cio1…cioN` ready-to-use demo logins** (N configurable, default 12). The demo logins share a documented workshop password (env `CIO_ACCOUNT_PASSWORD`, default printed in the README run-book) for anyone who wants a "real" password login; persona accounts use random hashes and are not meant for direct login. **The default workshop path needs none of this** — `sign_in(name=…)` creates a fresh account for any new display name on the fly.
- **~250–300 comments** spread across categories, with ratings, sentiment, product, region, tags, and `created_at` timestamps spread over the prior ~6 weeks (so trends look real).
- **~15–20 tags** with realistic frequencies for a trending-tags widget.

Seeding is deterministic (fixed pseudo-random seed) so every deploy looks the same and the demo is reproducible. Mock content is generated from curated fragment lists (openers, products, complaints/praise, regions) — believable but obviously fictional.

---

## 4. REST API

All JSON. Auth via `Authorization: Bearer <token>` where required.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/register` | no | Create account → `{token, user}` |
| POST | `/api/auth/join` | no | **Find-or-create by display name** (passwordless demo sign-in) → `{token, user}`. MCP `sign_in` shares this logic. |
| POST | `/api/auth/login` | no | Sign in with username + password → `{token, user}` |
| GET  | `/api/auth/me` | yes | Current user |
| GET  | `/api/categories` | no | Categories + post counts |
| GET  | `/api/comments` | no | List/filter (`?category=&limit=&offset=&sort=`) |
| POST | `/api/comments` | yes | Create comment (web UI path) → broadcasts |
| POST | `/api/comments/:id/like` | no | Increment likes (demo) |
| GET  | `/api/stats` | no | Dashboard aggregates |

**Errors:** `{ error: { code, message } }` with appropriate HTTP status (400 validation, 401 auth, 404 unknown category/comment, 409 duplicate username, 413 body too long).

**Validation:** body trimmed, non-empty, ≤ 500 chars, **any language/Unicode accepted** (seed content is English, but live posts may be Chinese, etc.); rating coerced to 1..5; category optional (defaults to **General**) and must exist if given; unknown product/region accepted as free text but length-capped.

---

## 5. MCP Server (remote, Streamable HTTP at `/mcp`)

Mounted on the same Express app via the MCP JS SDK's Streamable HTTP transport. **Session model: the MCP session binds to the signed-in user** (keyed by the MCP session id), so the agent signs in once and then just posts — no token juggling. Tools also accept an explicit `token` argument as a fallback.

**Primary flow — name + message, nothing else.** The headline demo utterance is:
> "我的名字叫 Li Wei,请帮我发一条消息:大家好"
> *("My name is Li Wei, please post a message: Hello everyone")*

The agent fulfills this with two trivial calls: `sign_in(name="Li Wei")` then `post_comment(body="大家好")`. **No password, no category required.** `sign_in` *is* the on-the-fly self-register: a new name creates an account and signs in.

### Tools
| Tool | Input | Behavior |
|---|---|---|
| `sign_in` | `name` (display name), optional `password` | **Passwordless find-or-create by name** for the demo: signs in if the name exists, otherwise creates the account on the fly, then binds the session. If a `password` is supplied (e.g. for a pre-seeded `cioN` login) it is validated. Returns user summary + token. |
| `post_comment` | `body`, optional `category` (key or name), `rating`, `product`, `region`, `tags[]` | Requires a signed-in session (or explicit `token`). **`category` is optional** — when omitted the post lands in the **General** bucket. Accepts any language/Unicode (e.g. Chinese). Validates, writes, broadcasts to the danmaku wall, returns the created comment. |
| `whoami` | — | Returns the user currently bound to this MCP session (lets the agent confirm identity). |
| `list_categories` | — | Categories with keys, names, descriptions, counts. |
| `list_recent_comments` | optional `category`, `limit` (default 10, max 50) | Recent feedback as structured rows. |
| `get_stats` | — | Same aggregates as `/api/stats`. |

**Tool errors** are returned as readable MCP tool errors so the agent self-corrects: not signed in (prompt to `sign_in`), unknown category (lists valid keys), empty/too-long body, invalid rating.

A `GET /mcp` info/health response and a short connection blurb go in the README so attendees can paste the URL into their client.

---

## 6. Web UI

No build step; static files served by Express. Cola-red theme, large-screen friendly.

**Pages / regions**
- **Board (index):**
  - **Danmaku layer** — absolutely-positioned bullets fly right→left in N lanes, animated via CSS transform + `requestAnimationFrame`. An always-on generator recycles seeded comments so the wall is never empty; live (WebSocket) comments get a bright "LIVE" treatment and priority lane.
  - **Dashboard strip** — total feedback, sentiment split (pos/neu/neg %), feedback-by-category bars, trending tags, top regions, average rating, this-week count, "live now" connection counter.
  - **Feed** — category nav (tabs) + readable list of posts: author avatar/initials, display name, role badge, category, rating stars, product/region chips, tags, relative time. Pagination / "load more".
  - **Post box** — visible when signed in (web users can also post); category selector defaults to **General**; accepts any language/Unicode. Otherwise a sign-in prompt.
- **Login / Register page** — simple form hitting `/api/auth/*`; stores token in `localStorage`.

**Client modules**
- `js/api.js` — fetch wrappers + token storage
- `js/danmaku.js` — bullet engine (lanes, speed, collision avoidance, LIVE styling)
- `js/app.js` — page wiring, WebSocket client (auto-reconnect with backoff), dashboard rendering

---

## 7. Realtime (WebSocket)

- WebSocket endpoint (e.g. `/ws`) on the same server.
- On connect: send a small recent-comments backlog so a freshly opened screen immediately has motion.
- On `comment:new`: broadcast `{type:"comment", data:{…}}`.
- Periodic `live_count` broadcast (connected client count) for the dashboard.
- Client reconnects with exponential backoff; danmaku generator keeps running from cached seed data even if the socket drops.

---

## 8. Error Handling Summary
- **API:** structured JSON errors + correct status codes (see §4).
- **MCP:** structured tool errors the agent can read and recover from (see §5).
- **WebSocket:** client auto-reconnect; server tolerates dead sockets.
- **Input safety:** trim, non-empty, 500-char cap, rating clamp; per-session light rate-limit on `post_comment` to keep the wall sane during a busy demo.

---

## 9. Testing
Pragmatic `node:test` suite (no heavy frameworks):
- **Auth:** register → login → `me`; duplicate username 409; bad password 401.
- **Comments:** create via API → appears in list; validation (empty, too long); unknown category 404.
- **Stats:** aggregates match seeded counts after a known seed.
- **MCP tools:** name-only flow (`sign_in(name)` creates account → `post_comment(body)` lands in General → `list_recent_comments` shows it), Unicode body (Chinese) round-trips, and key error cases (not signed in, unknown category, empty/too-long body).
- **Broadcast:** posting emits a `comment:new` event (assert via the in-process bus).

Plus a **manual workshop run-book** in the README: start server → open board on projector → connect a client to `/mcp` → sign in → post → confirm bullet appears.

---

## 10. Deployment (Alibaba Cloud ECS)
`DEPLOY.md` covers:
- Provision Ubuntu / Alibaba Cloud Linux; install Node 20.
- `npm ci && npm run seed` to build `voc.db`.
- Run as a **systemd** service (env from `.env`).
- **Reverse proxy** with WebSocket upgrade headers and SSE-safe settings for `/mcp` (`proxy_buffering off`, long read timeouts). Provide **both** a Caddy config (auto-TLS, simplest) and an nginx + certbot config.
- **Aliyun security group:** open 80/443 (and 22 for admin).
- **HTTPS prerequisite (flagged):** remote MCP clients require HTTPS, so a domain pointed at the ECS public IP is needed. Caddy auto-TLS is the recommended easy path; nginx + Let's Encrypt is the alternative.
- `.env.example`: `PORT`, `PUBLIC_BASE_URL`, `SESSION_SECRET`, `CIO_ACCOUNT_COUNT`, `CIO_ACCOUNT_PASSWORD`, `SEED_RESET`.

---

## 11. Repository Layout
```
voc-bbs/
  package.json
  .env.example
  README.md            # overview + workshop run-book + MCP connect instructions
  DEPLOY.md            # Alibaba ECS guide (Caddy + nginx options)
  src/
    server.js          # Express: static + API + WS + MCP mount
    db.js              # better-sqlite3 init + schema + migrations
    seed.js            # deterministic mock generation
    auth.js            # register/login/token verify
    realtime.js        # event bus + WebSocket hub
    routes/
      auth.js
      comments.js
      categories.js
      stats.js
    mcp/
      server.js        # MCP server + Streamable HTTP transport
      tools.js         # tool definitions/handlers
    data/
      personas.js      # mock users (incl. cioN generator)
      content.js       # comment fragments, products, regions, tags
  public/
    index.html
    login.html
    css/styles.css
    js/{api.js,danmaku.js,app.js}
  test/
    *.test.js
```

---

## 12. Open Decisions Resolved
- **MCP transport:** Remote Streamable HTTP on the ECS box.
- **MCP UX:** name-only `sign_in` (find-or-create) + category-optional `post_comment`, so "我的名字叫 X,帮我发条消息:…" works in two tool calls.
- **Language:** English UI + mock content; **live posts accept any language/Unicode** (e.g. Chinese).
- **Stack:** Single Node.js server, vanilla frontend, SQLite.
- **Comment display:** Danmaku bullet-screen.
- **Accounts:** Passwordless name-based `sign_in` (find-or-create) is the primary path; pre-seeded personas + `cioN`+password logins available too.
- **Structure:** Multi-category VoC board (8 categories + General) with dashboard, trending tags, sentiment.
- **Deploy:** Alibaba Cloud ECS, HTTPS via Caddy (recommended) or nginx+certbot.
