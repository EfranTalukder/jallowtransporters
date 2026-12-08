// The visitor's country (two letters), from Vercel's own location headers — for the admin app's Insights page
// (pulse.js asks once and sends it with the visit). Nothing is saved; the browser may reuse the answer for 30 min.
export const config = { runtime: 'edge' };

export default function handler(request) {
  const c = (request.headers.get('x-vercel-ip-country') || '').toUpperCase();
  return new Response(JSON.stringify({ c: /^[A-Z]{2}$/.test(c) && c !== 'XX' ? c : null }), {
    headers: { 'content-type': 'application/json', 'cache-control': 'private, max-age=1800' },
  });
}
