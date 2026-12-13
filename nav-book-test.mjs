import puppeteer from 'puppeteer';
import { existsSync, mkdirSync } from 'fs';
const chromePath = ['C:/Users/Efran/.cache/puppeteer/chrome/win64-127.0.6533.88/chrome-win64/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Users/Efran/.cache/puppeteer/chrome/win64-146.0.7680.153/chrome-win64/chrome.exe','C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const out = 'temporary screenshots/nav-book'; mkdirSync(out, { recursive: true });
const b = await puppeteer.launch({ executablePath: chromePath });
const pages = ['/', '/book.html', '/track', '/shop.html', '/about.html', '/contact.html', '/collections', '/privacy.html', '/terms.html'];
let fails = 0; const bad = (m) => { fails++; console.log('FAIL', m); };
for (const w of [320, 360, 390, 430, 767, 768, 1280]) {
  for (const path of pages) {
    const p = await b.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.setViewport({ width: w, height: 800, deviceScaleFactor: 2, isMobile: w < 768, hasTouch: w < 768 });
    await p.goto('http://localhost:3012' + path, { waitUntil: 'networkidle2' });
    await new Promise((r) => setTimeout(r, 900));
    const r = await p.evaluate(() => {
      const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height, shown: getComputedStyle(el).display !== 'none' && r.width > 0 }; };
      return { book: box(document.querySelector('.nav-book')), ham: box(document.getElementById('hamburger')), logo: box(document.querySelector('#navbar .nav-logo')), sw: document.documentElement.scrollWidth, iw: innerWidth };
    });
    if (errs.length) bad(`${w} ${path} pageerror ${errs}`);
    if (r.sw > r.iw) bad(`${w} ${path} sideways scroll ${r.sw}`);
    if (w < 768) {
      if (!r.book?.shown) bad(`${w} ${path} no Book button`);
      else {
        if (Math.abs(r.book.t - r.ham.t) > 0.5 || Math.abs(r.book.h - r.ham.h) > 0.5) bad(`${w} ${path} not lined up ${JSON.stringify([r.book, r.ham])}`);
        if (Math.abs(r.ham.l - r.book.r - 10) > 0.5) bad(`${w} ${path} gap ${r.ham.l - r.book.r}`);
        if (r.book.l < r.logo.r + 12) bad(`${w} ${path} too close to logo`);
      }
      if (path === '/' && w === 390) {
        await p.screenshot({ path: `${out}/home-390.png`, clip: { x: 0, y: 0, width: 390, height: 160 } });
        if (await p.$('.jt-ad-backdrop')) { await p.keyboard.press('Escape'); await new Promise((r) => setTimeout(r, 600)); }
        const hit = await p.evaluate(() => { const r = document.querySelector('.nav-book').getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e.closest('.nav-book') ? 'ok' : e.outerHTML.slice(0, 160); });
        if (hit !== 'ok') bad('something covers the Book button: ' + hit);
        await Promise.all([p.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 8000 }).catch(() => {}), p.tap('.nav-book')]);
        if (!p.url().endsWith('/book.html')) bad('tap did not open /book.html: ' + p.url());
      }
      if (path === '/shop.html' && w === 320) await p.screenshot({ path: `${out}/shop-320.png`, clip: { x: 0, y: 0, width: 320, height: 160 } });
    } else if (r.book?.shown) bad(`${w} ${path} Book button shows on desktop`);
    await p.close();
  }
}
// In the app (Capacitor present) the button is hidden: the bottom menu has Book.
const p = await b.newPage();
await p.setViewport({ width: 390, height: 800, isMobile: true, hasTouch: true });
await p.evaluateOnNewDocument(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {} }; });
await p.goto('http://localhost:3012/', { waitUntil: 'networkidle2' });
const inApp = await p.evaluate(() => ({ app: document.documentElement.classList.contains('jt-app'), d: getComputedStyle(document.querySelector('.nav-book')).display }));
if (!inApp.app) bad('fake app did not get jt-app'); else if (inApp.d !== 'none') bad('Book button shows in the app');
console.log('app check', inApp);
await b.close();
console.log(fails ? fails + ' failures' : 'all passed');
