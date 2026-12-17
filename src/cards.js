// Finds each person on the page and adds a badge. LinkedIn is a single-page app, so we re-scan
// whenever the DOM changes.
//  - Following / Followers pages: a Connection / Not connected / Request pending tag. No per-person
//    API calls: tags come from your connections list and your sent-requests list.
//  - Grow page, other My Network pages, people search: follower count, fetched only for cards that
//    scroll into view.

(() => {
  const L = LIT;
  const { page } = L;

  /** slug -> {slug, card, badge, net, error, loading, checked, done}, in page order */
  const cards = (L.cards = new Map());

  // ---------- tags ----------

  /** 'conn' | 'not' | 'pend' | 'unknown' | 'done' */
  L.tagOf = (c) => {
    if (c.done) return 'done';
    const id = c.net?.id;
    const known = L.connections.has(c.slug, id);
    const d = c.net?.distance;
    const conn = known ?? (d ? d === 'DISTANCE_1' || d === 'SELF' : null);
    if (conn == null) return 'unknown';
    if (conn) return 'conn';
    return L.sentInvites.has(c.slug, id) ? 'pend' : 'not';
  };

  const TAGS = {
    conn: '<span class="lit-tag lit-conn">Connection</span>',
    not: '<span class="lit-tag lit-not">Not connected</span>',
    pend: '<span class="lit-tag lit-pend" title="Your connection request is waiting. If they accept, LinkedIn follows them again.">Request pending</span>',
    unknown: '<span class="lit-tag" title="Your connections list hasn\'t loaded yet">?</span>',
    done: '<span class="lit-tag lit-done">Unfollowed</span>',
  };

  function render(c) {
    if (page.list()) {
      c.badge.innerHTML = (L.cardExtras?.html(c) || '') + TAGS[L.tagOf(c)];
      L.cardExtras?.bind(c, c.badge);
    } else if (c.net) {
      c.badge.innerHTML = `<span class="${L.tier(c.net.followers)}" title="Followers">👥 ${L.fmtNum(c.net.followers)}</span>`;
    } else {
      c.badge.innerHTML = c.error ? `<span class="lit-muted" title="${L.esc(c.error)}">⚠</span>` : '<span class="lit-muted">…</span>';
    }
  }
  L.renderCard = render;
  L.renderAll = () => {
    for (const c of cards.values()) render(c);
    L.emit('cards');
  };

  // ---------- follower counts (badge pages only) ----------

  const onScreen = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        onScreen.unobserve(e.target);
        const c = cards.get(e.target.dataset.litSlug);
        if (c && !c.net && !c.loading) {
          c.loading = true;
          L.getNetwork(c.slug)
            .then((net) => (c.net = net), (err) => (c.error = err.message))
            .finally(() => ((c.loading = false), render(c)));
        }
      }
    },
    { rootMargin: '300px' }
  );

  // ---------- lists for the Following / Followers pages ----------

  // The Followers page downloads your lists automatically; the Following page uses a saved copy and
  // otherwise waits for its panel's "Check connections" button.
  let listsRequested = false;
  async function loadLists() {
    if (listsRequested) return;
    listsRequested = true;
    const cachedOnly = !page.followers();
    try {
      if ((await L.connections.load({ cachedOnly })) != null) await L.sentInvites.load({ cachedOnly });
    } catch (e) {
      L.log('Could not load your lists:', e.message);
    }
    L.renderAll();
  }

  // ---------- scanning ----------

  function attach(c, card, list) {
    c.card = card;
    c.badge ||= document.createElement('div');
    c.badge.className = 'lit-badge ' + (list ? 'lit-inline' : 'lit-overlay');
    cards.set(c.slug, c);
    if (list) {
      // just left of the row's action button (Following / Follow / Message)
      const btn = L.followingBtn(card) || [...card.querySelectorAll('button')].find((b) => L.visible(b) && L.btnText(b));
      btn ? btn.before(c.badge) : card.append(c.badge);
    } else {
      if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
      card.append(c.badge);
      if (!c.net) onScreen.observe(card);
    }
    render(c);
  }

  let lastPath = location.pathname;
  function reset() {
    for (const c of cards.values()) c.badge.remove();
    cards.clear();
    listsRequested = false;
  }

  L.scan = () => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      reset();
    }
    const list = page.list();
    if (list) loadLists();
    if (list || (L.settings.badges && page.badges())) {
      for (const a of (document.querySelector('main') || document.body).querySelectorAll('a[href*="/in/"]')) {
        if (a.closest('.lit-tip, .lit-panel, .lit-badge, header, nav, aside')) continue;
        const slug = L.slugOf(a.href);
        if (!slug || slug === L.myslug) continue;
        const c = cards.get(slug);
        if (c?.card.isConnected && c.badge.isConnected) continue;
        const card = L.cardFor(a);
        if (!card || (card.dataset.litSlug && card.dataset.litSlug !== slug)) continue;
        card.dataset.litSlug = slug;
        attach(c || { slug }, card, list);
      }
    }
    L.emit('scan');
  };

  let timer = null;
  const scanSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(L.scan, 300);
  };

  new MutationObserver((muts) => {
    const ours = (n) => n.nodeType !== 1 || n.closest('.lit-tip, .lit-panel, .lit-badge');
    if (location.pathname !== lastPath || muts.some((m) => [...m.addedNodes].some((n) => !ours(n)))) scanSoon();
  }).observe(document.body, { childList: true, subtree: true });

  L.on('settings', () => {
    if (!L.settings.badges && !page.list()) reset();
    scanSoon();
  });
  L.ready.then(scanSoon);
})();
