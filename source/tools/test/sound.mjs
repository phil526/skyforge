// Sound check: bank decodes, music per screen, voices, engine + world beds, mission feedback. Reads output level.
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const p = await (await b.newContext({ viewport: { width: 1180, height: 820 } })).newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://localhost:8765/?test', { waitUntil: 'load' });
await p.waitForFunction(() => window.__sf, null, { timeout: 120000 });
const info = (label) => p.evaluate((label) => { const s = window.__sf.sfx; return { label, screen: window.__sf.screen, ...s.bankInfo, level: +s.level().toFixed(4), speaking: s.speaking }; }, label);
await p.mouse.click(30, 30); // title gesture -> theme
await p.waitForTimeout(2500); console.log(await info('title theme'));
await p.evaluate(() => window.__sf.startGame());
await p.waitForTimeout(600); console.log(await info('workshop + Rivet hello'));
await p.waitForTimeout(4000); console.log(await info('workshop music'));
await p.evaluate(() => window.__sf.applyPreset('guardian'));
await p.waitForTimeout(500); console.log(await info('guardian line'));
await p.evaluate(() => window.__sf.applyPreset('mk1'));
await p.evaluate(() => window.__sf.startSuitUp('race'));
await p.waitForTimeout(3000); console.log(await info('suit-up'));
await p.evaluate(() => window.__sf.cine?.skip());
await p.waitForFunction(() => window.__sf.screen === 'flight', null, { timeout: 60000 });
await p.evaluate(() => { const i = window.__sf.input; i.touch.thrust = 1; });
await p.waitForTimeout(3000); console.log(await info('race flight'));
// fly the race with the bot helper from bot.mjs: teleport through rings
const rings = await p.evaluate(async () => {
  const sf = window.__sf; const m = sf.mission; let n = 0;
  for (let k = 0; k < 4; k++) { const r = m.rings[m.ringIdx]; if (!r) break; sf.pilot.pos.copy(r.position); await new Promise((res) => setTimeout(res, 700)); n++; }
  return { n, streak: m.streak };
});
console.log('rings passed', rings, await info('after rings'));
await p.evaluate(() => window.__sf.endFlight());
await p.evaluate(() => window.__sf.startFlight('rescue'));
await p.waitForTimeout(2500); console.log(await info('rescue'));
await p.evaluate(() => window.__sf.startFlight('range'));
await p.waitForTimeout(1000);
await p.evaluate(() => { const pl = window.__sf.pilot; for (const t of pl.targets.slice(0, 3)) pl.hit(t); });
await p.waitForTimeout(800); console.log(await info('range pops'));
await p.evaluate(() => window.__sf.openResults());
await p.waitForTimeout(1500); console.log(await info('results fanfare + medal'));
await p.waitForTimeout(3000); console.log(await info('results theme'));
const n = await p.evaluate(() => window.__sf.sfx.bankInfo.decoded);
console.log('decoded clips', n, 'errors:', errs.length ? errs.join('\n') : 'none');
await b.close();
