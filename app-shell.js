// ─────────────────────────────────────────────────────────────────────────────
// Runs on every page (before adverts.js).
//
// 1. window.JTSaved — "My shipments": the references this phone booked, ordered or saved (JT-, MG-, INV-),
//    with the phone number they were booked with when this phone knows it. Kept on the phone only:
//    localStorage, and inside the phone app also the app's own storage (Capacitor Preferences), so the
//    list survives the phone clearing website data. Shown on /track (book.html).
//
// 2. Only inside the Jallow Transporters phone app (the "JT customer app" repo, Capacitor): a menu bar at
//    the bottom (Home, Book, Track, Shop), room for the phone's status bar and home bar, white status-bar
//    text over the navy top bar, and the floating buttons moved above the menu. The normal website is
//    unchanged.
// ─────────────────────────────────────────────────────────────────────────────
(() => {
  const KEY = 'jt_my_shipments';
  const MAX = 20;
  const cap = window.Capacitor;
  const inApp = !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
  const hasNative = (name) => inApp && Array.isArray(cap.PluginHeaders) && cap.PluginHeaders.some((h) => h && h.name === name);
  const native = (plugin, method, opts) => (hasNative(plugin) && typeof cap.nativePromise === 'function'
    ? Promise.resolve().then(() => cap.nativePromise(plugin, method, opts || {}))
    : Promise.reject(new Error('not available')));

  // ─────────────────────────── My shipments ───────────────────────────
  const ls = (() => { try { return window.localStorage; } catch (_) { return null; } })();
  const norm = (r) => String(r == null ? '' : r).trim().toUpperCase();
  const valid = (r) => /^(JT|MG|INV)-[A-Z0-9]{6}$/.test(r);
  const clean = (v) => (Array.isArray(v) ? v : [])
    .filter((x) => x && valid(norm(x.ref)))
    .map((x) => ({ ref: norm(x.ref), phone: x.phone ? String(x.phone).slice(0, 32) : null, at: Number(x.at) || 0 }));
  const parse = (s) => { try { return clean(JSON.parse(s || '[]')); } catch (_) { return []; } };
  // Newest first, one entry per reference (keeping a phone number if either copy has one).
  function merge(...lists) {
    const by = new Map();
    for (const x of lists.flat()) {
      const had = by.get(x.ref);
      by.set(x.ref, had ? { ref: x.ref, phone: had.phone || x.phone, at: Math.max(had.at, x.at) } : { ...x });
    }
    return [...by.values()].sort((a, b) => b.at - a.at).slice(0, MAX);
  }
  const read = () => parse(ls && (() => { try { return ls.getItem(KEY); } catch (_) { return null; } })());
  function write(list) {
    const s = JSON.stringify(merge(list));
    try { if (ls) ls.setItem(KEY, s); } catch (_) { /* private mode */ }
    native('Preferences', 'set', { key: KEY, value: s }).catch(() => {});
  }
  const listeners = new Set();
  const emit = () => { const l = read(); listeners.forEach((fn) => { try { fn(l); } catch (_) { /* a page bug must not break the rest */ } }); };

  // This phone's own last booking and shop order count as saved (they were stored before My shipments existed).
  function legacy() {
    const out = [];
    for (const k of ['jt_last_booking', 'jt_gems_last']) {
      try {
        const v = JSON.parse((ls && ls.getItem(k)) || 'null');
        if (v && valid(norm(v.ref))) out.push({ ref: norm(v.ref), phone: v.phone ? String(v.phone) : null, at: 1 });
      } catch (_) { /* ignore */ }
    }
    return out;
  }

  const ready = (async () => {
    let fromApp = [];
    try { const r = await native('Preferences', 'get', { key: KEY }); fromApp = parse(r && r.value); } catch (_) { /* not in the app */ }
    let imported = false;
    try { imported = !!(ls && ls.getItem('jt_my_imported')); } catch (_) { /* ignore */ }
    const list = merge(read(), fromApp, imported ? [] : legacy());
    write(list);
    try { if (ls) ls.setItem('jt_my_imported', '1'); } catch (_) { /* ignore */ }
    return list;
  })();

  window.JTSaved = {
    inApp,
    ready,
    list: read,
    has: (ref) => read().some((x) => x.ref === norm(ref)),
    valid: (ref) => valid(norm(ref)),
    add(ref, phone) {
      ref = norm(ref);
      if (!valid(ref)) return false;
      const list = read();
      const had = list.find((x) => x.ref === ref);
      if (had) { if (phone && !had.phone) had.phone = String(phone).slice(0, 32); }
      else list.unshift({ ref, phone: phone ? String(phone).slice(0, 32) : null, at: Date.now() });
      write(list); emit();
      return true;
    },
    // Put back exactly as it was (Undo after removing).
    restore(item) { if (item && valid(norm(item.ref))) { write([...read(), clean([item])[0]]); emit(); } },
    remove(ref) {
      ref = norm(ref);
      const list = read();
      const gone = list.find((x) => x.ref === ref) || null;
      if (gone) { write(list.filter((x) => x.ref !== ref)); emit(); }
      return gone;
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };

  // ─────────────────────────── Shipment notifications (phone app only) ───────────────────────────
  // window.JTPush: available() / state() → 'granted' | 'prompt' | 'denied' | 'unavailable' / enable().
  // With notifications on, the phone's push token and its My shipments list go to the database
  // (app_push_sync, migration 0028); the team's changes then send "confirmed / left / arrived / ready" to it.
  const SUPABASE_URL = 'https://efzmisktbzjjpwzfloka.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_uBiVOnVTOGhE-nZBM4P7ig_YtnbWHVw';
  const SITE = 'https://www.jallowtransporters.com/';
  const pushOk = inApp && hasNative('PushNotifications') && typeof cap.addListener === 'function';
  const platform = pushOk && typeof cap.getPlatform === 'function' ? cap.getPlatform() : '';
  const toState = (r) => { const v = r && r.receive; return v === 'granted' ? 'granted' : v === 'denied' ? 'denied' : v ? 'prompt' : 'unavailable'; };
  let pushToken = null;
  let syncTimer = null;
  const pushListeners = new Set();
  const pushEmit = () => pushListeners.forEach((fn) => { try { fn(); } catch (_) { /* page bug */ } });

  async function pushState() {
    if (!pushOk) return 'unavailable';
    try { return toState(await native('PushNotifications', 'checkPermissions')); } catch (_) { return 'unavailable'; }
  }
  // Tell the database what this phone follows — only when the token or the list changed (or once a day).
  async function syncFollows() {
    if (!pushToken || (platform !== 'android' && platform !== 'ios')) return;
    const refs = read().map((x) => x.ref).slice(0, 20);
    const sig = pushToken + '|' + refs.join(',');
    let last = null;
    try { last = JSON.parse((ls && ls.getItem('jt_push_synced')) || 'null'); } catch (_) { /* ignore */ }
    if (last && last.sig === sig && Date.now() - last.at < 24 * 3600 * 1000) return;
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/app_push_sync`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_token: pushToken, p_platform: platform, p_refs: refs }),
      });
      const j = r.ok ? await r.json() : null;
      if (j && j.ok) { try { if (ls) ls.setItem('jt_push_synced', JSON.stringify({ sig, at: Date.now() })); } catch (_) { /* ignore */ } }
    } catch (_) { /* offline: tried again on the next change or visit */ }
  }
  const scheduleSync = () => { clearTimeout(syncTimer); syncTimer = setTimeout(syncFollows, 700); };
  async function startPush(ask) {
    let st = await pushState();
    if (st === 'prompt' && ask) {
      try { st = toState(await native('PushNotifications', 'requestPermissions')); } catch (_) { /* ignore */ }
    }
    if (st === 'granted') {
      if (platform === 'android') {
        await native('PushNotifications', 'createChannel', {
          id: 'shipments', name: 'Shipment updates', description: 'When your booking is confirmed, leaves and arrives',
          importance: 4, visibility: 1, vibration: true,
        }).catch(() => {});
      }
      await native('PushNotifications', 'register').catch(() => {});
    }
    pushEmit();
    return st;
  }
  if (pushOk) {
    cap.addListener('PushNotifications', 'registration', (t) => { if (t && t.value) { pushToken = String(t.value); scheduleSync(); } });
    cap.addListener('PushNotifications', 'registrationError', () => { /* no token: nothing to sync */ });
    // Tapped a notification → its tracking page (only our own site's addresses).
    cap.addListener('PushNotifications', 'pushNotificationActionPerformed', (a) => {
      const url = a && a.notification && a.notification.data && a.notification.data.url;
      if (typeof url === 'string' && url.startsWith(SITE)) location.href = url;
    });
    // Arrived while the app is open: the phone shows it itself (capacitor.config presentationOptions);
    // the Track page refreshes that shipment's line ('jt-push' event).
    cap.addListener('PushNotifications', 'pushNotificationReceived', (n) => {
      try { window.dispatchEvent(new CustomEvent('jt-push', { detail: n })); } catch (_) { /* ignore */ }
    });
    // Already allowed: register on every start (the token can change), and keep the list in step.
    ready.then(() => pushState()).then((st) => { if (st === 'granted') startPush(false); });
    listeners.add(scheduleSync);
  }
  window.JTPush = {
    available: () => pushOk,
    state: pushState,
    enable: () => startPush(true),
    onChange(fn) { pushListeners.add(fn); return () => pushListeners.delete(fn); },
  };

  if (!inApp) return;

  // ─────────────────────────── Phone app only ───────────────────────────
  const root = document.documentElement;
  root.classList.add('jt-app');
  const os = typeof cap.getPlatform === 'function' ? cap.getPlatform() : '';
  // iPhone: the page runs edge to edge so env(safe-area-inset-*) is filled in; the CSS below keeps clear of the
  // status bar, the notch and the home bar.
  // Android: never. The page always sits between the phone's bars and gets 0 for them. With viewport-fit=cover,
  // Capacitor 8 (app 1.0) re-decided this on every page load, and on Android 14 and older with a new WebView it
  // added the bars' sizes on top of Android's own room: an empty navy band at the top, an empty white band above
  // the bottom menu, and the page jumping after every tap on the menu (December 2026). App 1.1+ ("JTApp/2" in the
  // user agent) also places the page itself and paints navy behind the status bar (MainActivity.java).
  if (os === 'android') root.classList.add('jt-android');
  const vp = document.querySelector('meta[name="viewport"]');
  if (os === 'ios' && vp && !/viewport-fit/.test(vp.content)) vp.content += ', viewport-fit=cover';
  const nativeBars = os === 'android' && /JTApp\/\d+/.test(navigator.userAgent);
  // Status-bar icon colour depends on what is behind them: white icons ('DARK' style) on navy, dark icons ('LIGHT')
  // on white. iPhone: our navy strip is under the status bar. Android app 1.1+: the app paints navy there.
  // Android app 1.0: the app's white background is there (the strip is 0px tall). The bottom bar always sits on
  // white (the menu bar or the app background) → dark icons.
  let lastStyle = '';
  function styleBars() {
    const strip = document.querySelector('.jt-status');
    const style = nativeBars || (strip && strip.getBoundingClientRect().height > 0) ? 'DARK' : 'LIGHT';
    if (style === lastStyle) return;
    lastStyle = style;
    native('SystemBars', 'setStyle', { style, bar: 'StatusBar' }).catch(() => {});
    native('SystemBars', 'setStyle', { style: 'LIGHT', bar: 'NavigationBar' }).catch(() => {});
  }

  const css = `
  :root.jt-app {
    --jt-st: max(env(safe-area-inset-top, 0px), var(--safe-area-inset-top, 0px));
    --jt-sb: max(env(safe-area-inset-bottom, 0px), var(--safe-area-inset-bottom, 0px));
    --jt-bar: 60px;
  }
  /* Android: the page always sits between the bars (see above), so no room for them — written as plain 0, which
     old WebViews without max() (before Chrome 79) also understand. */
  :root.jt-app.jt-android { --jt-st: 0px; --jt-sb: 0px; }
  .jt-app body { padding-top: var(--jt-st); padding-bottom: calc(var(--jt-bar) + var(--jt-sb)); }
  /* The phone number and social links stay pinned at the top in the app (on the website they scroll away),
     with the menu bar pinned right under them. --jt-tb / --jt-nav are their measured heights. */
  .jt-app #top-bar { position: sticky; top: var(--jt-st); }
  /* On the website the logo bar slides in from above once, when you arrive. In the app every tap on the bottom
     menu loads a page, so it looked like the top of the app jumped on every tap: here it simply stays put. */
  .jt-app .nav-anim { animation: none; opacity: 1; transform: none; }
  .jt-app .nav-bar { top: calc(var(--jt-st) + var(--jt-tb, 0px)); }
  :root.jt-app { scroll-padding-top: calc(var(--jt-st) + var(--jt-tb, 0px) + var(--jt-nav, 72px) + 12px); }
  .jt-app .terms-section, .jt-app .policy section { scroll-margin-top: 0; }
  .jt-app .shopbar { top: calc(var(--jt-st) + var(--jt-tb, 0px) + var(--navh, 78px)); }
  .jt-app .lg\\:top-28 { top: calc(var(--jt-st) + var(--jt-tb, 0px) + var(--jt-nav, 72px) + 16px); }
  .jt-status { position: fixed; top: 0; left: 0; right: 0; height: var(--jt-st); background: #0A1E4A; z-index: 9996; pointer-events: none; }
  /* The ☰ menu card sits below the status bar and stops above the bottom menu. */
  .jt-app .mobile-menu { top: calc(12px + var(--jt-st)); max-height: calc(100vh - var(--jt-st) - var(--jt-bar) - var(--jt-sb) - 24px); }
  /* The bottom menu already has Home, Book, Track and Shop, so the ☰ menu keeps the other pages. */
  .jt-app #mobile-menu .mm-links > a[href="/"], .jt-app #mobile-menu .mm-links > a[href="/book.html"],
  .jt-app #mobile-menu .mm-links > a[href="/track"], .jt-app #mobile-menu .mm-links > a[href="/shop.html"] { display: none; }
  .jt-app .nav-book { display: none; }
  .jt-app [data-app-hide] { display: none !important; }  /* "Get the JT app" links: already in the app */
  .jt-app .wa-btn { bottom: calc(var(--jt-bar) + var(--jt-sb) + 14px); }
  .jt-app .wa-popup { bottom: calc(var(--jt-bar) + var(--jt-sb) + 86px); }
  .jt-app .float-cart { bottom: calc(var(--jt-bar) + var(--jt-sb) + 14px); }
  /* While the keyboard is open (jt-kb) the bottom menu would sit right on top of it and cover the box being typed
     in, so it and the round buttons step aside until the keyboard closes. */
  .jt-app.jt-kb .jt-tabbar, .jt-app.jt-kb .wa-btn, .jt-app.jt-kb .float-cart { display: none; }
  .jt-app.jt-kb .wa-popup { bottom: 12px; }
  .jt-app .cart-panel, .jt-app .p-dialog { z-index: 9300; }
  .jt-app .cart-panel { top: var(--jt-st); padding-bottom: var(--jt-sb); }
  .jt-app .p-dialog { max-height: calc(100vh - var(--jt-st) - var(--jt-sb) - 2rem); }
  .jt-tabbar {
    position: fixed; left: 0; right: 0; bottom: 0; z-index: 9200;
    height: calc(var(--jt-bar) + var(--jt-sb)); padding: 0 6px var(--jt-sb);
    display: grid; grid-template-columns: repeat(4, 1fr);
    background: rgba(255, 255, 255, 0.97); -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px);
    border-top: 1px solid #ECE6DC;
    box-shadow: 0 -1px 2px rgba(10, 30, 74, 0.04), 0 -10px 28px -14px rgba(10, 30, 74, 0.16);
    font-family: 'Manrope', system-ui, sans-serif;
  }
  .jt-tab {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
    color: #6B7280; text-decoration: none; font-size: 11px; font-weight: 700; letter-spacing: 0.01em;
    -webkit-tap-highlight-color: transparent; border-radius: 12px; margin: 5px 2px;
    transition: transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.2s ease;
  }
  .jt-tab svg { width: 23px; height: 23px; }
  .jt-tab[aria-current="page"] { color: #00A15C; }
  .jt-tab[aria-current="page"] .jt-tab-ico { background: #E4F4EC; }
  .jt-tab-ico { display: flex; align-items: center; justify-content: center; width: 52px; height: 28px; border-radius: 999px; }
  .jt-tab:hover { opacity: 0.85; }
  .jt-tab:active { transform: scale(0.92); }
  .jt-tab:focus-visible { outline: 2px solid #00A15C; outline-offset: -2px; }
  `;
  const ICO = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
    book: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    track: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    shop: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
  };
  const TABS = [
    ['home', 'Home', '/'],
    ['book', 'Book', '/book.html'],
    ['track', 'Track', '/track'],
    ['shop', 'Shop', '/shop.html'],
  ];
  const where = () => {
    const p = location.pathname.replace(/\.html$/, '').replace(/\/+$/, '') || '/';
    const tab = new URLSearchParams(location.search).get('tab');
    if (p === '/' || p === '/index') return 'home';
    if (p === '/track' || (p === '/book' && tab === 'track')) return 'track';
    if (p === '/book') return 'book';
    if (p === '/shop') return 'shop';
    return '';
  };

  // The menu must be in the very first picture of every page. Each tap on it loads a whole new page, and the phone
  // paints that page as soon as it can; until December 2026 the menu was only made once the whole page and its
  // deferred scripts (adverts.js) had loaded, so after every tap it vanished for up to a second or two and came
  // back. Now the styles go in at once (this script runs in <head>) and the menu with the page's first content.
  function addStyle() {
    if (document.getElementById('jt-app-css')) return;
    const style = document.createElement('style');
    style.id = 'jt-app-css';
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }
  function mount() {
    if (document.querySelector('.jt-tabbar') || !document.body) return;
    addStyle();
    const status = document.createElement('div');
    status.className = 'jt-status';
    const bar = document.createElement('nav');
    bar.className = 'jt-tabbar';
    bar.setAttribute('aria-label', 'App menu');
    bar.innerHTML = TABS.map(([k, label, href]) => `
      <a class="jt-tab" href="${href}" data-tab="${k}">
        <span class="jt-tab-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[k]}</svg></span>
        <span>${label}</span>
      </a>`).join('');
    document.body.append(status, bar);
    mark();
    // A tap shows at once which tab was picked (the next page takes a moment to load). The tab you are already
    // on scrolls back to the top instead of loading the page again.
    bar.addEventListener('click', (e) => {
      const a = e.target.closest('.jt-tab');
      if (!a || e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      // An open ☰ menu closes (it stays above the page otherwise, e.g. when the tab you are on scrolls to the top).
      const close = root.classList.contains('jt-menu-open') && document.getElementById('mobile-close-btn');
      if (close) close.click();
      // (Book while Departures & prices is showing still opens the booking form.)
      const sub = new URLSearchParams(location.search).get('tab');
      if (a.dataset.tab === where() && !(a.dataset.tab === 'book' && sub && sub !== 'book')) {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      bar.querySelectorAll('.jt-tab').forEach((t) => { if (t === a) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
    });
    // Coming back with the Back button can show the old page from memory: mark the right tab again.
    window.addEventListener('pageshow', mark);
    // Keyboard open = a text box has focus and the visible page is clearly shorter than it was before typing.
    const vv = window.visualViewport;
    const viewH = () => (vv ? vv.height * vv.scale : window.innerHeight);
    const typing = () => {
      const e = document.activeElement;
      if (!e) return false;
      if (e.isContentEditable || e.tagName === 'TEXTAREA' || e.tagName === 'SELECT') return true;
      return e.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset|range|color|file|image|hidden)$/i.test(e.type);
    };
    let fullH = viewH();
    const keyboard = () => {
      const on = typing();
      if (!on) fullH = viewH();
      root.classList.toggle('jt-kb', on && viewH() < fullH - 120);
    };
    window.addEventListener('resize', keyboard);
    if (vv) vv.addEventListener('resize', keyboard);
    document.addEventListener('focusin', () => setTimeout(keyboard, 60));
    document.addEventListener('focusout', () => setTimeout(keyboard, 60));
    // Heights of the pinned contact bar and menu bar (they change when fonts load or the phone rotates).
    const measure = () => {
      const tb = document.getElementById('top-bar');
      const nav = document.getElementById('navbar');
      root.style.setProperty('--jt-tb', (tb ? tb.offsetHeight : 0) + 'px');
      if (nav) root.style.setProperty('--jt-nav', nav.offsetHeight + 'px');
    };
    // (The menu is made before the rest of the page is read, so they are measured once the page is all there.)
    const watch = () => {
      measure();
      if (window.ResizeObserver) {
        const ro = new ResizeObserver(measure);
        ['top-bar', 'navbar'].forEach((id) => { const el = document.getElementById(id); if (el) ro.observe(el); });
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
    window.addEventListener('resize', measure);
    // Capacitor fills in the safe-area values a moment after load, and they change on rotation.
    styleBars();
    setTimeout(styleBars, 400);
    setTimeout(styleBars, 1500);
    window.addEventListener('resize', styleBars);
  }
  function mark() {
    const now = where();
    document.querySelectorAll('.jt-tab').forEach((a) => {
      if (a.dataset.tab === now) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  // book.html switches between Book / Departures / Track without reloading: keep the bar in step.
  for (const fn of ['pushState', 'replaceState']) {
    const orig = history[fn];
    history[fn] = function (...args) { const r = orig.apply(this, args); try { mark(); } catch (_) { /* ignore */ } return r; };
  }
  window.addEventListener('popstate', mark);
  // When to add the menu: together with the page's own first things that can be painted: the faint texture layer
  // (.grain-overlay, a background picture, first in <body>), the contact bar's first icon or the logo bar. Not
  // earlier: the phone keeps showing the previous page until the new one has something to show, and the menu alone
  // would end that too soon (a blank page with just the menu for a moment). Not later: a change seen by a
  // MutationObserver is handled before the page is next painted.
  addStyle();
  // iPhone (WebKit): the Tailwind CDN only adds classes it has not seen yet, and with the menu added this early
  // WebKit left it with an almost empty style sheet for the whole page (desktop links showing, no spacing). Found in
  // WebKit tests, December 2026; Chrome (Android) is not affected. Setting the config again makes Tailwind start
  // fresh and read the whole page, once it is all there.
  if (os === 'ios') {
    document.addEventListener('DOMContentLoaded', () => {
      try { if (window.tailwind && window.tailwind.config) window.tailwind.config = window.tailwind.config; } catch (_) { /* no Tailwind */ }
    });
  }
  const started = () => !!(document.body && (document.getElementById('navbar') || document.querySelector('.grain-overlay, #top-bar svg')));
  if (document.readyState !== 'loading' || started()) mount();
  else {
    const mo = window.MutationObserver ? new MutationObserver(() => { if (started()) { mo.disconnect(); mount(); } }) : null;
    if (mo) mo.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', () => { if (mo) mo.disconnect(); mount(); });
  }
})();
