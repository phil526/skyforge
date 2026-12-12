import * as THREE from 'three';
import layout from '../assets/models/lair_layout.json';
import { wsProp, mergeStatic } from './wsprops';
import { Kid, KID_STAND, KID_WALK, KID_RUN, KID_LEG, WalkIn } from './walkin';
import { Suit, Pose } from './suit';
import { RobotArm } from './workshop';
import { Rivet } from './rivet';
import { World } from './world';
import { input, Action } from './input';
import { sfx } from './audio';
import { GAIT_STRIDE, smooth01 } from './flight';
import { holoGridMaterial, holoSkin } from './holo';
import { sentryModel } from './sentry';
import { LairLife } from './lairlife';
import { prop } from './props';

// Version 26: the Rocket Tower lair. Come in through the LAIR door on the tower's pad and you are inside a
// walkable hideout as Ronnie (the suit waits in its bay): the Atrium with the holo mission table, the Machine
// Hall (suit lab, fabricators, conveyor, the lift down to the hangar), the Lounge (sofa and TV, arcade machines,
// jukebox, snacks), Ronnie's Room, the Trophy Room and the Training Deck control room. Rooms and furniture are
// Blender models (tools/blender/lair.py) placed from assets/models/lair_layout.json.

interface Room { id: string; name: string; x0: number; x1: number; z0: number; z1: number; h: number }
interface Door { axis: string; at: number; a0: number; a1: number; h: number; closed?: boolean }
interface Win { axis: string; at: number; a0: number; a1: number; y0: number; y1: number; face: number; glass?: boolean }
interface Item { k: string; x: number; z: number; yaw: number; fp: number[]; round?: boolean }
const LAY = layout as unknown as { rooms: Room[]; doors: Door[]; windows: Win[]; items: Item[]; deck: { x0: number; x1: number; z0: number; z1: number; h: number } };

/** what Ronnie can do at a glowing ring: most are handled here, the rest go to the game (menus, flying, the lift) */
export type LairAct = 'fly' | 'lab' | 'missions' | 'postcards' | 'board' | 'train' | 'lift' | 'sleep' | 'arcade' | 'rivet';
interface Spot { id: string; label: string; icon: string; p: THREE.Vector3; r: number; face: number; act: LairAct | 'tv' | 'sofa' | 'snack' | 'juke' | 'fab' | 'medals'; marker: THREE.Group }

const KID_R = 0.32;
const SIT: Pose = { ...KID_STAND, pelvis: { x: 0 }, thigh_L: { x: -1.5, z: 0.08 }, thigh_R: { x: -1.5, z: -0.08 }, shin_L: { x: 1.45 }, shin_R: { x: 1.45 }, torso: { x: -0.12 }, upperarm_L: { x: -0.3, z: 0.2 }, upperarm_R: { x: -0.3, z: -0.2 }, forearm_L: { x: -0.9 }, forearm_R: { x: -0.9 } };
const EAT: Pose = { ...KID_STAND, upperarm_R: { x: -1.0, z: -0.15 }, forearm_R: { x: -2.1 }, head: { x: 0.1 } };
const PLAY: Pose = { ...KID_STAND, upperarm_L: { x: -0.85, z: 0.15 }, upperarm_R: { x: -0.85, z: -0.15 }, forearm_L: { x: -0.7 }, forearm_R: { x: -0.7 }, torso: { x: 0.12 }, head: { x: 0.1 } };
const LOOK_UP: Pose = { ...KID_STAND, head: { x: -0.35 }, torso: { x: -0.06 } };

const TRACKS: [string, string][] = [['theme', 'Rocket Ronnie Theme'], ['workshop', 'Workshop Groove'], ['race', 'Sky Race'], ['rescue', 'Rescue Run'], ['range', 'Target Practice']];
const CHANNELS = ['NEWS', 'CITY CAM', 'CARTOONS', 'WEATHER'];

function canvasTex(w: number, h: number) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return { c, x: c.getContext('2d')!, t };
}
function label(text: string, w = 512, h = 128, bg = 'rgba(16,28,60,.88)', fg = '#ffffff', border = '#40f2ff') {
  const { x, t } = canvasTex(w, h);
  x.fillStyle = bg; x.beginPath(); x.roundRect(6, 6, w - 12, h - 12, h * 0.3); x.fill();
  x.strokeStyle = border; x.lineWidth = 6; x.stroke();
  x.fillStyle = fg; x.font = `italic 900 ${Math.round(h * 0.46)}px system-ui, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h * 0.54);
  return t;
}
function sign(text: string, w: number, h: number, col = '#1d2b6b') {
  const t = label(text, 512, Math.round(512 * h / w), col, '#ffffff', '#ff8514');
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
}

/** the view out of the lair's windows: the sky, the sea and the city far below */
function cityView(night: boolean) {
  const { c, x, t } = canvasTex(1024, 512);
  const g = x.createLinearGradient(0, 0, 0, 512);
  if (night) { g.addColorStop(0, '#060b1e'); g.addColorStop(0.55, '#1b2550'); g.addColorStop(0.62, '#2b2a55'); g.addColorStop(1, '#0a1022'); }
  else { g.addColorStop(0, '#3f8fe0'); g.addColorStop(0.55, '#a8d6ff'); g.addColorStop(0.62, '#d9ecff'); g.addColorStop(1, '#2d6c9e'); }
  x.fillStyle = g; x.fillRect(0, 0, 1024, 512);
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  if (night) for (let i = 0; i < 160; i++) { x.fillStyle = `rgba(255,255,255,${0.3 + rnd() * 0.7})`; x.fillRect(rnd() * 1024, rnd() * 250, 2, 2); }
  else for (let i = 0; i < 9; i++) { x.fillStyle = 'rgba(255,255,255,0.75)'; const cx = rnd() * 1024, cy = 60 + rnd() * 160; for (let k = 0; k < 5; k++) { x.beginPath(); x.ellipse(cx + k * 26, cy + Math.sin(k) * 8, 40, 18, 0, 0, Math.PI * 2); x.fill(); } }
  // far city: three layers of towers, nearer ones darker and bigger
  for (let L = 0; L < 3; L++) {
    const base = 300 + L * 40;
    let px = -20;
    while (px < 1040) {
      const w = 20 + rnd() * (30 + L * 20), h = 30 + rnd() * (90 + L * 60);
      x.fillStyle = night ? ['#1d2547', '#151b36', '#0d1226'][L] : ['#9db6cf', '#7d97b3', '#5d7590'][L];
      x.fillRect(px, base - h, w, h + 80);
      // windows
      x.fillStyle = night ? 'rgba(255,214,120,0.85)' : 'rgba(220,240,255,0.55)';
      for (let wy = base - h + 6; wy < base + 60; wy += 9) for (let wx = px + 4; wx < px + w - 4; wx += 7) if (rnd() < (night ? 0.45 : 0.3)) x.fillRect(wx, wy, 3, 4);
      px += w + rnd() * 8;
    }
  }
  x.fillStyle = night ? '#070b16' : '#3a6d93'; x.fillRect(0, 440, 1024, 72);
  void c;
  return t;
}

/** the lair, its own little world (lights, rooms, Ronnie, the suit in its bay) */
export class Lair {
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(58, 1, 0.08, 220);
  kid = new Kid();
  suit: Suit | null = null;
  mode: 'walk' | 'sit' | 'snack' | 'play' | 'lab' | 'pick' | 'suitup' | 'menu' | 'look' = 'walk';
  /** Holo Deck level, 1-10 (the game keeps it) */
  level = 1;
  hint = '';
  roomName = '';
  /** the spot Ronnie is standing at, if any (the game shows the "A Use" chip) */
  near: Spot | null = null;
  onAct: ((a: LairAct) => void) | null = null;
  onToast: ((t: string, l: string, sub: string) => void) | null = null;
  shake = 0;
  private kidPos = new THREE.Vector3();
  private kidYaw = 0;
  private camYaw = 0;
  private camPitch = 0.18;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  obstacles: { x0: number; x1: number; z0: number; z1: number; round?: boolean }[] = [];
  private spots: Spot[] = [];
  private t = 0;
  private modeT = 0;
  private idleT = 0;
  private bay = new THREE.Vector3(31, 0, 0);
  private bayYaw = -Math.PI / 2;
  private arms: RobotArm[] = [];
  private armT = 0;
  private fabHeads: THREE.Object3D[] = [];
  private fabT = [0, 0, 0];
  private crates: THREE.Object3D[] = [];
  private rivet: Rivet;
  private rivetHome = new THREE.Vector3(-3.4, 1.7, -2.6);
  private tv: { c: HTMLCanvasElement; x: CanvasRenderingContext2D; t: THREE.CanvasTexture; ch: number };
  private arcadeScr: { c: HTMLCanvasElement; x: CanvasRenderingContext2D; t: THREE.CanvasTexture }[] = [];
  private deckScr: { c: HTMLCanvasElement; x: CanvasRenderingContext2D; t: THREE.CanvasTexture };
  private labScr: { c: HTMLCanvasElement; x: CanvasRenderingContext2D; t: THREE.CanvasTexture };
  private views: THREE.MeshBasicMaterial[] = [];
  private night = false;
  private holo: THREE.Group;
  private deckMat = holoGridMaterial(2);
  private ctrlFloor: THREE.ShaderMaterial | null = null;
  life!: LairLife;
  private kidPrev = new THREE.Vector3();
  private skins: THREE.ShaderMaterial[] = [];
  private holoDrones: THREE.Object3D[] = [];
  private juke = 0;
  private arcadeScore = 0;
  private walkin: WalkIn | null = null;
  private keyLight: THREE.DirectionalLight;
  private medalBoxes: THREE.Group[] = [];
  private pcFrames: THREE.MeshBasicMaterial[] = [];
  private scrT = 0;
  private sitAt = new THREE.Vector3(-26.45, 0, -0.45);
  private snackDone = 0;

  constructor(private scale: number) {
    const s = this.scene;
    s.background = new THREE.Color('#10141e');
    // ---------------- lights: bright, friendly indoor light; a key that follows Ronnie for soft shadows
    s.add(new THREE.HemisphereLight('#f2f5ff', '#5a5046', 1.15));
    this.keyLight = new THREE.DirectionalLight('#fff1dc', 1.25);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    const sc = this.keyLight.shadow.camera; sc.left = -12; sc.right = 12; sc.top = 12; sc.bottom = -12; sc.near = 1; sc.far = 40;
    this.keyLight.shadow.bias = -0.0006;
    s.add(this.keyLight, this.keyLight.target);
    const pts: [number, number, number, string, number, number][] = [
      [0, 5.5, 0, '#bfe9ff', 1.6, 22], [25, 8, 0, '#fff0d8', 2.2, 30], [-22, 4, 0, '#ffd9a8', 1.6, 20],
      [-27.5, 3.6, 15, '#cfe0ff', 1.2, 14], [-27.5, 3.8, -15, '#ffe6a0', 1.3, 14], [0, 4.2, 14.5, '#9ff6ff', 2.6, 18], [-5, 3.8, 12, '#e8f4ff', 1.4, 12],
    ];
    for (const [x, y, z, c, i, d] of pts) { const l = new THREE.PointLight(c, i * 6, d, 1.6); l.position.set(x, y, z); s.add(l); }

    // ---------------- rooms (Blender)
    const statics = new THREE.Group(); s.add(statics);
    const shell = wsProp('lr_shell'); statics.add(shell);
    shell.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.receiveShadow = true; } });
    // ceiling light panels (instanced, so they cost nothing in the file)
    {
      const cells: THREE.Vector3[] = [];
      for (const r of LAY.rooms) {
        const w = r.x1 - r.x0, d = r.z1 - r.z0, nx = Math.max(1, Math.round(w / 5)), nz = Math.max(1, Math.round(d / 5));
        for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) cells.push(new THREE.Vector3(r.x0 + (i + 0.5) * w / nx, r.h - 0.04, r.z0 + (k + 0.5) * d / nz));
      }
      const lamp = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.06, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff3d0').multiplyScalar(2.2) }), cells.length);
      const frame = new THREE.InstancedMesh(new THREE.BoxGeometry(1.85, 0.05, 0.72), new THREE.MeshLambertMaterial({ color: '#2b3140' }), cells.length);
      const m = new THREE.Matrix4();
      cells.forEach((p, i) => { m.makeTranslation(p.x, p.y, p.z); lamp.setMatrixAt(i, m); m.makeTranslation(p.x, p.y + 0.03, p.z); frame.setMatrixAt(i, m); });
      s.add(lamp, frame);
    }
    // furniture
    for (const it of LAY.items) {
      let o: THREE.Object3D;
      try { o = wsProp(it.k); } catch { continue; }
      o.position.set(it.x, 0, it.z); o.rotation.y = it.yaw * Math.PI / 180;
      o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      statics.add(o);
      const [w, d] = it.fp;
      if (w > 0 && d > 0) {
        const q = Math.round(it.yaw / 90) % 2 !== 0;
        const hw = (q ? d : w) / 2, hd = (q ? w : d) / 2;
        this.obstacles.push({ x0: it.x - hw, x1: it.x + hw, z0: it.z - hd, z1: it.z + hd, round: it.round });
      }
      if (it.k === 'ws_rack') o.position.y = 0;
    }
    // the bay's two posts behind the suit
    for (const sgn of [-1, 1]) this.obstacles.push({ x0: this.bay.x + 0.3, x1: this.bay.x + 0.9, z0: this.bay.z + sgn * 1.9 - 0.3, z1: this.bay.z + sgn * 1.9 + 0.3 });
    // screens on the props (TV, arcade machines, desk, consoles): canvas pictures
    const screenOf = (it: Item) => {
      const src = wsProp(it.k);
      const sp = src.userData.screen as number[] | undefined;
      if (!sp) return null;
      return sp;
    };
    const mkScreen = (it: Item, w: number, h: number, tex: THREE.Texture, bright = 1.6) => {
      const sp = screenOf(it)!;
      const g = new THREE.Group(); g.position.set(it.x, 0, it.z); g.rotation.y = it.yaw * Math.PI / 180;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(sp[3], sp[4]), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(bright, bright, bright) }));
      m.position.set(sp[0], sp[1], sp[2] + 0.012); m.rotation.x = sp[5] || 0;
      g.add(m); s.add(g);
      void w; void h;
      return m;
    };
    const items = (k: string) => LAY.items.filter((i) => i.k === k);
    this.tv = { ...canvasTex(512, 288), ch: 0 };
    mkScreen(items('lr_tv')[0], 512, 288, this.tv.t, 1.25);
    for (const it of items('lr_arcade')) { const a = canvasTex(256, 208); this.arcadeScr.push(a); mkScreen(it, 256, 208, a.t, 1.5); }
    this.deckScr = canvasTex(512, 180); mkScreen(items('lr_deckconsole')[0], 512, 180, this.deckScr.t, 1.5);
    this.labScr = canvasTex(256, 160); mkScreen(items('ws_console')[0], 256, 160, this.labScr.t, 1.5);
    { const d = canvasTex(256, 148); this.drawDesk(d.x); d.t.needsUpdate = true; mkScreen(items('lr_desk')[0], 256, 148, d.t, 1.3); }

    // windows: the city far below
    for (const w of LAY.windows) {
      if (w.glass) continue;
      const mat = new THREE.MeshBasicMaterial({ map: cityView(false) });
      this.views.push(mat);
      const len = w.a1 - w.a0, hh = w.y1 - w.y0;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(len, hh), mat);
      const c = (w.a0 + w.a1) / 2, y = (w.y0 + w.y1) / 2, off = -w.face * 0.25;
      if (w.axis === 'z') { m.position.set(c, y, w.at + off); m.rotation.y = w.face > 0 ? 0 : Math.PI; }
      else { m.position.set(w.at + off, y, c); m.rotation.y = w.face > 0 ? Math.PI / 2 : -Math.PI / 2; }
      s.add(m);
    }

    // signs over the doorways
    const roomSign = (text: string, x: number, y: number, z: number, ry: number, w = 3.2) => { const m = sign(text, w, w * 0.25); m.position.set(x, y, z); m.rotation.y = ry; s.add(m); };
    roomSign('MACHINE HALL', 9.8, 5.9, 0, -Math.PI / 2, 4);
    roomSign('LOUNGE', -9.8, 4.2, 0, Math.PI / 2);
    roomSign('HOLO DECK', 0, 4.4, 9.8, Math.PI);
    roomSign("RONNIE'S ROOM", -25.5, 3.4, 8.8, Math.PI, 2.6);
    roomSign('TROPHY ROOM', -25.5, 3.4, -8.8, 0, 2.6);
    roomSign('LIFT · HANGAR', 15, 3.45, -12.4, 0, 2.3);
    roomSign('TO THE PAD', 39.4, 7.1, 0, -Math.PI / 2, 4);
    roomSign('FAB-3D PRINTERS', 21.5, 4.0, 12.6, Math.PI, 4.2);
    { const m = sign('ROCKET TOWER', 7, 1.2, '#d8282e'); m.position.set(0, 5.9, -9.82); s.add(m); }
    // posters in Ronnie's room
    {
      const p = canvasTex(256, 360);
      const g = p.x.createLinearGradient(0, 0, 0, 360); g.addColorStop(0, '#1d2b6b'); g.addColorStop(1, '#ff8514');
      p.x.fillStyle = g; p.x.fillRect(0, 0, 256, 360);
      p.x.fillStyle = '#ffffff'; p.x.font = 'italic 900 40px system-ui'; p.x.textAlign = 'center'; p.x.fillText('ROCKET', 128, 60); p.x.fillText('RONNIE', 128, 104);
      p.x.fillStyle = '#ffd23a'; p.x.beginPath(); p.x.moveTo(128, 140); p.x.lineTo(160, 260); p.x.lineTo(96, 260); p.x.fill();
      p.x.fillStyle = '#d8282e'; p.x.fillRect(108, 260, 40, 40); p.x.fillStyle = '#40f2ff'; p.x.beginPath(); p.x.arc(128, 200, 14, 0, 7); p.x.fill();
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.7), new THREE.MeshLambertMaterial({ map: p.t })); m.position.set(-21.2, 2.2, 15); m.rotation.y = -Math.PI / 2; s.add(m);
      const q = canvasTex(360, 256);
      q.x.fillStyle = '#e8f2ff'; q.x.fillRect(0, 0, 360, 256); q.x.fillStyle = '#3a8bd8'; q.x.fillRect(10, 10, 340, 236);
      q.x.fillStyle = '#5cae4a'; for (const [cx, cy, r] of [[100, 120, 50], [240, 90, 40], [210, 180, 30], [300, 200, 22]]) { q.x.beginPath(); q.x.arc(cx, cy, r, 0, 7); q.x.fill(); }
      q.x.fillStyle = '#fff'; q.x.font = 'bold 24px system-ui'; q.x.fillText('MY ISLANDS', 110, 40);
      const m2 = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.28), new THREE.MeshLambertMaterial({ map: q.t })); m2.position.set(-27.5, 2.3, 20.8); m2.rotation.y = Math.PI; s.add(m2);
    }

    // ---------------- the Holo Deck beyond the glass: a dark room drawn with glowing grid lines
    {
      const D = LAY.deck;
      const box = new THREE.Mesh(new THREE.BoxGeometry(D.x1 - D.x0, D.h, D.z1 - D.z0), this.deckMat);
      box.position.set((D.x0 + D.x1) / 2, D.h / 2 - 0.01, (D.z0 + D.z1) / 2);
      this.deckMat.uniforms.uCentre.value.set(0, 0, (D.z0 + D.z1) / 2);
      s.add(box);
      // the control room floor glows with the same grid, softer
      const C = LAY.rooms.find((r: any) => r.id === 'control');
      if (C) {
        const fm = holoGridMaterial(1, THREE.FrontSide);
        fm.uniforms.uBase.value.set('#25344a'); fm.uniforms.uK.value = 0.45; fm.uniforms.uCentre.value.set(0, 0, 19);
        this.ctrlFloor = fm;
        const fl = new THREE.Mesh(new THREE.PlaneGeometry(C.x1 - C.x0, C.z1 - C.z0).rotateX(-Math.PI / 2), fm);
        fl.position.set((C.x0 + C.x1) / 2, 0.012, (C.z0 + C.z1) / 2); s.add(fl);
      }
      // a few training drones idling in the hologram
      for (let i = 0; i < 3; i++) {
        const d = this.holoDrone(); d.position.set(-8 + i * 8, 4 + i, 34 + (i % 2) * 6); s.add(d); this.holoDrones.push(d);
      }
      // the closed deck door panel (it slides open when you go in)
      const door = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 3.3), holoSkin(new THREE.Color(0.3, 1.2, 2.0)));
      door.position.set(-6.5, 1.65, 19.02); door.rotation.y = Math.PI; s.add(door); this.skins.push(door.material as THREE.ShaderMaterial);
    }

    // ---------------- the holo mission table: a little glowing model of the islands and the city
    this.holo = new THREE.Group(); this.holo.position.set(0, 1.05, 0); s.add(this.holo);
    {
      const sk = holoSkin(); this.skins.push(sk);
      // Version 28: the islands, city and Rocket Tower are Blender models (mission_props.py) in the hologram shader
      const skinAll = (o: THREE.Object3D, m: THREE.Material) => { o.traverse((c) => { const mm = c as THREE.Mesh; if (mm.isMesh) { mm.material = m; mm.castShadow = mm.receiveShadow = false; } }); return o; };
      this.holo.add(skinAll(prop('holo_islands'), sk));
      const tower = new THREE.Mesh(new THREE.BufferGeometry(), holoSkin(new THREE.Color(2.2, 0.9, 0.3)));
      const tw = skinAll(prop('holo_tower'), tower.material as THREE.Material); tw.position.set(0.45, 0.1, 0.25); this.holo.add(tw);
      this.skins.push(tower.material as THREE.ShaderMaterial);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 1.6, 32, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.5, 0.7), transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.y = 0.75; this.holo.add(beam);
    }
    // ---------------- Rivet the helper robot hovers by the table
    this.rivet = new Rivet();
    this.rivet.root.position.copy(this.rivetHome);
    s.add(this.rivet.root);

    // ---------------- Machine Hall life: robot arms at the bay, fabricator heads, crates on the conveyor
    for (const side of [-1, 1]) {
      const g = new THREE.Group(); g.position.copy(this.bay); g.rotation.y = this.bayYaw; s.add(g);
      const a = new RobotArm(side, new THREE.Vector3(side * 1.1, 2.2, 0.6));
      g.add(a.base); this.arms.push(a);
    }
    for (const it of items('lr_fab')) {
      const h = wsProp('lr_fab_head'); h.position.set(it.x, 2.45, it.z); s.add(h); this.fabHeads.push(h);
    }
    for (let i = 0; i < 5; i++) { const c = wsProp('ws_crate'); c.scale.setScalar(0.85); s.add(c); this.crates.push(c); }

    // ---------------- trophy room: medals in the cases and the postcard wall
    for (const it of items('lr_pedestal')) {
      const g = new THREE.Group(); g.position.set(it.x, 1.36, it.z); s.add(g); this.medalBoxes.push(g);
    }
    for (let i = 0; i < 18; i++) {
      const col = i % 6, row = Math.floor(i / 6);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.86, 1.12), new THREE.MeshLambertMaterial({ color: '#2b3140' }));
      const z = -19.3 + col * 1.6, y = 3.4 - row * 1.0;
      frame.position.set(-21.18, y, z); s.add(frame);
      const pm = new THREE.MeshBasicMaterial({ color: '#334' });
      const pic = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.75), pm); pic.position.set(-21.21, y, z); pic.rotation.y = -Math.PI / 2; s.add(pic);
      this.pcFrames.push(pm);
    }
    { const m = sign('POSTCARDS', 2.6, 0.5); m.position.set(-21.2, 4.1, -15.3); m.rotation.y = -Math.PI / 2; s.add(m); }

    // Version 27: tech and robots everywhere (lairlife.ts)
    this.life = new LairLife({ scene: s, statics, obstacles: this.obstacles, free: (x, z) => this.free(x, z), roomAt: (x, z) => this.roomAt(x, z) });
    this.panelWalls(shell);
    mergeStatic(statics);

    // ---------------- the things to use (glowing rings on the floor)
    const bayBack = this.bay.clone().add(new THREE.Vector3(Math.sin(this.bayYaw), 0, Math.cos(this.bayYaw)).multiplyScalar(-0.75 * scale));
    const add = (id: string, label: string, icon: string, x: number, z: number, face: number, act: Spot['act'], r = 1.0) => {
      const p = new THREE.Vector3(x, 0, z);
      const marker = this.marker(icon);
      marker.position.copy(p); s.add(marker);
      this.spots.push({ id, label, icon, p, r, face: face * Math.PI / 180, act, marker });
    };
    add('fly', 'Suit up and fly', '🚀', bayBack.x, bayBack.z, -90, 'fly', 0.7);
    add('lab', 'Change your suit', '🔧', 25.4, -4.5, 90, 'lab');
    add('fab', 'Print a part', '🖨️', 21.5, 9.4, 0, 'fab');
    add('lift', 'Lift down to the hangar', '🛗', 15, -11.3, 180, 'lift');
    add('missions', 'Pick a mission', '🗺️', 0, -2.6, 0, 'missions', 1.1);
    add('rivet', 'Talk to Rivet', '🤖', -3.4, -1.4, 180, 'rivet');
    add('sofa', 'Sit and watch TV', '📺', -24.6, -0.8, -90, 'sofa', 1.1);
    add('arcade', 'Play the arcade', '🕹️', -17.7, 7.0, 0, 'arcade');
    add('juke', 'Change the music', '🎵', -20.5, -7.0, 180, 'juke');
    add('snack', 'Grab a snack', '🍎', -11.3, -7.0, 180, 'snack');
    add('sleep', 'Have a nap', '🛏️', -28.3, 18.2, 0, 'sleep');
    add('medals', 'Look at your medals', '🏅', -27.5, -14.2, 180, 'medals', 1.2);
    add('postcards', 'Look at your postcards', '📮', -22.6, -15.3, 90, 'postcards');
    add('board', 'Challenge board', '⭐', -27.5, -18.9, 180, 'board');
    add('train', 'Holo Deck training', '🎯', 0, 14.6, 0, 'train', 1.1);
    add('deck', 'Enter the Holo Deck', '🎯', -6.5, 17.6, 0, 'train');

    this.kidPos.set(this.bay.x - 2.6, 0, this.bay.z + 0.4);
    s.add(this.kid.root);
  }

  private holoDrone() {
    const src = sentryModel();
    const o = src ? src.clone(true) : new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 8));
    const sk = holoSkin(new THREE.Color(0.35, 1.4, 2.3)); this.skins.push(sk);
    o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) m.material = sk; });
    o.scale.setScalar(1.5);
    return o;
  }

  private marker(icon: string) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color('#40f2ff').multiplyScalar(1.6), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    ring.position.y = 0.02; g.add(ring);
    const { x, t } = canvasTex(128, 128);
    x.fillStyle = 'rgba(16,28,60,.85)'; x.beginPath(); x.arc(64, 64, 58, 0, 7); x.fill(); x.strokeStyle = '#40f2ff'; x.lineWidth = 7; x.stroke();
    x.font = '64px system-ui, "Apple Color Emoji", "Segoe UI Emoji"'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(icon, 64, 70);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, transparent: true })); sp.scale.setScalar(0.45); sp.position.y = 1.9; g.add(sp);
    return g;
  }

  /** put the player's suit in its bay (a fresh Suit built by the game) */
  setSuit(suit: Suit) {
    if (this.suit) this.suit.root.removeFromParent();
    this.suit = suit;
    suit.root.position.copy(this.bay).setY(0.36);
    suit.root.rotation.set(0, this.bayYaw, 0);
    suit.root.scale.setScalar(this.scale);
    suit.setPose('stand', 30);
    for (let i = 0; i < 20; i++) suit.update(0.05);
    suit.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m.material as THREE.ShaderMaterial).isShaderMaterial) m.castShadow = true; });
    this.scene.add(suit.root);
  }

  /** arrive: Ronnie has just climbed out of the suit in the Machine Hall */
  arrive(scale: number) {
    this.scale = scale;
    this.mode = 'walk'; this.modeT = 0;
    if (this.walkin) { this.walkin.dispose(); this.walkin = null; }
    this.kid.root.visible = true;
    this.kidPos.set(this.bay.x - 3.6, 0, this.bay.z + 1.2);
    this.kidYaw = Math.PI / 2 + 0.4; this.camYaw = Math.PI / 2 + 0.55;
    this.wantCam(this.camPos, this.camLook);
    this.hint = 'Welcome to your lair! Walk to a glowing ring and press A to use it';
    this.idleT = 0;
  }

  setNight(night: boolean) {
    if (night === this.night && this.views[0]?.map) return;
    this.night = night;
    const t = cityView(night);
    for (const m of this.views) { m.map?.dispose(); m.map = t; m.needsUpdate = true; }
  }

  /** medals in the cases (mission name, medal) and postcard pictures on the wall */
  setTrophies(medals: { name: string; medal: string | null }[], cards: (string | null)[]) {
    medals.forEach((md, i) => {
      const g = this.medalBoxes[i]; if (!g) return;
      g.clear();
      const col = md.medal === 'gold' ? '#ffcc33' : md.medal === 'silver' ? '#d8dde6' : md.medal === 'bronze' ? '#d98a4a' : '#3a4152';
      // Version 28: Blender medal (disc, star, ribbon), metal tinted per medal
      const disc = prop('m_medal', { cast: false });
      const metal = new THREE.MeshStandardMaterial({ color: col, metalness: md.medal ? 0.8 : 0.1, roughness: 0.3, emissive: col, emissiveIntensity: md.medal ? 0.25 : 0 });
      disc.traverse((c) => { const mm = c as THREE.Mesh; if (mm.isMesh && (mm.material as THREE.Material).name === 'medal') mm.material = metal; });
      disc.userData.spin = true; g.add(disc);
      const lb = new THREE.Sprite(new THREE.SpriteMaterial({ map: label(md.name.toUpperCase(), 512, 96), depthWrite: false })); lb.scale.set(0.9, 0.17, 1); lb.position.y = 0.48; g.add(lb);
    });
    cards.forEach((src, i) => {
      const m = this.pcFrames[i]; if (!m) return;
      if (src && src.startsWith('data:image/')) { const tex = new THREE.TextureLoader().load(src); tex.colorSpace = THREE.SRGBColorSpace; m.map = tex; m.color.set('#ffffff'); }
      else if (src) { m.map = label('★', 128, 96, '#1d2b6b', '#ffd23a', '#ff8514'); m.color.set('#ffffff'); }
      else { m.map = label('?', 128, 96, '#22283a', '#55607a', '#3a4152'); m.color.set('#ffffff'); }
      m.needsUpdate = true;
    });
  }

  // ------------------------------------------------------------------ walking
  private inRoomSpace(x: number, z: number, r: number) {
    for (const R of LAY.rooms) if (x > R.x0 + 0.15 + r && x < R.x1 - 0.15 - r && z > R.z0 + 0.15 + r && z < R.z1 - 0.15 - r) return R;
    for (const d of LAY.doors) {
      if (d.closed) continue;
      if (d.axis === 'x' ? (Math.abs(x - d.at) < 0.8 && z > d.a0 + r && z < d.a1 - r) : (Math.abs(z - d.at) < 0.8 && x > d.a0 + r && x < d.a1 - r)) return true;
    }
    return null;
  }
  free(x: number, z: number) {
    if (!this.inRoomSpace(x, z, KID_R)) return false;
    for (const o of this.obstacles) {
      if (o.round) { const cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2, rr = (o.x1 - o.x0) / 2 + KID_R; if ((x - cx) ** 2 + (z - cz) ** 2 < rr * rr) return false; }
      else if (x > o.x0 - KID_R && x < o.x1 + KID_R && z > o.z0 - KID_R && z < o.z1 + KID_R) return false;
    }
    // the suit itself (he climbs in from behind, at the glowing ring)
    if (Math.hypot(x - this.bay.x, z - this.bay.z) < 0.55 * this.scale + KID_R) return false;
    return true;
  }
  /** Version 27: sleek sci-fi panelling on the walls (seams, a darker lower band) and a panel grid on the ceilings */
  private panelWalls(shell: THREE.Object3D) {
    const done = new Set<THREE.Material>();
    shell.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshToonMaterial;
      if (done.has(mat) || (mat.name !== 'L_wall' && mat.name !== 'L_ceiling')) return;
      done.add(mat);
      const wall = mat.name === 'L_wall';
      mat.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
          .replace('#include <color_fragment>', wall ? `#include <color_fragment>
            {
              float u = vWP.x + vWP.z;
              float lx = abs(fract(u / 2.4 + 0.5) - 0.5) * 2.4;
              float ly = abs(fract((vWP.y - 1.05) / 1.5 + 0.5) - 0.5) * 1.5;
              float seam = 1.0 - smoothstep(0.012, 0.035, min(lx, ly));
              diffuseColor.rgb *= 1.0 - 0.32 * seam;
              float low = 1.0 - smoothstep(1.0, 1.04, vWP.y);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.42, 0.47, 0.58), low);
              diffuseColor.rgb *= 0.94 + 0.06 * fract(sin(floor(u / 2.4) * 12.9898 + floor((vWP.y - 1.05) / 1.5) * 78.233) * 43758.5);
            }` : `#include <color_fragment>
            {
              float lx = abs(fract(vWP.x / 1.25 + 0.5) - 0.5) * 1.25, lz = abs(fract(vWP.z / 1.25 + 0.5) - 0.5) * 1.25;
              diffuseColor.rgb *= 1.0 - 0.28 * (1.0 - smoothstep(0.01, 0.03, min(lx, lz)));
            }`);
      };
      mat.customProgramCacheKey = () => (wall ? 'lair-wall-v27' : 'lair-ceil-v27');
      mat.needsUpdate = true;
    });
  }

  roomAt(x: number, z: number) { for (const R of LAY.rooms) if (x >= R.x0 && x <= R.x1 && z >= R.z0 && z <= R.z1) return R; return null; }

  private wantCam(pos: THREE.Vector3, look: THREE.Vector3) {
    const head = this.kidPos.clone().setY(1.25);
    const d = 3.4, cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    const dir = new THREE.Vector3(-Math.sin(this.camYaw) * cp, sp + 0.08, -Math.cos(this.camYaw) * cp);
    // pull in so the camera never ends up behind a wall
    let k = 0.4;
    const p = new THREE.Vector3();
    while (k < d) { p.copy(head).addScaledVector(dir, k + 0.2); if (!this.inRoomSpace(p.x, p.z, 0.12)) break; k += 0.1; }
    pos.copy(head).addScaledVector(dir, Math.max(0.45, k - 0.1));
    const room = this.roomAt(pos.x, pos.z);
    if (room && pos.y > room.h - 0.3) pos.y = room.h - 0.3;
    look.copy(head).add(new THREE.Vector3(Math.sin(this.camYaw) * 1.4, -0.15, Math.cos(this.camYaw) * 1.4));
  }

  /** game actions this frame (A to use, B to stand up / back out) */
  update(dt: number, acts: Action[]) {
    this.t += dt; this.modeT += dt;
    const s = input.state, k = this.kid;
    let v = 0;
    // shared bits of life
    for (const m of this.skins) m.uniforms.uTime.value = this.t;
    this.deckMat.uniforms.uTime.value = this.t;
    if (this.ctrlFloor) this.ctrlFloor.uniforms.uTime.value = this.t;
    this.holo.rotation.y += dt * 0.3;
    this.holoDrones.forEach((d, i) => { d.position.x = -8 + i * 8 + Math.sin(this.t * 0.6 + i * 2) * 4; d.position.y = 4 + i + Math.sin(this.t * 1.3 + i) * 0.6; d.rotation.y = this.t * 0.5 + i; });
    for (const g of this.medalBoxes) for (const c of g.children) if (c.userData.spin) c.rotation.y += dt * 1.2;
    this.lifeUpdate(dt);
    {
      const moving = this.kidPrev.distanceToSquared(this.kidPos) > 1e-6; this.kidPrev.copy(this.kidPos);
      this.life.update(dt, this.kidPos, moving, this.roomAt(this.kidPos.x, this.kidPos.z)?.id);
      for (const a of this.arms) if (a.reaching && Math.random() < dt * 6) this.life.weld(a.tipWorld());
    }

    if (this.mode === 'suitup' && this.walkin) {
      this.walkin.update(dt);
      this.shake = this.walkin.shake;
      if (this.walkin.phase === 'done') { this.mode = 'menu'; this.onAct?.('fly'); }
      this.screens(dt);
      return;
    }
    if (this.mode === 'walk') {
      let mx = s.lx, my = s.ly;
      const mag = Math.min(1, Math.hypot(mx, my));
      if (mag < 0.15) { mx = 0; my = 0; }
      const cf = new THREE.Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
      const cr = new THREE.Vector3(-Math.cos(this.camYaw), 0, Math.sin(this.camYaw));
      const dir = cf.multiplyScalar(my).addScaledVector(cr, mx);
      const speed = mag < 0.15 ? 0 : (s.boost ? KID_RUN : KID_WALK * 1.15) * Math.min(1, mag * 1.2);
      if (speed > 0) {
        const want = Math.atan2(dir.x, dir.z);
        let d = want - this.kidYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        this.kidYaw += d * (1 - Math.exp(-dt * 10));
        dir.normalize();
        const nx = this.kidPos.x + dir.x * speed * dt, nz = this.kidPos.z + dir.z * speed * dt;
        if (this.free(nx, nz)) { this.kidPos.x = nx; this.kidPos.z = nz; v = speed; }
        else if (this.free(nx, this.kidPos.z)) { this.kidPos.x = nx; v = speed * Math.abs(dir.x); }
        else if (this.free(this.kidPos.x, nz)) { this.kidPos.z = nz; v = speed * Math.abs(dir.z); }
        this.idleT = 0;
      } else this.idleT += dt;
      // camera: swings round behind him as he walks; the right stick (or drag) turns and tilts it
      if (v > 0.3) { let d = this.kidYaw - this.camYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.camYaw += d * (1 - Math.exp(-dt * 1.4)); }
      this.camYaw -= s.rx * dt * 2.4 + (s.kx || 0) * dt * 2.0;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch - s.ry * dt * 1.2, -0.15, 0.7);
      // the nearest thing to use
      this.near = null;
      let bd = 9;
      for (const sp of this.spots) {
        const d = Math.hypot(this.kidPos.x - sp.p.x, this.kidPos.z - sp.p.z);
        if (d < sp.r && d < bd) { bd = d; this.near = sp; }
      }
      const room = this.roomAt(this.kidPos.x, this.kidPos.z);
      if (room && room.name !== this.roomName) { this.roomName = room.name; this.hint = ROOM_TIPS[room.id] || ''; this.idleT = 0; }
      if (this.near) this.hint = this.near.label;
      else if (this.life.near(this.kidPos)) this.hint = 'A: play with SPROCKET the robot pup';
      else if (this.idleT > 8) this.hint = 'Walk to a glowing ring and press A to use it';
      for (const a of acts) if (a === 'ok' || a === 'rb') {
        if (this.near) { this.use(this.near); break; }
        if (this.life.near(this.kidPos)) { const msg = this.life.dogTrick(); if (msg) this.hint = msg; break; }
      }
      this.gait(dt, v);
      k.setPose(k.gaitPose(), 14);
    } else if (this.mode === 'sit') {
      // on the sofa watching TV: A changes the channel, the stick (or B) gets up
      this.kidPos.lerp(this.sitAt, 1 - Math.exp(-dt * 6));
      let d = Math.PI / 2 * -1 - this.kidYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.kidYaw += d * (1 - Math.exp(-dt * 6));
      k.amp = 0; k.setPose(SIT, 8);
      this.hint = 'A: change channel · move to get up';
      for (const a of acts) if (a === 'ok' || a === 'rb') { this.tv.ch = (this.tv.ch + 1) % CHANNELS.length; sfx.click(); sfx.blip(1400, 0.04); }
      if (this.modeT > 0.6 && (Math.hypot(s.lx, s.ly) > 0.5 || acts.includes('back'))) { this.mode = 'walk'; this.modeT = 0; this.kidPos.set(-24.6, 0, -0.6); sfx.whoosh(); }
    } else if (this.mode === 'snack' || this.mode === 'play' || this.mode === 'look') {
      k.amp = 0;
      k.setPose(this.mode === 'snack' ? (this.modeT % 0.8 < 0.45 ? EAT : KID_STAND) : this.mode === 'play' ? { ...PLAY, upperarm_L: { x: -0.85 + Math.sin(this.t * 18) * 0.12, z: 0.15 } } : LOOK_UP, 12);
      if (this.mode === 'play') this.arcadeTick(dt);
      const len = this.mode === 'snack' ? 2.2 : this.mode === 'play' ? 3.6 : 2.6;
      if (this.mode === 'snack' && Math.floor((this.modeT - dt) / 0.8) !== Math.floor(this.modeT / 0.8)) { sfx.pop(); }
      if (this.modeT > len || (this.modeT > 0.5 && acts.includes('back'))) this.endPose();
    } else {
      // lab / level picker / menus: Ronnie stands still
      k.amp = 0; k.setPose(KID_STAND, 8);
    }
    // camera
    if (this.mode === 'lab') {
      const f = new THREE.Vector3(Math.sin(this.bayYaw), 0, Math.cos(this.bayYaw));
      const a = this.t * 0.0 + this.labYaw;
      const mid = this.bay.clone().setY(1.2 * this.scale);
      const want = mid.clone().add(new THREE.Vector3(Math.sin(a) * 4.4, 0.6, Math.cos(a) * 4.4).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(f.x, f.z)));
      this.camPos.lerp(want, 1 - Math.exp(-dt * 4)); this.camLook.lerp(mid, 1 - Math.exp(-dt * 5));
      this.labYaw -= s.rx * dt * 1.6;
    } else if (this.mode === 'pick') {
      const want = new THREE.Vector3(0, 2.1, 13.4), look = new THREE.Vector3(0, 1.6, 17.3);
      this.camPos.lerp(want, 1 - Math.exp(-dt * 4)); this.camLook.lerp(look, 1 - Math.exp(-dt * 5));
    } else if (this.mode === 'sit') {
      const want = new THREE.Vector3(-23.4, 3.3, 2.7), look = new THREE.Vector3(-30.5, 1.1, -0.8);
      this.camPos.lerp(want, 1 - Math.exp(-dt * 3)); this.camLook.lerp(look, 1 - Math.exp(-dt * 4));
    } else if (this.mode !== 'menu') {
      this.wantCam(tA, tB);
      this.camPos.lerp(tA, 1 - Math.exp(-dt * 6));
      this.camLook.lerp(tB, 1 - Math.exp(-dt * 8));
    }
    this.kid.root.position.copy(this.kidPos);
    this.kid.root.position.y += this.mode === 'walk' ? k.bob() : this.mode === 'sit' ? -0.12 : 0;
    this.kid.root.rotation.y = this.kidYaw;
    k.update(dt);
    if (this.suit) this.suit.update(dt);
    this.screens(dt);
    // markers: brighter when close, the one you stand on bobs its icon
    for (const sp of this.spots) {
      const d = Math.hypot(this.kidPos.x - sp.p.x, this.kidPos.z - sp.p.z);
      sp.marker.visible = this.mode === 'walk' && d < 14;
      const ring = sp.marker.children[0] as THREE.Mesh, icon = sp.marker.children[1] as THREE.Sprite;
      (ring.material as THREE.MeshBasicMaterial).opacity = sp === this.near ? 1 : 0.45 + 0.2 * Math.sin(this.t * 4 + sp.p.x);
      ring.scale.setScalar(sp === this.near ? 1.15 + Math.sin(this.t * 8) * 0.05 : 1);
      icon.position.y = 1.9 + Math.sin(this.t * 3 + sp.p.z) * 0.08 + (sp === this.near ? 0.15 : 0);
    }
    this.place();
  }
  labYaw = 0.5;

  private gait(dt: number, v: number) {
    const k = this.kid;
    const ampT = smooth01(v / 0.6) * (0.5 + 0.5 * Math.min(1, v / KID_WALK));
    k.amp += (ampT - k.amp) * (1 - Math.exp(-dt * 8));
    const runT = Math.max(0, Math.min(1, (v - KID_WALK) / (KID_RUN - KID_WALK) * 1.4));
    k.run += (runT - k.run) * (1 - Math.exp(-dt * 6));
    const stride = (GAIT_STRIDE.walk + (GAIT_STRIDE.run - GAIT_STRIDE.walk) * k.run) * KID_LEG * Math.max(0.35, k.amp);
    const prev = k.ph;
    k.ph += dt * (v / stride);
    if (v > 0.3 && Math.floor(prev * 2) !== Math.floor(k.ph * 2)) sfx.step(0.3 + 0.2 * k.run);
  }

  private place() {
    this.cam.position.copy(this.camPos);
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - 0.02); this.cam.position.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(this.shake * 0.2)); }
    this.cam.up.set(0, 1, 0);
    this.cam.lookAt(this.camLook);
    // the shadow light follows Ronnie
    this.keyLight.position.copy(this.kidPos).add(new THREE.Vector3(6, 14, 8));
    this.keyLight.target.position.copy(this.kidPos);
  }

  private face(sp: Spot) { this.kidYaw = sp.face; this.camYaw = sp.face - 0.25; }

  private use(sp: Spot) {
    sfx.click();
    this.modeT = 0;
    switch (sp.act) {
      case 'fly': {
        if (!this.suit) return;
        this.mode = 'suitup'; this.hint = 'Suiting up!';
        const stub = { groundAt: () => 0.36, launchDir: this.bayYaw, hangarDoor: this.bay.clone(), trail: { start: this.kidPos.clone(), suit: this.bay.clone(), yaw: this.bayYaw, pts: [] } } as unknown as World;
        this.walkin = new WalkIn(this.scene, this.suit, stub, this.cam, this.scale, {
          suit: this.bay.clone().setY(0.36), kid: this.kidPos.clone().setY(0.36), yaw: this.bayYaw, kidYaw: this.kidYaw, camPos: this.camPos.clone(), camLook: this.camLook.clone(),
        });
        this.kid.root.visible = false;
        break;
      }
      case 'sofa': this.mode = 'sit'; sfx.whoosh(); break;
      case 'snack': {
        this.face(sp); this.mode = 'snack';
        const n = ['YUM!', 'CRUNCH!', 'MUNCH!'][this.snackDone++ % 3];
        this.hint = n + ' ' + ['An apple a day keeps the robots away!', 'Pilots need their energy!', 'Tasty! Ready for the next mission!'][this.snackDone % 3];
        sfx.chime([660, 880], 0.06, 0.12);
        break;
      }
      case 'juke': {
        this.juke = (this.juke + 1) % TRACKS.length;
        sfx.music(TRACKS[this.juke][0], { fade: 1 }); sfx.musicLevel(0.8);
        this.onToast?.('🎵 NOW PLAYING', TRACKS[this.juke][1], 'Press A again for the next song');
        break;
      }
      case 'fab': {
        this.face(sp); this.mode = 'look';
        this.fabT = [2.6, 2.6, 2.6];
        sfx.servo(0.6, true); sfx.whirr(0.6);
        this.hint = 'The FAB-3D printers are making new parts!';
        break;
      }
      case 'medals': this.face(sp); this.mode = 'look'; this.hint = 'Every mission medal you win goes in these cases'; sfx.chime([784, 988, 1175], 0.07, 0.12); break;
      case 'tv': break;
      case 'arcade': this.face(sp); this.mode = 'play'; this.arcadeScore = 0; this.hint = 'ASTRO BLASTER! Beat your high score'; sfx.countBeep(false); break;
      case 'rivet': {
        this.rivet.setMood(['happy', 'wow', 'wink', 'love'][Math.floor(Math.random() * 4)] as 'happy', 3);
        this.rivet.talking = true; setTimeout(() => { this.rivet.talking = false; }, 2200);
        this.hint = RIVET_TIPS[Math.floor(this.t * 7) % RIVET_TIPS.length];
        sfx.chime([523, 659, 784], 0.05, 0.1);
        this.onAct?.('rivet');
        break;
      }
      case 'train': this.mode = 'pick'; this.onAct?.('train'); break;
      case 'lab': this.mode = 'lab'; this.labYaw = 0.5; this.onAct?.('lab'); break;
      default: this.mode = 'menu'; this.onAct?.(sp.act as LairAct);
    }
  }

  private endPose() {
    if (this.mode === 'play') {
      const best = Number(localStorage.getItem('skyforge.arcade') || 0);
      if (this.arcadeScore > best) { localStorage.setItem('skyforge.arcade', String(this.arcadeScore)); this.onToast?.('🕹️ NEW HIGH SCORE!', String(this.arcadeScore), 'ASTRO BLASTER'); sfx.win(); }
      else this.onToast?.('🕹️ GAME OVER', String(this.arcadeScore), `High score ${best}`);
    }
    this.mode = 'walk'; this.modeT = 0;
  }

  /** back to walking (after a menu, the suit lab or the level picker closes) */
  resume() { this.mode = 'walk'; this.modeT = 0; this.kid.root.visible = true; }

  private arcadeTick(dt: number) {
    if (Math.random() < dt * 6) { this.arcadeScore += 50 * (1 + Math.floor(Math.random() * 4)); sfx.blip(900 + Math.random() * 900, 0.03); }
  }

  private lifeUpdate(dt: number) {
    // robot arms tinker with the suit now and then
    this.armT -= dt;
    if (this.armT <= 0 && this.suit) {
      this.armT = 1.6 + Math.random() * 2.5;
      const a = this.arms[Math.floor(Math.random() * 2)];
      const j = Object.values(this.suit.joints)[Math.floor(Math.random() * 8)];
      a.reach(j.getWorldPosition(new THREE.Vector3()).sub(a.base.parent!.position).applyAxisAngle(new THREE.Vector3(0, 1, 0), -this.bayYaw), 0.9);
    }
    for (const a of this.arms) a.update(dt);
    // fabricator heads zig-zag (fast when Ronnie asked for a part)
    this.fabHeads.forEach((h, i) => {
      this.fabT[i] = Math.max(0, this.fabT[i] - dt);
      const sp = this.fabT[i] > 0 ? 4 : 0.8;
      const it = LAY.items.filter((x) => x.k === 'lr_fab')[i];
      h.position.x = it.x + Math.sin(this.t * sp + i) * 0.8;
      h.position.z = it.z + Math.cos(this.t * sp * 1.3 + i) * 0.45;
    });
    // crates ride the conveyor and drop back to the start
    this.crates.forEach((c, i) => {
      const u = ((this.t * 0.6 + i * 2.6) % 13) / 13;
      c.position.set(35.5, 0.96, -7.5 + u * 13);
      c.rotation.y = i;
    });
    // Rivet bobs by the table and turns to look at Ronnie
    const r = this.rivet.root;
    r.position.set(this.rivetHome.x, this.rivetHome.y + Math.sin(this.t * 1.6) * 0.08, this.rivetHome.z);
    const want = Math.atan2(this.kidPos.x - r.position.x, this.kidPos.z - r.position.z);
    let d = want - r.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); r.rotation.y += d * (1 - Math.exp(-dt * 3));
    this.rivet.update(dt);
  }

  private screens(dt: number) {
    this.scrT -= dt;
    if (this.scrT > 0) return;
    this.scrT = 0.1;
    const room = this.roomAt(this.kidPos.x, this.kidPos.z)?.id;
    if (room === 'lounge') { this.drawTV(); this.arcadeScr.forEach((a, i) => this.drawArcade(a.x, i)); this.tv.t.needsUpdate = true; this.arcadeScr.forEach((a) => (a.t.needsUpdate = true)); }
    if (room === 'control' || room === 'atrium') { this.drawDeck(); this.deckScr.t.needsUpdate = true; }
    if (room === 'hall') { this.drawLab(); this.labScr.t.needsUpdate = true; }
  }

  private drawTV() {
    const x = this.tv.x, W = 512, H = 288, ch = CHANNELS[this.tv.ch], t = this.t;
    if (ch === 'NEWS') {
      x.fillStyle = '#1a3a8a'; x.fillRect(0, 0, W, H);
      x.fillStyle = '#d8282e'; x.fillRect(0, 210, W, 44);
      x.fillStyle = '#fff'; x.font = 'bold 26px system-ui'; x.fillText('BREAKING NEWS', 14, 240);
      x.fillStyle = '#0d1a40'; x.fillRect(0, 254, W, 34);
      x.fillStyle = '#ffd23a'; x.font = 'bold 20px system-ui';
      const msg = '  ROCKET RONNIE SPOTTED OVER THE CITY AGAIN!  ·  NEW TOWER OPENS DOWNTOWN  ·  BALLOONS POPPED AT TARGET RANGE  ·  WEATHER: PERFECT FOR FLYING  ·';
      const off = (t * 90) % (msg.length * 10);
      x.fillText(msg + msg, 10 - off, 278);
      x.fillStyle = '#ff8514'; x.beginPath(); x.moveTo(330 + Math.sin(t) * 40, 80); x.lineTo(360 + Math.sin(t) * 40, 140); x.lineTo(300 + Math.sin(t) * 40, 140); x.fill();
      x.fillStyle = '#40f2ff'; x.beginPath(); x.arc(330 + Math.sin(t) * 40, 160, 10 + Math.random() * 4, 0, 7); x.fill();
      x.fillStyle = '#fff'; x.font = 'italic 900 34px system-ui'; x.fillText('SKY HERO!', 30, 110);
    } else if (ch === 'CITY CAM') {
      const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#79b8f0'); g.addColorStop(1, '#cfe8ff'); x.fillStyle = g; x.fillRect(0, 0, W, H);
      for (let i = 0; i < 12; i++) { x.fillStyle = i % 2 ? '#7d97b3' : '#5d7590'; const h = 60 + ((i * 53) % 120); x.fillRect(i * 44, H - h, 40, h); }
      for (let i = 0; i < 6; i++) { x.fillStyle = ['#ff3030', '#ffd23a', '#3a8bd8'][i % 3]; x.fillRect(((t * 60 + i * 90) % (W + 40)) - 40, H - 14, 26, 10); }
      x.fillStyle = '#fff'; x.font = 'bold 18px system-ui'; x.fillText('● LIVE  CITY CAM 3', 12, 26);
    } else if (ch === 'CARTOONS') {
      x.fillStyle = `hsl(${(t * 40) % 360},70%,60%)`; x.fillRect(0, 0, W, H);
      const bx = W / 2 + Math.sin(t * 2) * 140, by = 170 - Math.abs(Math.sin(t * 4)) * 90;
      x.fillStyle = '#fff'; x.beginPath(); x.arc(bx, by, 36, 0, 7); x.fill();
      x.fillStyle = '#222'; x.beginPath(); x.arc(bx - 12, by - 8, 6, 0, 7); x.arc(bx + 12, by - 8, 6, 0, 7); x.fill();
      x.strokeStyle = '#222'; x.lineWidth = 4; x.beginPath(); x.arc(bx, by + 6, 14, 0.2, Math.PI - 0.2); x.stroke();
      x.fillStyle = '#3a8a3a'; x.fillRect(0, 230, W, 58);
    } else {
      x.fillStyle = '#123'; x.fillRect(0, 0, W, H);
      x.fillStyle = '#fff'; x.font = 'bold 28px system-ui'; x.fillText('ISLAND WEATHER', 20, 44);
      const icons = ['☀️', '⛅', '🌧️', '🌙'];
      for (let i = 0; i < 4; i++) { x.font = '52px system-ui'; x.fillText(icons[i], 30 + i * 120, 150); x.font = 'bold 24px system-ui'; x.fillText(['MON', 'TUE', 'WED', 'THU'][i], 40 + i * 120, 210); }
    }
    x.fillStyle = 'rgba(255,255,255,0.8)'; x.font = 'bold 14px system-ui'; x.fillText('CH ' + (this.tv.ch + 1), W - 52, 20);
  }

  private drawArcade(x: CanvasRenderingContext2D, i: number) {
    const W = 256, H = 208, t = this.t + i * 3;
    x.fillStyle = '#05060f'; x.fillRect(0, 0, W, H);
    for (let k = 0; k < 30; k++) { x.fillStyle = '#fff'; x.fillRect((k * 37) % W, (k * 53 + t * 40 * (1 + k % 3)) % H, 2, 2); }
    const playing = this.mode === 'play' && i === 0;
    const px = W / 2 + Math.sin(t * (playing ? 3 : 1.3)) * 80;
    x.fillStyle = '#40f2ff'; x.beginPath(); x.moveTo(px, H - 30); x.lineTo(px + 12, H - 12); x.lineTo(px - 12, H - 12); x.fill();
    for (let k = 0; k < 5; k++) { x.fillStyle = ['#ff3030', '#ffd23a', '#7dff8a'][k % 3]; x.fillRect(30 + k * 44 + Math.sin(t * 2) * 10, 40 + Math.sin(t + k) * 6, 22, 14); }
    if (Math.sin(t * 6) > 0) { x.fillStyle = '#ffd23a'; x.fillRect(px - 1, H - 60 - ((t * 200) % 120), 3, 10); }
    x.fillStyle = '#fff'; x.font = 'bold 16px monospace'; x.fillText(playing ? 'SCORE ' + this.arcadeScore : 'ASTRO BLASTER', 8, 20);
    if (!playing && Math.sin(t * 3) > 0) { x.fillStyle = '#ffd23a'; x.fillText('INSERT COIN', 70, 120); }
  }

  private drawDeck() {
    const x = this.deckScr.x, W = 512, H = 180;
    x.fillStyle = '#04121e'; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(64,242,255,0.25)'; x.lineWidth = 1; for (let i = 0; i < W; i += 24) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
    x.fillStyle = '#40f2ff'; x.font = 'italic 900 30px system-ui'; x.fillText('HOLO DECK', 20, 44);
    x.fillStyle = '#fff'; x.font = 'bold 20px system-ui'; x.fillText('TRAINING LEVEL', 20, 86);
    x.font = 'italic 900 64px system-ui'; x.fillStyle = '#ffd23a'; x.fillText(String(this.level), 210, 100);
    for (let i = 0; i < 10; i++) { x.fillStyle = i < this.level ? (i < 4 ? '#7dff8a' : i < 7 ? '#ffd23a' : '#ff5a3a') : 'rgba(255,255,255,0.15)'; x.fillRect(20 + i * 46, 126, 38, 30); }
    x.fillStyle = 'rgba(255,255,255,0.75)'; x.font = 'bold 14px system-ui'; x.fillText(['EASY', 'EASY', 'EASY', 'EASY', 'MEDIUM', 'MEDIUM', 'MEDIUM', 'HARD', 'HARD', 'MAX'][this.level - 1], 300, 60);
  }

  private drawLab() {
    const x = this.labScr.x, W = 256, H = 160, t = this.t;
    x.fillStyle = '#071424'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#40f2ff'; x.font = 'bold 18px system-ui'; x.fillText('SUIT LAB', 12, 26);
    x.strokeStyle = '#40f2ff'; x.lineWidth = 2;
    x.beginPath(); x.arc(70, 95, 34, 0, 7); x.stroke();
    x.beginPath(); x.moveTo(70, 95); x.lineTo(70 + Math.cos(t * 2) * 34, 95 + Math.sin(t * 2) * 34); x.stroke();
    for (let i = 0; i < 4; i++) { x.fillStyle = 'rgba(64,242,255,0.3)'; x.fillRect(130, 50 + i * 24, 110, 14); x.fillStyle = '#ffd23a'; x.fillRect(130, 50 + i * 24, 40 + ((Math.sin(t + i) + 1) * 35), 14); }
  }

  private drawDesk(x: CanvasRenderingContext2D) {
    x.fillStyle = '#1d2b6b'; x.fillRect(0, 0, 256, 148);
    x.fillStyle = '#ffd23a'; x.font = 'bold 20px system-ui'; x.fillText('MISSION LOG', 16, 30);
    x.fillStyle = '#fff'; x.font = '14px system-ui';
    ['✓ Build my first suit', '✓ Fly under the bridge', '✓ Find the tower', '☐ Beat Holo level 10'].forEach((l, i) => x.fillText(l, 16, 58 + i * 22));
  }

  /** the game draws this every frame while the lair is on */
  dispose() {
    this.walkin?.dispose(); this.walkin = null;
  }
}
const ROOM_TIPS: Record<string, string> = {
  atrium: 'The holo table shows every mission. Rivet the robot has tips!',
  hall: 'Your suit bay, the FAB-3D printers and the lift down to the hangar',
  lounge: 'Sofa and TV, arcade machine, jukebox and the snack bar',
  bedroom: 'Your own room. Take a nap to switch day and night',
  trophy: 'Medals, postcards and the challenge board',
  control: 'Pick a level, then step through the door into the Holo Deck',
};
const RIVET_TIPS = [
  'Hi Ronnie! The holo table shows every mission. Walk up and press A!',
  'Try the Holo Deck! Level 1 is easy, level 10 is super hard.',
  'Press SHIELD for 10 seconds of cover. It bounces drone bolts back at them!',
  'The lift in the Machine Hall goes down to the hangar.',
  'Your medals and postcards go in the Trophy Room.',
  'Feeling sleepy? A nap in your room turns day into night!',
];
const tA = new THREE.Vector3(), tB = new THREE.Vector3();
