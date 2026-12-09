// ─────────────────────────────────────────────────────────────────────────────
// The "Collections" links in the menus and footers. The collection page is only on the website while the team has
// it open (admin app: Adverts & collections) or a collection flyer is up — collection_page_open() in the database
// (0036_collection_page.sql). Links carry data-col-link and stay hidden until the page is open. The last answer is
// remembered so a returning visitor's menu doesn't jump; the live answer follows a moment later.
// Loaded in <head> (not deferred) so the links are hidden before the page is drawn.
// ─────────────────────────────────────────────────────────────────────────────
(() => {
  const SUPABASE_URL = 'https://efzmisktbzjjpwzfloka.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_uBiVOnVTOGhE-nZBM4P7ig_YtnbWHVw';
  const KEY = 'jt_col_open';
  const html = document.documentElement;

  const st = document.createElement('style');
  st.textContent = 'html:not(.jt-col-open) [data-col-link] { display: none !important; }';
  document.head.appendChild(st);

  let ls = null;
  try { ls = window.localStorage; } catch (_) { /* private mode */ }
  const remember = (open) => { try { if (ls) ls.setItem(KEY, open ? '1' : '0'); } catch (_) { /* ignore */ } };
  let cached = null;
  try { cached = ls ? ls.getItem(KEY) : null; } catch (_) { /* ignore */ }

  const set = (open) => {
    html.classList.toggle('jt-col-open', !!open);
    remember(!!open);
    document.dispatchEvent(new CustomEvent('jt:collections', { detail: { open: !!open } }));
  };
  if (cached === '1') html.classList.add('jt-col-open');

  // The collection page tells us too (it already asked the database) — no second call there.
  window.JTCollections = { set };
  if (/^\/collections(\.html)?\/?$/.test(location.pathname)) return;

  fetch(`${SUPABASE_URL}/rest/v1/rpc/collection_page_open`, {
    method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: '{}',
  })
    // 404 = a database from before the switch existed, when the page was always on.
    .then((r) => (r.ok ? r.json() : r.status === 404 ? true : null))
    .then((open) => { if (typeof open === 'boolean') set(open); })
    .catch(() => { /* offline: keep what we had */ });
})();
