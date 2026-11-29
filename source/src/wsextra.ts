import * as THREE from 'three';
import { Suit } from './suit';
import { PRESETS } from './parts';
import { wsProp, mergeStatic, matSig } from './wsprops';
import { WeldSparks, Puffs, lightBeam, glowTex } from './wsfx';

// Version 12 hangar additions: the Hall of Armour up on the catwalk (a spotlit glass case for each Mark
// suit), the live blueprint board, the welding bench in the background and two little sweeper bots.
// Models are Blender-built (tools/blender/workshop_props.py: ws_case, ws_blueprint, ws_weldbench,
// ws_sweeper, ws_sweeper_brush, ws_floorbits).

/** catwalk deck height (top of the grating) */
export const HALL_Y = 4.25;
const HALL_X = [-8.2, -7.15, -6.1, -5.05, -4.0, -2.95];
const HALL_Z = -7.42;

function plateTex(name: string, tag: string) {
  const c = document.createElement('canvas'); c.width = 320; c.height = 60;
  const g = c.getContext('2d')!;
  g.fillStyle = '#14161c'; g.fillRect(0, 0, 320, 60);
  g.strokeStyle = '#ff8514'; g.lineWidth = 4; g.strokeRect(3, 3, 314, 54);
  g.textBaseline = 'middle'; g.textAlign = 'center';
  g.fillStyle = '#ff8514'; g.font = 'italic 900 34px system-ui, sans-serif'; g.fillText(name, 92, 31);
  g.fillStyle = '#ffffff'; g.font = '800 24px system-ui, sans-serif'; g.fillText(tag.toUpperCase(), 220, 32);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function bannerTex() {
  const c = document.createElement('canvas'); c.width = 640; c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c9242a'; g.fillRect(0, 0, 640, 96);
  g.fillStyle = '#ffffff'; g.fillRect(0, 8, 640, 4); g.fillRect(0, 84, 640, 4);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#ffffff'; g.font = 'italic 900 54px system-ui, sans-serif'; g.fillText('HALL OF ARMOUR', 320, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const glassMat = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main(){
      float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 3.0);
      float s = vP.x * 0.8 + vP.y * 0.45;
      float streak = smoothstep(0.07, 0.0, abs(s - 0.12)) * 0.22 + smoothstep(0.03, 0.0, abs(s - 0.32)) * 0.16;
      gl_FragColor = vec4(mix(vec3(0.7, 0.95, 1.0), vec3(1.0), streak), 0.05 + 0.28 * fres + streak);
    }`,
});

/** Draws a suit as white blueprint lines (rim + creases) on a clear background. */
const bpMat = () => new THREE.ShaderMaterial({
  vertexShader: `varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `varying vec3 vN;
    void main(){
      vec3 n = normalize(vN);
      float rim = smoothstep(0.55, 0.85, 1.0 - abs(n.z));
      float crease = clamp(length(fwidth(n)) * 5.0, 0.0, 1.0);
      float line = max(rim, crease);
      gl_FragColor = vec4(vec3(0.88, 0.97, 1.0), max(0.16 + 0.08 * n.y, line));
    }`,
});

interface Bot { o: THREE.Object3D; brushes: THREE.Object3D[]; cx: number; cz: number; rx: number; rz: number; u: number; speed: number; pause: number; next: number; wig: number; dust: number }

export class HangarExtras {
  private hallBeams: THREE.Mesh[] = [];
  private hallGlow: THREE.Sprite[] = [];
  private hallSel = -1;
  private bots: Bot[] = [];
  private weldAt = new THREE.Vector3();
  private weldOn = 0;
  private weldNext = 2;
  private weldGlow: THREE.Sprite;
  // blueprint
  private bpScene = new THREE.Scene();
  private bpCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 40);
  private bpRT = new THREE.WebGLRenderTarget(192, 384);
  private bpBuf = new Uint8Array(192 * 384 * 4);
  private bpMat = bpMat();
  bpFront = document.createElement('canvas');
  bpSide = document.createElement('canvas');
  private bpKey = '';
  private bpWait = 0;
  bpHeight = 2;
  bpFresh = 0;

  constructor(private scene: THREE.Scene, private weld: WeldSparks, private puffs: Puffs, private reflect: (o: THREE.Object3D) => void) {
    this.bpFront.width = this.bpSide.width = 192; this.bpFront.height = this.bpSide.height = 384;
    this.buildHall();
    // welding bench in the background, left of the door
    const wb = wsProp('ws_weldbench'); wb.position.set(-1.45, 0, -6.55); wb.rotation.y = 0.25; scene.add(wb);
    mergeStatic(wb);
    const w = (wb.userData.weld as number[]) || [0, 1.15, 0];
    wb.updateMatrixWorld(true);
    this.weldAt.set(w[0], w[1], w[2]).applyMatrix4(wb.matrixWorld);
    this.weldGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: new THREE.Color('#cfeaff').multiplyScalar(2.5), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.weldGlow.position.copy(this.weldAt); this.weldGlow.scale.setScalar(0.7); scene.add(this.weldGlow);
    // cables, cable ramps, mop bucket and the wet-floor sign (world coords)
    const fb = wsProp('ws_floorbits'); scene.add(fb); mergeStatic(fb); reflect(fb);
    // two sweeper bots doing their rounds behind the suit
    const defs: [number, number, number, number, number][] = [[0.8, -4.25, 2.5, 0.95, 0.075], [2.3, -6.15, 2.4, 0.62, -0.06]];
    defs.forEach(([cx, cz, rx, rz, speed], i) => {
      const o = wsProp('ws_sweeper'); scene.add(o); this.reflect(o);
      const brushes: THREE.Object3D[] = [];
      for (const s of [-1, 1]) { const b = wsProp('ws_sweeper_brush'); b.position.set(s * 0.27, 0, 0.22); o.add(b); brushes.push(b); }
      this.bots.push({ o, brushes, cx, cz, rx, rz, u: i * 2.1, speed, pause: 0, next: 5 + i * 4, wig: 0, dust: 0 });
    });
  }

  private buildHall() {
    const s = this.scene;
    const g = new THREE.Group();
    const plates: THREE.Mesh[] = [];
    PRESETS.filter((p) => p.id !== 'guardian').slice(0, 6).forEach((p, i) => {
      const x = HALL_X[i];
      const c = wsProp('ws_case'); c.position.set(x, HALL_Y, HALL_Z); g.add(c);
      const d = new Suit();
      d.setLoadout(p.loadout);
      d.hideBase();
      d.setPose(i % 3 === 1 ? 'hero' : 'stand', 1000); d.update(0.5);
      for (const f of d.flames) f.visible = false;
      d.root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(d.root);
      const sc = 1.6 / Math.max(0.5, box.max.y - box.min.y);
      d.root.scale.setScalar(sc);
      d.root.updateMatrixWorld(true);
      box.setFromObject(d.root);
      const cen = box.getCenter(new THREE.Vector3());
      d.root.position.set(x - cen.x, HALL_Y + 0.39 - box.min.y, HALL_Z - cen.z + 0.02);
      d.root.rotation.y = 0;
      g.add(d.root);
      const pl = (c.userData.plate as number[]) || [0, 0.17, 0.447, 0.68, 0.13];
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(pl[3], pl[4]), new THREE.MeshBasicMaterial({ map: plateTex(p.name, p.tag) }));
      plate.position.set(x + pl[0], HALL_Y + pl[1], HALL_Z + pl[2]);
      plates.push(plate);
    });
    s.add(g);
    mergeStatic(g, matSig);
    for (const p of plates) s.add(p);
    // glass, light cones from the lamps in the caps, a glow on the selected Mark's hex plate
    const gm = glassMat();
    const gGeo = new THREE.BoxGeometry(0.93, 1.86, 0.83);
    const gt = glowTex();
    HALL_X.forEach((x) => {
      const gl = new THREE.Mesh(gGeo, gm); gl.position.set(x, HALL_Y + 1.29, HALL_Z); gl.renderOrder = 3; s.add(gl);
      const b = lightBeam(new THREE.Vector3(x, HALL_Y + 2.13, HALL_Z + 0.1), new THREE.Vector3(x, HALL_Y + 0.38, HALL_Z), 0.05, 0.42, new THREE.Color('#fff1d6'), 1.6);
      s.add(b); this.hallBeams.push(b);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, color: new THREE.Color('#40f2ff').multiplyScalar(2), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      sp.position.set(x, HALL_Y + 0.45, HALL_Z + 0.1); sp.scale.set(1.0, 0.5, 1); s.add(sp); this.hallGlow.push(sp);
    });
    // banner on the wall above the cases
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.51), new THREE.MeshBasicMaterial({ map: bannerTex() }));
    ban.position.set(-5.58, HALL_Y + 2.75, -7.9); s.add(ban);
  }

  casePos(i: number) { return new THREE.Vector3(HALL_X[Math.max(0, Math.min(5, i))], HALL_Y + 1.45, HALL_Z); }

  /** the selected Mark (0-5) gets the brightest spotlight and a glowing plate; -1 = none */
  select(i: number) { this.hallSel = i; }

  update(dt: number, t: number, beamK: number) {
    // hall spotlights: steady, the selected Mark brighter
    this.hallBeams.forEach((b, i) => {
      const u = (b.material as THREE.ShaderMaterial).uniforms;
      const want = (i === this.hallSel ? 3.2 : 1.5) * beamK;
      u.k.value += (want - u.k.value) * (1 - Math.exp(-dt * 4));
      const sp = this.hallGlow[i].material as THREE.SpriteMaterial;
      sp.opacity += ((i === this.hallSel ? 0.85 + Math.sin(t * 2) * 0.1 : 0) - sp.opacity) * (1 - Math.exp(-dt * 4));
    });
    // welding bench: short bursts of sparks with a blue-white flicker
    this.weldNext -= dt;
    if (this.weldNext <= 0 && this.weldOn <= 0) { this.weldOn = 1.2 + Math.random() * 1.2; this.weldNext = 3 + Math.random() * 4; }
    const wg = this.weldGlow.material as THREE.SpriteMaterial;
    if (this.weldOn > 0) {
      this.weldOn -= dt;
      if (Math.random() < dt * 40) this.weld.emit(this.weldAt, 2, 2.2, new THREE.Vector3(0.2, 0.4, 0.5));
      wg.opacity = 0.55 + Math.random() * 0.45;
      this.weldGlow.scale.setScalar(0.5 + Math.random() * 0.35);
    } else wg.opacity *= Math.exp(-dt * 20);
    // sweeper bots
    for (const b of this.bots) {
      if (b.pause > 0) {
        b.pause -= dt; b.wig += dt * 14;
        b.o.rotation.y += Math.sin(b.wig) * dt * 2.5;
      } else {
        b.u += b.speed * dt / Math.max(0.5, (b.rx + b.rz) * 0.5);
        b.next -= dt;
        if (b.next <= 0) { b.pause = 1.3; b.next = 7 + Math.random() * 6; b.wig = 0; }
      }
      const x = b.cx + Math.cos(b.u) * b.rx, z = b.cz + Math.sin(b.u) * b.rz;
      const tx = -Math.sin(b.u) * b.rx * Math.sign(b.speed), tz = Math.cos(b.u) * b.rz * Math.sign(b.speed);
      b.o.position.set(x, Math.abs(Math.sin(t * 9 + b.cx)) * 0.006, z);
      if (b.pause <= 0) b.o.rotation.y = Math.atan2(tx, tz);
      for (const br of b.brushes) br.rotation.y += dt * 14 * (br.position.x > 0 ? 1 : -1);
      b.dust -= dt;
      if (b.dust <= 0 && b.pause <= 0) {
        b.dust = 0.35;
        this.puffs.emit(new THREE.Vector3(x, 0.05, z), new THREE.Vector3(0, 0.15, 0), { size: 0.18, grow: 0.5, life: 0.9, alpha: 0.12, spread: 0.15 });
      }
    }
  }

  /** Redraw the suit's blueprint when the parts change (two small renders, read back once). */
  bakeBlueprint(renderer: THREE.WebGLRenderer, suit: Suit, busy: boolean, dt: number) {
    const key = JSON.stringify(suit.current);
    if (key === this.bpKey) return;
    if (busy) { this.bpWait = 0.4; return; }
    if ((this.bpWait -= dt) > 0) return;
    this.bpKey = key;
    const root = suit.root, parent = root.parent;
    const keep = { p: root.position.clone(), q: root.quaternion.clone(), s: root.scale.clone() };
    root.position.set(0, 0, 0); root.quaternion.identity(); root.scale.setScalar(1);
    this.bpScene.add(root);
    const hidden: THREE.Object3D[] = [];
    root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.material === suit.mats.outline && m.visible) { m.visible = false; hidden.push(m); } });
    for (const f of suit.flames) if (f.visible) { f.visible = false; hidden.push(f); }
    root.updateMatrixWorld(true);
    const box = new THREE.Box3(), tmp = new THREE.Box3();
    root.traverseVisible((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); tmp.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld); box.union(tmp); });
    const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
    this.bpHeight = sz.y;
    const hh = Math.max(sz.y, Math.max(sz.x, sz.z) * 2) * 0.54, hw = hh * 0.5;
    const cam = this.bpCam;
    cam.left = -hw; cam.right = hw; cam.top = hh; cam.bottom = -hh; cam.updateProjectionMatrix();
    const prevRT = renderer.getRenderTarget(), prevCol = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    this.bpScene.overrideMaterial = this.bpMat;
    const shoot = (dx: number, dz: number, out: HTMLCanvasElement) => {
      cam.position.set(c.x + dx * 10, c.y, c.z + dz * 10); cam.lookAt(c); cam.updateMatrixWorld();
      renderer.setRenderTarget(this.bpRT); renderer.clear();
      renderer.render(this.bpScene, cam);
      renderer.readRenderTargetPixels(this.bpRT, 0, 0, 192, 384, this.bpBuf);
      const g = out.getContext('2d')!, img = g.createImageData(192, 384);
      for (let y = 0; y < 384; y++) img.data.set(this.bpBuf.subarray((383 - y) * 192 * 4, (384 - y) * 192 * 4), y * 192 * 4);
      g.putImageData(img, 0, 0);
    };
    try {
      shoot(0, 1, this.bpFront);
      shoot(1, 0, this.bpSide);
    } finally {
      this.bpScene.overrideMaterial = null;
      renderer.setRenderTarget(prevRT); renderer.setClearColor(prevCol, prevA);
      for (const o of hidden) o.visible = true;
      parent?.add(root);
      root.position.copy(keep.p); root.quaternion.copy(keep.q); root.scale.copy(keep.s);
      this.bpFresh = 1;
    }
  }

  /** the blueprint board picture */
  drawBlueprint(g: CanvasRenderingContext2D, t: number, info: { name: string; stats: [string, number][] }) {
    const W = g.canvas.width, H = g.canvas.height;
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#2463b8'); bg.addColorStop(1, '#174a93');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(220,240,255,0.13)'; g.lineWidth = 1;
    for (let x = 0; x < W; x += 24) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let y = 0; y < H; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    g.strokeStyle = 'rgba(230,245,255,0.6)'; g.lineWidth = 3; g.strokeRect(12, 12, W - 24, H - 24);
    g.fillStyle = '#ffffff'; g.font = 'italic 900 40px system-ui, sans-serif'; g.textBaseline = 'alphabetic';
    g.fillText('BLUEPRINT', 32, 62);
    g.fillStyle = '#ffd23a'; g.font = '800 28px system-ui, sans-serif'; g.fillText(info.name, 32, 98);
    // the two views of the suit as it is right now
    const ih = H - 170, iw = ih / 2;
    const fx = 40, sx = fx + iw + 30, iy = 120;
    g.drawImage(this.bpFront, fx, iy, iw, ih);
    g.drawImage(this.bpSide, sx, iy, iw, ih);
    if (this.bpFresh > 0) {
      g.fillStyle = `rgba(255,255,255,${0.35 * this.bpFresh})`; g.fillRect(fx - 10, iy, sx + iw - fx + 20, ih);
      this.bpFresh = Math.max(0, this.bpFresh - 0.12);
    }
    g.fillStyle = 'rgba(230,245,255,0.8)'; g.font = '700 18px system-ui, sans-serif';
    g.fillText('FRONT', fx + iw / 2 - 28, iy + ih + 30); g.fillText('SIDE', sx + iw / 2 - 22, iy + ih + 30);
    // height marker
    const hx = sx + iw + 26;
    g.strokeStyle = '#ffffff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(hx, iy + ih * 0.04); g.lineTo(hx, iy + ih * 0.96); g.stroke();
    for (const y of [iy + ih * 0.04, iy + ih * 0.96]) { g.beginPath(); g.moveTo(hx - 8, y); g.lineTo(hx + 8, y); g.stroke(); }
    g.save(); g.translate(hx + 22, iy + ih / 2); g.rotate(-Math.PI / 2); g.fillStyle = '#fff'; g.font = '800 20px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(`${this.bpHeight.toFixed(1)} m`, 0, 0); g.restore();
    // scan line sweeping the drawing
    const sy = iy + ((t * 70) % ih);
    g.fillStyle = 'rgba(160,240,255,0.25)'; g.fillRect(fx - 10, sy, sx + iw - fx + 20, 4);
    // stats
    const px = hx + 60;
    g.fillStyle = '#ffffff'; g.font = 'italic 900 26px system-ui, sans-serif'; g.fillText('SPECS', px, 160);
    info.stats.forEach(([n, v], i) => {
      const y = 200 + i * 58;
      g.fillStyle = '#d8ecff'; g.font = '800 20px system-ui, sans-serif'; g.fillText(n, px, y);
      g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 2;
      for (let k = 0; k < 10; k++) {
        g.strokeRect(px + k * 24, y + 10, 18, 16);
        if (k < v) { g.fillStyle = v >= 8 ? '#ffd23a' : '#ffffff'; g.fillRect(px + k * 24 + 3, y + 13, 12, 10); }
      }
    });
    // Rivet's stamp
    g.save(); g.translate(W - 120, H - 92); g.rotate(-0.22);
    g.strokeStyle = '#ff5a4a'; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, 58, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#ff5a4a'; g.textAlign = 'center'; g.font = 'italic 900 24px system-ui, sans-serif'; g.fillText('APPROVED', 0, 2);
    g.font = '800 15px system-ui, sans-serif'; g.fillText('BY RIVET', 0, 24); g.restore();
  }
}
