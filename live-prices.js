// Live prices and departures for the Questions page (/faq) and the route pages (/shipping-to-…).
// Same public data as the booking page (get_public_rates, get_public_schedule). The page already has the prices
// written in (from when it was made), so if this can't reach the backend nothing changes and nothing breaks.
//   <span data-rate="UKGAM">£9.99 per kg</span>          → today's price per kilo, or "On request"
//   <span data-fee="UKGAM">£17</span> inside [data-fee-row="UKGAM"] → door delivery fee; the row hides when there is none
//   <div data-deps="UKGAM,SEA-UKGAM"></div>              → the next departures of those routes, each linking to /book?d=…
(() => {
  const SUPABASE_URL = 'https://efzmisktbzjjpwzfloka.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_uBiVOnVTOGhE-nZBM4P7ig_YtnbWHVw';

  const rpc = (name) => fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: '{}',
  }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${name} ${r.status}`))));

  const money = (v, cur = 'GBP') => {
    try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: cur, maximumFractionDigits: 2 }).format(v); }
    catch (_) { return `${cur} ${Number(v).toFixed(2)}`; }
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = (iso) => {
    if (!iso) return '';
    const d = new Date(`${iso}T12:00:00Z`);
    return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  };

  const rateEls = document.querySelectorAll('[data-rate]');
  const feeRows = document.querySelectorAll('[data-fee-row]');
  const depLists = document.querySelectorAll('[data-deps]');

  if (rateEls.length || feeRows.length) {
    rpc('get_public_rates').then((routes) => {
      if (!Array.isArray(routes) || !routes.length) return;
      const byCode = new Map(routes.map((r) => [String(r.code).toUpperCase(), r]));
      rateEls.forEach((el) => {
        const r = byCode.get(el.dataset.rate.toUpperCase());
        if (!r) return;
        el.textContent = Number(r.rate) > 0 ? `${money(Number(r.rate), r.currency)} per kg` : 'On request';
      });
      feeRows.forEach((row) => {
        const r = byCode.get(row.dataset.feeRow.toUpperCase());
        if (!r) return;
        const fee = Number(r.delivery_fee);
        row.hidden = !(fee > 0);
        if (fee > 0) row.querySelectorAll('[data-fee]').forEach((el) => { el.textContent = money(fee, r.currency); });
      });
    }).catch(() => { /* keep the prices written in the page */ });
  }

  if (depLists.length) {
    rpc('get_public_schedule').then((deps) => {
      if (!Array.isArray(deps)) return;
      depLists.forEach((box) => {
        const codes = box.dataset.deps.toUpperCase().split(',').map((c) => c.trim());
        const list = deps
          .filter((d) => codes.includes(String(d.route_code).toUpperCase()))
          .sort((a, b) => String(a.departure_date || a.cut_off).localeCompare(String(b.departure_date || b.cut_off)))
          .slice(0, 4);
        if (!list.length) return;   // the page's own "no dates listed" line stays
        box.innerHTML = list.map((d) => {
          const air = d.mode === 'air';
          const price = Number(d.rate_per_kg) > 0 ? `${money(Number(d.rate_per_kg), d.currency)} per kg` : 'Price on request';
          const arrive = d.expected_arrival ? ` · arrives around ${esc(day(d.expected_arrival))}` : '';
          return `<a class="dep-row" href="/book?d=${encodeURIComponent(d.id)}">
            <span class="dep-ico" aria-hidden="true">${air
              ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>'
              : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1 .6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M19.4 17.5 21 11H3l1.6 6.5"/><path d="M12 11V3l7 8"/></svg>'}</span>
            <span class="dep-txt"><b>${esc(d.route_label)} · ${air ? 'Air freight' : 'Sea container'}</b>
              <small>Leaves ${esc(day(d.departure_date || d.cut_off))}${arrive} · ${esc(price)}</small></span>
            <svg class="dep-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
          </a>`;
        }).join('');
      });
    }).catch(() => { /* keep the "no dates listed" line */ });
  }
})();
