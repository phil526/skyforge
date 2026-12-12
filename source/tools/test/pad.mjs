// Emulated controller: navigate workshop, launch, fly, pause.
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await (await b.newContext({ viewport: { width: 1180, height: 820 } })).newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => {
  const pad = { id: 'Fake Xbox', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false })) };
  window.__pad = pad;
  navigator.getGamepads = () => [pad, null, null, null];
});
const press = async (i, ms = 120) => { await p.evaluate((i) => { window.__pad.buttons[i].pressed = true; window.__pad.buttons[i].value = 1; }, i); await p.waitForTimeout(ms); await p.evaluate((i) => { window.__pad.buttons[i].pressed = false; window.__pad.buttons[i].value = 0; }, i); await p.waitForTimeout(150); };
await p.goto('http://localhost:8765/?test', { waitUntil: 'load' });
await p.waitForFunction(() => window.__sf, null, { timeout: 90000 });
const S = () => p.evaluate(() => ({ screen: window.__sf.screen, weapon: window.__sf.loadout.weapon, helmet: window.__sf.loadout.helmet, dev: window.__sf.input.lastDevice }));
await press(0); console.log('after A on title', await S());
await press(13); await press(15); console.log('down + right (helmet next)', await S());
for (let i = 0; i < 6; i++) await press(13);
await press(15); console.log('weapons tab + right', await S());
await press(5); console.log('RB preset', await S());
await p.screenshot({ path: '/tmp/claude-0/shots/pad-ws.png' });
await press(0); console.log('A -> missions', await S());
await press(13); await press(15); await press(15); await press(0);
console.log('sky picked with pad:', await p.evaluate(() => localStorage.getItem('skyforge.sky')));
await press(12); await press(0); console.log('pick range', await S());
await p.waitForTimeout(1500);
if (await p.evaluate(() => !!window.__sf.walkin)) {
  // Version 17: missions start with Ronnie walking to the suit; B skips it
  await press(1); await p.waitForTimeout(400);
  console.log('B skips the walk-in', await p.evaluate(() => !window.__sf.walkin));
} else { await press(0); console.log('A skips the show'); }
await p.waitForFunction(() => window.__sf.screen === 'flight', null, { timeout: 20000 });
await p.evaluate(() => { window.__pad.buttons[7].pressed = true; window.__pad.buttons[7].value = 1; window.__pad.axes[0] = 0.5; });
await p.waitForTimeout(2500);
const sp = await p.evaluate(() => window.__sf.pilot.speed);
await press(2, 300);
await p.screenshot({ path: '/tmp/claude-0/shots/pad-flight.png' });
console.log('flying speed', sp.toFixed(1), 'shots', await p.evaluate(() => window.__sf.pilot.shots.length + window.__sf.pilot.targets.filter(t=>!t.alive).length));
// specials: B barrel roll (steering right), LB homing missiles, RB big laser
await p.evaluate(() => { window.__pad.axes[0] = 0.6; });
await press(1, 60); const rolled = await p.evaluate(() => window.__sf.pilot.rolling);
await press(4); const missiles = await p.evaluate(() => window.__sf.pilot.missileReady < 1);
await press(5); const laser = await p.evaluate(() => window.__sf.pilot.megaReady < 1);
console.log('pad B roll', rolled, '| LB missiles', missiles, '| RB big laser', laser, '| still flying', (await S()).screen);
await p.waitForTimeout(1500);
await press(9); console.log('start -> pause', await S());
await p.screenshot({ path: '/tmp/claude-0/shots/pad-pause.png' });
await press(13); await press(13); await press(13); await press(0); console.log('back to workshop', await S());
console.log(errs.join('\n'));
await b.close();
