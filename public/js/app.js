import { api, getToken, clearToken, getStoredUser } from './api.js';
import { createDanmaku } from './danmaku.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const stage = $('stage');
const danmaku = createDanmaku(stage, $('bullets'), { lanes: 6 });

let categories = [];
let activeCat = '';
let seedPool = [];
let seedIdx = 0;

/* ---------------- helpers ---------------- */
function timeAgo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
function stars(n) { return n ? '★'.repeat(n) + '☆'.repeat(5 - n) : ''; }

/* ---------------- dashboard ---------------- */
function renderDashboard(s) {
  $('statTotal').textContent = s.total;
  $('statWeek').textContent = s.thisWeek;
  $('statAvg').textContent = s.avgRating ?? '—';

  const total = s.sentiment.reduce((a, x) => a + x.c, 0) || 1;
  const get = (k) => (s.sentiment.find((x) => x.sentiment === k)?.c || 0);
  $('sentimentBar').innerHTML = ['positive', 'neutral', 'negative']
    .map((k) => `<span class="seg s-${k}" style="width:${(get(k) / total * 100).toFixed(1)}%" title="${k}: ${get(k)}"></span>`).join('');

  const maxCat = Math.max(1, ...s.byCategory.map((c) => c.c));
  $('byCategory').innerHTML = s.byCategory.map((c) =>
    `<li><span class="dot" style="background:${c.color}"></span>${esc(c.name)}<b>${c.c}</b></li>`).join('');

  $('trendingTags').innerHTML = s.trendingTags.map((t) =>
    `<span class="tag">#${esc(t.label)}<i>${t.c}</i></span>`).join('') || '<span class="tag">no tags yet</span>';

  $('topRegions').innerHTML = s.topRegions.map((r) =>
    `<li>${esc(r.region)}<b>${r.c}</b></li>`).join('');

  $('contributors').innerHTML = s.contributors.map((u) =>
    `<li><span class="ava" style="background:${u.avatar_color}">${esc((u.display_name || '?')[0])}</span>${esc(u.display_name)}<b>${u.c}</b></li>`).join('');
  void maxCat;
}

/* ---------------- feed ---------------- */
function commentCard(c, fresh = false) {
  const initial = esc((c.display_name || '?')[0].toUpperCase());
  const role = c.role && c.role !== 'customer' ? `<span class="role">${esc(c.role)}</span>` : '';
  const chips = [
    c.product ? `<span class="chip">${esc(c.product)}</span>` : '',
    c.region ? `<span class="chip">${esc(c.region)}</span>` : '',
    ...(c.tags || []).map((t) => `<span style="color:var(--gold)">#${esc(t)}</span>`),
  ].join(' ');
  return `<article class="feed-card s-${c.sentiment || 'neutral'}${fresh ? ' fresh' : ''}">
    <span class="ava" style="background:${c.avatar_color || '#888'}">${initial}</span>
    <div class="body">
      <div class="meta">
        <span class="name">${esc(c.display_name || 'Guest')}</span>${role}
        <span class="cat" style="background:${c.category_color || '#555'}">${esc(c.category || 'General')}</span>
        <span class="sdot s-${c.sentiment || 'neutral'}"></span>
        <span class="stars">${stars(c.rating)}</span>
      </div>
      <p>${esc(c.body)}</p>
      <div class="chips">${chips}<time>${timeAgo(c.created_at)}</time></div>
    </div>
  </article>`;
}

async function loadFeed(category = '') {
  const q = category ? `?category=${encodeURIComponent(category)}&limit=40` : '?limit=40';
  const { comments } = await api.comments(q);
  $('feed').innerHTML = comments.map((c) => commentCard(c)).join('');
  if (comments.length) seedPool = comments;
}

function prependFeed(c) {
  if (activeCat && c.category_key && c.category_key !== activeCat) return; // respect active filter
  $('feed').insertAdjacentHTML('afterbegin', commentCard(c, true));
}

/* ---------------- category tabs ---------------- */
function renderTabs() {
  const all = `<button class="tab ${activeCat === '' ? 'active' : ''}" data-key="">All</button>`;
  const tabs = categories.map((c) =>
    `<button class="tab ${activeCat === c.key ? 'active' : ''}" data-key="${c.key}">${esc(c.name)}<span class="n">${c.count}</span></button>`).join('');
  $('tabs').innerHTML = all + tabs;
  $('tabs').querySelectorAll('.tab').forEach((b) => b.addEventListener('click', async () => {
    activeCat = b.dataset.key;
    renderTabs();
    await loadFeed(activeCat);
  }));
}

/* ---------------- auth UI + posting ---------------- */
function renderSignedOutBox() {
  const box = $('postBox');
  box.className = 'postbox signed-out';
  box.innerHTML = 'Want to post? <a href="/login.html">Sign in</a> — or let your AI agent do it over MCP.';
}

function renderSignedInBox(user) {
  const box = $('postBox');
  box.className = 'postbox';
  const opts = categories.map((c) => `<option value="${c.key}"${c.key === 'general' ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
  box.innerHTML = `
    <textarea id="postBody" maxlength="500" placeholder="Share customer feedback as ${esc(user.display_name)}…"></textarea>
    <div class="row">
      <select id="postCategory">${opts}</select>
      <span class="count" id="postCount">0 / 500</span>
      <button class="pill-btn" id="postBtn">Post to the wall →</button>
    </div>`;
  const body = $('postBody'); const count = $('postCount'); const btn = $('postBtn');
  const upd = () => { count.textContent = `${body.value.length} / 500`; };
  body.addEventListener('input', upd);
  btn.addEventListener('click', async () => {
    const text = body.value.trim();
    if (!text) return;
    btn.disabled = true;
    try {
      await api.post({ body: text, category: $('postCategory').value });
      body.value = ''; upd();
    } catch (e) {
      count.textContent = e.message;
    } finally { btn.disabled = false; }
  });
}

async function initAuthUi() {
  const link = $('signinLink');
  if (!getToken()) { renderSignedOutBox(); return; }
  let user = getStoredUser();
  try { user = (await api.me()).user; } catch { clearToken(); renderSignedOutBox(); return; }
  $('whoami').innerHTML = `<span class="ava" style="background:${user.avatar_color}">${esc((user.display_name || '?')[0])}</span><span>${esc(user.display_name)}</span>`;
  link.textContent = 'Sign out';
  link.href = '#';
  link.onclick = (e) => { e.preventDefault(); clearToken(); location.reload(); };
  renderSignedInBox(user);
}

/* ---------------- danmaku + websocket ---------------- */
function startSeedDanmaku() {
  setInterval(() => {
    if (seedPool.length) { danmaku.fire(seedPool[seedIdx % seedPool.length]); seedIdx++; }
  }, 1300);
}

function connectWs() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  let ws; let retry = 0;
  const open = () => {
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => { retry = 0; };
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'comment') {
        danmaku.fire(msg.data, { live: true });
        prependFeed(msg.data);
        const el = $('statTotal'); el.textContent = Number(el.textContent || 0) + 1;
        seedPool.unshift(msg.data); // keep recycling it on the wall
      } else if (msg.type === 'backlog' && Array.isArray(msg.data)) {
        if (msg.data.length) seedPool = msg.data.concat(seedPool).slice(0, 80);
      } else if (msg.type === 'live_count') {
        $('liveCount').textContent = `● ${msg.data} watching`;
      }
    };
    ws.onclose = () => { retry = Math.min(retry + 1, 6); setTimeout(open, 400 * 2 ** retry); };
    ws.onerror = () => ws.close();
  };
  open();
}

/* ---------------- boot ---------------- */
(async function main() {
  try { $('mcpUrl').textContent = `${location.origin}/mcp`; } catch { /* noop */ }
  try {
    categories = (await api.categories()).categories;
    renderTabs();
    renderDashboard(await api.stats());
    await loadFeed('');
    await initAuthUi();
  } catch (e) {
    console.error('init failed', e);
  }
  startSeedDanmaku();
  connectWs();
})();
