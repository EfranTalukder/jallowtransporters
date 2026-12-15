// ─────────────────────────────────────────────────────────────────────────────
// Visit counts + problem reports for the admin app's "Insights" page (Edge Function site-pulse, migration 0035).
// No cookies and nothing saved on the visitor's device. Sends: the page, where the visit came from (the other
// site's address only), language, time zone, and clicks on Book / WhatsApp / Call; on the booking page the steps
// reached and whether the booking went through. If something breaks for a visitor (a backend call fails, a
// script doesn't load, the page's code crashes) it reports that too, so the team gets told.
// It never changes how a page works: it only watches. Team devices: open the site once with ?dontcount=1 to be
// left out of the numbers (?dontcount=0 to undo).
// ─────────────────────────────────────────────────────────────────────────────
(() => {
  if (window.JTPulse) return;
  const ENDPOINT = 'https://efzmisktbzjjpwzfloka.supabase.co/functions/v1/site-pulse';
  const realFetch = window.fetch ? window.fetch.bind(window) : null;
  const OWN_HOST = /(^|\.)jallowtransporters\.(com|co\.uk)$|^localhost$|^127\.0\.0\.1$/;

  const page = (location.pathname.replace(/\.html$/, '').replace(/\/+$/, '') || '/').replace(/^\/index$/, '/');
  const params = new URLSearchParams(location.search);

  // Team devices opt out of the numbers (problems are still reported).
  let counted = true;
  try {
    if (params.get('dontcount') === '1') localStorage.setItem('jt_dont_count', '1');
    if (params.get('dontcount') === '0') localStorage.removeItem('jt_dont_count');
    counted = localStorage.getItem('jt_dont_count') !== '1';
  } catch (_) { /* private mode */ }

  const viewId = Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4);
  let refHost = '';
  try { refHost = document.referrer ? new URL(document.referrer).hostname : ''; } catch (_) { /* bad referrer */ }
  const fromOutside = !refHost || !OWN_HOST.test(refHost.replace(/^www\./, ''));
  const cap = window.Capacitor;
  const inApp = !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (_) { /* old browser */ }
  const flags = (params.has('gclid') || params.has('gbraid') || params.has('wbraid') ? 'g' : '') + (params.has('fbclid') ? 'f' : '');

  // The country, from the website's own host (api/geo.js). Sending waits for it a moment, never long.
  let geo = '';
  const geoReady = (realFetch && location.protocol === 'https:')
    ? Promise.race([
        realFetch('/api/geo', { credentials: 'omit' }).then((r) => (r.ok ? r.json() : {})).then((d) => { geo = (d && d.c) || ''; }).catch(() => {}),
        new Promise((r) => setTimeout(r, 1500)),
      ])
    : Promise.resolve();

  const base = () => ({
    p: page, v: viewId, r: refHost, l: navigator.language || '', tz, g: geo,
    u: params.get('utm_source') || '', c: flags, app: inApp,
  });

  function post(payload) {
    const body = JSON.stringify(payload);
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain' }))) return;
    } catch (_) { /* fall back to fetch */ }
    if (!realFetch) return;
    realFetch(ENDPOINT, { method: 'POST', body, keepalive: true, mode: 'cors', credentials: 'omit', headers: { 'Content-Type': 'text/plain' } })
      .catch(() => { /* counting must never bother the visitor */ });
  }

  // Events wait a moment so a few go together; leaving the page sends what is left.
  let queue = [];
  let problems = [];
  let timer = null;
  let geoDone = false;
  geoReady.then(() => { geoDone = true; });
  function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!queue.length && !problems.length) return;
    post({ ...base(), e: queue.splice(0), x: problems.splice(0) });
  }
  // Waits for the country first, except when the page is being left (then it goes straight away).
  function soon(ms) { if (!timer) timer = setTimeout(() => { if (geoDone) flush(); else geoReady.then(flush); }, ms); }

  function event(k, n, extra) {
    if (!counted) return;
    queue.push(Object.assign({ k, n }, extra || {}));
    soon(k === 'done' ? 50 : 1500);
  }

  const reported = new Set();
  let reportCount = 0;
  function problem(p) {
    const key = JSON.stringify([p.t, p.n || p.u || p.m]);
    if (reported.has(key) || reportCount >= 5) return;
    reported.add(key);
    reportCount++;
    problems.push(p);
    soon(400);
  }

  // ─── Page view ───
  if (counted) queue.push({ k: 'view', entry: fromOutside });
  soon(300);

  // ─── Time on the page (visible time only) ───
  let shownSince = document.visibilityState === 'visible' ? Date.now() : 0;
  let shownMs = 0;
  let engagedSent = false;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { shownSince = Date.now(); return; }
    if (shownSince) { shownMs += Date.now() - shownSince; shownSince = 0; }
    if (!engagedSent && shownMs >= 1000 && counted) { engagedSent = true; queue.push({ k: 'engaged', s: Math.round(shownMs / 1000) }); }
    flush();
  });
  addEventListener('pagehide', () => {
    if (shownSince) { shownMs += Date.now() - shownSince; shownSince = 0; }
    if (!engagedSent && shownMs >= 1000 && counted) { engagedSent = true; queue.push({ k: 'engaged', s: Math.round(shownMs / 1000) }); }
    flush();
  });

  // ─── Clicks that matter ───
  function clickName(a) {
    const href = a.getAttribute('href') || '';
    if (/^tel:/i.test(href)) return 'call';
    if (/^mailto:/i.test(href)) return 'email';
    if (/^whatsapp:|(^|\/\/)(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|web\.whatsapp\.com)/i.test(href)) return 'whatsapp';
    let u;
    try { u = new URL(href, location.href); } catch (_) { return null; }
    if (/(^|\.)facebook\.com$|(^|\.)fb\.com$/i.test(u.hostname)) return 'facebook';
    if (/(^|\.)instagram\.com$/i.test(u.hostname)) return 'instagram';
    if (/(^|\.)tiktok\.com$/i.test(u.hostname)) return 'tiktok';
    if (u.origin !== location.origin) return null;
    const path = u.pathname.replace(/\.html$/, '').replace(/\/+$/, '');
    if (path === '/track' || (path === '/book' && u.searchParams.get('tab') === 'track')) return 'track';
    if (path === '/book') return 'book';
    if (path === '/shop') return 'shop';
    return null;
  }
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    const n = clickName(a);
    if (n) { event('click', n); if (n !== 'book' && n !== 'track' && n !== 'shop') flush(); }
  }, true);

  // ─── Booking page: started the form ───
  let started = false;
  const onForm = (e) => {
    if (started || !e.target || !e.target.closest) return;
    if (!e.target.closest('#bookForm')) return;
    started = true;
    event('step', 'start');
  };
  document.addEventListener('pointerdown', onForm, true);
  document.addEventListener('focusin', onForm, true);

  const stepsSent = new Set();
  function step(n) {
    const s = String(n);
    if (!['2', '3', '4'].includes(s) || stepsSent.has(s)) return;
    stepsSent.add(s);
    event('step', s);
  }

  // ─── Backend calls: did they work? (only watches; the page gets the very same answer) ───
  function callName(url) {
    const m = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(url) || /\/functions\/v1\/([a-z-]+)/.exec(url);
    if (m) return m[1];
    if (/\/storage\/v1\//.test(url)) return 'storage';
    return null;
  }
  let lastTracked = 0;
  if (realFetch) {
    window.fetch = function (input, init) {
      const p = realFetch(input, init);
      try {
        const url = typeof input === 'string' ? input : (input && input.url) || String(input);
        if (url.indexOf('supabase.co') !== -1 && url.indexOf(ENDPOINT) === -1) {
          const name = callName(url);
          if (name) {
            p.then((res) => {
              if (res.ok) {
                if (name === 'public-booking' || name === 'shop-order' || name === 'track_reference') {
                  res.clone().json().then((d) => {
                    if (name === 'track_reference') {
                      // One search can ask several times (ways of writing the phone): count it once.
                      if (d && d.found && Date.now() - lastTracked > 8000) { lastTracked = Date.now(); event('done', 'tracked'); }
                      return;
                    }
                    if (d && d.ok) event('done', name === 'public-booking' ? 'booked' : 'ordered');
                  }).catch(() => {});
                }
              } else {
                problem({ t: 'api', n: name, s: res.status });
              }
            }, () => {
              // The visitor's own connection (offline, or the request was cut off).
              if (navigator.onLine !== false) problem({ t: 'api', n: name, s: 0 });
            });
          }
        }
      } catch (_) { /* never get in the way */ }
      return p;
    };
  }

  // ─── Files that didn't load, and the page's own code crashing ───
  let fileMissing = false;
  const noQuery = (u) => String(u).split('#')[0].split('?')[0];
  addEventListener('error', (e) => {
    try {
      const el = e.target;
      if (el && el !== window && (el.tagName === 'SCRIPT' || (el.tagName === 'LINK' && /stylesheet/i.test(el.rel)))) {
        const url = el.src || el.href || '';
        let host = '';
        try { host = new URL(url, location.href).hostname; } catch (_) { return; }
        const g = el.tagName === 'SCRIPT' ? 'script' : 'style';
        if (OWN_HOST.test(host.replace(/^www\./, ''))) {
          fileMissing = true;
          // Our own file: ask the server once more. Only a real answer (404, 500…) means the file is missing; if the
          // file comes back fine, or the request can't get through at all, it was the visitor's internet or browser
          // (an ad blocker, a crypto-wallet browser), which the website can't fix.
          if (!realFetch) { problem({ t: 'res', u: noQuery(url), g }); return; }
          realFetch(noQuery(url), { cache: 'no-store', credentials: 'omit' })
            .then((r) => { if (!r.ok) problem({ t: 'res', u: noQuery(url), g, s: r.status }); }, () => {});
        } else if (host === 'cdn.tailwindcss.com') {
          fileMissing = true;
          problem({ t: 'res', u: noQuery(url), g });
        }
        return;
      }
      if (!(e instanceof ErrorEvent)) return;
      const file = e.filename || '';
      // Only our own code: browser add-ons and other sites' scripts are not our problem.
      if (file && !(file.indexOf(location.origin) === 0)) return;
      if (!file && !e.error) return;
      // Code a browser slips into the page (wallet browsers, add-ons) is reported against the page itself, on
      // line 1. Ours never is: line 1 of every page is <!DOCTYPE html>.
      if (file && (e.lineno || 0) <= 1 && noQuery(file) === noQuery(location.href)) return;
      const msg = String((e.error && e.error.message) || e.message || '');
      if (!msg || /^Script error/i.test(msg) || /ResizeObserver loop/i.test(msg)) return;
      if (/\b(ethereum|web3|solana|tronWeb|phantom)\b/i.test(msg)) return;   // crypto-wallet browsers
      // "X is not defined" right after one of our files failed to load is that same failure, already handled above.
      if (fileMissing && /is not defined|Can't find variable/i.test(msg)) return;
      problem({ t: 'js', m: msg.slice(0, 300), f: file.replace(location.origin, ''), l: e.lineno || 0 });
    } catch (_) { /* never get in the way */ }
  }, true);
  addEventListener('unhandledrejection', (e) => {
    try {
      const r = e.reason;
      const stack = String((r && r.stack) || '');
      if (!stack || stack.indexOf(location.origin) === -1) return;
      if (r && (r.network || r.status)) return;   // already shown to the visitor (no connection / server answer)
      const m = /\((https?:[^)]+?):(\d+):\d+\)|@(https?:[^\s]+?):(\d+):\d+/.exec(stack);
      problem({ t: 'js', m: String(r.message || r).slice(0, 300), f: m ? (m[1] || m[3]).replace(location.origin, '') : '', l: m ? Number(m[2] || m[4]) : 0 });
    } catch (_) { /* never get in the way */ }
  });

  window.JTPulse = { step, event: (k, n) => event(k, n) };
})();
