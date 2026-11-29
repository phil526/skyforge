// Autopilot plays each mission headlessly and reports completion times. Usage: node bot.mjs [preset]
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const preset = process.argv[2] || 'mk1';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await (await b.newContext({ viewport: { width: 900, height: 600 } })).newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await p.goto('http://localhost:8765/?test', { waitUntil: 'load' });
await p.waitForFunction(() => window.__sf, null, { timeout: 90000 });
await p.evaluate((pr) => { window.__sf.startGame(); window.__sf.applyPreset(pr); }, preset);
for (const id of (process.argv[3] || 'race,rescue,range').split(',')) {
  const r = await p.evaluate((id) => {
    const sf = window.__sf; sf.startFlight(id);
    const T = sf.input.touch; T.active = true;
    let maxT = 0;
    const bot = () => {
      const pl = sf.pilot, m = sf.mission; if (!pl || !m) return;
      const st = m.lastStatus; const tgt = st && st.target;
      T.thrust = true; T.brake = false; T.boost = false; T.fire = false; T.lx = 0; T.ly = 0;
      if (!tgt) return;
      const dx = tgt.x - pl.pos.x, dz = tgt.z - pl.pos.z, hd = Math.hypot(dx, dz);
      const dy = (tgt.y + (id === 'rescue' || id === 'deliver' ? 3 : 0)) - pl.pos.y + (id === 'deliver' && hd > 40 ? Math.max(0, 150 - tgt.y) : 0);
      const d = Math.hypot(hd, dy);
      const want = Math.atan2(dx, dz); let dyaw = want - pl.yaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      T.lx = Math.max(-1, Math.min(1, -dyaw * 2.5));
      const wantPitch = Math.atan2(dy, Math.max(hd, 1));
      T.ly = Math.max(-1, Math.min(1, (wantPitch - pl.pitch) * 3));
      if ((id === 'rescue' || id === 'deliver') && d < 8) T.thrust = false;
      if (id !== 'rescue' && id !== 'deliver' && Math.abs(dyaw) < 0.2 && d > 150) T.boost = true;
      if (id === 'range') T.fire = true;
    };
    sf.sim(id === 'rescue' || id === 'deliver' ? 420 : 240, bot);
    const m = sf.mission;
    return { id, done: m.done, time: +m.time.toFixed(1), progress: m.lastStatus && m.lastStatus.progress, screen: sf.screen, pos: sf.pilot.pos.toArray().map((v) => Math.round(v)), left: (sf.pilot.targets || []).filter((t) => t.alive).map((t) => t.kind + '@' + t.obj.position.toArray().map(Math.round).join(',')) };
  }, id);
  console.log(JSON.stringify(r));
}
console.log(errs.slice(0, 10).join('\n'));
await b.close();
