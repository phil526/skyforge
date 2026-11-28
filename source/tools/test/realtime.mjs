// Usage: node realtime.mjs [w h] — plays the suit-up show in real time into flight, then checks skip
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const W = +process.argv[2] || 480, H = +process.argv[3] || 320;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await (await b.newContext({ viewport: { width: W, height: H } })).newPage();
const errs = [];
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://localhost:8765/?test', { waitUntil: 'load' });
await p.waitForFunction(() => window.__sf, null, { timeout: 120000 });
await p.evaluate(() => { window.__sf.startGame(); window.__sf.openMissions(); });
await p.click('.card');
const t0 = Date.now();
let last = '';
for (;;) {
  const st = await p.evaluate(() => ({ s: window.__sf.screen, t: window.__sf.cine ? window.__sf.cine.t.toFixed(1) : '-' }));
  if (st.s !== 'suitup') { console.log('show ended ->', st.s, 'after', ((Date.now() - t0) / 1000).toFixed(0), 's real'); break; }
  if (st.t !== last && Math.floor(+st.t) % 5 === 0) { last = st.t; }
  if (Date.now() - t0 > 900000) { console.log('timeout at show t', st.t); break; }
  await p.waitForTimeout(1000);
}
await p.waitForTimeout(1500);
const f = await p.evaluate(() => ({ s: window.__sf.screen, y: window.__sf.pilot && window.__sf.pilot.pos.y.toFixed(1), white: getComputedStyle(document.getElementById('whiteout')).opacity }));
console.log('in flight', JSON.stringify(f));
// skip test
await p.evaluate(() => { window.__sf.endFlight(); window.__sf.openMissions(); });
await p.click('.card');
await p.waitForTimeout(1500);
await p.keyboard.press('Space');
const t1 = Date.now();
await p.waitForFunction(() => window.__sf.screen === 'flight', null, { timeout: 30000 });
console.log('skip -> flight in', ((Date.now() - t1) / 1000).toFixed(1), 's');
console.log(errs.slice(0, 10).join('\n') || 'no errors');
await b.close();
