// Screenshots of the suit-up show at set times. Usage: node cine.mjs outdir preset [w h]
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2], preset = process.argv[3] || 'mk3', W = +process.argv[4] || 1180, H = +process.argv[5] || 820;
const times = (process.argv[6] || '0.5,1.9,3.4,4.1,4.4,5.6,6.3,8.0,8.7,9.6,10.4,12.5,13.0,15.6,16.6,18.6,19.6,22.5,24.6,25.4').split(',').map(Number);
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await (await b.newContext({ viewport: { width: W, height: H } })).newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await p.goto('http://localhost:8765/?test', { waitUntil: 'load' });
await p.waitForFunction(() => window.__sf, null, { timeout: 90000 });
await p.evaluate((pr) => { window.__sf.startGame(); window.__sf.applyPreset(pr); }, preset);
await p.waitForTimeout(1500);
await p.evaluate(() => window.__sf.startSuitUp('race'));
for (const t of times) {
  await p.evaluate((t) => window.__sf.cineTo(t), t);
  await p.waitForTimeout(250);
  await p.screenshot({ path: `${out}/c-${String(t).padStart(4, '0')}.png` });
}
const st = await p.evaluate(() => ({ screen: window.__sf.screen, t: window.__sf.cine && window.__sf.cine.t }));
console.log(JSON.stringify(st)); console.log(errs.slice(0, 10).join('\n'));
await b.close();
