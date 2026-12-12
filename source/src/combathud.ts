import * as THREE from 'three';

// Combat HUD for the aim mode (Version 20): the crosshair in the middle, a hit marker that flashes
// on every hit, damage numbers that float up off the drones, lock-on diamonds that close in on a
// target, little health bars over damaged sentries and the blaster's ammo count.

export interface LockView { obj: THREE.Object3D; k: number; on: boolean }
export interface HealthView { obj: THREE.Object3D; health?: number; maxHealth?: number; alive: boolean; radius: number }

const CSS = `
#chud { position: fixed; inset: 0; pointer-events: none; z-index: 4; font-family: var(--body, system-ui, sans-serif); }
#chud.hide { display: none; }
#chud .xh { position: absolute; left: 50%; top: 50%; width: 46px; height: 46px; margin: -23px 0 0 -23px; opacity: 0; transition: opacity .15s, transform .15s; transform: scale(1.4); }
#chud.aim .xh { opacity: 1; transform: scale(1); }
#chud .xh i { position: absolute; background: #fff; box-shadow: 0 0 0 1px rgba(0,0,0,.55), 0 0 6px rgba(0,0,0,.35); border-radius: 1px; }
#chud .xh i.t, #chud .xh i.b { left: 22px; width: 2px; height: 11px; } #chud .xh i.t { top: 0; } #chud .xh i.b { bottom: 0; }
#chud .xh i.l, #chud .xh i.r { top: 22px; width: 11px; height: 2px; } #chud .xh i.l { left: 0; } #chud .xh i.r { right: 0; }
#chud .xh b { position: absolute; left: 21px; top: 21px; width: 4px; height: 4px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 1px rgba(0,0,0,.55); }
#chud .xh.on i, #chud .xh.on b { background: #ff5a3a; }
#chud .hm { position: absolute; left: 50%; top: 50%; width: 34px; height: 34px; margin: -17px 0 0 -17px; opacity: 0; }
#chud .hm i { position: absolute; left: 15px; top: -2px; width: 4px; height: 12px; background: #ff3a2a; border-radius: 2px; box-shadow: 0 0 0 1px rgba(0,0,0,.5); transform-origin: 2px 19px; }
#chud .hm.kill i { background: #fff; height: 15px; }
#chud .dmg { position: absolute; left: 0; top: 0; font-weight: 900; font-size: 22px; color: #fff; text-shadow: 0 1px 0 #000, 0 0 6px rgba(0,0,0,.7); white-space: nowrap; will-change: transform, opacity; display: none; letter-spacing: .02em; }
#chud .dmg.crit { color: #ffd23a; font-size: 30px; }
#chud .dmg.kill { color: #ff8a3a; }
#chud .lk { position: absolute; left: 0; top: 0; width: 60px; height: 60px; display: none; }
#chud .lk i { position: absolute; inset: 0; border: 2.5px solid #fff; box-shadow: 0 0 0 1px rgba(0,0,0,.45), inset 0 0 0 1px rgba(0,0,0,.35); transform: rotate(45deg); border-radius: 3px; }
#chud .lk b { position: absolute; left: 50%; top: 50%; width: 8px; height: 8px; margin: -4px 0 0 -4px; background: #fff; transform: rotate(45deg); opacity: 0; box-shadow: 0 0 0 1px rgba(0,0,0,.45); }
#chud .lk.on i { border-color: #ff7a1a; border-width: 3.5px; } #chud .lk.on b { opacity: 1; background: #ff7a1a; }
#chud .lk s { position: absolute; left: 50%; top: 100%; transform: translateX(-50%); margin-top: 6px; font-size: 11px; font-weight: 900; color: #ff9a4a; text-shadow: 0 1px 0 #000; text-decoration: none; letter-spacing: .14em; opacity: 0; }
#chud .lk.on s { opacity: 1; }
#chud .hb { position: absolute; left: 0; top: 0; width: 54px; height: 6px; margin-left: -27px; background: rgba(0,0,0,.55); border: 1px solid rgba(255,255,255,.5); border-radius: 2px; display: none; }
#chud .hb i { position: absolute; left: 0; top: 0; bottom: 0; background: linear-gradient(#ff8a5a, #e0301a); transform-origin: 0 50%; }
#chud .am { position: absolute; right: calc(16px + var(--safe-r, 0px)); bottom: calc(34px + var(--safe-b, 0px)); text-align: right; color: #fff; text-shadow: 0 1px 4px rgba(0,0,0,.8); }
#chud .am .n { font-size: 38px; font-weight: 900; line-height: 1; letter-spacing: .02em; }
#chud .am .n small { font-size: 18px; opacity: .7; margin-left: 6px; font-weight: 800; }
#chud .am .g { font-size: 10px; font-weight: 900; letter-spacing: .2em; opacity: .8; margin-top: 2px; }
#chud .am .r { height: 3px; margin-top: 4px; background: rgba(255,255,255,.2); border-radius: 2px; overflow: hidden; }
#chud .am .r i { display: block; height: 100%; background: #fff; transform-origin: 0 50%; transform: scaleX(0); }
#chud .am.low .n { color: #ffb347; } #chud .am.rl .n { color: #ff6a4a; }
#chud .ms { position: absolute; right: calc(16px + var(--safe-r, 0px)); bottom: calc(118px + var(--safe-b, 0px)); font-size: 11px; font-weight: 900; letter-spacing: .14em; color: #fff; text-shadow: 0 1px 4px rgba(0,0,0,.8); opacity: .9; }
#chud .ms b { display: inline-block; width: 10px; height: 10px; margin-left: 4px; border-radius: 2px; background: rgba(255,255,255,.25); vertical-align: -1px; }
#chud .ms b.on { background: #ff7a1a; box-shadow: 0 0 6px #ff7a1a; }
body:not(.real) #chud .am .n, body:not(.real) #chud .dmg { font-family: var(--comic, sans-serif); -webkit-text-stroke: 1px #14161c; }
@media (pointer: coarse), (max-height: 560px) {
  #chud .am { right: auto; left: calc(50% + 40px); bottom: auto; top: calc(50% - 16px); text-align: left; width: 70px; }
  #chud .am .n { font-size: 20px; } #chud .am .n small { font-size: 11px; } #chud .am .g { display: none; } #chud .am .r { margin-top: 2px; }
  #chud .am { opacity: 0; transition: opacity .2s; } #chud.aim .am, #chud .am.rl { opacity: 1; }
  #chud .ms { right: auto; left: calc(50% + 40px); bottom: auto; top: calc(50% + 14px); font-size: 9px; opacity: 0; white-space: nowrap; } #chud.aim .ms { opacity: .9; }
  #chud .ms b { width: 7px; height: 7px; margin-left: 2px; }
}
`;

interface Num { el: HTMLElement; p: THREE.Vector3; t: number; dx: number }

export class CombatHud {
  root: HTMLElement;
  private xh: HTMLElement; private hm: HTMLElement; private am: HTMLElement; private amN: HTMLElement; private amR: HTMLElement; private ms: HTMLElement;
  private nums: Num[] = []; private numPool: HTMLElement[] = [];
  private lks: HTMLElement[] = []; private hbs: HTMLElement[] = [];
  private hmT = 0; private hmKill = false;
  private v = new THREE.Vector3();
  private lastAmmo = ''; private lastMs = '';

  constructor(parent: HTMLElement) {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.root = document.createElement('div'); this.root.id = 'chud'; this.root.className = 'hide';
    this.root.innerHTML = '<div class="xh"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><b></b></div><div class="hm"><i></i><i></i><i></i><i></i></div>'
      + '<div class="ms">MISSILES</div><div class="am"><div class="n">40<small>/ ∞</small></div><div class="g">WRIST BLASTERS</div><div class="r"><i></i></div></div>';
    parent.appendChild(this.root);
    this.xh = this.root.querySelector('.xh')!; this.hm = this.root.querySelector('.hm')!;
    this.am = this.root.querySelector('.am')!; this.amN = this.am.querySelector('.n')!; this.amR = this.am.querySelector('.r i')!;
    this.ms = this.root.querySelector('.ms')!;
    this.hm.querySelectorAll('i').forEach((el, i) => { (el as HTMLElement).style.transform = `rotate(${45 + i * 90}deg)`; });
  }

  show(on: boolean) { this.root.classList.toggle('hide', !on); if (!on) this.clear(); }

  clear() {
    for (const n of this.nums) { n.el.style.display = 'none'; this.numPool.push(n.el); }
    this.nums.length = 0;
    for (const l of this.lks) l.style.display = 'none';
    for (const h of this.hbs) h.style.display = 'none';
  }

  /** a damage number pops off the hit point and floats up */
  damage(p: THREE.Vector3, n: number, crit: boolean, kill: boolean) {
    let el = this.numPool.pop();
    if (!el) { el = document.createElement('div'); this.root.appendChild(el); }
    el.className = 'dmg' + (crit ? ' crit' : '') + (kill ? ' kill' : '');
    el.textContent = String(n);
    el.style.display = 'block';
    this.nums.push({ el, p: p.clone(), t: 0, dx: (Math.random() - 0.5) * 50 });
    if (this.nums.length > 28) { const o = this.nums.shift()!; o.el.style.display = 'none'; this.numPool.push(o.el); }
  }

  /** the X in the middle flashes on a hit (white and bigger on a knock-out) */
  hitMark(kill: boolean) { this.hmT = kill ? 0.32 : 0.16; this.hmKill = kill; }

  update(dt: number, cam: THREE.Camera, st: { aimK: number; onTarget: boolean; ammo: number; mag: number; reload: number; locks: LockView[]; targets: HealthView[]; missileReady: number; locked: number }) {
    const W = innerWidth, H = innerHeight;
    this.root.classList.toggle('aim', st.aimK > 0.5);
    this.xh.classList.toggle('on', st.onTarget);
    // hit marker
    this.hmT -= dt;
    if (this.hmT > 0) {
      const k = this.hmKill ? this.hmT / 0.32 : this.hmT / 0.16;
      this.hm.style.opacity = String(Math.min(1, k * 2));
      this.hm.style.transform = `scale(${(this.hmKill ? 1.25 : 0.95) + (1 - k) * 0.35})`;
      this.hm.classList.toggle('kill', this.hmKill);
    } else this.hm.style.opacity = '0';
    // damage numbers
    for (let i = this.nums.length - 1; i >= 0; i--) {
      const n = this.nums[i]; n.t += dt;
      if (n.t > 0.9) { n.el.style.display = 'none'; this.numPool.push(n.el); this.nums.splice(i, 1); continue; }
      this.v.copy(n.p).project(cam);
      if (this.v.z > 1) { n.el.style.opacity = '0'; continue; }
      const x = (this.v.x * 0.5 + 0.5) * W + n.dx * Math.min(1, n.t * 4), y = (-this.v.y * 0.5 + 0.5) * H - 26 - n.t * 70;
      const pop = n.t < 0.08 ? 1.5 - n.t / 0.08 * 0.5 : 1;
      n.el.style.opacity = String(n.t > 0.6 ? (0.9 - n.t) / 0.3 : 1);
      n.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) scale(${pop.toFixed(2)})`;
    }
    // lock-on diamonds: start wide and close in on the target, then turn orange and say LOCKED
    let li = 0;
    for (const l of st.locks) {
      if (l.k <= 0) continue;
      this.v.copy(l.obj.position).project(cam);
      if (this.v.z > 1) continue;
      let el = this.lks[li];
      if (!el) { el = document.createElement('div'); el.className = 'lk'; el.innerHTML = '<i></i><b></b>'; this.root.appendChild(el); this.lks.push(el); }
      li++;
      const x = (this.v.x * 0.5 + 0.5) * W, y = (-this.v.y * 0.5 + 0.5) * H;
      const k = Math.min(1, l.k);
      const s = l.on ? 0.62 + Math.sin(performance.now() / 90) * 0.03 : 1.9 - k * 1.2;
      el.style.display = 'block';
      el.classList.toggle('on', l.on);
      el.style.opacity = String(l.on ? 1 : 0.35 + k * 0.65);
      el.style.transform = `translate(${(x - 30).toFixed(1)}px,${(y - 30).toFixed(1)}px) scale(${s.toFixed(3)}) rotate(${l.on ? 0 : (1 - k) * 90}deg)`;
    }
    for (; li < this.lks.length; li++) this.lks[li].style.display = 'none';
    // health bars over damaged sentries
    let hi = 0;
    for (const t of st.targets) {
      if (!t.alive || t.maxHealth === undefined || t.health === undefined || t.health >= t.maxHealth) continue;
      this.v.copy(t.obj.position); this.v.y += t.radius * 1.4;
      const d = cam.position.distanceTo(this.v);
      if (d > 220) continue;
      this.v.project(cam);
      if (this.v.z > 1 || Math.abs(this.v.x) > 1.1 || Math.abs(this.v.y) > 1.1) continue;
      let el = this.hbs[hi];
      if (!el) { el = document.createElement('div'); el.className = 'hb'; el.innerHTML = '<i></i>'; this.root.appendChild(el); this.hbs.push(el); }
      hi++;
      el.style.display = 'block';
      el.style.transform = `translate(${((this.v.x * 0.5 + 0.5) * W).toFixed(1)}px,${((-this.v.y * 0.5 + 0.5) * H).toFixed(1)}px)`;
      (el.firstChild as HTMLElement).style.transform = `scaleX(${Math.max(0, t.health / t.maxHealth).toFixed(3)})`;
    }
    for (; hi < this.hbs.length; hi++) this.hbs[hi].style.display = 'none';
    // ammo
    const reloading = st.reload > 0;
    const a = reloading ? 'RELOAD' : String(st.ammo);
    if (a !== this.lastAmmo) { this.lastAmmo = a; this.amN.innerHTML = reloading ? 'RELOAD' : `${st.ammo}<small>/ ∞</small>`; }
    this.am.classList.toggle('rl', reloading);
    this.am.classList.toggle('low', !reloading && st.ammo <= st.mag * 0.25);
    this.amR.style.transform = `scaleX(${reloading ? (1 - st.reload).toFixed(3) : (st.ammo / st.mag).toFixed(3)})`;
    // missiles: ready or recharging, and how many targets are locked
    const msTxt = st.missileReady >= 1 ? 'MISSILES READY' : 'MISSILES ' + Math.round(st.missileReady * 100) + '%';
    const html = msTxt + [0, 1, 2, 3].map((i) => `<b class="${i < st.locked ? 'on' : ''}"></b>`).join('');
    if (this.lastMs !== html) { this.lastMs = html; this.ms.innerHTML = html; }
  }
}
