// Unified input: keyboard, gamepad (standard mapping) and touch.
// Gameplay reads `state`; menus read edge-triggered `pressed()` actions.

export type Action =
  | 'up' | 'down' | 'left' | 'right'
  | 'ok' | 'back' | 'start' | 'cam' | 'view' | 'lb' | 'rb' | 'boost' | 'fire' | 'roll' | 'special';

export interface Sticks {
  lx: number; ly: number; // left stick, ly +1 = up
  rx: number; ry: number;
  thrust: number;  // 0..1
  brake: number;   // 0..1
  boost: boolean;
  fire: boolean;
  shield: boolean;
  /** aim over the shoulder: pad LT, right mouse button, V, touch AIM */
  aim: boolean;
  /** the arrow keys' left/right on their own (on the ground they turn while A/D strafe) */
  kx: number;
}

const DEAD = 0.18;
function dz(v: number) {
  if (Math.abs(v) < DEAD) return 0;
  return Math.sign(v) * (Math.abs(v) - DEAD) / (1 - DEAD);
}

class Input {
  keys = new Set<string>();
  state: Sticks = { lx: 0, ly: 0, rx: 0, ry: 0, thrust: 0, brake: 0, boost: false, fire: false, shield: false, aim: false, kx: 0 };
  private mouseAim = false; private mouseFire = false;
  private queue: Action[] = [];
  private padPrev: Record<string, boolean> = {};
  private padRepeat: Record<string, number> = {};
  padConnected = false;
  lastDevice: 'keys' | 'pad' | 'touch' = 'keys';
  // touch values written by the touch overlay
  touch = { lx: 0, ly: 0, rx: 0, ry: 0, thrust: false, boost: false, brake: false, fire: false, shield: false, aim: false, active: false };

  init() {
    addEventListener('keydown', (e) => {
      // Edge on Xbox also sends the controller as 'GamepadA'... key presses (and B means "go back"):
      // the Gamepad API already reads the pad, so swallow these
      if ((e.key && e.key.startsWith('Gamepad')) || (e.keyCode >= 195 && e.keyCode <= 218) || e.key === 'BrowserBack') { e.preventDefault(); return; }
      if (e.repeat) { this.keys.add(e.code); return; }
      this.keys.add(e.code);
      this.lastDevice = 'keys';
      const map: Record<string, Action> = {
        ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
        ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
        Enter: 'ok', Space: 'ok', Escape: 'back', Backspace: 'back', KeyC: 'cam',
        KeyQ: 'lb', KeyE: 'rb', KeyP: 'start', ShiftLeft: 'boost', ShiftRight: 'boost', KeyF: 'fire', KeyR: 'roll',
      };
      const a = map[e.code];
      if (a) this.queue.push(a);
      if (e.code === 'KeyQ') this.queue.push('special'); // Q = SPECIAL in flight (missiles when locked on, else the big laser)
      if (e.code === 'Escape') this.queue.push('start');
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => { if ((e.key && e.key.startsWith('Gamepad')) || e.key === 'BrowserBack') { e.preventDefault(); return; } this.keys.delete(e.code); });
    addEventListener('blur', () => { this.keys.clear(); this.mouseAim = this.mouseFire = false; });
    // mouse: hold the right button to aim, the left button (on the game picture) fires
    addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') return;
      if (e.button === 2) { this.mouseAim = true; this.lastDevice = 'keys'; }
      if (e.button === 0 && e.target instanceof HTMLCanvasElement) this.mouseFire = true;
    });
    addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') return; if (e.button === 2) this.mouseAim = false; if (e.button === 0) this.mouseFire = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('gamepadconnected', () => { this.padConnected = true; this.lastDevice = 'pad'; document.body.classList.add('has-pad'); });
  }

  /** Call once per frame before reading. */
  poll(dt: number) {
    const k = this.keys;
    let lx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const kx = (k.has('ArrowRight') && !k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') && !k.has('KeyA') ? 1 : 0);
    let ly = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let rx = (k.has('KeyL') ? 1 : 0) - (k.has('KeyJ') ? 1 : 0);
    let ry = (k.has('KeyI') ? 1 : 0) - (k.has('KeyK') ? 1 : 0);
    let thrust = k.has('Space') ? 1 : 0;
    let brake = 0; // (v21: no stop button any more; letting go of fly brakes to a hover)
    let boost = k.has('ShiftLeft') || k.has('ShiftRight');
    let fire = k.has('KeyF');
    let shield = k.has('KeyG');
    let aim = k.has('KeyV') || this.mouseAim;
    if (this.mouseFire) fire = true;

    const pads = navigator.getGamepads ? ((globalThis as typeof globalThis & { TrocaderoPad?: { read(): ReturnType<Navigator['getGamepads']> } }).TrocaderoPad?.read() ?? navigator.getGamepads()) : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      this.padConnected = true;
      const ax = p.axes;
      const b = (i: number) => p.buttons[i] ? p.buttons[i].value || (p.buttons[i].pressed ? 1 : 0) : 0;
      const plx = dz(ax[0] || 0), ply = -dz(ax[1] || 0), prx = dz(ax[2] || 0), pry = -dz(ax[3] || 0);
      // v21 simple layout: A fly, RT fire, LT aim, LB boost, RB special, B dash/roll, Y shield, R3 camera
      const rt = b(7);
      const lt = b(6);
      if (Math.abs(plx) + Math.abs(ply) + Math.abs(prx) + Math.abs(pry) + rt + lt + b(0) + b(2) + b(5) > 0.05) {
        this.lastDevice = 'pad';
        document.body.classList.add('has-pad');
      }
      lx += plx + (b(15) - b(14)); ly += ply + (b(12) - b(13));
      rx += prx; ry += pry;
      if (b(0) > 0.5) thrust = 1; // A = fly (hold), let go to brake and come down
      if (rt > 0.3 || b(2) > 0.5) fire = true; // RT = fire (X still works too)
      if (lt > 0.3) aim = true; // LT = aim over the shoulder (the suit hovers while aiming in the air)
      if (b(4) > 0.5 || b(10) > 0.5) boost = true; // LB = boost in the air, sprint on the ground
      if (b(3) > 0.5) shield = true; // Y = SHIELD in flight (one press, 10 s) (Y is still 'cam' in the menus; R3 is the flight camera)
      // menu edges with repeat
      const edge = (name: string, on: boolean, act: Action, repeat = false) => {
        const was = this.padPrev[name];
        if (on && !was) { this.queue.push(act); this.padRepeat[name] = 0.4; }
        else if (on && repeat) {
          this.padRepeat[name] -= dt;
          if (this.padRepeat[name] <= 0) { this.queue.push(act); this.padRepeat[name] = 0.14; }
        }
        this.padPrev[name] = on;
      };
      edge('up', b(12) > 0.5 || (ax[1] || 0) < -0.6, 'up', true);
      edge('down', b(13) > 0.5 || (ax[1] || 0) > 0.6, 'down', true);
      edge('left', b(14) > 0.5 || (ax[0] || 0) < -0.6, 'left', true);
      edge('right', b(15) > 0.5 || (ax[0] || 0) > 0.6, 'right', true);
      edge('a', b(0) > 0.5, 'ok');
      edge('b', b(1) > 0.5, 'back');
      edge('broll', b(1) > 0.5, 'roll'); // B = barrel roll in flight
      edge('y', b(3) > 0.5, 'cam');
      edge('r3', b(11) > 0.5, 'view');
      edge('x', b(2) > 0.5, 'fire');
      edge('lb', b(4) > 0.5, 'lb');
      edge('rb', b(5) > 0.5, 'rb');
      edge('special', b(5) > 0.5, 'special');
      edge('start', b(9) > 0.5 || b(8) > 0.5, 'start');
      break; // first pad only
    }

    const t = this.touch;
    if (t.active) {
      lx += t.lx; ly += t.ly; rx += t.rx; ry += t.ry;
      if (t.thrust) thrust = 1;
      if (t.boost) boost = true;
      if (t.brake) brake = 1;
      if (t.fire) fire = true;
      if (t.shield) shield = true;
      if (t.aim) aim = true;
    }
    const c = (v: number) => Math.max(-1, Math.min(1, v));
    this.state = { lx: c(lx), ly: c(ly), rx: c(rx), ry: c(ry), thrust, brake, boost, fire, shield, aim, kx };
  }

  pressed(): Action[] { const q = this.queue; this.queue = []; return q; }
  clear() { this.queue = []; }
}

export const input = new Input();
