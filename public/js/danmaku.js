// Danmaku engine: comments fly right -> left across #bullets in lanes.
const LANES = 6;

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

export function createDanmaku(stageEl, bulletsEl, { lanes = LANES } = {}) {
  const laneFreeAt = new Array(lanes).fill(0);

  function freeLane(now, live) {
    // live posts prefer the top lanes for visibility
    const order = live ? [0, 1, 2, 3, 4, 5] : [...Array(lanes).keys()].sort(() => 0.5 - Math.random());
    for (const i of order) if (now >= laneFreeAt[i]) return i;
    return Math.floor(Math.random() * lanes); // overflow: reuse a random lane
  }

  function fire(comment, { live = false } = {}) {
    if (!comment || !comment.body) return;
    const now = performance.now();
    const lane = freeLane(now, live);
    const stageW = stageEl.clientWidth;
    const laneH = stageEl.clientHeight / lanes;

    const el = document.createElement('div');
    el.className = `bullet s-${comment.sentiment || 'neutral'}${live ? ' live' : ''}`;
    el.style.top = `${lane * laneH + (laneH - 38) / 2}px`;
    const initial = (comment.display_name || 'G').trim().charAt(0).toUpperCase();
    el.innerHTML =
      `${live ? '<span class="badge">LIVE</span>' : ''}` +
      `<span class="ava" style="background:${comment.avatar_color || '#888'}">${escapeHtml(initial)}</span>` +
      `<b>${escapeHtml(comment.display_name || 'Guest')}</b> ${escapeHtml(comment.body)}`;
    bulletsEl.appendChild(el);

    const w = el.offsetWidth || 200;
    const distance = stageW + w + 20;
    const speed = (live ? 70 : 95) + Math.random() * 55; // px/s — live a touch slower so it's readable
    const duration = (distance / speed) * 1000;
    // lane is free to reuse once this bullet's tail has fully entered the stage
    laneFreeAt[lane] = now + ((w + 60) / speed) * 1000;

    const anim = el.animate(
      [{ transform: `translateX(${stageW}px)` }, { transform: `translateX(${-w - 20}px)` }],
      { duration, easing: 'linear' },
    );
    anim.onfinish = () => el.remove();
  }

  return { fire };
}
