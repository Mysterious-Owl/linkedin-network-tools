// Settings, helpers and a small event bus shared by the feature scripts (cards, hover, unfollow).
// Loaded after api.js; everything hangs off the global LIT object.

(() => {
  const L = LIT;

  // ---------- settings ----------

  L.DEFAULTS = { badges: true, hover: true, delayMin: 3, delayMax: 7, maxPerRun: 50 };
  L.settings = { ...L.DEFAULTS };
  L.saveSettings = () => chrome.storage.sync.set({ litSettings: L.settings }).catch(() => {});

  // ---------- events: 'settings' (changed), 'scan' (page re-scanned), 'cards' (tags changed) ----------

  const handlers = {};
  L.on = (name, fn) => (handlers[name] ||= []).push(fn);
  L.emit = (name) => handlers[name]?.forEach((fn) => fn());

  L.ready = chrome.storage.sync.get('litSettings').then((r) => Object.assign(L.settings, r.litSettings), () => {});
  chrome.storage.onChanged.addListener((ch) => {
    if (!ch.litSettings) return;
    Object.assign(L.settings, L.DEFAULTS, ch.litSettings.newValue);
    L.emit('settings');
  });

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg?.type !== 'lit-selftest') return;
    L.selfTest().then(reply, (e) => reply(['❌ ' + e.message]));
    return true; // reply asynchronously
  });

  L.myslug = null;
  L.me().then((s) => (L.myslug = s));

  // ---------- page types ----------

  const at = (re) => () => re.test(location.pathname);
  L.page = {
    following: at(/^\/mynetwork\/network-manager\/people-follow\/following/),
    followers: at(/^\/mynetwork\/network-manager\/people-follow\/followers/),
    badges: at(/^\/(mynetwork|search\/results\/people)/),
  };
  /** Pages that list people as rows and get Connection / Not connected tags. */
  L.page.list = () => L.page.following() || L.page.followers();

  // ---------- formatting ----------

  L.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  L.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  L.fmtNum = (n) =>
    n == null ? '?'
    : n >= 1e6 ? +(n / 1e6).toFixed(1) + 'M'
    : n >= 1e4 ? Math.round(n / 1e3) + 'K'
    : n >= 1e3 ? +(n / 1e3).toFixed(1) + 'K'
    : String(n);
  /** CSS class colouring a follower count: grey < 1K, blue < 10K, orange above. */
  L.tier = (n) => (n == null ? '' : n >= 1e4 ? 'lit-t3' : n >= 1e3 ? 'lit-t2' : 'lit-t1');

  // ---------- DOM ----------

  L.btnText = (b) => (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
  L.visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);

  /** Largest ancestor of link `a` that holds links to exactly one person, preferring one with a button. */
  L.cardFor = (a) => {
    let best = null;
    let single = null;
    for (let el = a.parentElement, i = 0; el && i < 12; el = el.parentElement, i++) {
      if (el === document.body || el.tagName === 'MAIN') break;
      const slugs = new Set();
      for (const x of el.querySelectorAll('a[href*="/in/"]')) {
        const s = L.slugOf(x.href);
        if (s) slugs.add(s);
        if (slugs.size > 1) break;
      }
      if (slugs.size > 1) break;
      single = el;
      if (el.querySelector('button')) best = el;
    }
    return best || single;
  };

  /** The "Following" button in a person's row. */
  L.followingBtn = (card) =>
    [...card.querySelectorAll('button')].find(
      (b) => /^following\b/i.test(L.btnText(b)) || /^following\b|stop following|unfollow/i.test(b.getAttribute('aria-label') || '')
    );
})();
