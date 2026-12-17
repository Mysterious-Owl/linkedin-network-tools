// Hover card: hovering any link to a profile shows follower count, connection degree, recent jobs
// and education, placed beside the person's card so it doesn't cover it.

(() => {
  const L = LIT;
  const DELAY_SHOW = 450;
  const DELAY_HIDE = 250;

  let tip = null;
  let link = null;
  let showTimer = null;
  let hideTimer = null;

  function hide() {
    tip?.remove();
    tip = link = null;
  }

  document.addEventListener(
    'mouseover',
    (e) => {
      if (!L.settings.hover) return;
      if (tip?.contains(e.target)) return clearTimeout(hideTimer);
      const a = e.target.closest?.('a[href*="/in/"]');
      if (!a) return;
      if (a === link) return clearTimeout(hideTimer);
      if (a.closest('.lit-tip, .lit-panel, #global-nav')) return;
      const slug = L.slugOf(a.href);
      if (!slug || slug === L.myslug) return;
      link = a;
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
      showTimer = setTimeout(() => show(a, slug), DELAY_SHOW);
    },
    true
  );

  document.addEventListener(
    'mouseout',
    (e) => {
      const inside = (el) => el && (link?.contains(el) || tip?.contains(el));
      if (!inside(e.target) || inside(e.relatedTarget)) return;
      clearTimeout(showTimer);
      hideTimer = setTimeout(hide, DELAY_HIDE);
    },
    true
  );

  window.addEventListener('scroll', () => tip && hide(), { passive: true, capture: true });

  function show(a, slug) {
    if (!a.isConnected) return;
    tip?.remove();
    const el = (tip = document.createElement('div'));
    el.className = 'lit-tip';
    document.body.append(el);
    const state = {};
    const draw = () => {
      if (tip !== el) return; // hidden or replaced meanwhile
      el.innerHTML = html(slug, state);
      place(el, a);
    };
    draw();
    L.getNetwork(slug, true).then((v) => (state.net = v), (e) => (state.net = { error: e.message })).finally(draw);
    L.getProfile(slug, true).then((v) => (state.prof = v), (e) => (state.prof = { error: e.message })).finally(draw);
  }

  const DEGREE = { DISTANCE_1: '1st', DISTANCE_2: '2nd', DISTANCE_3: '3rd', OUT_OF_NETWORK: 'Out of network' };

  function html(slug, { net, prof }) {
    const esc = L.esc;
    let h = '';
    if (prof && !prof.error) {
      if (prof.name) h += `<div class="lit-name">${esc(prof.name)}</div>`;
      if (prof.headline) h += `<div class="lit-head">${esc(prof.headline)}</div>`;
    }

    if (!net) h += `<div class="lit-row lit-muted">Loading network…</div>`;
    else if (net.error) h += `<div class="lit-row lit-muted">Network size unavailable</div>`;
    else {
      const pending = L.sentInvites.has(slug, net.id);
      const deg = L.connections.has(slug, net.id) ? '1st' : pending ? 'Request pending' : DEGREE[net.distance];
      h += `<div class="lit-row lit-stats"><span class="${L.tier(net.followers)}">👥 <b>${L.fmtNum(net.followers)}</b> followers</span>`;
      if (deg) h += `<span class="lit-deg">${deg}</span>`;
      h += `</div>`;
    }

    if (!prof) return h + `<div class="lit-row lit-muted">Loading experience…</div>`;
    if (prof.error) return h + `<div class="lit-row lit-muted">Experience unavailable</div>`;

    const item = (title, sub) => `<div class="lit-item"><div>${title}</div>${sub ? `<div class="lit-muted">${esc(sub)}</div>` : ''}</div>`;
    const none = `<div class="lit-item lit-muted">None listed</div>`;

    const jobs = prof.positions.slice(0, 5);
    h += `<div class="lit-sec">Experience${prof.years ? ` <span class="lit-muted">· ~${prof.years} yrs</span>` : ''}</div>`;
    h += jobs.map((p) => item(`<b>${esc(p.title || '—')}</b>${p.company ? ` · ${esc(p.company)}` : ''}`, p.range)).join('') || none;
    if (prof.positions.length > jobs.length) h += `<div class="lit-muted lit-more">+${prof.positions.length - jobs.length} more</div>`;

    h += `<div class="lit-sec">Education</div>`;
    h += prof.education.slice(0, 3).map((e) => item(`<b>${esc(e.school)}</b>`, [e.degree, e.range].filter(Boolean).join(' · '))).join('') || none;
    return h;
  }

  // Beside the person's card: right, then left, then below, then above. If the "card" is something
  // huge (like a feed post), position against the link instead.
  function place(el, a) {
    let r = (a.closest('[data-lit-slug]') || L.cardFor(a) || a).getBoundingClientRect();
    if (r.width > 700 || r.height > 500) r = a.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = el;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const M = 8; // viewport margin
    const G = 10; // gap to the card
    const y = (v) => Math.max(M, Math.min(v, vh - h - M));
    const x = (v) => Math.max(M, Math.min(v, vw - w - M));
    const [left, top] =
      r.right + G + w <= vw - M ? [r.right + G, y(r.top)]
      : r.left - G - w >= M ? [r.left - G - w, y(r.top)]
      : r.bottom + G + h <= vh - M ? [x(r.left), r.bottom + G]
      : r.top - G - h >= M ? [x(r.left), r.top - G - h]
      : [x(r.right + G), y(r.top)];
    el.style.left = left + 'px';
    el.style.top = top + 'px';
  }
})();
