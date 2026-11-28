// Usage: node views.mjs outdir [sky] [w h] — flight screenshots from fixed viewpoints for checking the look
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] || '.'; const sky = process.argv[3] || 'golden';
const W = +process.argv[4] || 1180, H = +process.argv[5] || 820;
const only = process.argv[6] ? process.argv[6].split(',') : null;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const p = await ctx.newPage();
const errs = [];
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await p.goto('http://localhost:8765/?test', { waitUntil: 'load' });
await p.waitForFunction(() => window.__sf, null, { timeout: 120000 });
await p.evaluate((s) => { localStorage.setItem('skyforge.sky', JSON.stringify(s)); window.__sf.startGame(); }, sky);
await p.evaluate(() => window.__sf.startFlight('free'));
await p.evaluate((s) => window.__sf.world.setSky(s), sky);
// [name, x, y, z, yaw, speed, boost]
const views = [
  ['hangar', 40, 14, 40, -2.4, 0, 0],
  ['launch', 0, 0, 0, 0, 0, 0],
  ['city', 230, 70, -120, 2.3, 30, 0],
  ['bridge', 120, 22, -60, 2.5, 25, 0],
  ['lighthouse', 300, 40, 330, 0.6, 20, 0],
  ['sea', -60, 4, 330, 0.1, 40, 0],
  ['boost', 100, 60, 100, 0.8, 80, 1],
  ['range', -170, 30, 110, 0, 10, 0],
  ['mountain', -250, 120, -150, -2.3, 30, 0],
];
for (const v of views) {
  if (only && !only.includes(v[0])) continue;
  await p.evaluate((v) => {
    const sf = window.__sf; const pl = sf.pilot;
    if (v[0] !== 'launch') { pl.pos.set(v[1], v[2], v[3]); pl.yaw = v[4]; pl.speed = v[5]; pl.vel.set(Math.sin(v[4]) * v[5], 0, Math.cos(v[4]) * v[5]); }
    sf.input.state.boost = !!v[6]; sf.input.state.thrust = v[5] > 0 ? 1 : 0.3;
    sf.sim(0.6, () => { sf.input.state.boost = !!v[6]; sf.input.state.thrust = v[5] > 0 ? 1 : 0.3; if (v[0] !== 'launch') { pl.pos.y = Math.max(pl.pos.y, v[2]); } });
  }, v);
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${out}/${sky}-${v[0]}.png` });
}
const info = await p.evaluate(() => ({ calls: window.__sf.renderer.info.render.calls, tris: window.__sf.renderer.info.render.triangles }));
console.log(JSON.stringify(info));
console.log(errs.slice(0, 15).join('\n'));
await b.close();
