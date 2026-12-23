(() => {
  const T = window.T, $ = id => document.getElementById(id);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // First screen: the frames of session 6 dissolving into one another, as on the evening of 29 November.
  const hv = $('hv'), hp = $('hp'), tall = matchMedia('(max-aspect-ratio: 1/1)');
  let halted = still;
  const base = new URL('.', document.currentScript.src).pathname;
  function hero() {
    const n = base + 'img/hero-' + (tall.matches ? 'p' : 'l');
    hv.poster = n + '.jpg';
    if (!halted) { hv.src = n + '.mp4'; hv.play().catch(() => {}); }
    else if (hv.hasAttribute('src')) { hv.removeAttribute('src'); hv.load(); }
    hp.setAttribute('aria-pressed', halted);
  }
  hero(); tall.addEventListener('change', hero);
  hp.addEventListener('click', () => {
    halted = !halted; hp.setAttribute('aria-pressed', halted);
    if (halted) hv.pause(); else { if (!hv.hasAttribute('src')) hero(); hv.play().catch(() => {}); }
  });
  new IntersectionObserver(([e]) => { if (e.isIntersecting && !halted) hv.play().catch(() => {}); else hv.pause(); }).observe(hv);
  // The evening runs in a loop since 29.11.2026, 18:00 Barcelona: the same clock as the room's.
  const EPOCH = Date.UTC(2026, 10, 29, 17) / 1000, LONG = 11280, END = 11160;
  const v = $('v'), rows = [...document.querySelectorAll('#pg li')], ROOM = 'https://wit.monomo.space/';
  const now = () => { const t = ((Date.now() / 1000 - EPOCH) % LONG + LONG) % LONG; return t >= END ? -1 : rows.filter(r => +r.dataset.s <= t).length - 1; };
  let shown = -1, picked = false, seen = false, onAir = null, held = false;
  function show(i, play) {
    if (i !== shown) {
      shown = i;
      const n = i + 1;
      v.poster = v.getAttribute('poster').replace(/p\d\.jpg/, `p${n}.jpg`);
      v.src = `${ROOM}clips/s${n}.mp4`;
      rows.forEach((r, k) => { r.classList.toggle('sel', k === i); r.firstChild.setAttribute('aria-pressed', k === i); });
    }
    if (play) v.play().catch(() => {});
  }
  function tick() {
    const i = now();
    if (i === onAir) return;
    onAir = i;
    rows.forEach((r, k) => r.classList.toggle('now', k === i));
    if (!picked && !held && v.muted) show(Math.max(i, 0), seen && !still && !held && !$('dl').open);
  }
  $('pg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    picked = true; held = false; v.muted = false; show(b.dataset.n - 1, true);
  });
  // A pause made by hand is kept; one made by scrolling away or changing the work is not.
  v.addEventListener('pause', () => { if (seen && !v.seeking && v.readyState > 2 && !$('dl').open) held = true; });
  v.addEventListener('play', () => { held = false; });
  tick(); setInterval(tick, 1000);
  new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    if (!seen) v.pause(); else if (!still && !held && !$('dl').open) v.play().catch(() => {});
  }, { threshold: 0.25 }).observe(v);

  // The room itself: the live page of the exhibition, with its own consent and camera request.
  const dl = $('dl');
  let frame = null;
  function close() { if (frame) { frame.remove(); frame = null; } if (dl.open) dl.close(); if (seen && !held && !still) v.play().catch(() => {}); }
  $('go').addEventListener('click', e => {
    if (!dl.showModal || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    frame = document.createElement('iframe');
    frame.allow = 'camera; autoplay; fullscreen'; frame.title = dl.getAttribute('aria-label'); frame.src = $('go').href;
    dl.append(frame); dl.showModal(); v.pause(); hv.pause(); history.pushState({ room: 1 }, '');
  });
  // The room goes first, so that its own steps leave the history with it.
  const back = () => { close(); if (history.state && history.state.room) history.back(); };
  $('x').addEventListener('click', back);
  dl.addEventListener('cancel', e => { e.preventDefault(); back(); });
  dl.querySelector('a').addEventListener('click', () => setTimeout(back));
  addEventListener('popstate', close);

  $('f').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, ok = f.querySelector('.ok'), b = f.querySelector('button'), d = Object.fromEntries(new FormData(f));
    const w = d.statement.trim().split(/\s+/).length;
    if (w > 150) { ok.textContent = T.long.replace('{w}', w); return; }
    b.disabled = true; ok.textContent = T.wait;
    try {
      const r = await fetch('/wit36/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...d, consent: true, call: 'cycle-2', lang: document.documentElement.lang }) });
      if (r.ok) { f.reset(); ok.textContent = T.sent; } else ok.textContent = r.status === 429 ? T.many : r.status === 400 ? T.bad : T.fail;
    } catch { ok.textContent = T.fail; }
    b.disabled = false;
  });
})();
