import * as THREE from 'three';
import { input, Action } from './input';
import { sfx } from './audio';
import { loadSuitLibrary, Suit, suitTime, POSES, Pose, FINISHES, DECALS, Finish, DecalKind, setSuitEnv } from './suit';
import { Post, makeFx } from './post';
import { loadProps } from './props';
import { loadWorkshopProps } from './wsprops';
import { SKIES, SkyId, PRESET, envLook } from './env';
import { LANDMARKS } from './skyextra';
import { Workshop } from './workshop';
import { SuitUp } from './suitup';
import { buildWorld, World, ISLES, WORLD_HALF, terrainHeight } from './world';
import { Pilot, MAG } from './flight';
import { CombatHud } from './combathud';
import { WalkIn, loadKidLibrary } from './walkin';
import { loadSentryModel } from './sentry';
import { loadKaijuModel } from './kaiju';
import { applyLook, patchScene } from './look';
import { Grass } from './grass';
import { Jungle } from './jungle';
import { cityDist, inCityArea, CITY_Y } from './city';
import { Mission, MissionId, MISSIONS, medalFor, buildRange, RANGE_CENTRE, missionInfo, train, ARENA } from './missions';
import { Lair, LairAct } from './lair';
import { Fun } from './fun';
import { profile, saveProfile, levelOf, addXP, unlocksAt, TRAILS, trailLocked, CHALLENGES, LEVELS } from './profile';
import { SLOTS, PRESETS, Loadout, SlotId, computeStats, flightParams, optionOf, PAINTS, Paint, Stats, StatKey } from './parts';

// ------------------------------------------------------------------ setup
const params = new URLSearchParams(location.search);
const TEST = params.has('test');
// Edge on Xbox: played on a TV with a controller (?xbox pretends, for testing)
const isXbox = /Xbox/i.test(navigator.userAgent) || params.has('xbox');
const isXboxOne = isXbox && !/Series/i.test(navigator.userAgent) && /Xbox One/i.test(navigator.userAgent);
// Played from the Trocadero Arcade website (phil526.github.io): the mission screen and the pause menu then offer
// BACK TO ARCADE, which opens the arcade's home page. Hidden on the Claude link and elsewhere (?arcade shows it anywhere).
const ARCADE = /^(phil526\.github\.io|(www\.)?trocaderoarcade\.com)$/.test(location.hostname) || new URLSearchParams(location.search).has('arcade');
const goToArcade = () => { setTimeout(() => { location.href = (/trocaderoarcade\.com$/.test(location.hostname) ? location.origin + '/' : 'https://www.trocaderoarcade.com/'); }, 200); };
const isTouch = !isXbox && (matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window);
const isPhone = isTouch && Math.min(window.screen.width, window.screen.height) < 600;
const quality: 'low' | 'high' = params.get('q') === 'high' ? 'high' : params.get('q') === 'low' || isPhone || isXboxOne ? 'low' : 'high';
if (isXbox) {
  // TV-safe edges for the HUD, controller hints from the start, and ask Edge for real gamepad input
  document.body.classList.add('tv', 'has-pad');
  try { (navigator as unknown as { gamepadInputEmulation?: string }).gamepadInputEmulation = 'gamepad'; } catch { /* not there */ }
  input.lastDevice = 'pad';
}
const PLAYER = 'Ronnie';

const canvas = document.getElementById('gl') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'high', powerPreference: 'high-performance', preserveDrawingBuffer: TEST });
renderer.localClippingEnabled = true;
renderer.setPixelRatio(Math.min(devicePixelRatio, isXbox ? 1 : quality === 'high' ? 1.5 : 1.25));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
// comic picture pass (ink lines, halftone, bloom, speed lines...). ?nopost turns it off.
const post = new Post(renderer, quality);
post.enabled = !params.has('nopost') && (() => { try { return localStorage.getItem('skyforge.fx') !== 'false'; } catch { return true; } })();
const fx = makeFx();
// the workshop: only real lights glow, and gently (calmer than out in the sky)
const wsFx = makeFx(); wsFx.bloom = 0.32; wsFx.bloomT = 2.4;
const cineFx = makeFx(); cineFx.bloomT = 2.3; cineFx.bloom = 0.6;
let frameDt = 1 / 60;
function draw(scene: THREE.Scene, cam: THREE.Camera, f = wsFx) { post.render(scene, cam as THREE.PerspectiveCamera, f, frameDt); }
const ui = document.getElementById('ui')!;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '', parent?: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
}
const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem('skyforge.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem('skyforge.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const fmt = (t: number) => { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };
const padHint = (k: string, cls: string, text: string) => `<span class="k ${cls}">${k}</span>${text}`;

// ------------------------------------------------------------------ app state
type Screen = 'title' | 'workshop' | 'missions' | 'postcards' | 'board' | 'suitup' | 'flight' | 'pause' | 'photo' | 'results' | 'lair';
let screen: Screen = 'title';
let ws: Workshop;
let world: World | null = null;
let flightScene: THREE.Scene;
const flightCam = new THREE.PerspectiveCamera(66, 1, 0.3, 4000);
let pilot: Pilot | null = null;
let mission: Mission | null = null;
let fun: Fun | null = null;
let flightSuit: Suit | null = null;
let missionId: MissionId = 'race';
let resultT = -1;
let cine: SuitUp | null = null;
const whiteout = el('div', '', '', document.body); whiteout.id = 'whiteout';
let seenShow = store.get<number>('shows', 0);
type IntroMode = 'walk' | 'show' | 'off';
let introMode = store.get<IntroMode>('intro', 'walk');
let walkin: WalkIn | null = null;
// Version 25: doors home. Walk (or come in low and slow) through the hangar door or the Rocket Tower's lair door
// to go back to the workshop; leaving through the tower lair starts the next free flight on the tower's pad.
let launchFrom: 'hangar' | 'tower' = 'hangar';
const doors: { id: 'hangar' | 'tower'; p: THREE.Vector3; armed: boolean; marker: THREE.Group }[] = [];
let doorT = -1;
function doorMarker(text: string, p: THREE.Vector3) {
  const g = new THREE.Group(); g.position.copy(p);
  const ring = new THREE.Mesh(new THREE.RingGeometry(3.2, 4.2, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#40f2ff', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  ring.position.y = 0.15; g.add(ring);
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const c = cv.getContext('2d')!;
  c.fillStyle = 'rgba(16,28,60,.85)'; c.beginPath(); c.roundRect(8, 8, 496, 112, 40); c.fill();
  c.strokeStyle = '#40f2ff'; c.lineWidth = 8; c.stroke();
  c.fillStyle = '#ffffff'; c.font = 'italic 900 58px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, 256, 68);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true })); sp.scale.set(8, 2, 1); sp.position.y = 5.5; g.add(sp);
  return g;
}
function doorStep(dt: number) {
  if (!pilot || !world || walkin || screen !== 'flight' || doorT === -2) return;
  for (const d of doors) {
    const ring = d.marker.children[0] as THREE.Mesh;
    ring.scale.setScalar(1 + Math.sin(performance.now() * 0.004) * 0.08);
    (ring.material as THREE.MeshBasicMaterial).opacity = d.armed ? 0.75 : 0.25;
    if (doorT >= 0) continue;
    const P = pilot.pos, dist = Math.hypot(P.x - d.p.x, P.z - d.p.z), up = P.y - 1.05 * scale - d.p.y;
    if (dist > 20) d.armed = true;
    if (d.armed && dist < 4.6 && up < 3 && up > -2 && pilot.speed < 14) {
      doorT = 0.6; launchFrom = d.id; d.armed = false;
      pilot.word(d.id === 'hangar' ? 'HOME TO THE HANGAR!' : 'INTO THE LAIR!', P.clone().add(new THREE.Vector3(0, 2.5 * scale, 0)), { size: 40, fill: '#bff9ff', burst: '#1fd8ff' }, true);
      sfx.whoosh(); sfx.chime([523, 784, 1047], 0.08, 0.14);
    }
  }
  // leave the flight after this frame has finished (the rest of the frame still uses the suit)
  if (doorT >= 0) { doorT -= dt; if (doorT < 0) { doorT = -2; setTimeout(() => { doorT = -1; if (screen === 'flight') { if (launchFrom === 'tower') enterLair(); else endFlight(); } }, 0); } }
}
let realLook = store.get<string>('look', 'real') !== 'comic';
let grass: Grass | null = null;
let jungle: Jungle | null = null;
sfx.musicOn = store.get<boolean>('music', true);
sfx.voicesOn = store.get<boolean>('voices', true);
let skyId = store.get<SkyId>('sky', 'day');
// Version 27: the sky picker sets the time of day; rain is weather that rolls in after 20 minutes in the world
if (skyId === 'rain') { skyId = 'day'; store.set('sky', skyId); }
const WEATHER_CYCLE = 20 * 60;
let weatherT = 0, weatherWet = false, weatherBusy = false;
/** the sky the flight world should show now: the picked time of day, or the storm in the wet part of the cycle */
function flightSky(id?: MissionId): SkyId { return weatherWet && id !== 'train' ? 'rain' : skyId; }

const PRESET_DEFAULT = PRESETS[0];
let loadout: Loadout = { ...PRESET_DEFAULT.loadout, ...store.get<Partial<Loadout>>('loadout', {}) };
let scale = store.get<number>('scale', 1);
// every Mark keeps its own paint, and its own "My colours"
let markPaints = store.get<Record<string, string>>('markPaints', {});
let customPaints = store.get<Record<string, Paint>>('customPaints', {});
let best = store.get<Record<string, number>>('best', {});
// every Mark also keeps its own finish and stickers
interface Look { finish: Finish; decal: DecalKind; trail: string }
let looks = store.get<Record<string, Look>>('looks', {});

// ------------------------------------------------------------------ title / loading
const title = el('div', '', '', document.body); title.id = 'title';
title.innerHTML = `<div class="logo">ROCKET<br>RONNIE'S</div><div class="sub">ADVENTURES</div><div class="status">Loading the suit parts…</div>`;
const titleStatus = title.querySelector('.status') as HTMLElement;

// ------------------------------------------------------------------ workshop UI
const wsUI = el('div', '', '', ui); wsUI.id = 'ws'; wsUI.classList.add('hide');
const tabsEl = el('div', '', '', wsUI); tabsEl.id = 'tabs';
const nameEl = el('div', '', '', wsUI); nameEl.id = 'suitname';
const statsEl = el('div', 'panel', '', wsUI); statsEl.id = 'stats';
const launchBtn = el('button', 'btn', 'LAUNCH<small>Pick a mission</small>', wsUI); launchBtn.id = 'launch';
const showBtn = el('button', 'btn', '<span>⟳</span>SHOW OFF', wsUI); showBtn.id = 'showoff';
const viewBtn = el('button', 'btn', '⟲ VIEW', wsUI); viewBtn.id = 'resetview';
const zoomIn = el('button', 'btn', '+', wsUI); zoomIn.id = 'zoomin';
const zoomOut = el('button', 'btn', '−', wsUI); zoomOut.id = 'zoomout';
const optWrap = el('div', '', '', wsUI); optWrap.id = 'optwrap';
const blurbEl = el('div', 'panel', '', optWrap); blurbEl.id = 'blurb';
const optsEl = el('div', '', '', optWrap); optsEl.id = 'opts';
const bubble = el('div', '', '', wsUI); bubble.id = 'bubble';
el('div', 'hints', padHint('↕', '', 'part') + padHint('↔', '', 'choose') + padHint('LB RB', '', 'marks') + padHint('R', '', 'look') + padHint('LT RT', '', 'zoom') + padHint('B', 'b', 'reset view') + padHint('A', 'a', 'launch'), wsUI);

type Tab = { id: SlotId | 'marks'; name: string; icon: string };
const TABS: Tab[] = [{ id: 'marks', name: 'Marks', icon: '★' }, ...SLOTS.map((s) => ({ id: s.id, name: s.name, icon: s.icon }))];
let tabIdx = 0;
const STAT_NAMES: Record<StatKey, string> = { speed: 'Speed', agility: 'Turning', boost: 'Boost', lift: 'Lift' };
let lastStats: Stats | null = null;
let bubbleT = 0;

const cur0 = () => currentPreset();
function currentPreset() {
  return PRESETS.find((p) => (p.scale || 1) === scale && (Object.keys(p.loadout) as SlotId[]).every((k) => k === 'paint' || p.loadout[k] === loadout[k]));
}

const markKey = () => currentPreset()?.id || 'mk7';
/** load this Mark's saved "My colours" into the custom paint */
function loadCustom(from?: string) {
  const saved = customPaints[markKey()];
  Object.assign(PAINTS.custom, saved || PAINTS[from && from !== 'custom' ? from : 'skyforge'] || PAINTS.skyforge);
}
if (loadout.paint === 'custom') loadCustom();
const lookOf = (key = markKey()): Look => Object.assign({ finish: 'gloss', decal: 'number', trail: 'glow' } as Look, looks[key]);
const markLabel = (key = markKey()) => key === 'guardian' ? 'G' : key.replace('mk', '');
const PLAYER_NAME = () => PLAYER.toUpperCase();
/** put this Mark's finish and stickers on a suit */
function dressLook(suit: Suit, key = markKey()) {
  const lk = lookOf(key);
  suit.setFinish(lk.finish);
  suit.setDecal(lk.decal, markLabel(key), PLAYER_NAME());
}
function setLook(k: keyof Look, v: string) {
  const lk = { ...lookOf(), [k]: v } as Look;
  looks = { ...looks, [markKey()]: lk }; store.set('looks', looks);
  if (k === 'finish') ws.suit.setFinish(lk.finish); else if (k === 'decal') ws.suit.setDecal(lk.decal, markLabel(), PLAYER_NAME());
  sfx.chime([700, 1050], 0.05, 0.12);
}
const LOOK_ROWS: { key: keyof Look; name: string; opts: { id: string; name: string }[] }[] = [
  { key: 'finish', name: 'Finish', opts: FINISHES }, { key: 'decal', name: 'Stickers', opts: DECALS },
  { key: 'trail', name: 'Sky trail', opts: TRAILS },
];
/** sky trails unlock with pilot levels and stars: locked ones show a padlock and what opens them */
const lockOf = (r: typeof LOOK_ROWS[number], id: string) => r.key === 'trail' ? trailLocked(TRAILS.find((t) => t.id === id)!) : '';

// ---- the colour picker for "My colours": main, second, trim and glow, each with a shade slider
const PAINT_ROWS: { key: 'primary' | 'secondary' | 'accent' | 'glow'; name: string }[] = [
  { key: 'primary', name: 'Main' }, { key: 'secondary', name: 'Second' }, { key: 'accent', name: 'Trim' }, { key: 'glow', name: 'Glow' },
];
const SWATCHES: [number, number][] = [[0, 0.82], [18, 0.95], [32, 1], [48, 1], [95, 0.65], [140, 0.6], [175, 0.75], [195, 0.85], [218, 0.75], [262, 0.62], [290, 0.6], [325, 0.75], [0, 0], [0, -1], [0, -2]];
const painter = el('div', 'panel', '', optWrap); painter.id = 'painter';
let painterRow = -1;
const hsl = new THREE.Color();
function paintHSL(hex: string) { hsl.set(hex); const o = { h: 0, s: 0, l: 0 }; hsl.getHSL(o, THREE.SRGBColorSpace); return o; }
function setPaintColour(key: typeof PAINT_ROWS[number]['key'], h: number, s: number, l: number) {
  hsl.setHSL(h, s, l, THREE.SRGBColorSpace);
  const c = PAINTS.custom;
  c[key] = '#' + hsl.getHexString(THREE.SRGBColorSpace);
  if (key === 'primary') { const d = paintHSL(c.primary); hsl.setHSL(d.h, Math.min(0.35, d.s), Math.min(0.2, d.l * 0.45 + 0.06), THREE.SRGBColorSpace); c.dark = '#' + hsl.getHexString(THREE.SRGBColorSpace); }
  customPaints = { ...customPaints, [markKey()]: { ...c } }; store.set('customPaints', customPaints);
  ws.suit.setPaint('custom');
  const sw = document.getElementById('customsw');
  if (sw) sw.querySelectorAll('span').forEach((sp, i) => { sp.style.background = [c.primary, c.secondary, c.accent, c.glow][i]; });
}
const painterRows = () => LOOK_ROWS.length + (loadout.paint === 'custom' ? PAINT_ROWS.length : 0);
function renderPainter() {
  const show = TABS[tabIdx].id === 'paint';
  painter.classList.toggle('hide', !show);
  painter.classList.toggle('mine', loadout.paint === 'custom');
  if (!show) { painterRow = -1; return; }
  if (painterRow >= painterRows()) painterRow = painterRows() - 1;
  painter.innerHTML = '';
  const lk = lookOf();
  const lookWrap = el('div', 'lookrows', '', painter);
  LOOK_ROWS.forEach((r, ri) => {
    const row = el('div', 'prow look' + (ri === painterRow ? ' sel' : ''), `<b>${r.name}</b>`, lookWrap);
    for (const o of r.opts) {
      const lock = lockOf(r, o.id);
      const b = el('button', 'plk' + (lk[r.key] === o.id ? ' on' : '') + (lock ? ' lock' : ''), lock ? `🔒 ${o.name}<small>${lock}</small>` : o.name, row);
      if (r.key === 'trail' && !lock) { const t = TRAILS.find((x) => x.id === o.id)!; if (t.col && t.id !== 'off') b.style.setProperty('--tc', t.col); }
      b.onclick = () => {
        sfx.click(); painterRow = ri;
        if (lock) { say(`That trail unlocks at ${lock}. Keep flying!`, 3); renderPainter(); return; }
        setLook(r.key, o.id); renderPainter();
      };
    }
  });
  if (loadout.paint === 'custom') PAINT_ROWS.forEach((r, i) => {
    const ri = i + LOOK_ROWS.length;
    const cur = paintHSL(PAINTS.custom[r.key]);
    const row = el('div', 'prow' + (ri === painterRow ? ' sel' : ''), `<b>${r.name}</b>`, painter);
    SWATCHES.forEach(([hue, sat]) => {
      const neutral = sat <= 0;
      const l = neutral ? (sat === 0 ? 0.93 : sat === -1 ? 0.55 : 0.12) : 0.5;
      hsl.setHSL(hue / 360, neutral ? 0 : sat, l, THREE.SRGBColorSpace);
      const on = neutral ? cur.s < 0.08 && Math.abs(cur.l - l) < 0.2 : cur.s >= 0.08 && Math.abs(((cur.h * 360 - hue + 540) % 360) - 180) < 8;
      const b = el('button', 'psw' + (on ? ' on' : ''), '', row); b.style.background = '#' + hsl.getHexString(THREE.SRGBColorSpace);
      b.onclick = () => { sfx.click(); painterRow = ri; setPaintColour(r.key, hue / 360, neutral ? 0 : sat, neutral ? l : Math.min(0.8, Math.max(0.2, cur.s < 0.08 ? 0.5 : cur.l))); renderPainter(); };
    });
    const sl = el('input', 'pshade', '', row) as HTMLInputElement;
    sl.type = 'range'; sl.min = '8'; sl.max = '92'; sl.value = String(Math.round(cur.l * 100));
    sl.style.setProperty('--c', PAINTS.custom[r.key]);
    sl.oninput = () => { const c2 = paintHSL(PAINTS.custom[r.key]); painterRow = ri; setPaintColour(r.key, c2.h, c2.s, +sl.value / 100); sl.style.setProperty('--c', PAINTS.custom[r.key]); };
    sl.onchange = () => renderPainter();
  });
  if (loadout.paint === 'custom') el('div', 'phint', input.lastDevice === 'pad' ? '↕ row · ↔ colour · LB / RB shade' : 'Tap a colour, slide for lighter or darker', painter);
}
/** controller: move along the picker */
function painterAct(a: string) {
  if (painterRow < 0) return false;
  if (painterRow < LOOK_ROWS.length) {
    if (a !== 'left' && a !== 'right') return false;
    const r = LOOK_ROWS[painterRow], lk = lookOf();
    let i = Math.max(0, r.opts.findIndex((o) => o.id === lk[r.key]));
    for (let n = 0; n < r.opts.length; n++) { i = (i + (a === 'right' ? 1 : -1) + r.opts.length) % r.opts.length; if (!lockOf(r, r.opts[i].id)) break; }
    sfx.click(); setLook(r.key, r.opts[i].id); renderPainter();
    return true;
  }
  const r = PAINT_ROWS[painterRow - LOOK_ROWS.length], cur = paintHSL(PAINTS.custom[r.key]);
  if (a === 'left' || a === 'right') {
    let i = SWATCHES.findIndex(([hue, sat]) => sat > 0 && cur.s >= 0.08 && Math.abs(((cur.h * 360 - hue + 540) % 360) - 180) < 8);
    if (i < 0) i = SWATCHES.findIndex(([, sat]) => sat <= 0 && cur.s < 0.08 && Math.abs(cur.l - (sat === 0 ? 0.93 : sat === -1 ? 0.55 : 0.12)) < 0.2);
    i = ((i < 0 ? 0 : i) + (a === 'right' ? 1 : -1) + SWATCHES.length) % SWATCHES.length;
    const [hue, sat] = SWATCHES[i], neutral = sat <= 0;
    setPaintColour(r.key, hue / 360, neutral ? 0 : sat, neutral ? (sat === 0 ? 0.93 : sat === -1 ? 0.55 : 0.12) : Math.min(0.8, Math.max(0.2, cur.s < 0.08 ? 0.5 : cur.l)));
  } else if (a === 'lb' || a === 'rb') setPaintColour(r.key, cur.h, cur.s, Math.min(0.92, Math.max(0.08, cur.l + (a === 'rb' ? 0.06 : -0.06))));
  else return false;
  sfx.click(); renderPainter(); return true;
}

function renderTabs() {
  tabsEl.innerHTML = '';
  TABS.forEach((t, i) => {
    const b = el('button', 'tab' + (i === tabIdx ? ' on' : ''), `<span class="ic">${t.icon}</span><span class="nm">${t.name}</span>`, tabsEl);
    b.onclick = () => { sfx.click(); selectTab(i); };
  });
}

function statTags(st?: Partial<Stats>) {
  if (!st) return '&nbsp;';
  const short: Record<StatKey, string> = { speed: 'SPD', agility: 'TURN', boost: 'BST', lift: 'LIFT' };
  const out = (Object.keys(st) as StatKey[]).filter((k) => st[k]).map((k) => `<span class="${st[k]! > 0 ? 'p' : 'm'}">${st[k]! > 0 ? '+' : ''}${st[k]} ${short[k]}</span>`);
  return out.join(' ') || '&nbsp;';
}

function renderOpts() {
  const tab = TABS[tabIdx];
  optsEl.innerHTML = '';
  if (tab.id === 'marks') {
    const cur = currentPreset();
    for (const p of PRESETS) {
      const b = el('button', 'opt mark' + (cur === p ? ' on' : ''), `<div class="n">${p.name}</div><div class="t">${p.tag}</div>`, optsEl);
      b.onclick = () => applyPreset(p.id);
    }
    blurbEl.innerHTML = cur ? `<b>${cur.name} ${cur.tag}</b>${cur.id === 'guardian' ? 'The giant heavy suit. Super strong, carries lots of people.' : 'A ready-made Mark suit. Change any part to make your own!'}` : `<b>${PLAYER.toUpperCase()}'S MK7</b>Your own custom suit! Pick a Mark to start again.`;
  } else {
    const slot = SLOTS.find((s) => s.id === tab.id)!;
    const curId = loadout[slot.id];
    for (const o of slot.options) {
      let inner = `<div class="n">${o.name}</div>`;
      if (slot.id === 'paint') { const p = PAINTS[o.id]; inner += `<div class="sw"${o.id === 'custom' ? ' id="customsw"' : ''}><span style="background:${p.primary}"></span><span style="background:${p.secondary}"></span><span style="background:${p.accent}"></span><span style="background:${p.glow}"></span></div>`; }
      else inner += `<div class="t">${statTags(o.stats)}</div>`;
      const b = el('button', 'opt' + (o.id === curId ? ' on' : ''), inner, optsEl);
      b.onclick = () => applyPart(slot.id, o.id);
    }
    const o = optionOf(slot.id, curId);
    blurbEl.innerHTML = `<b>${o.name}</b>${o.blurb}`;
  }
  const on = optsEl.querySelector('.on') as HTMLElement | null;
  if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  renderPainter();
}

function renderStats() {
  const st = computeStats(loadout, scale);
  const fp = flightParams(st, loadout.gadget);
  const lv = levelOf();
  let html = `<div class="pilot"><b>LV ${lv.lvl}</b> ${lv.title}<div class="xpbar"><i style="width:${Math.round(lv.k * 100)}%"></i></div><span>⭐ ${profile.stars.length}/100 · 🏅 ${profile.ch.length}/${CHALLENGES.length}</span></div><h3>SUIT STATS</h3>`;
  for (const k of Object.keys(STAT_NAMES) as StatKey[]) {
    let bars = '';
    for (let i = 1; i <= 10; i++) bars += `<i class="${i <= st[k] ? 'f' + (st[k] >= 8 ? ' hi' : '') : ''}"></i>`;
    const d = lastStats ? st[k] - lastStats[k] : 0;
    html += `<div class="stat"><span>${STAT_NAMES[k]}</span><div class="bar">${bars}</div><span class="delta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d > 0 ? '+' + d : d < 0 ? d : ''}</span></div>`;
  }
  const kmh = Math.round(fp.topSpeed * fp.boostMult * 3.6 * 2.2);
  const wname = loadout.weapon === 'none' ? 'Wrist blasters' : 'Wrist blasters + ' + optionOf('weapon', loadout.weapon).name;
  html += `<div class="facts">Top boost ${kmh} km/h<br>Carries ${fp.carry} ${fp.carry > 1 ? 'people' : 'person'}<br>${wname}</div>`;
  statsEl.innerHTML = html;
  if (ws) ws.info = { name: (cur0() ? `${cur0()!.name} ${cur0()!.tag}` : `${PLAYER}'s MK7`).toUpperCase(), stats: (Object.keys(STAT_NAMES) as StatKey[]).map((k) => [STAT_NAMES[k].toUpperCase(), st[k]] as [string, number]) };
  lastStats = st;
  const cur = currentPreset();
  nameEl.textContent = cur ? `${cur.name} ${cur.tag}` : `${PLAYER.toUpperCase()}'S MK7`;
}

function say(msg: string, secs = 4, voice?: string) { bubble.innerHTML = `<span class="who">RIVET</span>${msg}`; bubble.style.opacity = '1'; bubbleT = secs; if (voice) sfx.speak(voice); }

function focusCam() {
  const tab = TABS[tabIdx];
  ws.focus(tab.id === 'marks' || tab.id === 'paint' ? null : tab.id);
  ws.orbit.tyGoal *= scale; ws.orbit.distGoal *= scale;
  syncHolo();
}
/** the hologram table shows the selected part; a label on the suit points at it */
function syncHolo() {
  const tab = TABS[tabIdx];
  if (tab.id === 'marks' || tab.id === 'paint') {
    const cur = currentPreset();
    ws.setSelection(null, '', cur ? `${cur.name} ${cur.tag}` : `${PLAYER}'s MK7`, tab.id === 'paint' ? optionOf('paint', loadout.paint).name : 'Mark suit');
    return;
  }
  const o = optionOf(tab.id, loadout[tab.id]);
  ws.setSelection(tab.id, loadout[tab.id], o.name, SLOTS.find((x) => x.id === tab.id)!.name);
}

function selectTab(i: number) {
  tabIdx = (i + TABS.length) % TABS.length;
  renderTabs(); renderOpts(); focusCam();
}

function saveLoadout() { store.set('loadout', loadout); store.set('scale', scale); }

function setScale(s: number) {
  scale = s;
  ws.suit.root.scale.setScalar(s);
  ws.suit.root.position.y = 0.3;
}

function applyPart(slot: SlotId, id: string) {
  if (loadout[slot] === id) return;
  const keyBefore = markKey();
  if (slot === 'paint') {
    if (id === 'custom') loadCustom(loadout.paint);
    markPaints = { ...markPaints, [markKey()]: id }; store.set('markPaints', markPaints);
  }
  loadout = { ...loadout, [slot]: id };
  ws.suit.setPart(slot, id, true);
  if (slot === 'paint') { sfx.chime([700, 1050], 0.05, 0.12); }
  if (markKey() !== keyBefore) {
    if (!looks[markKey()]) { looks = { ...looks, [markKey()]: lookOf(keyBefore) }; store.set('looks', looks); }
    dressLook(ws.suit);
  }
  if (slot === 'helmet') setTimeout(() => ws.suit.powerVisor(), 700);
  const o = optionOf(slot, id);
  const st = computeStats(loadout, scale);
  const lines: [string, string][] = [];
  if (o.stats) for (const k of Object.keys(o.stats) as StatKey[]) if ((o.stats[k] || 0) >= 2) lines.push([`Ooh, ${STAT_NAMES[k].toLowerCase()} way up!`, 'r_' + STAT_NAMES[k].toLowerCase()]);
  if (slot === 'weapon' && id !== 'none') lines.push(['Bolted on! Try it at the Target Range.', 'r_weapon']);
  if (slot === 'gadget' && id === 'cargo') lines.push([`Now you can carry ${flightParams(st, loadout.gadget).carry} people!`, 'r_cargo']);
  if (slot === 'paint') { const i = Math.floor(Math.random() * 3); lines.push([['Fresh paint!', 'Looking sharp!', 'Nice colours!'][i], 'r_paint' + (i + 1)]); }
  say(lines[0]?.[0] || o.blurb, 3, lines[0]?.[1] || 'r_part' + (1 + Math.floor(Math.random() * 4)));
  ws.rivetMood(slot === 'paint' ? 'love' : lines.length ? 'wow' : 'happy', 2.5);
  renderOpts(); renderStats(); saveLoadout(); syncHolo();
}

function applyPreset(id: string) {
  const p = PRESETS.find((x) => x.id === id)!;
  loadout = { ...p.loadout, paint: markPaints[p.id] || p.loadout.paint };
  if (loadout.paint === 'custom') { const keep = customPaints[p.id]; Object.assign(PAINTS.custom, keep || PAINTS[p.loadout.paint]); }
  setScale(p.scale || 1);
  ws.suit.setLoadout(loadout, true);
  dressLook(ws.suit);
  setTimeout(() => ws.suit.powerVisor(), 800);
  sfx.whirr(0.5);
  say(p.id === 'guardian' ? 'The Guardian MK! Biggest suit we have. Careful, it is heavy!' : `${p.name} ${p.tag} coming right up!`, 3, 'r_' + p.id);
  ws.rivetMood('happy', 2.5);
  const hall = PRESETS.filter((x) => x.id !== 'guardian').indexOf(p);
  if (hall >= 0) ws.glanceHall(hall);
  focusCam(); renderOpts(); renderStats(); saveLoadout();
}

function cycleOption(d: number) {
  const tab = TABS[tabIdx];
  if (tab.id === 'marks') {
    const cur = currentPreset();
    const i = cur ? PRESETS.indexOf(cur) : -1;
    applyPreset(PRESETS[(i + d + PRESETS.length) % PRESETS.length].id);
    return;
  }
  const slot = SLOTS.find((s) => s.id === tab.id)!;
  const i = slot.options.findIndex((o) => o.id === loadout[slot.id]);
  applyPart(slot.id, slot.options[(i + d + slot.options.length) % slot.options.length].id);
  sfx.click();
}
function cyclePreset(d: number) {
  const cur = currentPreset();
  const i = cur ? PRESETS.indexOf(cur) : (d > 0 ? -1 : 0);
  applyPreset(PRESETS[(i + d + PRESETS.length) % PRESETS.length].id);
}

launchBtn.onclick = () => { sfx.click(); if (lairLab) closeLab(); else openMissions(); };
function toggleShowOff() {
  const on = !ws.showing;
  ws.setShowOff(on);
  showBtn.classList.toggle('on', ws.showing);
  sfx.click();
  if (on) { sfx.whoosh(); say('Ooh, give us a twirl! Looking sharp!', 3, 'r_paint2'); }
}
showBtn.onclick = () => toggleShowOff();

// free camera: drag to turn the suit right round and tilt up and down; pinch, wheel, +/- or the triggers zoom
const ptrs = new Map<number, { x: number; y: number }>();
let pinchD = 0;
canvas.addEventListener('pointerdown', (e) => { if (screen !== 'workshop') return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinchD = Math.hypot(a.x - b.x, a.y - b.y); } });
addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId);
  if (!p || screen !== 'workshop') return;
  if (ptrs.size >= 2) {
    p.x = e.clientX; p.y = e.clientY;
    const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchD > 0 && d > 0) ws.zoomBy(pinchD / d);
    pinchD = d; return;
  }
  ws.drag((e.clientX - p.x) * 0.03, (e.clientY - p.y) * 0.006);
  p.x = e.clientX; p.y = e.clientY;
});
const ptrUp = (e: PointerEvent) => { ptrs.delete(e.pointerId); pinchD = 0; };
addEventListener('pointerup', ptrUp); addEventListener('pointercancel', ptrUp);
canvas.addEventListener('wheel', (e) => { if (screen !== 'workshop') return; e.preventDefault(); ws.zoomBy(Math.exp(Math.max(-1, Math.min(1, e.deltaY * 0.0015)))); }, { passive: false });
addEventListener('keydown', (e) => {
  if (screen !== 'workshop') return;
  if (e.key === '+' || e.key === '=') ws.zoomBy(0.85); else if (e.key === '-' || e.key === '_') ws.zoomBy(1 / 0.85); else if (e.key === '0') ws.resetView();
});
viewBtn.onclick = () => { sfx.click(); ws.resetView(); };
zoomIn.onclick = () => { sfx.click(); ws.zoomBy(0.75); };
zoomOut.onclick = () => { sfx.click(); ws.zoomBy(1 / 0.75); };

// ------------------------------------------------------------------ generic overlay menus
class Menu {
  root: HTMLElement;
  items: HTMLElement[] = [];
  idx = 0;
  cols = 1;
  onBack: (() => void) | null = null;
  constructor(root: HTMLElement) { this.root = root; }
  set(items: HTMLElement[], cols = 1, idx = 0) { this.items = items; this.cols = cols; this.idx = idx; this.paint(); }
  paint() { this.items.forEach((it, i) => it.classList.toggle('sel', i === this.idx && input.lastDevice !== 'touch')); }
  handle(a: Action) {
    const n = this.items.length;
    if (!n) return;
    if (a === 'left') this.idx = (this.idx - 1 + n) % n;
    else if (a === 'right') this.idx = (this.idx + 1) % n;
    else if (a === 'up') this.idx = this.cols > 1 ? Math.max(0, this.idx - this.cols) : (this.idx - 1 + n) % n;
    else if (a === 'down') this.idx = this.cols > 1 ? Math.min(n - 1, this.idx + this.cols) : (this.idx + 1) % n;
    else if (a === 'ok') { this.items[this.idx].click(); return; }
    else if (a === 'back') { this.onBack?.(); return; }
    else return;
    sfx.click(); this.paint();
  }
}

// mission select
const missionsEl = el('div', 'overlay hide', '', ui);
const missionsSheet = el('div', 'panel sheet', '', missionsEl);
const missionMenu = new Menu(missionsSheet);
function openMissions() {
  screen = 'missions';
  ws.setShowOff(false);
  sfx.music('theme', { fade: 1.5 });
  missionsEl.classList.remove('hide');
  missionsSheet.innerHTML = '<h2>CHOOSE A MISSION</h2>';
  const cards = el('div', 'cards', '', missionsSheet);
  const items: HTMLElement[] = [];
  for (const m of MISSIONS) {
    const b = best[m.id];
    const md = b ? medalFor(m.id, b) : null;
    const bestTxt = m.medals ? (b ? `${md ? `<span class="medal ${md}"></span>` : ''}Best ${fmt(b)}` : `Gold: ${fmt(m.medals[0])}`) : 'No timer';
    const c = el('button', 'card', `<div class="ic">${m.icon}</div><div class="n">${m.name}</div><div class="d">${m.blurb}</div><div class="best">${bestTxt}</div>`, cards);
    c.onclick = () => { sfx.click(); startSuitUp(m.id); };
    items.push(c);
  }
  el('h3', '', 'SKY', missionsSheet);
  const skyRow = el('div', 'skies four', '', missionsSheet);
  const skyBtns: HTMLElement[] = [];
  for (const sk of SKIES) {
    if (sk.id === 'rain') continue;
    const b = el('button', 'sky' + (sk.id === skyId ? ' on' : ''), `<span class="ic">${sk.icon}</span>${sk.name}`, skyRow);
    b.onclick = () => { sfx.click(); skyId = sk.id; store.set('sky', skyId); ws.setSky(PRESET[skyId]); skyBtns.forEach((x) => x.classList.toggle('on', x.dataset.sky === skyId)); };
    b.dataset.sky = sk.id;
    skyBtns.push(b); items.push(b);
  }
  el('div', 'skynote', '🌧️ Every flight starts dry. A thunder storm rolls in 20 minutes in, then clears up again', missionsSheet);
  el('h3', '', 'START', missionsSheet);
  const introRow = el('div', 'skies', '', missionsSheet);
  const introBtns: HTMLElement[] = [];
  const INTROS: [IntroMode, string, string][] = [['walk', '🚶', 'Walk to suit'], ['show', '🎬', 'Suit-up show'], ['off', '⏩', 'Start flying']];
  for (const [id, ic, name] of INTROS) {
    const b = el('button', 'sky' + (id === introMode ? ' on' : ''), `<span class="ic">${ic}</span>${name}`, introRow);
    b.onclick = () => { sfx.click(); introMode = id; store.set('intro', id); introBtns.forEach((x, i) => x.classList.toggle('on', INTROS[i][0] === introMode)); };
    introBtns.push(b); items.push(b);
  }
  const row = el('div', 'row', '', missionsSheet);
  const pcBtn = el('button', 'btn', `📮 POSTCARDS ${Object.keys(postcards).length}/${LANDMARKS.length}`, row);
  pcBtn.onclick = () => { sfx.click(); openPostcards(); };
  const chBtn = el('button', 'btn', `🏅 CHALLENGES ${profile.ch.length}/${CHALLENGES.length}`, row);
  chBtn.onclick = () => { sfx.click(); openBoard(); };
  const back = el('button', 'btn', lairBack ? 'BACK TO THE LAIR' : 'BACK TO WORKSHOP', row);
  back.onclick = () => closeMissions();
  items.push(pcBtn, chBtn, back);
  if (ARCADE) { const ab = el('button', 'btn', '🏠 BACK TO ARCADE', row); ab.onclick = () => { sfx.click(); goToArcade(); }; items.push(ab); }
  missionMenu.set(items, 5, Math.max(0, MISSIONS.findIndex((m) => m.id === missionId)));
  missionMenu.onBack = closeMissions;
}
// postcards: one for every special place you find while flying, with a snapshot of the moment
const postcards: Record<string, string> = store.get('postcards', {});
const pcEl = el('div', 'overlay hide', '', ui);
const pcSheet = el('div', 'panel sheet', '', pcEl);
const pcMenu = new Menu(pcSheet);
function openPostcards() {
  missionsEl.classList.add('hide');
  pcEl.classList.remove('hide');
  pcSheet.innerHTML = `<h2>POSTCARDS ${Object.keys(postcards).length}/${LANDMARKS.length}</h2><div class="pchint">Fly to special places to collect them all!</div>`;
  const grid = el('div', 'pcgrid', '', pcSheet);
  for (const L of LANDMARKS) {
    const got = postcards[L.id];
    const c = el('div', 'pc' + (got ? ' got' : ''), '', grid);
    c.innerHTML = typeof got === 'string' && got.startsWith('data:image/') ? `<img src="${got}" alt="">` : `<div class="pcq">${got ? L.emoji : '?'}</div>`;
    el('div', 'pcn', got ? `${L.emoji} ${L.name}` : L.blurb, c);
  }
  const row = el('div', 'row', '', pcSheet);
  const back = el('button', 'btn', 'BACK', row);
  back.onclick = () => closePostcards();
  pcMenu.set([back], 1, 0);
  pcMenu.onBack = closePostcards;
  screen = 'postcards';
}
function closePostcards() { sfx.click(); pcEl.classList.add('hide'); if (lairBack && lairOpened === 'postcards') { backToLairFromMenu(); return; } openMissions(); }

// the challenge board: pilot level, stars, challenge stickers, mission medals and the photo album
const boardEl = el('div', 'overlay hide', '', ui);
const boardSheet = el('div', 'panel sheet', '', boardEl); boardSheet.id = 'board';
const boardMenu = new Menu(boardSheet);
function openBoard() {
  missionsEl.classList.add('hide');
  boardEl.classList.remove('hide');
  const lv = levelOf();
  const nextT = LEVELS[lv.lvl]?.title;
  boardSheet.innerHTML = `<h2>CHALLENGE BOARD</h2>
    <div class="pilotcard"><div class="lvbig">LV<b>${lv.lvl}</b></div><div class="pl"><div class="pt">${lv.title}</div>
    <div class="xpbar big"><i style="width:${Math.round(lv.k * 100)}%"></i></div>
    <div class="ps">${lv.next ? `${profile.xp} / ${lv.next} XP · next: ${nextT}` : `${profile.xp} XP · top level!`}</div></div>
    <div class="pstat"><b>⭐ ${profile.stars.length}</b>/100 stars<br><b>🤸 ${profile.bestStunt}</b> best stunts</div></div>`;
  const grid = el('div', 'chgrid', '', boardSheet);
  for (const c of CHALLENGES) {
    const got = profile.ch.includes(c.id);
    el('div', 'chs' + (got ? ' got' : ''), `<div class="ci">${got ? c.icon : '?'}</div><div class="cn">${c.name}</div><div class="cb">${c.blurb}</div>${got ? '<div class="cm">★</div>' : ''}`, grid);
  }
  el('h3', '', 'MISSION MEDALS', boardSheet);
  const med = el('div', 'medals', '', boardSheet);
  for (const m of MISSIONS) {
    if (!m.medals) continue;
    const b = best[m.id], md = b ? medalFor(m.id, b) : null;
    el('div', 'mdl', `<span class="medal ${md || 'none'}"></span>${m.name}<small>${b ? fmt(b) : 'not flown'}</small>`, med);
  }
  el('h3', '', 'PHOTO ALBUM', boardSheet);
  const album = el('div', 'album', '', boardSheet);
  if (!profile.photos.length) el('div', 'pchint', 'Pause in flight and pick PHOTO MODE to take pictures!', album);
  profile.photos.slice().reverse().forEach((src, i) => {
    const im = el('button', 'ph', `<img src="${src}" alt="">`, album);
    im.onclick = () => { sfx.click(); downloadPhoto(src, profile.photos.length - i); };
  });
  const row = el('div', 'row', '', boardSheet);
  const back = el('button', 'btn', 'BACK', row);
  back.onclick = () => closeBoard();
  boardMenu.set([back], 1, 0);
  boardMenu.onBack = closeBoard;
  screen = 'board';
}
function closeBoard() { sfx.click(); boardEl.classList.add('hide'); if (lairBack && lairOpened === 'board') { backToLairFromMenu(); return; } openMissions(); }
function downloadPhoto(src: string, n: number) {
  try { const a = document.createElement('a'); a.href = src; a.download = `rocket-ronnie-photo-${n}.jpg`; document.body.appendChild(a); a.click(); a.remove(); } catch { /* not allowed here */ }
}
let pcCheckT = 0, pcSnap: string | null = null;
function checkPostcards(dt: number) {
  pcCheckT -= dt;
  if (pcCheckT > 0 || !world || !pilot) return;
  pcCheckT = 0.25;
  const id = world.extras.landmarkAt(pilot.pos, pilot.landed, pilot.onRoof, { city: world.city, plaza: world.plaza, lighthouse: world.lighthouse, peak: world.peak, inCanyon: world.inCanyon(pilot.pos), spots: world.cityLife.landmarks });
  if (!id || postcards[id]) return;
  const L = LANDMARKS.find((x) => x.id === id)!;
  postcards[id] = '1';
  store.set('postcards', postcards);
  pcSnap = id;
  sfx.chime([784, 988, 1319, 1568], 0.08, 0.16);
  toast('📮 NEW POSTCARD!', `${L.emoji} ${L.name}`, `${Object.keys(postcards).length} of ${LANDMARKS.length} · +20 XP`);
  gainXP(20);
}
/** right after the frame is drawn: keep a little picture of it on the postcard */
function snapPostcard() {
  if (!pcSnap) return;
  const id = pcSnap; pcSnap = null;
  try {
    const c = document.createElement('canvas'); c.width = 240; c.height = 135;
    const g = c.getContext('2d')!;
    const sw = canvas.width, sh = canvas.height, ar = 240 / 135;
    const w = Math.min(sw, sh * ar), h = w / ar;
    g.drawImage(canvas, (sw - w) / 2, (sh - h) / 2, w, h, 0, 0, 240, 135);
    postcards[id] = c.toDataURL('image/jpeg', 0.72);
    store.set('postcards', postcards);
  } catch { /* keep the stamp */ }
}
const pcToast = el('div', 'pctoast', '', ui);
let pcToastT = 0;
const toastQ: [string, string, string][] = [];
/** a banner at the top: postcards, stars, challenges, level-ups (one at a time) */
function toast(t: string, l: string, sub: string) {
  if (pcToastT > 0.4) { if (toastQ.length < 4) toastQ.push([t, l, sub]); return; }
  pcToast.innerHTML = `<div class="pct">${t}</div><div class="pcn">${l}</div><div class="pcc">${sub}</div>`;
  pcToast.classList.add('on'); pcToastT = 2.6;
}

function closeMissions() { sfx.click(); missionsEl.classList.add('hide'); if (lairBack) { backToLairFromMenu(); return; } screen = 'workshop'; sfx.music('workshop', { fade: 1.5 }); }

// pause
const pauseEl = el('div', 'overlay hide', '', ui);
const pauseSheet = el('div', 'panel sheet narrow', '', pauseEl);
const pauseMenu = new Menu(pauseSheet);
const fxLabel = () => 'EFFECTS: ' + (post.enabled ? 'ON' : 'OFF');
const musicLabel = () => 'MUSIC: ' + (sfx.musicOn ? 'ON' : 'OFF');
const voiceLabel = () => 'VOICES: ' + (sfx.voicesOn ? 'ON' : 'OFF');
function openPause() {
  if (screen !== 'flight') return;
  screen = 'pause';
  sfx.stopEngine(); sfx.ambienceOff(); sfx.musicLevel(0.2);
  showTouch(false);
  openPauseAgain();
}
function openPauseAgain() {
  hud.classList.remove('hide');
  pauseEl.classList.remove('hide');
  pauseSheet.innerHTML = '<h2>PAUSED</h2>';
  const row = el('div', 'row', '', pauseSheet);
  const toggles = el('div', 'row toggles', '', pauseSheet);
  const items = [
    ['RESUME', () => closePause()],
    ['📷 PHOTO MODE', () => openPhoto()],
    ['RESTART MISSION', () => { closePause(); startFlight(missionId); }],
    ['CHANGE MISSION', () => { closePause(); endFlight(); openMissions(); }],
    missionId === 'train' ? ['BACK TO THE LAIR', () => { closePause(); enterLair(); }] : ['BACK TO WORKSHOP', () => { closePause(); endFlight(); }],
    [fxLabel(), () => { post.enabled = !post.enabled; store.set('fx', post.enabled); items[5].textContent = fxLabel(); }],
    [musicLabel(), () => { sfx.setMusicOn(!sfx.musicOn); store.set('music', sfx.musicOn); items[6].textContent = musicLabel(); }],
    [voiceLabel(), () => { sfx.voicesOn = !sfx.voicesOn; if (!sfx.voicesOn) sfx.hush(); store.set('voices', sfx.voicesOn); items[7].textContent = voiceLabel(); }],
    [dpadLabel(), () => { setDpad(!dpadOn); items[8].textContent = dpadLabel(); }],
    [lookLabel(), () => { setPicture(!realLook); items[9].textContent = lookLabel(); }],
  ].map(([t, f], i) => { const b = el('button', 'btn' + (i === 0 ? ' red' : ''), t as string, i < 5 ? row : toggles); b.onclick = () => { sfx.click(); (f as () => void)(); }; return b; });
  // the toggles above find themselves by their place in items, so the arcade button only joins the pad's list
  const nav = items.slice();
  if (ARCADE) { const ab = el('button', 'btn', '🏠 BACK TO ARCADE', row); ab.onclick = () => { sfx.click(); goToArcade(); }; nav.splice(5, 0, ab); }
  el('div', 'small', controlsHelp(), pauseSheet);
  pauseMenu.set(nav, 1, 0);
  pauseMenu.onBack = () => closePause();
}
const lookLabel = () => 'LOOK: ' + (realLook ? 'REALISTIC' : 'COMIC');
function setPicture(real: boolean) { realLook = real; document.body.classList.toggle('real', real); store.set('look', real ? 'real' : 'comic'); applyLook(real, renderer); post.real = real; envLook.real = real; if (world) { world.setSky(flightSky(missionId), true); world.setReal(real); jungle?.setSun(world.env.sunDir); } }
function closePause() { pauseEl.classList.add('hide'); if (screen === 'pause') { screen = 'flight'; sfx.startEngine(); showTouch(true); } }
function controlsHelp() {
  if (input.lastDevice === 'pad' || input.padConnected) return 'Controller: hold A to fly (let go to brake to a hover and land) · left stick steer · RT fire · hold LT to aim and lock on · LB boost · RB special (missiles when locked on, otherwise the big laser) · B dash and barrel roll · Y shield (10 s) · right stick look · R3 camera. On the ground the left stick runs and strafes, the right stick turns and LB hovers on your boot jets to zoom along the ground.';
  if (isTouch) return 'Touch: FLY on/off (off brakes to a hover and lands you) · drag left side to steer · hold BOOST · FIRE · AIM on/off (drag the right side to turn, keep a drone in the crosshair to lock on) · SPECIAL (missiles when locked on, otherwise the big laser) · ROLL dashes and barrel rolls · SHIELD (10 s) · CAM swaps view. On the ground the stick runs and strafes and BOOST hovers you along on your boot jets.';
  return 'Keys: hold Space to fly (let go to brake to a hover and land) · WASD steer · left mouse or F fire · hold right mouse or V to aim and lock on · Shift boost · Q special (missiles when locked on, otherwise the big laser) · R dash and barrel roll · G shield (10 s) · C camera. On the ground WASD runs and strafes, the arrow keys turn and Shift hovers you along on your boot jets.';
}

// photo mode: everything stands still, the camera flies right round the suit, pick a pose and SNAP
const photoEl = el('div', 'hide', '', ui); photoEl.id = 'photo';
const PHOTO_POSES: { name: string; up: boolean; pose: (t: number) => Pose }[] = [
  { name: 'Hero', up: true, pose: () => POSES.hero },
  { name: 'Wave', up: true, pose: (t) => ({ ...POSES.hero, upperarm_R: { z: -2.45 + Math.sin(t * 7) * 0.28, x: 0.1 }, forearm_R: { x: -0.45 } }) },
  { name: 'Fly', up: false, pose: () => POSES.fly },
  { name: 'Super', up: false, pose: () => ({ ...POSES.fly, ...POSES.punch }) },
  { name: 'Wings', up: true, pose: () => POSES.wings },
  { name: 'Blast', up: true, pose: () => ({ ...POSES.hero, ...POSES.aim2 }) },
  { name: 'Landing', up: true, pose: () => POSES.crouch },
];
const photo = { pose: 0, yaw: 0, pitch: 0.2, dist: 7, t: 0, centre: new THREE.Vector3(), yaw0: 0, landed: false, ground: 0, rootY: 0, snap: false, last: '', ui: true };
let photoBtns: HTMLElement[] = [];
function openPhoto() {
  if (!pilot || !flightSuit || !mission) return;
  pauseEl.classList.add('hide');
  hud.classList.add('hide');
  screen = 'photo';
  const p = pilot;
  photo.centre.copy(p.pos); photo.yaw0 = p.yaw; photo.landed = p.landed; photo.rootY = flightSuit.root.position.y;
  photo.ground = Math.max(world!.groundAt(p.pos.x, p.pos.z), 0);
  // start from where the flight camera is now
  const off = flightCam.position.clone().sub(p.pos);
  photo.dist = Math.max(3 * scale, Math.min(16 * scale, off.length()));
  photo.yaw = Math.atan2(off.x, off.z); photo.pitch = Math.asin(Math.max(-0.9, Math.min(0.9, off.y / Math.max(0.01, off.length()))));
  photo.pose = p.landed ? 0 : 2; photo.ui = true;
  flightSuit.joints.head.visible = true;
  mission.arrow.visible = false;
  sfx.chime([988, 1319], 0.05, 0.12);
  renderPhoto();
}
function renderPhoto() {
  photoEl.classList.toggle('hide', screen !== 'photo' || !photo.ui);
  photoEl.innerHTML = '';
  const poses = el('div', 'poses', '', photoEl);
  photoBtns = PHOTO_POSES.map((ps, i) => { const b = el('button', 'pose' + (i === photo.pose ? ' on' : ''), ps.name, poses); b.onclick = () => { sfx.click(); photo.pose = i; renderPhoto(); }; return b; });
  const row = el('div', 'prow2', '', photoEl);
  const snap = el('button', 'btn red snap', '📸 SNAP', row); snap.onclick = () => takePhoto();
  if (photo.last) { const sv = el('button', 'btn', '💾 SAVE', row); sv.onclick = () => { sfx.click(); downloadPhoto(photo.last, profile.photos.length); }; }
  const done = el('button', 'btn', 'DONE', row); done.onclick = () => closePhoto();
  el('div', 'phint', input.lastDevice === 'pad' ? 'Right stick: move camera · LT RT zoom · ←→ or LB RB pose · A snap · X save · Y hide buttons · B done'
    : isTouch ? 'Drag to move the camera · pinch to zoom · pick a pose · SNAP!' : 'Drag or IJKL: move camera · wheel zoom · ←→ pose · Space snap · Esc done', photoEl);
}
function takePhoto() { sfx.click(); photo.snap = true; }
/** right after the frame is drawn: keep the picture */
function grabPhoto() {
  if (!photo.snap) return;
  photo.snap = false;
  try {
    photo.last = canvas.toDataURL('image/jpeg', 0.9);
    const c = document.createElement('canvas'); c.width = 640; c.height = 360;
    const g = c.getContext('2d')!;
    const sw = canvas.width, sh = canvas.height, ar = 16 / 9;
    const w = Math.min(sw, sh * ar), h = w / ar;
    g.drawImage(canvas, (sw - w) / 2, (sh - h) / 2, w, h, 0, 0, 640, 360);
    profile.photos.push(c.toDataURL('image/jpeg', 0.78));
    while (profile.photos.length > 8) profile.photos.shift();
    saveProfile();
  } catch { /* the browser said no */ }
  whiteout.style.transition = 'none'; whiteout.style.opacity = '0.85';
  requestAnimationFrame(() => requestAnimationFrame(() => { whiteout.style.transition = 'opacity .5s ease-out'; whiteout.style.opacity = '0'; }));
  sfx.chime([1568, 2093], 0.03, 0.1);
  toast('📸 SNAP!', 'Saved to your album', `${profile.photos.length} of 8 · see the Challenge board`);
  renderPhoto();
}
function closePhoto() {
  sfx.click();
  photoEl.classList.add('hide');
  if (pilot && flightSuit) flightSuit.joints.head.visible = pilot.cam === 'chase';
  screen = 'pause';
  openPauseAgain();
}
function photoStep(dt: number, acts: Action[]) {
  if (!pilot || !flightSuit || !world) return;
  for (const a of acts) {
    if (a === 'left' || a === 'lb') { sfx.click(); photo.pose = (photo.pose + PHOTO_POSES.length - 1) % PHOTO_POSES.length; renderPhoto(); }
    else if (a === 'right' || a === 'rb') { sfx.click(); photo.pose = (photo.pose + 1) % PHOTO_POSES.length; renderPhoto(); }
    else if (a === 'ok' || a === 'boost') takePhoto();
    else if (a === 'fire') { if (photo.last) downloadPhoto(photo.last, profile.photos.length); }
    else if (a === 'cam') { photo.ui = !photo.ui; renderPhoto(); }
    else if (a === 'back' || a === 'start') { closePhoto(); return; }
  }
  photo.t += dt;
  const s = input.state;
  photo.yaw -= s.rx * dt * 2.2;
  photo.pitch = Math.max(-0.6, Math.min(1.25, photo.pitch - s.ry * dt * 1.4));
  if (s.thrust > 0.1 || s.brake > 0.1) photo.dist = Math.max(2.5 * scale, Math.min(18 * scale, photo.dist * Math.exp((s.brake - s.thrust) * dt * 1.2)));
  // the suit in its pose
  const ps = PHOTO_POSES[photo.pose], fs = flightSuit, sc = scale;
  const q = fs.root.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), photo.yaw0);
  if (!ps.up) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 1.35));
  fs.setPose(ps.pose(photo.t), 10);
  if (photo.landed && ps.up) { fs.root.position.copy(photo.centre); fs.root.position.y = photo.rootY - (ps.name === 'Landing' ? 0.42 * sc : 0); }
  else {
    fs.root.position.copy(photo.centre).sub(new THREE.Vector3(0, sc, 0).applyQuaternion(q));
    if (ps.up) fs.root.position.y += Math.sin(photo.t * 2.2) * 0.05;
  }
  fs.setFlames(photo.landed && ps.up ? 0 : ps.up ? 0.4 : 0.7, false, photo.t, dt);
  fs.setGimbal(0, 0);
  fs.update(dt);
  // the camera: never under the ground
  const c = photo.centre, d = photo.dist;
  flightCam.position.set(c.x + Math.sin(photo.yaw) * Math.cos(photo.pitch) * d, c.y + Math.sin(photo.pitch) * d, c.z + Math.cos(photo.yaw) * Math.cos(photo.pitch) * d);
  const gy = Math.max(world.groundAt(flightCam.position.x, flightCam.position.z), 0) + 0.6;
  if (flightCam.position.y < gy) flightCam.position.y = gy;
  flightCam.up.set(0, 1, 0); flightCam.lookAt(c);
  flightCam.fov = 55; flightCam.updateProjectionMatrix();
  fx.speed = 0; for (const h of fx.heat) h.w = 0;
  draw(flightScene, flightCam, fx);
  grabPhoto();
}
// drag, pinch and wheel move the photo camera too
canvas.addEventListener('pointerdown', (e) => { if (screen !== 'photo') return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinchD = Math.hypot(a.x - b.x, a.y - b.y); } });
addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId);
  if (!p || screen !== 'photo') return;
  if (ptrs.size >= 2) {
    p.x = e.clientX; p.y = e.clientY;
    const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchD > 0 && d > 0) photo.dist = Math.max(2.5 * scale, Math.min(18 * scale, photo.dist * pinchD / d));
    pinchD = d; return;
  }
  photo.yaw -= (e.clientX - p.x) * 0.008; photo.pitch = Math.max(-0.6, Math.min(1.25, photo.pitch + (e.clientY - p.y) * 0.006));
  p.x = e.clientX; p.y = e.clientY;
});
canvas.addEventListener('wheel', (e) => { if (screen !== 'photo') return; e.preventDefault(); photo.dist = Math.max(2.5 * scale, Math.min(18 * scale, photo.dist * Math.exp(Math.max(-1, Math.min(1, e.deltaY * 0.0015))))); }, { passive: false });

// results
const resultsEl = el('div', 'overlay hide', '', ui);
const resultsSheet = el('div', 'panel sheet narrow', '', resultsEl); resultsSheet.id = 'results';
const resultsMenu = new Menu(resultsSheet);
function openResults() {
  screen = 'results';
  sfx.stopEngine(); sfx.ambienceOff();
  const m = missionInfo(missionId);
  const t = mission!.time;
  const md = medalFor(missionId, t);
  const bestKey = missionId === 'train' ? 'train' + train.level : missionId;
  const prev = best[bestKey];
  const newBest = !prev || t < prev;
  if (newBest) { best = { ...best, [bestKey]: t }; store.set('best', best); }
  const medalTxt = md ? md.toUpperCase() : 'DONE!';
  sfx.music(null, { fade: 0.6 }); sfx.musicLevel(1);
  sfx.fanfare();
  setTimeout(() => { if (screen !== 'results') return; sfx.medal(md); sfx.speak(md ? 'r_' + md : 'r_done'); }, 900);
  setTimeout(() => { if (screen === 'results') sfx.music('theme', { fade: 2.5, vol: 0.75 }); }, 3200);
  // pilot XP: finishing, the medal, and the stunts from this flight
  const lvBefore = levelOf().lvl;
  gainXP(40 + (md === 'gold' ? 30 : md === 'silver' ? 20 : md === 'bronze' ? 10 : 0));
  if (missionId === 'deliver') fun?.challenge('deliver');
  const ghostSaved = fun ? fun.saveGhostIfBest(t, loadout, scale) : false;
  const lvNow = levelOf();
  const xpLine = `<div class="xpline">+${flightXP} XP this flight · LV ${lvNow.lvl} ${lvNow.title}${lvNow.lvl > lvBefore ? ' · LEVEL UP!' : ''}<div class="xpbar"><i style="width:${Math.round(lvNow.k * 100)}%"></i></div></div>`;
  const next = m.medals && md !== 'gold' ? (md === 'silver' ? m.medals[0] : md === 'bronze' ? m.medals[1] : m.medals[2]) : null;
  resultsSheet.innerHTML = `<h2>MISSION COMPLETE!</h2>
    <div class="medalbig" style="background:${md === 'gold' ? '#ffd23a' : md === 'silver' ? '#d8dde6' : md === 'bronze' ? '#d98a4a' : '#ffffff'}">${medalTxt}</div>
    <div class="big">${fmt(t)}</div>
    <div class="line">${newBest ? 'NEW BEST TIME!' : 'Best ' + fmt(prev)}${next ? ` · Beat ${fmt(next)} for ${md === 'silver' ? 'gold' : md === 'bronze' ? 'silver' : 'bronze'}` : ''}</div>
    ${fun && fun.total ? `<div class="line">🤸 Stunt score ${fun.total}${fun.total >= profile.bestStunt ? ' · BEST EVER!' : ''}</div>` : ''}
    ${ghostSaved ? '<div class="line">👻 Your ghost is saved. Race it next time!</div>' : ''}${xpLine}`;
  const row = el('div', 'row', '', resultsSheet);
  const idx = MISSIONS.findIndex((x) => x.id === missionId);
  const nextM = MISSIONS[(idx + 1) % MISSIONS.length];
  const items = (missionId === 'train' ? [
    ['TRY AGAIN', () => startFlight('train')],
    ...(train.level < 10 ? [['NEXT: LEVEL ' + (train.level + 1), () => { setTrainLevel(train.level + 1); startFlight('train'); }]] : []),
    ['BACK TO THE LAIR', () => enterLair()],
  ] : [
    ['FLY AGAIN', () => startFlight(missionId)],
    ['NEXT: ' + nextM.name.toUpperCase(), () => startFlight(nextM.id)],
    ['BACK TO WORKSHOP', () => endFlight()],
  ]).map(([tx, f], i) => { const b = el('button', 'btn' + (i === 0 ? ' red' : ''), tx as string, row); b.onclick = () => { sfx.click(); resultsEl.classList.add('hide'); (f as () => void)(); }; return b; });
  resultsMenu.set(items, 1, 0);
  resultsMenu.onBack = () => { resultsEl.classList.add('hide'); if (missionId === 'train') enterLair(); else endFlight(); };
  resultsEl.classList.remove('hide');
}

// ------------------------------------------------------------------ flight HUD
const hud = el('div', 'hide', '', ui); hud.id = 'hud';
const objEl = el('div', 'panel', '<div class="t"></div><div class="p"></div><div class="c"></div>', hud); objEl.id = 'obj';
const timerEl = el('div', '', '', hud); timerEl.id = 'timer';
const hintEl = el('div', '', '', hud); hintEl.id = 'hint';
const mapCv = el('canvas', '', '', hud); mapCv.id = 'map';
const gauge = el('div', 'panel', '<div class="spd">0<small>KM/H</small></div><div class="lbl">BOOST</div><div id="boostbar"><i></i></div><div class="lbl sh">SHIELD</div><div id="shieldbar"><i></i></div>', hud); gauge.id = 'gauge';
const hurtEl = el('div', '', '', document.body); hurtEl.id = 'hurt';
const flightHints = el('div', 'hints', '', hud);
const chud = new CombatHud(hud);
const funBar = el('div', '', '', objEl); funBar.id = 'funbar';
const stuntEl = el('div', '', '<div class="sn"></div><div class="sm"></div><div class="st"></div>', hud); stuntEl.id = 'stunt';
let stuntT = 0, flightXP = 0, stuntXP = 0;
function gainXP(n: number) {
  flightXP += Math.round(n);
  const t = addXP(n);
  if (!t) return;
  const lv = levelOf().lvl, un = unlocksAt(lv);
  sfx.chime([523, 659, 784, 1047, 1319], 0.1, 0.18);
  toast(`⬆ LEVEL ${lv}!`, t, un.length ? 'Unlocked: ' + un.join(', ') : 'Keep flying!');
  if (screen === 'flight') showFlash('LEVEL UP!', 1.3);
}
let funBarHtml = '';
function updateFunBar() {
  const lv = levelOf();
  const h = `<span class="s">⭐ ${fun ? fun.starsFound : profile.stars.length}</span><span class="l">LV ${lv.lvl}</span><i style="width:${Math.round(lv.k * 100)}%"></i>`;
  if (h !== funBarHtml) { funBarHtml = h; funBar.innerHTML = h; }
}
const pauseBtn = el('button', '', 'II', hud); pauseBtn.id = 'pausebtn';
pauseBtn.onclick = () => { sfx.click(); openPause(); };
const flash = el('div', '', '', document.body); flash.id = 'flash';
let flashT = 0;
function showFlash(text: string, secs = 1.1) { flash.textContent = text; flash.classList.add('on'); flashT = secs; }

// minimap base image (islands)
const MAP_RES = 160, MAP_Z1 = 2400, MAP_H = Math.round(MAP_RES * (MAP_Z1 + WORLD_HALF) / (WORLD_HALF * 2));
const mapBase = document.createElement('canvas'); mapBase.width = MAP_RES; mapBase.height = MAP_H;
function drawMapBase() {
  const g = mapBase.getContext('2d')!;
  const img = g.createImageData(MAP_RES, MAP_H);
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_RES; x++) {
    const wx = (x / MAP_RES - 0.5) * WORLD_HALF * 2, wz = -WORLD_HALF + (y / MAP_H) * (MAP_Z1 + WORLD_HALF);
    const h = terrainHeight(wx, wz);
    const i = (y * MAP_RES + x) * 4;
    const c = h < 0 ? [42, 111, 168] : h < 1.5 ? [238, 216, 160] : Math.abs(h - CITY_Y) < 0.3 && inCityArea(wx, wz) ? [178, 178, 188] : wz > 600 ? (h > 200 ? [60, 120, 60] : h > 90 ? [70, 145, 66] : [86, 168, 76]) : h > 110 ? [240, 240, 245] : h > 60 ? [150, 140, 130] : [86, 168, 76];
    img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  void ISLES;
}
function drawMap() {
  if (!pilot || !mission) return;
  const size = mapCv.clientWidth || 132;
  const dpr = Math.min(2, devicePixelRatio);
  if (mapCv.width !== Math.round(size * dpr)) { mapCv.width = mapCv.height = Math.round(size * dpr); }
  const g = mapCv.getContext('2d')!;
  const W = mapCv.width;
  const range = 520; // metres shown across
  const k = W / range;
  g.save();
  g.clearRect(0, 0, W, W);
  g.beginPath(); g.arc(W / 2, W / 2, W / 2, 0, Math.PI * 2); g.clip();
  g.translate(W / 2, W / 2);
  g.rotate(Math.PI + pilot.yaw);
  const px = pilot.pos.x, pz = pilot.pos.z;
  const m2p = MAP_RES / (WORLD_HALF * 2);
  // world -> canvas: (wx - px) * k, (wz - pz) * k; base image pixel = (w + HALF) * m2p
  g.imageSmoothingEnabled = true;
  if (mission?.id === 'train') {
    // the Holo Deck: a dark hologram square instead of the islands
    g.fillStyle = '#04121e'; g.fillRect(-W, -W, W * 2, W * 2);
    g.strokeStyle = 'rgba(80,230,255,0.5)'; g.lineWidth = 1;
    const ax = (ARENA.c.x - ARENA.hx - px) * k, az = (ARENA.c.z - ARENA.hz - pz) * k, aw = ARENA.hx * 2 * k;
    for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(ax + aw * i / 8, az); g.lineTo(ax + aw * i / 8, az + aw); g.moveTo(ax, az + aw * i / 8); g.lineTo(ax + aw, az + aw * i / 8); g.stroke(); }
  } else g.drawImage(mapBase, (-WORLD_HALF - px) * k, (-WORLD_HALF - pz) * k, WORLD_HALF * 2 * k, (MAP_Z1 + WORLD_HALF) * k);
  void m2p;
  // the city's landmarks (upright emoji)
  g.font = `${Math.round(13 * dpr)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const L of (world ? world.cityLife.landmarks : [])) {
    const dx = (L.x - px) * k, dz = (L.z - pz) * k;
    if (Math.hypot(dx, dz) > W / 2 - 8 * dpr) continue;
    g.save(); g.translate(dx, dz); g.rotate(-(Math.PI + pilot.yaw)); g.fillText(L.icon, 0, 0); g.restore();
  }
  for (const mk of [...(fun ? fun.markers() : []), ...mission.markers()]) {
    let dx = (mk.p.x - px) * k, dz = (mk.p.z - pz) * k;
    const d = Math.hypot(dx, dz), lim = W / 2 - 6 * dpr;
    if (d > lim) { dx *= lim / d; dz *= lim / d; }
    g.fillStyle = mk.c; g.strokeStyle = '#14161c'; g.lineWidth = 2 * dpr;
    g.beginPath(); g.arc(dx, dz, 5 * dpr, 0, Math.PI * 2); g.fill(); g.stroke();
  }
  // targets the missiles have locked on to: orange brackets
  for (const t of pilot.wfx.locked) {
    let dx = (t.obj.position.x - px) * k, dz = (t.obj.position.z - pz) * k;
    const d = Math.hypot(dx, dz), lim = W / 2 - 8 * dpr;
    if (d > lim) { dx *= lim / d; dz *= lim / d; }
    const r = 7 * dpr, c = 3.5 * dpr;
    g.lineWidth = 4.5 * dpr; g.strokeStyle = '#14161c';
    for (let pass = 0; pass < 2; pass++) {
      g.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        g.moveTo(dx + sx * r, dz + sy * (r - c)); g.lineTo(dx + sx * r, dz + sy * r); g.lineTo(dx + sx * (r - c), dz + sy * r);
      }
      g.stroke();
      g.lineWidth = 2.2 * dpr; g.strokeStyle = '#ff7a1a';
    }
  }
  g.restore();
  // player arrow (always pointing up)
  g.save(); g.translate(W / 2, W / 2);
  g.fillStyle = '#ffffff'; g.strokeStyle = '#14161c'; g.lineWidth = 2 * dpr;
  g.beginPath(); g.moveTo(0, -8 * dpr); g.lineTo(6 * dpr, 7 * dpr); g.lineTo(0, 3 * dpr); g.lineTo(-6 * dpr, 7 * dpr); g.closePath(); g.fill(); g.stroke();
  g.restore();
}

// ------------------------------------------------------------------ touch controls
const touchEl = el('div', 'hide', '', ui); touchEl.id = 'touch';
const zone = el('div', 'zone', '', touchEl);
const lookZone = el('div', 'look', '', touchEl);
const stick = el('div', 'hide', '<i></i>', touchEl); stick.id = 'stick';
// D-pad (pause menu > TOUCH): a fixed see-through cross at bottom left instead of the floating stick
const dpadEl = el('div', 'dpad', '<b></b><i class="u"></i><i class="r"></i><i class="d"></i><i class="l"></i>', touchEl);
let dpadOn = store.get('dpad', false) as boolean;
touchEl.classList.toggle('dp', dpadOn);
const dpadLabel = () => 'TOUCH: ' + (dpadOn ? 'D-PAD' : 'JOYSTICK');
function setDpad(on: boolean) { dpadOn = on; store.set('dpad', on); touchEl.classList.toggle('dp', on); }
const dpadArms = Array.from(dpadEl.querySelectorAll('i')) as HTMLElement[];
function dpadAt(cx: number, cy: number) {
  const r = dpadEl.getBoundingClientRect(), dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
  let x = 0, y = 0;
  if (Math.hypot(dx, dy) > r.width * 0.12) { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4); x = Math.round(Math.cos(a)); y = Math.round(Math.sin(a)); }
  input.touch.lx = x; input.touch.ly = -y;
  for (const a of dpadArms) a.classList.toggle('on', (a.className.startsWith('u') && y < 0) || (a.className.startsWith('d') && y > 0) || (a.className.startsWith('l') && x < 0) || (a.className.startsWith('r') && x > 0));
}
const tbBoost = el('button', 'tb', 'BOOST', touchEl); tbBoost.id = 'tb-boost';
const tbFly = el('button', 'tb on', 'FLY<br>ON', touchEl); tbFly.id = 'tb-fly';
const tbFire = el('button', 'tb', 'FIRE', touchEl); tbFire.id = 'tb-fire';
const tbCam = el('button', 'tb', 'CAM', touchEl); tbCam.id = 'tb-cam';
const tbRoll = el('button', 'tb', 'ROLL', touchEl); tbRoll.id = 'tb-roll';
const tbMissile = el('button', 'tb cd', 'SPECIAL', touchEl); tbMissile.id = 'tb-missile';
const tbShield = el('button', 'tb', 'SHIELD', touchEl); tbShield.id = 'tb-shield';
// AIM is a toggle on touch (thumbs are busy): tap to aim over the shoulder, drag the right side to turn, FIRE shoots at the crosshair
const tbAim = el('button', 'tb', 'AIM', touchEl); tbAim.id = 'tb-aim';
function setAim(on: boolean) { input.touch.aim = on; tbAim.classList.toggle('on', on); }
tbAim.addEventListener('pointerdown', (e) => { e.preventDefault(); sfx.click(); setAim(!input.touch.aim); });
let stickId: number | null = null, sx0 = 0, sy0 = 0;
let lookId: number | null = null, lx0 = 0, ly0 = 0;
function setFly(on: boolean) { input.touch.thrust = on; tbFly.classList.toggle('on', on); tbFly.innerHTML = on ? 'FLY<br>ON' : 'FLY<br>OFF'; }
function hold(btn: HTMLElement, key: 'boost' | 'fire' | 'brake' | 'shield') {
  btn.addEventListener('pointerdown', (e) => { e.preventDefault(); input.touch[key] = true; input.touch.active = true; input.lastDevice = 'touch'; btn.classList.add('held'); btn.setPointerCapture(e.pointerId); });
  const up = () => { input.touch[key] = false; btn.classList.remove('held'); };
  btn.addEventListener('pointerup', up); btn.addEventListener('pointercancel', up); btn.addEventListener('lostpointercapture', up);
}
hold(tbBoost, 'boost'); hold(tbFire, 'fire'); hold(tbShield, 'shield');
tbFly.addEventListener('pointerdown', (e) => { e.preventDefault(); sfx.click(); setFly(!input.touch.thrust); });
tbCam.addEventListener('pointerdown', (e) => { e.preventDefault(); sfx.click(); pilot?.toggleCam(); });
for (const [btn, go] of [[tbMissile, () => pilot?.special()]] as [HTMLElement, () => void][]) {
  btn.addEventListener('pointerdown', (e) => { e.preventDefault(); btn.classList.add('held'); setTimeout(() => btn.classList.remove('held'), 150); go(); });
}
tbRoll.addEventListener('pointerdown', (e) => { e.preventDefault(); tbRoll.classList.add('held'); setTimeout(() => tbRoll.classList.remove('held'), 150); pilot?.roll(); });
zone.addEventListener('pointerdown', (e) => {
  e.preventDefault(); stickId = e.pointerId; sx0 = e.clientX; sy0 = e.clientY; zone.setPointerCapture(e.pointerId);
  input.touch.active = true; input.lastDevice = 'touch';
  if (dpadOn) { dpadAt(sx0, sy0); return; }
  stick.classList.remove('hide'); stick.style.left = sx0 + 'px'; stick.style.top = sy0 + 'px';
  (stick.firstChild as HTMLElement).style.transform = '';
});
zone.addEventListener('pointermove', (e) => {
  if (e.pointerId !== stickId) return;
  if (dpadOn) { dpadAt(e.clientX, e.clientY); return; }
  const R = 52;
  let dx = e.clientX - sx0, dy = e.clientY - sy0;
  const d = Math.hypot(dx, dy);
  if (d > R) { dx *= R / d; dy *= R / d; }
  input.touch.lx = dx / R; input.touch.ly = -dy / R;
  (stick.firstChild as HTMLElement).style.transform = `translate(${dx}px, ${dy}px)`;
});
const stickUp = (e: PointerEvent) => { if (e.pointerId !== stickId) return; stickId = null; input.touch.lx = input.touch.ly = 0; stick.classList.add('hide'); for (const a of dpadArms) a.classList.remove('on'); };
zone.addEventListener('pointerup', stickUp); zone.addEventListener('pointercancel', stickUp);
lookZone.addEventListener('pointerdown', (e) => { lookId = e.pointerId; lx0 = e.clientX; ly0 = e.clientY; lookZone.setPointerCapture(e.pointerId); input.touch.active = true; });
lookZone.addEventListener('pointermove', (e) => { if (e.pointerId !== lookId) return; input.touch.rx = Math.max(-1, Math.min(1, (e.clientX - lx0) / 90)); input.touch.ry = Math.max(-1, Math.min(1, -(e.clientY - ly0) / 90)); });
const lookUp = (e: PointerEvent) => { if (e.pointerId !== lookId) return; lookId = null; input.touch.rx = input.touch.ry = 0; };
lookZone.addEventListener('pointerup', lookUp); lookZone.addEventListener('pointercancel', lookUp);

function showTouch(on: boolean) {
  const t = on && isTouch && input.lastDevice !== 'pad';
  touchEl.classList.toggle('hide', !t);
  input.touch.active = t;
  if (!t) { input.touch.lx = input.touch.ly = input.touch.rx = input.touch.ry = 0; input.touch.boost = input.touch.fire = input.touch.brake = input.touch.shield = false; setAim(false); }
  chud.show(on);
  gauge.classList.toggle('touchmode', t);
}


// ------------------------------------------------------------------ world sounds
// Hangar hum in the workshop; in flight: waves near the sea, traffic over the city, gulls by the flocks,
// boat horns (with Doppler), thunder in the storm, whooshes past buildings and the mission music build-up.
function hangarSounds() { sfx.ambience('hum', 0.5, 0.35); sfx.voiceRoom(0.25); }
const worldSfx = {
  gullT: 3, hornT: 12, thunderT: 8, passCd: 0, near: new Set<object>(),
  right: new THREE.Vector3(),
  reset() { this.gullT = 3; this.hornT = 10 + Math.random() * 10; this.thunderT = 6 + Math.random() * 6; this.near.clear(); },
  update(dt: number, p: Pilot, m: Mission, w: World) {
    const cam = flightCam;
    this.right.set(1, 0, 0).applyQuaternion(cam.quaternion);
    sfx.setListener(cam.position, this.right, p.vel);
    const pos = p.pos, alt = p.altitude;
    // beds
    sfx.ambience('waves', p.overSea || alt < 25 ? Math.max(0, 1 - alt / 70) : Math.max(0, 0.4 - alt / 60), 0.55);
    const dc = cityDist(pos.x, pos.z), db = w.life.bridgeCentre ? Math.hypot(pos.x - w.life.bridgeCentre.x, pos.z - w.life.bridgeCentre.z) : 1e9;
    sfx.ambience('traffic', Math.max(0, 1 - dc / 160, 0.8 - db / 120) * Math.max(0, 1 - Math.max(0, pos.y - 20) / 140), 0.5);
    sfx.ambience('hum', Math.max(0, 1 - pos.distanceTo(w.hangarDoor) / 70), 0.3);
    // gulls near the flocks
    this.gullT -= dt;
    if (this.gullT <= 0) {
      this.gullT = 2.5 + Math.random() * 5;
      let best: THREE.Vector3 | null = null, bd = 260;
      for (const f of w.life.flockSpots) { const d = f.distanceTo(pos); if (d < bd) { bd = d; best = f; } }
      if (best) sfx.gull(best);
    }
    // a boat horn now and then
    this.hornT -= dt;
    if (this.hornT <= 0) {
      this.hornT = 22 + Math.random() * 25;
      let best: { p: THREE.Vector3; v: THREE.Vector3; big: boolean } | null = null, bd = 700;
      for (const b of w.life.boatSpots) { const d = b.p.distanceTo(pos) * (b.big ? 0.6 : 1); if (d < bd) { bd = d; best = b; } }
      if (best) sfx.horn(best.p, best.v, best.big);
    }
    // thunder in the rain storm: lightning first, the rumble a moment later
    if (w.env.p.rain) {
      this.thunderT -= dt;
      if (this.thunderT <= 0) {
        this.thunderT = 9 + Math.random() * 14;
        const far = Math.random();
        fx.flash = 0.3 + (1 - far) * 0.35;
        setTimeout(() => sfx.thunder(far), 250 + far * 1400);
      }
    }
    // whoosh when you zoom past a building, tower or the bridge
    this.passCd -= dt;
    if (p.speed > 28) {
      for (const b of w.boxes) {
        const d = Math.hypot(Math.max(b.min.x - pos.x, 0, pos.x - b.max.x), Math.max(b.min.y - pos.y, 0, pos.y - b.max.y), Math.max(b.min.z - pos.z, 0, pos.z - b.max.z));
        if (d < 9 * p.scale) {
          if (!this.near.has(b) && this.passCd <= 0) {
            this.near.add(b); this.passCd = 0.35;
            const c = tmpC.copy(b.min).add(b.max).multiplyScalar(0.5); sfx.flyby(Math.sign(c.sub(pos).dot(this.right)) || 1, p.speed01);
          }
        } else if (d > 18) this.near.delete(b);
      }
    }
    // the mission music builds as you get closer to the end (and a bit when boosting)
    sfx.musicLevel(0.3 + m.progress01 * 0.7 + (p.boosting ? 0.1 : 0));
  },
};
const tmpC = new THREE.Vector3();
const ZERO3 = new THREE.Vector3();

// ------------------------------------------------------------------ flow

/** the parts menu on the pad / keys (the workshop, and the suit lab in the lair) */
function partsAction(a: Action) {
  const painting = TABS[tabIdx].id === 'paint';
  if (painting && a === 'down' && painterRow < painterRows() - 1) { sfx.click(); painterRow++; renderPainter(); return true; }
  if (painting && a === 'up' && painterRow >= 0) { sfx.click(); painterRow--; renderPainter(); return true; }
  if (painting && painterAct(a)) return true;
  if (a === 'up') { sfx.click(); selectTab(tabIdx - 1); }
  else if (a === 'down') { sfx.click(); selectTab(tabIdx + 1); }
  else if (a === 'left') cycleOption(-1);
  else if (a === 'right') cycleOption(1);
  else if (a === 'lb') cyclePreset(-1);
  else if (a === 'rb') cyclePreset(1);
  else return false;
  return true;
}

// ------------------------------------------------------------------ Version 26: the Rocket Tower lair
// Through the LAIR door on the tower's pad: walk round the lair as Ronnie. The suit lab changes the suit right
// there, the holo table opens the missions, the Holo Deck trains at any level, the suit bay flies you out onto
// the tower's pad, and the lift goes down to the hangar workshop.
let lair: Lair | null = null;
let lairBack = false;
let lairOpened = '';
let lairLab = false;
let lairSig = '';
train.level = store.get<number>('trainLevel', 1);
function setTrainLevel(n: number) { train.level = Math.max(1, Math.min(10, n)); store.set('trainLevel', train.level); if (lair) lair.level = train.level; }
const lairUI = el('div', 'hide', '<div class="room"></div><div class="lhint"></div><div class="use"><span class="k">A</span><span class="ul"></span></div>', ui); lairUI.id = 'lairui';
const lairRoom = lairUI.querySelector('.room') as HTMLElement, lairHint = lairUI.querySelector('.lhint') as HTMLElement;
const lairUse = lairUI.querySelector('.use') as HTMLElement;
const tbUse = el('button', 'tb', 'USE', touchEl); tbUse.id = 'tb-use';
tbUse.addEventListener('pointerdown', (e) => { e.preventDefault(); tbUse.classList.add('held'); setTimeout(() => tbUse.classList.remove('held'), 150); lairQ.push('ok'); });
const lairQ: Action[] = [];
// the Holo Deck level picker
const pickEl = el('div', 'hide', '', ui); pickEl.id = 'pick';
const pickL = el('button', 'btn', '◀', pickEl), pickLv = el('div', 'lv', '', pickEl), pickR = el('button', 'btn', '▶', pickEl);
const pickGo = el('button', 'btn red', 'START', pickEl), pickBack = el('button', 'btn', 'BACK', pickEl);
const LV_NAMES = ['EASY', 'EASY', 'EASY', 'EASY', 'MEDIUM', 'MEDIUM', 'MEDIUM', 'HARD', 'HARD', 'MAX'];
function drawPick() { pickLv.innerHTML = `LEVEL ${train.level}<small>${LV_NAMES[train.level - 1]}</small>`; }
pickL.onclick = () => { sfx.click(); setTrainLevel(train.level - 1); drawPick(); };
pickR.onclick = () => { sfx.click(); setTrainLevel(train.level + 1); drawPick(); };
pickGo.onclick = () => startTraining();
pickBack.onclick = () => closePick();
function closePick() { sfx.click(); pickEl.classList.add('hide'); lair?.resume(); }
function startTraining() {
  sfx.click(); pickEl.classList.add('hide');
  sfx.whoosh(); sfx.chime([523, 784, 1047], 0.08, 0.14);
  whiteout.style.transition = 'none'; whiteout.style.opacity = '1';
  startFlight('train');
  requestAnimationFrame(() => requestAnimationFrame(() => { whiteout.style.transition = 'opacity .8s ease-out'; whiteout.style.opacity = '0'; }));
}
function lairSuitSig() { return JSON.stringify([loadout, scale, markPaints[markKey()], customPaints[markKey()], looks[markKey()]]); }
function lairDressSuit() {
  if (!lair) return;
  const s = new Suit();
  s.setLoadout(loadout);
  dressLook(s);
  s.soot = 0;
  lair.setSuit(s);
  lairSig = lairSuitSig();
}
function enterLair() {
  const first = !lair;
  disposeFlight();
  resultsEl.classList.add('hide'); pauseEl.classList.add('hide');
  hud.classList.add('hide');
  if (!lair) {
    lair = new Lair(scale);
    lair.onAct = lairAct;
    lair.onToast = (t, l, sub) => toast(t, l, sub);
    lair.cam.aspect = innerWidth / innerHeight; lair.cam.updateProjectionMatrix();
  }
  lair.level = train.level;
  lair.setNight(skyId === 'night');
  lair.setTrophies(MISSIONS.filter((m) => m.medals).map((m) => ({ name: m.name, medal: best[m.id] ? medalFor(m.id, best[m.id]) : null })),
    LANDMARKS.map((L) => (postcards[L.id] ? (typeof postcards[L.id] === 'string' ? postcards[L.id] : 'yes') : null)));
  lairDressSuit();
  lair.arrive(scale);
  flash.classList.remove('on'); flashT = 0;
  launchFrom = 'tower';
  screen = 'lair';
  lairUI.classList.remove('hide');
  touchEl.classList.add('lair'); showTouch(true); chud.show(false);
  setSuitEnv('#d9e2ee', '#fff0d6', '#3a3c43');
  sfx.stopEngine(); sfx.ambienceOff(); sfx.ambience('hum', 0.35, 0.3); sfx.voiceRoom(0.2);
  sfx.music('workshop', { fade: 1.5 }); sfx.musicLevel(0.8);
  if (first) setTimeout(() => { if (screen === 'lair') toast('🏢 THE ROCKET TOWER', 'Your secret lair!', 'Walk to the glowing rings and press A'); }, 600);
}
function leaveLairUI() {
  lairUI.classList.add('hide'); pickEl.classList.add('hide'); touchEl.classList.remove('lair');
  if (lairLab) { lairLab = false; wsUI.classList.remove('lab'); wsUI.classList.add('hide'); launchBtn.innerHTML = 'LAUNCH<small>Pick a mission</small>'; }
}
function backToLairFromMenu() {
  lairBack = false; lairOpened = '';
  screen = 'lair'; lairUI.classList.remove('hide'); showTouch(true); chud.show(false);
  sfx.music('workshop', { fade: 1.2 });
  lair?.resume();
}
function openLab() {
  lairLab = true;
  wsUI.classList.remove('hide'); wsUI.classList.add('lab');
  launchBtn.innerHTML = 'DONE ✓<small>Back to the lair</small>';
  lairUI.classList.add('hide'); showTouch(false);
  renderTabs(); renderOpts(); renderStats();
  bubble.style.opacity = '0';
}
function closeLab() {
  lairLab = false;
  wsUI.classList.remove('lab'); wsUI.classList.add('hide');
  launchBtn.innerHTML = 'LAUNCH<small>Pick a mission</small>';
  lairUI.classList.remove('hide'); showTouch(true); chud.show(false);
  saveLoadout();
  lair?.resume();
}
function lairAct(a: LairAct) {
  if (!lair) return;
  if (a === 'fly') {
    // out of the bay, along the corridor and onto the tower's landing pad
    whiteout.style.transition = 'none'; whiteout.style.opacity = '1';
    launchFrom = 'tower';
    startFlight('free');
    requestAnimationFrame(() => requestAnimationFrame(() => { whiteout.style.transition = 'opacity .8s ease-out'; whiteout.style.opacity = '0'; }));
  } else if (a === 'lab') openLab();
  else if (a === 'train') { pickEl.classList.remove('hide'); drawPick(); lairUI.classList.add('hide'); showTouch(false); }
  else if (a === 'missions' || a === 'postcards' || a === 'board') {
    lairBack = true; lairOpened = a; lairUI.classList.add('hide'); showTouch(false);
    if (a === 'missions') openMissions(); else if (a === 'postcards') openPostcards(); else openBoard();
  } else if (a === 'lift') {
    sfx.door(); leaveLairUI(); launchFrom = 'hangar';
    whiteout.style.transition = 'none'; whiteout.style.opacity = '1';
    endFlight();
    requestAnimationFrame(() => requestAnimationFrame(() => { whiteout.style.transition = 'opacity .8s ease-out'; whiteout.style.opacity = '0'; }));
  } else if (a === 'sleep') {
    const toNight = skyId !== 'night';
    whiteout.style.background = '#000'; whiteout.style.transition = 'opacity .7s'; whiteout.style.opacity = '1';
    sfx.musicLevel(0.2);
    setTimeout(() => {
      skyId = toNight ? 'night' : 'day'; store.set('sky', skyId); ws.setSky(PRESET[skyId]);
      lair?.setNight(toNight);
      whiteout.style.transition = 'opacity 1s'; whiteout.style.opacity = '0';
      setTimeout(() => { whiteout.style.background = ''; }, 1100);
      sfx.musicLevel(0.8);
      toast(toNight ? '🌙 GOOD NIGHT!' : '☀️ GOOD MORNING!', toNight ? 'Night flying next time' : 'A sunny day for flying', 'Have another nap to change it back');
      lair?.resume();
    }, 900);
  }
}
function lairStep(dt: number, acts: Action[]) {
  const L = lair!;
  acts = acts.concat(lairQ.splice(0));
  if (lairLab) {
    for (const a of acts) {
      if (partsAction(a)) continue;
      if (a === 'ok' || a === 'start' || a === 'back') { sfx.click(); closeLab(); break; }
    }
    if (lairSuitSig() !== lairSig) { lairDressSuit(); sfx.whirr(0.3); }
  } else if (L.mode === 'pick') {
    for (const a of acts) {
      if (a === 'left' || a === 'lb') { sfx.click(); setTrainLevel(train.level - 1); drawPick(); }
      else if (a === 'right' || a === 'rb') { sfx.click(); setTrainLevel(train.level + 1); drawPick(); }
      else if (a === 'ok' || a === 'start') { startTraining(); return; }
      else if (a === 'back') { closePick(); lairUI.classList.remove('hide'); showTouch(true); chud.show(false); }
    }
  }
  if (L.mode === 'walk' && pickEl.classList.contains('hide')) { lairUI.classList.remove('hide'); }
  L.update(dt, lairLab || L.mode === 'pick' ? [] : acts);
  if (screen !== 'lair') return;
  lairRoom.textContent = L.roomName.toUpperCase();
  lairHint.textContent = L.mode === 'walk' && L.near ? '' : L.hint;
  const near = L.mode === 'walk' ? L.near : null;
  lairUse.classList.toggle('on', !!near);
  if (near) {
    const k = lairUse.children[0] as HTMLElement;
    if (input.lastDevice === 'keys') { k.textContent = 'E'; k.className = 'k key'; } else if (input.touch.active) { k.textContent = 'USE'; k.className = 'k'; } else { k.textContent = 'A'; k.className = 'k'; }
    (lairUse.children[1] as HTMLElement).textContent = near.label;
  }
  wsFx.dof = 0;
  draw(L.scene, L.cam);
}

function startSuitUp(id: MissionId) {
  missionId = id;
  lairBack = false;
  if (introMode !== 'show') {
    ws.setShowOff(false); missionsEl.classList.add('hide'); wsUI.classList.add('hide'); bubble.style.opacity = '0';
    startFlight(id, introMode === 'walk');
    return;
  }
  ws.setShowOff(false);
  missionsEl.classList.add('hide');
  wsUI.classList.add('hide');
  screen = 'suitup';
  bubble.style.opacity = '0';
  sfx.music('suitup', { loop: false, fade: 0.4 }); sfx.musicLevel(1); sfx.voiceRoom(0.35);
  const skipHint = input.lastDevice === 'pad' ? 'Press A to skip' : isTouch ? 'Tap to skip' : 'Press Space to skip';
  cine = new SuitUp(ws, loadout, { player: PLAYER, scale, skipHint, onFinish: () => {
    // white flash covers the cut from the hangar to the sky
    whiteout.style.transition = 'none'; whiteout.style.opacity = '1';
    cine?.dispose(); cine = null;
    seenShow++; store.set('shows', seenShow);
    startFlight(id);
    requestAnimationFrame(() => requestAnimationFrame(() => { whiteout.style.transition = 'opacity .8s ease-out'; whiteout.style.opacity = '0'; }));
  } });
}
document.addEventListener('pointerdown', () => { if (screen === 'suitup' && cine) cine.skip(); });
// iPad Safari can suspend sound (phone call, app switch): any touch or key wakes it again
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { if (sfx.ctx && sfx.ctx.state !== 'running') void sfx.ctx.resume(); });

function ensureWorld() {
  if (world) return;
  flightScene = new THREE.Scene();
  world = buildWorld(flightScene, quality, skyId);
  // Version 23: things that happen in the street (selfies, high fives, hydrants, dogs, cars stopping)
  {
    let flashCd = 0, woofCd = 0;
    world.cityLife.onEvent((kind, p, text) => {
      if (!pilot || screen !== 'flight') return;
      const now = performance.now();
      if (kind === 'flash') { if (now > flashCd) { flashCd = now + 450; sfx.shutter(); } return; }
      if (kind === 'woof') { if (now < woofCd) return; woofCd = now + 5000; sfx.woof(); }
      if (kind === 'splash') { sfx.splash(1); gainXP(5); }
      if (kind === 'highfive') { sfx.chime([784, 1175], 0.07, 0.14); gainXP(3); }
      if (text) pilot.word(text, p, kind === 'splash' ? { size: 44, fill: '#bfe9ff', burst: '#2f9fe0' } : kind === 'highfive' ? { size: 38, fill: '#ffd23a', burst: '#ff8514' } : { size: 30, fill: '#ffffff' }, true);
    });
  }
  buildRange(world);
  patchScene(flightScene);
  grass = new Grass(flightScene, quality, world.launchDir);
  jungle = new Jungle(flightScene, quality, world.launchDir, world.trail.pts);
  world.setReal(realLook);
  {
    const hd = world.hangarDoor.clone(); hd.y = world.groundAt(hd.x, hd.z);
    doors.push({ id: 'hangar', p: hd, armed: false, marker: doorMarker('HANGAR', hd) });
    const L = world.cityLife.lair;
    if (L) doors.push({ id: 'tower', p: L.door.clone(), armed: false, marker: doorMarker('LAIR', L.door) });
    for (const d of doors) flightScene.add(d.marker);
  }
}

/** Version 27: every 20 minutes of flying in the world the weather turns (dry -> rain storm -> dry ...) */
function weatherStep(dt: number) {
  if (missionId === 'train' || weatherBusy || walkin) return;
  weatherT += dt;
  const wet = Math.floor(weatherT / WEATHER_CYCLE) % 2 === 1;
  if (wet !== weatherWet) weatherShift(wet);
}
function weatherShift(wet: boolean) {
  weatherWet = wet; weatherBusy = true;
  toast(wet ? '🌧️ STORM ROLLING IN' : '🌤️ THE RAIN HAS STOPPED', wet ? 'Rain and thunder!' : 'Blue skies again', wet ? 'It clears up in 20 minutes' : 'Next storm in 20 minutes');
  if (wet) sfx.thunder(0.6);
  whiteout.style.background = wet ? '#5d6878' : '#dfe9f2'; whiteout.style.transition = 'opacity 1.4s ease-in'; whiteout.style.opacity = '0.92';
  setTimeout(() => {
    if (world && screen !== 'lair') {
      world.setSky(flightSky(missionId));
      jungle?.setSun(world.env.sunDir);
      sfx.setRain(world.env.p.rain);
      const p = world.env.p; setSuitEnv(p.top, p.bot, p.night ? '#0c1424' : realLook ? '#3b4a2c' : '#3e5560');
      if (wet) setTimeout(() => { if (screen === 'flight') sfx.speak('c_storm'); }, 1500);
    }
    whiteout.style.transition = 'opacity 1.8s ease-out'; whiteout.style.opacity = '0';
    setTimeout(() => { whiteout.style.background = ''; weatherBusy = false; }, 1900);
  }, 1450);
}
function startFlight(id: MissionId, walk = false) {
  leaveLairUI();
  ensureWorld();
  disposeFlight();
  missionId = id;
  const st = computeStats(loadout, scale);
  flightSuit = new Suit();
  flightSuit.setLoadout(loadout);
  flightSuit.root.scale.setScalar(scale);
  dressLook(flightSuit);
  flightSuit.soot = ws.suit.soot;
  flightSuit.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m.material as THREE.ShaderMaterial).isShaderMaterial) m.castShadow = true; });
  weatherT = 0; weatherWet = false; weatherBusy = false;
  world!.setSky(flightSky(id));
  jungle?.setSun(world!.env.sunDir);
  sfx.setRain(world!.env.p.rain);
  { const p = world!.env.p; setSuitEnv(p.top, p.bot, p.night ? '#0c1424' : realLook ? '#3b4a2c' : '#3e5560'); }
  pilot = new Pilot(flightSuit, st, loadout.gadget, loadout.weapon, flightCam, world!, flightScene, scale);
  pilot.spawn(world!.hangarDoor.clone(), world!.launchDir);
  const L = world!.cityLife.lair;
  if (launchFrom === 'tower' && id === 'free' && L) {
    // out of the lair door onto the tower's landing pad, looking out over the city
    walk = false;
    const at = L.pad.clone().add(new THREE.Vector3(0, 1.05 * scale + 0.1, 0));
    pilot.spawnStanding(at, 0, at.clone().add(new THREE.Vector3(0, 3 * scale, -7)), at.clone().add(new THREE.Vector3(0, 0, 10)), 0);
  }
  if (id === 'train') {
    // inside the Holo Deck, high above the islands
    walk = false;
    const at = ARENA.c.clone().add(new THREE.Vector3(0, 1.05 * scale + 0.1, -30));
    pilot.spawnStanding(at, 0, at.clone().add(new THREE.Vector3(0, 3 * scale, -7)), at.clone().add(new THREE.Vector3(0, 0, 10)), 0);
  }
  doorT = -1; for (const d of doors) d.armed = false;
  pilot.chud = chud; chud.clear();
  if (walk) walkin = new WalkIn(flightScene, flightSuit, world!, flightCam, scale);
  mission = new Mission(id, world!, flightScene, pilot);
  const ms = mission;
  flightXP = 0; stuntXP = 0;
  fun = new Fun(pilot, world!, flightScene, id, {
    stunt: (name, pts, mult, total) => {
      (stuntEl.children[0] as HTMLElement).textContent = name;
      (stuntEl.children[1] as HTMLElement).textContent = `+${pts}` + (mult > 1 ? `  x${mult} COMBO!` : '');
      (stuntEl.children[2] as HTMLElement).textContent = `STUNTS ${total}`;
      stuntEl.classList.remove('on'); void stuntEl.offsetWidth; stuntEl.classList.add('on'); stuntT = 2.2;
      stuntXP += pts / 40; if (stuntXP >= 1) { const n = Math.floor(stuntXP); stuntXP -= n; gainXP(n); }
    },
    toast, xp: (n) => gainXP(n),
  }, lookOf().trail, () => ({ t: ms.time, started: ms.started }));
  mission.onDeliver = () => gainXP(15);
  updateFunBar();
  resultT = -1;
  screen = 'flight';
  hud.classList.remove('hide');
  setFly(true);
  showTouch(true);
  updateFlightHints();
  if (!walkin) sfx.startEngine({ pack: loadout.pack, boots: loadout.boots, heavy: scale > 1.2 });
  sfx.ambience('hum', 0);
  sfx.music(id === 'free' ? 'theme' : id === 'deliver' ? 'rescue' : id === 'sentry' || id === 'train' || id.startsWith('kaiju') ? 'range' : id === 'valley' ? 'race' : id, { fade: 2 }); sfx.musicLevel(0.3); sfx.voiceRoom(0.04);
  worldSfx.reset();
  if (world!.env.p.rain) setTimeout(() => { if (screen === 'flight') sfx.speak('c_storm'); }, 3500);
  skipBtn.classList.toggle('hide', !walkin);
  if (walkin) chud.show(false);
  if (walkin) { hintEl.textContent = walkin.hint; resize(); return; }
  missionIntro(id);
  resize();
}

/** the first lines of a mission: the name card and how to take off */
function missionIntro(id: MissionId) {
  if (!mission) return;
  const m = missionInfo(id);
  const flyKey = input.lastDevice === 'pad' ? 'Hold A to fly!' : input.lastDevice === 'keys' ? 'Hold SPACE to fly!' : '';
  if (id === 'train') { mission.say('Get ready! Holo drones incoming!', 2.5); showFlash('HOLO DECK · LEVEL ' + train.level, 1.4); return; }
  const goal = id === 'race' ? 'Fly through the rings!' : id === 'valley' ? 'Fly north to the Jungle Valley!' : id === 'rescue' ? 'Find the red beacons!' : id === 'range' ? 'Pop all the targets!' : id === 'deliver' ? 'Load up at the blue pad in the plaza!' : id === 'sentry' ? 'Find the red sentries! Press SHIELD to block!' : 'Explore the islands!';
  const voice = id === 'deliver' || id === 'sentry' || id === 'valley' ? undefined : 'r_' + id;
  if (flyKey) mission.say(flyKey, 3.5, voice); else mission.say(goal, 3, voice);
  showFlash(m.name.toUpperCase(), 1.2);
}

/** the walk-in is over: hand the suit and camera to the flight */
function finishWalkIn() {
  if (!walkin || !pilot) return;
  const w = walkin; walkin = null;
  const camPos = flightCam.position.clone(), look = w.camTarget.clone();
  w.dispose();
  pilot.spawnStanding(w.suitMid, w.yaw, camPos, look);
  skipBtn.classList.add('hide'); chud.show(true);
  // standing on the apron: touch players tap FLY when they are ready
  setFly(false);
  sfx.startEngine({ pack: loadout.pack, boots: loadout.boots, heavy: scale > 1.2 });
  missionIntro(missionId);
}
const skipBtn = el('button', 'hide', 'SKIP ▸', document.body); skipBtn.id = 'skipbtn';
skipBtn.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (walkin) { sfx.click(); walkin.skip(); } });

function disposeFlight() {
  hurtEl.style.opacity = '0';
  if (walkin) { walkin.dispose(); walkin = null; skipBtn.classList.add('hide'); }
  if (fun) { fun.dispose(); fun = null; }
  stuntEl.classList.remove('on'); stuntT = 0;
  photoEl.classList.add('hide');
  if (mission) { mission.dispose(); mission = null; }
  if (pilot) { pilot.dispose(); pilot = null; }
  if (flightSuit) { flightSuit.dispose(); flightSuit = null; }
  sfx.stopEngine();
  sfx.setRain(0); sfx.waterfall(0);
}

function endFlight() {
  const soot = flightSuit ? flightSuit.soot : 0;
  disposeFlight();
  workshopEnv();
  sfx.music('workshop', { fade: 1.5 }); sfx.musicLevel(1);
  hud.classList.add('hide');
  showTouch(false);
  resultsEl.classList.add('hide');
  // rebuild the workshop suit fully dressed
  ws.suit.stripAll();
  ws.suit.setLoadout(loadout);
  dressLook(ws.suit);
  ws.suit.soot = soot;
  ws.suit.setPose('stand');
  enterWorkshop();
  // the wash arms rinse the soot off after a moment
  if (soot > 0.05) setTimeout(() => { if (screen === 'workshop') { ws.suit.washClean(); sfx.whirr(0.4); } }, 2600);
  const bi = Math.floor(Math.random() * 3);
  say(['Welcome back! Want to try a different suit?', 'Nice flying! Swap some parts and go again?', 'That was awesome! What shall we build next?'][bi], 4, 'r_back' + (bi + 1));
  sfx.ambienceOff(); hangarSounds();
}

function workshopEnv() { setSuitEnv('#c9d4e2', '#fff0d6', '#3a3c43'); }
function enterWorkshop() {
  screen = 'workshop';
  wsUI.classList.remove('hide');
  renderTabs(); renderOpts(); renderStats(); focusCam();
}

function updateFlightHints() {
  if (input.lastDevice === 'pad') flightHints.innerHTML = padHint('A', 'a', 'fly') + padHint('RT', '', 'fire') + padHint('LT', '', 'aim') + padHint('LB', '', 'boost') + padHint('RB', '', 'special') + padHint('B', 'b', 'dash') + padHint('Y', 'y', 'shield') + padHint('R3', '', 'camera') + padHint('☰', '', 'pause');
  else if (isTouch) flightHints.innerHTML = '';
  else flightHints.innerHTML = padHint('Space', '', 'fly') + padHint('Mouse', '', 'fire + aim') + padHint('Shift', '', 'boost') + padHint('Q', '', 'special') + padHint('R', '', 'dash') + padHint('G', '', 'shield') + padHint('C', '', 'camera') + padHint('Esc', '', 'pause');
}

// ------------------------------------------------------------------ resize / loop
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  post.setSize(w, h, renderer.getPixelRatio());
  if (ws) { ws.resize(w, h); ws.screenShift = w / h > 1.3 ? 0.07 : 0; }
  flightCam.aspect = w / h; flightCam.updateProjectionMatrix();
  if (lair) { lair.cam.aspect = w / h; lair.cam.updateProjectionMatrix(); }
}
addEventListener('resize', resize);
// on a TV the menus and HUD are laid out as if the screen were 1280 wide, then scaled up so they read from the sofa
let uiZoom = 1;
function tvZoom() { if (!isXbox) return; uiZoom = Math.max(1, Math.min(2, innerWidth / 1280)); (ui.style as unknown as { zoom: string }).zoom = String(uiZoom); }
tvZoom(); addEventListener('resize', tvZoom);
addEventListener('orientationchange', () => setTimeout(resize, 200));

let lastDevice = input.lastDevice;
const clock = new THREE.Clock();
let simulating = false;
// automatic resolution: if the frame rate stays low, drop the pixel ratio one step (never raises it again,
// so it can't keep switching back and forth)
const maxPR = Math.min(devicePixelRatio, isXbox ? 1 : quality === 'high' ? 1.5 : 1.25);
const minPR = isXbox ? 0.6 : 0.75;
let prNow = maxPR, perfAcc = 0, perfN = 0, perfLow = 0;
function autoRes(raw: number) {
  if (TEST || document.hidden || raw > 0.25 || (screen !== 'flight' && screen !== 'workshop' && screen !== 'lair')) { perfAcc = 0; perfN = 0; return; }
  perfAcc += raw; perfN++;
  if (perfAcc < 3) return;
  const avg = perfAcc / perfN; perfAcc = 0; perfN = 0;
  perfLow = avg > 1 / 38 ? perfLow + 1 : 0;
  if (perfLow < 2 || prNow <= minPR) return;
  perfLow = 0;
  prNow = Math.max(minPR, prNow - 0.2);
  renderer.setPixelRatio(prNow); resize();
}
function frame() {
  requestAnimationFrame(frame);
  const raw = clock.getDelta();
  autoRes(raw);
  const dt = Math.min(0.05, raw);
  frameDt = dt;
  if (!simulating) step(dt);
}
const realRender = renderer.render.bind(renderer);
function step(dt: number) {
  suitTime.value += dt;
  input.poll(dt);
  const acts = input.pressed();
  if (input.lastDevice !== lastDevice) {
    lastDevice = input.lastDevice;
    if (screen === 'flight') { updateFlightHints(); showTouch(true); }
  }
  if (flashT > 0) { flashT -= dt; if (flashT <= 0) flash.classList.remove('on'); }
  if (pcToastT > 0) { pcToastT -= dt; if (pcToastT <= 0) { pcToast.classList.remove('on'); if (toastQ.length) { const q = toastQ.shift()!; setTimeout(() => toast(...q), 260); } } }
  if (stuntT > 0) { stuntT -= dt; if (stuntT <= 0) stuntEl.classList.remove('on'); }

  if (screen === 'title') {
    for (const a of acts) if (a === 'ok' || a === 'start') startGame();
    return;
  }
  if (screen === 'suitup' && cine) {
    for (const a of acts) if (a === 'ok' || a === 'back' || a === 'start' || a === 'fire' || a === 'boost') { cine.skip(); break; }
    cine.update(dt);
    cine?.render(renderer, (sc, cam) => draw(sc, cam, cineFx));
    return;
  }
  if (screen === 'workshop' || screen === 'missions' || screen === 'postcards' || screen === 'board' || screen === 'suitup') {
    if (screen === 'workshop') {
      for (const a of acts) {
        if (partsAction(a)) continue;
        if (a === 'ok' || a === 'start') { sfx.click(); openMissions(); break; }
        else if (a === 'cam') toggleShowOff();
        else if (a === 'back') { sfx.click(); ws.resetView(); }
      }
      const s = input.state;
      if (Math.abs(s.rx) > 0.1 || Math.abs(s.ry) > 0.1) ws.drag(s.rx * 0.9, -s.ry * dt * 1.4);
      // triggers zoom: RT in, LT out
      if (input.lastDevice === 'pad' && (s.thrust > 0.1 || s.brake > 0.1)) ws.zoomBy(Math.exp((s.brake - s.thrust) * dt * 1.2));
      bubbleT -= dt;
      if (bubbleT < 0) bubble.style.opacity = '0';
      const hp = ws.helperScreenPos(innerWidth, innerHeight);
      bubble.style.left = Math.max(isXbox ? 160 : 110, Math.min(innerWidth / uiZoom - 330, (hp.x + 70) / uiZoom)) + 'px';
      bubble.style.top = Math.max(isXbox ? 210 : 110, hp.y / uiZoom) + 'px';
    } else if (screen === 'missions') {
      for (const a of acts) missionMenu.handle(a);
    } else if (screen === 'board') {
      for (const a of acts) {
        if (a === 'up' || a === 'down') boardSheet.scrollBy({ top: a === 'up' ? -160 : 160, behavior: 'smooth' });
        else boardMenu.handle(a);
      }
    } else if (screen === 'postcards') {
      for (const a of acts) {
        // the stick or d-pad scrolls the postcards on small screens
        if (a === 'up' || a === 'down') pcSheet.querySelector('.pcgrid')?.scrollBy({ top: a === 'up' ? -140 : 140, behavior: 'smooth' });
        else pcMenu.handle(a);
      }
    }
    if (lairBack && lair && screen !== 'workshop' && screen !== 'suitup') { lair.update(dt, []); wsFx.dof = 0; draw(lair.scene, lair.cam); return; }
    ws.update(dt);
    ws.bakeBlueprint(renderer, dt);
    if (screen === 'workshop') showBtn.classList.toggle('on', ws.showing);
    wsFx.dof = ws.dof; wsFx.focus = ws.focusDist;
    draw(ws.scene, ws.camera);
    return;
  }
  if (screen === 'lair' && lair) { lairStep(dt, acts); return; }
  if (screen === 'photo') { photoStep(dt, acts); return; }
  if (screen === 'pause') {
    for (const a of acts) { if (a === 'start') { closePause(); break; } pauseMenu.handle(a); }
    fx.speed = 0; for (const h of fx.heat) h.w = 0;
    draw(flightScene, flightCam, fx);
    return;
  }
  // the walk-in start: Ronnie walks to the suit and climbs in
  if (screen === 'flight' && walkin && world && pilot) {
    for (const a of acts) {
      if (a === 'start') { openPause(); break; }
      if (a === 'back') { walkin.skip(); break; }
    }
    if (screen !== 'flight') return;
    walkin.update(dt);
    world.update(dt, flightCam, walkin.kidPosition, ZERO3);
    grass?.update(dt, walkin.kidPosition, false);
    jungle?.update(dt, walkin.kidPosition, realLook);
    world.cityLife.screenCam(renderer, walkin.kidPosition);
    hintEl.textContent = walkin.hint;
    (objEl.children[0] as HTMLElement).textContent = 'Suit up!';
    (objEl.children[1] as HTMLElement).textContent = '';
    (objEl.children[2] as HTMLElement).textContent = '';
    timerEl.textContent = '';
    drawMap();
    fx.speed = 0; fx.mist = 0; for (const h of fx.heat) h.w = 0;
    const ep = world.env.p;
    fx.sunWorld = world.env.sunDir; fx.glare = ep.glare; fx.sunCol.set(ep.sunCol); fx.bloom = ep.bloom; fx.bloomT = 1.35;
    fx.flash = Math.max(0, fx.flash - dt * 2.5);
    draw(flightScene, flightCam, fx);
    if (walkin.phase === 'done') finishWalkIn();
    return;
  }
  // flight / results
  if (screen === 'results') for (const a of acts) resultsMenu.handle(a);
  if (pilot && mission && world) {
    // (Version 34) kaiju cutscenes: the world can run in slow motion, the suit waits where it is
    const kj = mission.kaiju;
    if (kj && screen === 'flight') { kj.realDt = dt; dt *= kj.timeScale; }
    if (kj?.cut?.kind === 'intro' && screen === 'flight' && acts.some((a) => a === 'ok' || a === 'back' || a === 'fire' || a === 'boost')) { kj.skipCut(); acts.length = 0; }
    if (kj?.cut && screen === 'flight') acts.splice(0, acts.length, ...acts.filter((a) => a === 'start'));
    if (screen === 'flight') {
      for (const a of acts) {
        if (a === 'start') { openPause(); break; }
        // Y holds the SHIELD on a pad, so the flight camera is R3 there (C on the keyboard)
        if ((a === 'cam' && input.lastDevice !== 'pad') || a === 'view') pilot.toggleCam();
        if (a === 'roll') pilot.roll();
        if (a === 'special') pilot.special();
      }
    }
    if (screen === 'flight' || screen === 'results') {
      pilot.fire(screen === 'flight' && input.state.fire && !kj?.cut);
      pilot.update(dt, world.boxes);
      if (kj?.cut) { pilot.pos.copy(kj.cut.hold); pilot.vel.set(0, 0, 0); pilot.speed = 0; }
      if (screen === 'flight') { doorStep(dt); weatherStep(dt); }
      { const fs = flightSuit!;
        if (screen === 'flight' && !pilot.landed) fs.soot = Math.min(1, fs.soot + dt * (0.003 + (pilot.boosting ? 0.014 : 0)));
        fs.wet += ((world.env.p.rain ? 1 : 0) - fs.wet) * (1 - Math.exp(-dt * (world.env.p.rain ? 0.25 : 0.05))); }
      flightSuit!.update(dt);
      world.update(dt, flightCam, pilot.pos, pilot.vel);
      grass?.update(dt, pilot.pos, false);
      jungle?.update(dt, pilot.pos, realLook);
      sfx.waterfall(Math.max(0, 1 - flightCam.position.distanceTo(world!.nearestFall(flightCam.position)) / 160) ** 1.6);
      world.cityLife.screenCam(renderer, pilot.pos);
      const st = mission.update(dt);
      kj?.applyCam(flightCam);
      fun?.update(dt, flightCam);
      // HUD
      (objEl.children[0] as HTMLElement).textContent = st.title;
      (objEl.children[1] as HTMLElement).textContent = st.progress;
      (objEl.children[2] as HTMLElement).textContent = st.capacity && missionId === 'rescue' ? `Carrying ${st.carried}/${st.capacity}` : missionId === 'deliver' ? `Parcels in bag ${st.carried}/${st.capacity}` : '';
      updateFunBar();
      timerEl.textContent = missionId === 'free' ? '' : fmt(st.time);
      hintEl.textContent = st.hint;
      if (pilot.justLanded && input.touch.active) setFly(false);
      if (pilot.landed) hintEl.textContent = input.lastDevice === 'pad' ? 'On foot! Left stick run + strafe · right stick turn · LB hover boost · B dash · A fly' : input.touch.active ? 'On foot! Stick run + strafe · drag right to turn · BOOST hover · ROLL dash' : 'On foot! WASD run + strafe · arrows turn · Shift hover boost · R dash · Space fly';
      (gauge.querySelector('.spd') as HTMLElement).innerHTML = pilot.kmh + '<small>KM/H</small>';
      const bb = gauge.querySelector('#boostbar') as HTMLElement;
      (bb.firstChild as HTMLElement).style.transform = `scaleX(${pilot.boostTank.toFixed(3)})`;
      bb.classList.toggle('low', pilot.boostTank < 0.25);
      const sb = gauge.querySelector('#shieldbar') as HTMLElement;
      (sb.firstChild as HTMLElement).style.transform = `scaleX(${pilot.shieldEnergy.toFixed(3)})`;
      sb.classList.toggle('on', pilot.shieldOn);
      tbShield.classList.toggle('on', pilot.shieldOn);
      hurtEl.style.opacity = (pilot.hurtT * 0.85).toFixed(3);
      const mk = pilot.missileReady, lk = pilot.megaReady;
      const sk = Math.max(mk, lk);
      tbMissile.style.setProperty('--k', sk.toFixed(3)); tbMissile.classList.toggle('ready', sk >= 1);
      drawMap();
      chud.update(dt, flightCam, { aimK: pilot.aimK, onTarget: !!pilot.aimTarget, ammo: pilot.ammo, mag: MAG, reload: pilot.reloadT > 0 ? pilot.reloadT / pilot.reloadDur : 0,
        locks: pilot.locks, targets: pilot.targets, missileReady: mk, locked: pilot.locks.filter((l) => l.on).length });
      if (pilot.aimK > 0.5 && !st.done) {
        const nl = pilot.locks.filter((l) => l.on).length;
        if (nl) hintEl.textContent = mk < 1 ? 'LOCKED! Missiles recharging...' : input.lastDevice === 'pad' ? 'LOCKED! Press RB to fire missiles' : input.touch.active ? 'LOCKED! Tap SPECIAL' : 'LOCKED! Press Q to fire missiles';
        else if (pilot.locks.length) hintEl.textContent = 'Locking on...';
        else if (pilot.targets.some((t) => t.alive && t.kind === 'drone')) hintEl.textContent = 'Keep a drone in the crosshair to lock on';
      }
      worldSfx.update(dt, pilot, mission, world);
      if (st.done && screen === 'flight') {
        if (resultT < 0) { resultT = 1.6; showFlash(missionId === 'valley' ? 'VALLEY CONQUERED!' : missionId === 'range' ? 'ALL CLEAR!' : missionId === 'rescue' ? 'EVERYONE SAFE!' : missionId === 'deliver' ? 'ALL DELIVERED!' : missionId === 'sentry' ? 'SENTRIES DOWN!' : 'FINISH!', 1.4); }
      }
      if (resultT > 0 && screen === 'flight') { resultT -= dt; if (resultT <= 0) openResults(); }
    }
    // picture effects from the flight
    const ep = world.env.p;
    fx.speed += (pilot.fxSpeed - fx.speed) * (1 - Math.exp(-dt * 4));
    fx.mist = Math.min(0.92, pilot.mist * 0.95);
    fx.mistCol.set(ep.cloud);
    for (let i = 0; i < 4; i++) fx.heat[i].copy(pilot.heat[i]);
    fx.sunWorld = world.env.sunDir; fx.glare = ep.glare; fx.sunCol.set(ep.sunCol);
    fx.bloom = ep.bloom; fx.bloomT = 1.35;
    if (pilot) { fx.flash = Math.max(fx.flash, pilot.flashReq); pilot.flashReq = 0; }
    fx.flash = Math.max(fx.flash, world.extras.flashReq * 0.6); world.extras.flashReq = 0;
    fx.flash = Math.max(0, fx.flash - dt * 2.5);
    if (screen === 'flight') checkPostcards(dt);
    draw(flightScene, flightCam, fx);
    snapPostcard();
  }
}

function startGame() {
  sfx.unlock();
  if (isXbox) {
    // full screen on the TV, and the B button / back gesture can't leave the game by accident
    try { void document.documentElement.requestFullscreen?.().catch(() => { /* needs a click */ }); } catch { /* */ }
    try { history.pushState({ rr: 1 }, ''); addEventListener('popstate', () => { try { history.pushState({ rr: 1 }, ''); } catch { /* */ } }); } catch { /* */ }
  }
  sfx.music('workshop', { fade: 2.5 });
  title.remove();
  enterWorkshop();
  say(`Hi ${PLAYER}! I'm Rivet. Pick suit parts and I'll bolt them on. Then hit LAUNCH!`, 6, 'r_hi');
  hangarSounds();
}

// ------------------------------------------------------------------ boot
async function boot() {
  input.init();
  if (isTouch) input.lastDevice = 'touch';
  await loadSuitLibrary();
  await loadKidLibrary();
  await loadSentryModel();
  await loadKaijuModel();
  setPicture(realLook);
  titleStatus.textContent = 'Building the hangar…';
  await new Promise((r) => setTimeout(r, 30));
  await loadProps();
  await loadWorkshopProps();
  ws = new Workshop();
  ws.setSky(PRESET[skyId]);
  ws.labelFor = (slot) => optionOf(slot, loadout[slot]).name;
  setScale(scale);
  ws.suit.setLoadout(loadout);
  dressLook(ws.suit);
  workshopEnv();
  resize();
  titleStatus.textContent = 'Building the islands…';
  await new Promise((r) => setTimeout(r, 30));
  ensureWorld();
  drawMapBase();
  // warm up shaders by rendering both scenes once
  renderer.compile(ws.scene, ws.camera);
  draw(ws.scene, ws.camera);
  flightCam.position.copy(world!.hangarDoor).add(new THREE.Vector3(0, 5, 20)); flightCam.lookAt(world!.hangarDoor);
  renderer.compile(flightScene, flightCam);
  titleStatus.textContent = '';
  const go = el('button', 'btn red', 'START', title);
  el('div', 'who', isXbox ? `A suit lab for ${PLAYER} · press A to start` : `A suit lab for ${PLAYER} · controller, touch or keyboard`, title);
  go.onclick = () => startGame();
  // first touch on the title screen starts the theme tune (browsers need a gesture for sound)
  const titleTune = () => { if (screen !== 'title') return; sfx.unlock(); sfx.music('theme', { fade: 1 }); };
  title.addEventListener('pointerdown', titleTune, { once: true }); addEventListener('keydown', titleTune, { once: true });
  requestAnimationFrame(frame);
  if (TEST) {
    (window as any).__sf = {
      get screen() { return screen; }, get pilot() { return pilot; }, get mission() { return mission; }, get loadout() { return loadout; },
      ws: () => ws, get cine() { return cine; }, startGame, applyPreset, applyPart, selectTab, openMissions, startSuitUp, startFlight, endFlight, get walkin() { return walkin; }, finishWalkIn, get lair() { return lair; }, get weather() { return { t: weatherT, wet: weatherWet, sky: world?.env.id }; }, setWeatherT: (t: number) => { weatherT = t; }, enterLair, startTraining, setTrainLevel, lairAct, setIntro: (m: IntroMode) => { introMode = m; }, openPause, openResults, input, openPhoto, openBoard, get fun() { return fun; }, get grass() { return grass; }, get jungle() { return jungle; }, profile, photo,
      renderer, post, get world() { return world; }, get fx() { return fx; }, sfx, Raycaster: THREE.Raycaster,
      /** jump the suit-up show to time t (game paused afterwards until unfreeze) */
      cineTo(t: number) {
        simulating = true;
        while (cine && !cine.done && cine.t < t) cine.update(1 / 30);
        if (cine) cine.render(renderer, (sc, cam) => draw(sc, cam, cineFx));
      },
      unfreeze() { simulating = false; },
      /** draw one frame and hold the game still (for screenshots) */
      freeze() { simulating = true; step(1e-4); },
      /** draw the flight scene from a chosen camera spot (test close-ups); call unfreeze() after */
      peek(px: number, py: number, pz: number, tx: number, ty: number, tz: number) {
        simulating = true;
        const keep = flightCam.position.clone(), q = flightCam.quaternion.clone();
        flightCam.position.set(px, py, pz); flightCam.lookAt(tx, ty, tz); flightCam.updateMatrixWorld();
        draw(flightScene, flightCam, fx);
        flightCam.position.copy(keep); flightCam.quaternion.copy(q);
      },
      /** run the game for `secs` of game time without drawing; bot() is called before each step */
      sim(secs: number, bot?: () => void) {
        simulating = true; renderer.render = () => {};
        try { for (let t = 0; t < secs; t += 1 / 30) { bot?.(); step(1 / 30); if (screen === 'results') break; } }
        finally { renderer.render = realRender; simulating = false; }
      },
    };
    if (params.has('go')) startGame();
  }
}
boot().catch((e) => { titleStatus.textContent = 'Oops, something went wrong: ' + (e?.message || e); console.error(e); });
void RANGE_CENTRE;
