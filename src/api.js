// LinkedIn data access through the internal "Voyager" API that the LinkedIn web app itself uses,
// with your own logged-in session. Requests go only to www.linkedin.com.
//
// We never load anyone's profile page (/in/<slug>/): that is what records a "viewed your profile".
//
// LinkedIn renames endpoints without notice, so each lookup lists a few URL variants and remembers
// whichever one worked (see firstWorking). Responses are parsed loosely: we walk every object and
// match on $type / field names. Results are cached in chrome.storage.local.

const LIT = (globalThis.LIT = globalThis.LIT || {});

(() => {
  const API = location.origin + '/voyager/api/';
  const DAY = 864e5;
  const TTL = { network: 3 * DAY, profile: 14 * DAY, list: DAY };
  const RETRY_AFTER_FAIL = 10 * 60e3;
  const CONCURRENCY = 2;
  const GAP_MS = 700; // min gap between request starts, to stay well under LinkedIn's rate limits
  const RATE_PAUSE_MS = 90e3;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const log = (LIT.log = (...a) => console.log('%c[LI Tools]', 'color:#0a66c2;font-weight:bold', ...a));

  // ---------- requests (all throttled through one queue) ----------

  const csrf = () => (document.cookie.match(/JSESSIONID="?([^";]+)"?/) || [])[1] || '';

  async function fetchJson(path) {
    const r = await fetch(API + path, {
      credentials: 'include',
      headers: {
        'csrf-token': csrf(),
        'x-restli-protocol-version': '2.0.0',
        accept: 'application/vnd.linkedin.normalized+json+2.1',
      },
    });
    if (r.status === 429 || r.status === 999) throw Object.assign(new Error(`Rate limited by LinkedIn (${r.status})`), { rate: true });
    if (!r.ok) throw new Error(`${r.status} ${path.split('?')[0]}`);
    return r.json();
  }

  const queue = [];
  let active = 0;
  let nextStart = 0;
  let timer = null;

  /** GET an API path. `priority` jumps the queue (used for hovers and button clicks). */
  function get(path, priority) {
    return new Promise((resolve, reject) => {
      const job = { path, resolve, reject };
      priority ? queue.unshift(job) : queue.push(job);
      pump();
    });
  }

  function pump() {
    while (active < CONCURRENCY && queue.length) {
      const wait = nextStart - Date.now();
      if (wait > 0) {
        timer ||= setTimeout(() => ((timer = null), pump()), wait);
        return;
      }
      nextStart = Date.now() + GAP_MS;
      active++;
      const job = queue.shift();
      fetchJson(job.path)
        .then(job.resolve, (e) => {
          if (e.rate) {
            nextStart = Date.now() + RATE_PAUSE_MS;
            log('Rate limited: pausing requests for 90s');
          }
          job.reject(e);
        })
        .finally(() => (active--, pump()));
    }
  }

  // ---------- cache ----------

  const mem = new Map(); // key -> {t, v}
  const inflight = new Map(); // key -> Promise
  const failedAt = new Map(); // key -> time

  async function storeGet(key) {
    try {
      return (await chrome.storage.local.get(key))[key];
    } catch {
      return undefined; // extension was reloaded under this tab
    }
  }
  function storeSet(key, v) {
    try {
      chrome.storage.local.set({ [key]: { t: Date.now(), v } }).catch(() => {});
    } catch {}
  }

  /** memory, then storage, then loader(); concurrent calls share one load; failures wait 10 min. */
  function cached(key, ttl, loader) {
    const hit = mem.get(key);
    if (hit && Date.now() - hit.t < ttl) return Promise.resolve(hit.v);
    if (inflight.has(key)) return inflight.get(key);
    if (Date.now() - (failedAt.get(key) || 0) < RETRY_AFTER_FAIL) return Promise.reject(new Error('Failed recently; will retry later'));
    const p = (async () => {
      let rec = await storeGet(key);
      if (!rec || Date.now() - rec.t >= ttl) {
        try {
          rec = { t: Date.now(), v: await loader() };
        } catch (e) {
          failedAt.set(key, Date.now());
          throw e;
        }
        storeSet(key, rec.v);
      }
      mem.set(key, rec);
      return rec.v;
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  }

  // Calls fn(variant) for each variant, starting with the one that last worked, until one returns
  // a non-null value.
  const preferred = new Map();
  async function firstWorking(name, variants, fn) {
    const first = preferred.get(name) || 0;
    let lastErr = null;
    for (let k = 0; k < variants.length; k++) {
      const i = (first + k) % variants.length;
      try {
        const v = await fn(variants[i]);
        if (v != null) {
          preferred.set(name, i);
          return v;
        }
      } catch (e) {
        if (e.rate) throw e;
        lastErr = e;
        log(`${name}: variant ${i + 1} failed -`, e.message);
      }
    }
    if (lastErr) throw lastErr;
    return null;
  }

  // ---------- parsing helpers ----------

  /** Every object nested anywhere in a JSON value. */
  function objects(json) {
    const out = [];
    const stack = [json];
    while (stack.length && out.length < 100000) {
      const o = stack.pop();
      if (!o || typeof o !== 'object') continue;
      if (Array.isArray(o)) stack.push(...o);
      else {
        out.push(o);
        for (const k in o) if (o[k] && typeof o[k] === 'object') stack.push(o[k]);
      }
    }
    return out;
  }

  const typeIs = (o, re) => typeof o.$type === 'string' && re.test(o.$type);
  const str = (v) => (typeof v === 'string' ? v : typeof v?.text === 'string' ? v.text : '');
  const num = (v) => (typeof v === 'number' ? v : null);
  const urnId = (urn) => (typeof urn === 'string' ? urn.split(':').pop() : '');

  /** The profile object for `slug` (a public vanity name, or a profile id from an /in/ACoAA... link). */
  const findProfile = (objs, slug) =>
    objs.find((o) => typeof o.publicIdentifier === 'string' && (o.publicIdentifier.toLowerCase() === slug || urnId(o.entityUrn).toLowerCase() === slug));

  const peopleIn = (json) => objects(json).filter((o) => typeof o.publicIdentifier === 'string');

  /** Lowercase slug from a linkedin.com/in/<slug> link, else null. */
  LIT.slugOf = (href) => {
    try {
      const u = new URL(href, location.origin);
      const m = /(^|\.)linkedin\.com$/.test(u.hostname) && u.pathname.match(/^\/in\/([^/?#]+)/);
      return m ? decodeURIComponent(m[1]).toLowerCase() : null;
    } catch {
      return null;
    }
  };

  const profileUrl = (slug, deco) =>
    `identity/dash/profiles?q=memberIdentity&memberIdentity=${encodeURIComponent(slug)}&decorationId=com.linkedin.voyager.dash.deco.identity.profile.${deco}`;

  // ---------- you ----------

  let mePromise = null;
  LIT.me = () =>
    (mePromise ||= cached('me', DAY, async () => peopleIn(await get('me', true))[0]?.publicIdentifier.toLowerCase() || null).catch(() => null));

  // ---------- followers + connection degree ----------

  const TOPCARD = ['TopCardComplete-138', 'TopCardSupplementary-120'];

  function distanceOf(o) {
    const candidates = [o.memberRelationshipUnion, o.memberRelationship];
    if (typeIs(o, /MemberRelationship/)) candidates.push(o);
    for (const mr of candidates) {
      if (!mr || typeof mr !== 'object') continue;
      if (mr.connection) return 'DISTANCE_1';
      if (mr.noConnection) return mr.noConnection.memberDistance || 'OUT_OF_NETWORK';
      if (mr.self || mr.selfProfile) return 'SELF';
    }
    return null;
  }

  function parseNetwork(objs, slug) {
    const prof = findProfile(objs, slug);
    const id = prof ? urnId(prof.entityUrn) : '';
    let followers = null;
    let distance = null;
    for (const o of objs) {
      if (id && typeof o.entityUrn === 'string' && !o.entityUrn.includes(id)) continue; // someone else's
      followers ??= num(o.followerCount) ?? num(o.followersCount);
      distance ??= distanceOf(o);
    }
    return { id, followers, distance };
  }

  async function loadNetwork(slug, priority) {
    const r = await firstWorking('top card', TOPCARD, async (deco) => {
      const x = parseNetwork(objects(await get(profileUrl(slug, deco), priority)), slug);
      return x.id ? x : null;
    });
    if (!r) throw new Error('Profile not found');
    if (r.followers == null) {
      // fallback: the follow-button state carries the follower count
      const urn = 'urn:li:fsd_followingState:urn:li:fsd_profile:' + r.id;
      try {
        r.followers = parseNetwork(objects(await get('feed/dash/followingStates/' + encodeURIComponent(urn), priority)), slug).followers;
      } catch (e) {
        if (e.rate) throw e;
      }
    }
    return r;
  }

  /** {id, followers, distance: 'DISTANCE_1' | 'DISTANCE_2' | 'DISTANCE_3' | 'OUT_OF_NETWORK' | 'SELF' | null} */
  LIT.getNetwork = (slug, priority) => cached('n3:' + slug, TTL.network, () => loadNetwork(slug, priority));

  // ---------- experience + education ----------

  const FULL_PROFILE = ['FullProfileWithEntities-93', 'FullProfileWithEntities-35'];

  const fmtDate = (d) => (d?.year ? (d.month ? MONTHS[d.month - 1] + ' ' : '') + d.year : '');
  const monthIdx = (d) => (d?.year ? d.year * 12 + (d.month || 1) : 0);
  function period(o) {
    const tp = o.timePeriod || o.dateRange || {};
    return { start: tp.startDate || tp.start || null, end: tp.endDate || tp.end || null };
  }

  /** Objects of a $type, de-duplicated by key(o). */
  function collect(objs, typeRe, map) {
    const seen = new Map();
    for (const o of objs) {
      if (!typeIs(o, typeRe)) continue;
      const item = map(o);
      if (item && !seen.has(item.key)) seen.set(item.key, item);
    }
    return [...seen.values()];
  }

  function parseProfile(objs, slug) {
    const prof = findProfile(objs, slug);

    const positions = collect(objs, /\.Position$/, (o) => {
      const company = str(o.companyName) || str(o.company?.name);
      const title = str(o.title);
      if (!company && !title) return null;
      const { start, end } = period(o);
      const range = start ? `${fmtDate(start)} – ${end ? fmtDate(end) : 'Present'}` : '';
      return { key: `${company}|${title}|${monthIdx(start)}`, title, company, start, end, range };
    });
    positions.sort((a, b) => !b.end - !a.end || monthIdx(b.start) - monthIdx(a.start)); // current jobs first

    const education = collect(objs, /\.Education$/, (o) => {
      const school = str(o.schoolName) || str(o.school?.name);
      if (!school) return null;
      const { start, end } = period(o);
      const degree = [str(o.degreeName), str(o.fieldOfStudy)].filter(Boolean).join(', ');
      return { key: `${school}|${degree}`, school, degree, start, end, range: [fmtDate(start), fmtDate(end)].filter(Boolean).join(' – ') };
    });
    education.sort((a, b) => monthIdx(b.end || b.start) - monthIdx(a.end || a.start));

    const firstStart = Math.min(...positions.map((p) => monthIdx(p.start)).filter(Boolean));
    const now = new Date();
    const years = isFinite(firstStart) ? Math.round(((now.getFullYear() * 12 + now.getMonth() + 1 - firstStart) / 12) * 10) / 10 : null;

    return {
      name: [str(prof?.firstName), str(prof?.lastName)].filter(Boolean).join(' '),
      headline: str(prof?.headline) || str(prof?.occupation),
      positions,
      education,
      years,
    };
  }

  async function loadProfile(slug, priority) {
    const r = await firstWorking('profile', FULL_PROFILE, async (deco) => {
      const objs = objects(await get(profileUrl(slug, deco), priority));
      return findProfile(objs, slug) ? parseProfile(objs, slug) : null;
    });
    if (!r) throw new Error('Profile not found');
    return r;
  }

  /** {name, headline, years, positions: [{title, company, range}], education: [{school, degree, range}]} */
  LIT.getProfile = (slug, priority) => cached('p:' + slug, TTL.profile, () => loadProfile(slug, priority));

  // ---------- your connections / your sent connection requests ----------

  const CONNECTION_URLS = [16, 15, 5].map(
    (v) => (start, count) =>
      `relationships/dash/connections?decorationId=com.linkedin.voyager.dash.deco.web.mynetwork.ConnectionListWithProfile-${v}&count=${count}&q=search&sortType=RECENTLY_ADDED&start=${start}`
  );
  const SENT_URLS = [
    (start, count) => `relationships/sentInvitationViewsV2?count=${count}&invitationType=CONNECTION&q=invitationType&start=${start}`,
    (start, count) => `relationships/sentInvitationViews?count=${count}&invitationType=CONNECTION&q=invitationType&start=${start}`,
    (start, count) => `relationships/invitationViews?count=${count}&q=sentInvitation&start=${start}`,
  ];

  /**
   * A paged list of people, downloaded in full and kept as a set of lowercase slugs + profile ids.
   * has() / count() return null until the list is loaded.
   */
  function personList({ key, name, urls, pageSize, allowEmpty }) {
    let set = null;
    let count = 0;
    let loading = null;

    const fetchAll = async (onProgress) => {
      const self = await LIT.me();
      return firstWorking(name, urls, async (url) => {
        const s = new Set();
        let n = 0;
        for (let start = 0; start < 50000; start += pageSize) {
          const json = await get(url(start, pageSize), true);
          let added = 0;
          for (const p of peopleIn(json)) {
            const slug = p.publicIdentifier.toLowerCase();
            if (slug === self || s.has(slug)) continue;
            s.add(slug);
            if (p.entityUrn) s.add(urnId(p.entityUrn).toLowerCase());
            added++;
          }
          n += added;
          onProgress?.(n);
          const els = json.data?.['*elements'] || json.data?.elements;
          if (!added || (Array.isArray(els) && els.length < pageSize)) break;
        }
        return n || allowEmpty ? { s, n } : null;
      });
    };

    return {
      has: (slug, id) => (set ? set.has(slug) || (!!id && set.has(id.toLowerCase())) : null),
      count: () => (set ? count : null),
      /** Resolves to the number of people. cachedOnly: use a < 1 day old saved copy or resolve null. */
      async load({ force, cachedOnly, onProgress } = {}) {
        if (set && !force) return count;
        const saved = !force && (await storeGet(key));
        if (saved && Date.now() - saved.t < TTL.list) {
          set = new Set(saved.v.items);
          return (count = saved.v.n);
        }
        if (cachedOnly) return null;
        loading ||= fetchAll(onProgress)
          .then((res) => {
            if (!res) throw new Error(`No ${name} found`);
            set = res.s;
            count = res.n;
            storeSet(key, { items: [...set], n: count });
            return count;
          })
          .finally(() => (loading = null));
        return loading;
      },
    };
  }

  LIT.connections = personList({ key: 'connections', name: 'connections list', urls: CONNECTION_URLS, pageSize: 80 });
  LIT.sentInvites = personList({ key: 'sentInvites', name: 'sent invitations', urls: SENT_URLS, pageSize: 100, allowEmpty: true });

  // ---------- diagnostics (popup "Test on this tab") ----------

  LIT.selfTest = async () => {
    const out = [(csrf() ? '✅' : '❌') + ' Session cookie ' + (csrf() ? 'found' : 'missing: are you logged in?')];
    const slug = await LIT.me();
    out.push((slug ? '✅' : '❌') + ' Own profile: ' + (slug || 'not found'));
    if (!slug) return out;

    const check = async (label, fn) => {
      try {
        const [ok, msg] = await fn();
        out.push(`${ok ? '✅' : '❌'} ${label}: ${msg}`);
      } catch (e) {
        out.push(`❌ ${label}: ${e.message}`);
      }
    };
    for (const deco of FULL_PROFILE)
      await check('profile ' + deco, async () => {
        const p = parseProfile(objects(await get(profileUrl(slug, deco), true)), slug);
        return [p.positions.length + p.education.length > 0, `${p.positions.length} jobs, ${p.education.length} schools`];
      });
    for (const deco of TOPCARD)
      await check('network ' + deco, async () => {
        const r = parseNetwork(objects(await get(profileUrl(slug, deco), true)), slug);
        return [r.followers != null, `${r.followers} followers, ${r.distance}`];
      });
    const others = async (url) => peopleIn(await get(url(0, 10), true)).filter((p) => p.publicIdentifier.toLowerCase() !== slug).length;
    for (const [i, url] of CONNECTION_URLS.entries())
      await check(`connections list ${i + 1}`, async () => {
        const n = await others(url);
        return [n > 0, `${n} on first page`];
      });
    for (const [i, url] of SENT_URLS.entries()) await check(`sent invitations ${i + 1}`, async () => [true, `${await others(url)} on first page`]);
    return out;
  };
})();
