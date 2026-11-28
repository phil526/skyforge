// Usage: node wsshots.mjs outdir [w h] — workshop: idle, part fitted by the arms (fetch, carry, weld, scan),
// helmet close-up, paint sweep, show-off turntable. Game time is stepped with __sf.sim so slow GPUs still line up.
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] || '.'; const W = +process.argv[3] || 1180, H = +process.argv[4] || 820;
const touch = process.argv[5] === 'touch';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await (await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch })).newPage();
const errs = [];
p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await p.goto('http://localhost:8765/?test', { waitUntil: 'load' });
await p.waitForFunction(() => window.__sf, null, { timeout: 90000 });
await p.evaluate(() => window.__sf.startGame());
const sim = async (s) => { await p.evaluate((s) => window.__sf.sim(s), s); await p.waitForTimeout(400); };
const shot = async (n) => p.screenshot({ path: `${out}/${n}.png` });
await sim(2); await shot('w1-idle');
await p.evaluate(() => { window.__sf.selectTab(2); window.__sf.applyPart('chest', 'bulwark'); });
for (const [s, n] of [[0.25, 'a-fetch'], [0.6, 'b-carry'], [0.4, 'c-weld'], [0.5, 'd-scan'], [1.2, 'e-done']]) { await sim(s); await shot('w2-fit-' + n); }
await p.evaluate(() => { window.__sf.selectTab(1); window.__sf.applyPart('helmet', 'titan'); });
await sim(1.3); await shot('w3-helmet-weld');
await sim(2.5); await shot('w3-helmet');
await p.evaluate(() => { window.__sf.selectTab(9); window.__sf.applyPart('paint', 'ocean'); });
await sim(0.6); await shot('w4-paint-mid');
await sim(2.5); await shot('w5-paint-done');
await p.evaluate(() => window.__sf.ws().setShowOff(true));
await sim(2.5); await shot('w6-showoff');
await sim(3); await shot('w7-showoff2');
await p.evaluate(() => window.__sf.ws().setShowOff(false));
await p.evaluate(() => window.__sf.selectTab(0));
await sim(30); await shot('w8-rivet-dock');
console.log('rivet after 30s idle:', await p.evaluate(() => { const w = window.__sf.ws(); const r = w.rivet; const q = w.helperObj.position; return r.currentMood + ' at ' + [q.x, q.y, q.z].map((v) => v.toFixed(2)).join(','); }));
const fps = await p.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(n / 2); }; requestAnimationFrame(f); }));
const info = await p.evaluate(() => { const r = window.__sf.renderer; r.info.autoReset = false; r.info.reset(); return new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => { const i = { calls: r.info.render.calls, tris: r.info.render.triangles }; r.info.autoReset = true; res(i); }))); });
console.log(JSON.stringify({ fps, info }));
console.log(errs.slice(0, 20).join('\n'));
await b.close();
