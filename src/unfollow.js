// Bulk-unfollow panel for /mynetwork/network-manager/people-follow/following/. It adds a checkbox to
// each row, offers bulk selection, and unfollows by clicking LinkedIn's own Following → Unfollow
// buttons, with a random delay between people and a per-run cap.

(() => {
  const L = LIT;
  const { page, settings, sleep, btnText } = L;

  let panel = null;
  let running = false;
  let loadingAll = false;
  let checking = false;
  let lastClicked = null;

  // ---------- row checkboxes (rendered by cards.js) ----------

  L.cardExtras = {
    html: (c) =>
      page.following()
        ? `<label class="lit-check" title="Include in bulk unfollow"><input type="checkbox"${c.checked ? ' checked' : ''}${c.done ? ' disabled' : ''}></label>`
        : '',
    bind: (c, el) => {
      const cb = el.querySelector('.lit-check input');
      if (cb) cb.onclick = (e) => toggle(c, cb.checked, e);
    },
  };

  // Shift-click selects or clears everything between this row and the last one clicked.
  function toggle(c, on, e) {
    e.stopPropagation();
    if (e.shiftKey && lastClicked) {
      const rows = [...L.cards.values()];
      const [i, j] = [rows.indexOf(c), rows.indexOf(lastClicked)].sort((a, b) => a - b);
      if (i >= 0)
        for (const x of rows.slice(i, j + 1))
          if (!x.done && x !== c) {
            x.checked = on;
            L.renderCard(x);
          }
    }
    c.checked = on;
    lastClicked = c;
    update();
  }

  const SELECT = {
    all: () => true,
    not: (c) => L.tagOf(c) === 'not',
    pend: (c) => L.tagOf(c) === 'pend',
    notpend: (c) => ['not', 'pend'].includes(L.tagOf(c)),
    invert: (c) => !c.checked,
    none: () => false,
  };

  function select(name) {
    if (name !== 'all' && name !== 'invert' && name !== 'none' && L.connections.count() == null)
      log('Click "Check connections" first so I know who is connected.');
    for (const c of L.cards.values()) if (!c.done) c.checked = SELECT[name](c);
    L.renderAll();
  }

  // ---------- panel ----------

  const PANEL_HTML = `
    <div class="lit-ph" title="Drag to move"><b>⠿ Bulk unfollow</b><button class="lit-x" data-a="min" title="Minimise">–</button></div>
    <div class="lit-pb">
      <div class="lit-stat" data-r="stat"></div>
      <div class="lit-btns">
        <button data-a="load"></button>
        <button data-a="check"></button>
      </div>
      <div class="lit-sub">Select</div>
      <div class="lit-btns">
        <button data-sel="all" title="Every loaded person, connections included">All loaded</button>
        <button data-sel="not" title="Not connected and no pending request">Not connected</button>
        <button data-sel="pend" title="People with a pending connection request">Pending</button>
      </div>
      <div class="lit-btns">
        <button data-sel="notpend" title="Not connected, including pending requests">Not conn. + pending</button>
        <button data-sel="invert">Invert</button>
        <button data-sel="none">None</button>
      </div>
      <div class="lit-hint">Shift-click checkboxes to select a range.</div>
      <div class="lit-opts">
        Max <input type="number" data-k="maxPerRun" min="1" max="500"> ·
        delay <input type="number" data-k="delayMin" min="1" max="60">–<input type="number" data-k="delayMax" min="1" max="120">s
      </div>
      <button class="lit-go" data-a="go"></button>
      <div class="lit-log" data-r="log"></div>
    </div>`;

  function ensurePanel() {
    if (panel?.isConnected) return;
    panel = document.createElement('div');
    panel.className = 'lit-panel';
    panel.innerHTML = PANEL_HTML;
    document.body.append(panel);

    for (const inp of panel.querySelectorAll('input[data-k]')) {
      const k = inp.dataset.k;
      inp.value = settings[k];
      inp.onchange = () => {
        settings[k] = Math.max(1, Number(inp.value) || L.DEFAULTS[k]);
        settings.delayMax = Math.max(settings.delayMax, settings.delayMin);
        L.saveSettings();
        update();
      };
    }
    panel.addEventListener('click', (e) => {
      const el = e.target.closest('[data-a], [data-sel]');
      if (!el) return;
      if (el.dataset.sel) return select(el.dataset.sel);
      ({
        min: () => panel.classList.toggle('lit-min'),
        load: loadAll,
        check: checkConnections,
        go: () => (running ? (running = false) : runUnfollow()),
      })[el.dataset.a]();
    });
    makeDraggable(panel, panel.querySelector('.lit-ph'));
  }

  function removePanel() {
    panel?.remove();
    panel = null;
    running = loadingAll = false;
  }

  const log = (msg) => panel && (panel.querySelector('[data-r="log"]').textContent = msg);

  function update() {
    if (!panel) return;
    const n = { conn: 0, not: 0, pend: 0, unknown: 0, done: 0 };
    let selected = 0;
    for (const c of L.cards.values()) {
      n[L.tagOf(c)]++;
      if (c.checked && !c.done) selected++;
    }
    const total = L.connections.count();
    panel.querySelector('[data-r="stat"]').innerHTML =
      `<b>${L.cards.size}</b> loaded · <span class="lit-conn">${n.conn} connections</span> · <span class="lit-not">${n.not} not connected</span>` +
      (n.pend ? ` · <span class="lit-pend">${n.pend} pending</span>` : '') +
      (n.unknown ? ` · ${n.unknown} unknown` : '') +
      (n.done ? ` · ${n.done} unfollowed` : '') +
      `<br>${selected} selected` +
      (total != null ? ` · you have ${total} connections` : '');
    const go = panel.querySelector('[data-a="go"]');
    go.textContent = running ? '⏹ Stop' : `Unfollow ${Math.min(selected, settings.maxPerRun)} selected`;
    go.classList.toggle('lit-stop', running);
    go.disabled = !running && !selected;
    panel.querySelector('[data-a="load"]').textContent = loadingAll ? '⏹ Stop loading' : '⬇ Load all';
    panel.querySelector('[data-a="check"]').textContent = checking ? 'Checking…' : total != null ? '🔄 Re-check connections' : '🔍 Check connections';
  }

  L.on('scan', () => {
    if (page.following()) {
      ensurePanel();
      update();
    } else removePanel();
  });
  L.on('cards', update);

  // ---------- actions ----------

  // Keeps scrolling (and clicking "Show more") until no new rows appear 4 times in a row.
  async function loadAll() {
    if (loadingAll) return (loadingAll = false), update();
    loadingAll = true;
    update();
    for (let stale = 0; loadingAll && page.following() && stale < 4; ) {
      const before = L.cards.size;
      [...L.cards.values()].pop()?.card.scrollIntoView({ block: 'end' });
      window.scrollTo(0, document.documentElement.scrollHeight);
      [...document.querySelectorAll('main button')].find((b) => /show more|load more|see more results/i.test(btnText(b)))?.click();
      await sleep(1800);
      L.scan();
      stale = L.cards.size > before ? 0 : stale + 1;
      log(`Loading… ${L.cards.size} people`);
    }
    log(loadingAll ? `Loaded ${L.cards.size} people. Click "Check connections" next.` : 'Stopped loading.');
    loadingAll = false;
    update();
  }

  // Downloads your connections (~80 per request) and sent requests, then re-tags every row.
  async function checkConnections() {
    if (checking) return;
    checking = true;
    update();
    try {
      const force = L.connections.count() != null; // the button says "Re-check" then
      const n = await L.connections.load({ force, onProgress: (k) => log(`Downloading your connections… ${k}`) });
      log('Downloading your sent connection requests…');
      const sent = await L.sentInvites.load({ force }).catch((e) => (L.log('sent invitations:', e.message), null));
      L.renderAll();
      const not = [...L.cards.values()].filter((c) => L.tagOf(c) === 'not').length;
      log(`Got ${n} connections` + (sent != null ? ` and ${sent} pending requests` : ' (pending requests unavailable)') + `. ${not} loaded people are not connected.`);
    } catch (e) {
      log(`Could not load your connections: ${e.message}. Run "Test on this tab" in the popup.`);
    }
    checking = false;
    update();
  }

  async function runUnfollow() {
    running = true;
    update();
    const targets = [...L.cards.values()].filter((c) => c.checked && !c.done).slice(0, settings.maxPerRun);
    let done = 0;
    let fails = 0;
    for (const c of targets) {
      if (!running) break;
      if (!c.card.isConnected) continue;
      c.card.scrollIntoView({ block: 'center', behavior: 'smooth' });
      await sleep(600);
      try {
        await unfollowOne(c);
        c.done = true;
        c.checked = false;
        fails = 0;
        log(`Unfollowed ${++done}/${targets.length}: ${c.slug}`);
      } catch (e) {
        log(`Failed on ${c.slug}: ${e.message}`);
        L.log('Unfollow failed', c.slug, e);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        if (++fails >= 3) {
          log('Stopped after 3 failures in a row. LinkedIn may be limiting you, so try again later.');
          break;
        }
      }
      L.renderCard(c);
      update();
      const { delayMin: lo, delayMax: hi } = settings;
      const end = Date.now() + (lo + Math.random() * Math.max(0, hi - lo)) * 1000;
      while (running && Date.now() < end) await sleep(200);
    }
    if (running && fails < 3) log(`Done: unfollowed ${done}.` + (done >= settings.maxPerRun ? ' Reached the per-run max, so take a break before the next batch.' : ''));
    running = false;
    update();
  }

  // ---------- clicking LinkedIn's buttons ----------

  const isFollowBtn = (b) => /^\+?\s*follow\b/i.test(btnText(b)) && !/^following/i.test(btnText(b));

  /** All buttons, including inside open shadow roots (LinkedIn renders newer modals in one). */
  function deepButtons(root = document, out = []) {
    for (const el of root.querySelectorAll('*')) {
      if (el.tagName === 'BUTTON') out.push(el);
      if (el.shadowRoot) deepButtons(el.shadowRoot, out);
    }
    return out;
  }

  /** The confirmation dialog's "Unfollow" button (exact text, so it can never match a row). */
  function findConfirm() {
    const btns = deepButtons().filter((b) => L.visible(b) && /^unfollow$/i.test(btnText(b)) && !b.closest('.lit-panel'));
    return btns.find((b) => b.closest('[role="alertdialog"], [role="dialog"], [aria-modal="true"], .artdeco-modal, dialog')) || btns[0] || null;
  }

  /** Some React handlers ignore a bare .click(), so send the full pointer/mouse sequence. */
  function realClick(el) {
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    const p = { ...o, pointerType: 'mouse', isPrimary: true };
    el.dispatchEvent(new PointerEvent('pointerdown', p));
    el.dispatchEvent(new MouseEvent('mousedown', o));
    el.dispatchEvent(new PointerEvent('pointerup', p));
    el.dispatchEvent(new MouseEvent('mouseup', o));
    el.click();
  }

  async function unfollowOne(c) {
    const btn = L.followingBtn(c.card);
    if (!btn) throw new Error('Following button not found');
    realClick(btn);
    let confirmed = false;
    for (const end = Date.now() + 6000; Date.now() < end; ) {
      await sleep(250);
      if (!confirmed) {
        const ok = findConfirm();
        if (ok) {
          await sleep(300 + Math.random() * 400);
          realClick(ok);
          confirmed = true;
          continue;
        }
      }
      if (!c.card.isConnected) return; // row removed from the list
      if (!L.followingBtn(c.card) && [...c.card.querySelectorAll('button')].some(isFollowBtn)) return; // flipped to "Follow"
      if (confirmed && !findConfirm()) return; // dialog closed
    }
    throw new Error(confirmed ? 'Clicked Unfollow but the dialog stayed open' : 'Unfollow dialog not found');
  }

  // ---------- dragging (position is remembered) ----------

  function makeDraggable(el, handle) {
    const moveTo = (x, y) => {
      const r = el.getBoundingClientRect();
      x = Math.max(0, Math.min(x, window.innerWidth - r.width));
      y = Math.max(0, Math.min(y, window.innerHeight - 40));
      Object.assign(el.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
    };
    chrome.storage.local.get('litPanelPos').then(({ litPanelPos: p }) => p && moveTo(p.x, p.y), () => {});
    const here = () => el.getBoundingClientRect();
    window.addEventListener('resize', () => el.isConnected && el.style.left && moveTo(here().left, here().top));

    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      e.preventDefault();
      const dx = e.clientX - here().left;
      const dy = e.clientY - here().top;
      handle.setPointerCapture(e.pointerId);
      const move = (ev) => moveTo(ev.clientX - dx, ev.clientY - dy);
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('lostpointercapture', up);
        const { left: x, top: y } = here();
        chrome.storage.local.set({ litPanelPos: { x: Math.round(x), y: Math.round(y) } }).catch(() => {});
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('lostpointercapture', up); // fires on pointerup and pointercancel
    });
  }
})();
