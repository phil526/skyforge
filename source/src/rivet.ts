import * as THREE from 'three';
import { wsProp } from './wsprops';

// Rivet, the helper robot: Blender body (tools/blender/workshop_props.py: ws_rivet) with a glowing face
// screen that changes expression, two little arms (wave / salute / point) and a hover jet.

export type Mood = 'idle' | 'happy' | 'wow' | 'wink' | 'love' | 'focus' | 'sleep';

const CY = '#40f2ff';

export class Rivet {
  root = new THREE.Group();
  /** left arm (salute) and right arm (points at things) */
  armL = new THREE.Group();
  armR = new THREE.Group();
  private faceCv = document.createElement('canvas');
  private faceTex: THREE.CanvasTexture;
  private jet: THREE.Mesh;
  private mood: Mood = 'happy';
  private moodT = 2.5;
  private blinkT = 2;
  private blinking = 0;
  private drawn = '';
  private t = 0;
  talking = false;
  /** world point the right arm points at (null = hang down) */
  pointAt: THREE.Vector3 | null = null;
  private pointK = 0;
  private qTmp = new THREE.Quaternion();
  private qRest = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.3));

  constructor() {
    const body = wsProp('ws_rivet');
    this.root.add(body);
    // face screen on the flat front of the housing
    this.faceCv.width = 256; this.faceCv.height = 208;
    this.faceTex = new THREE.CanvasTexture(this.faceCv); this.faceTex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.2, 40), new THREE.MeshBasicMaterial({ map: this.faceTex, color: new THREE.Color(2.6, 2.6, 2.6) }));
    face.scale.set(1.18, 0.95, 1); face.position.set(0, 0.05, 0.347);
    this.root.add(face);
    // arms in the shoulder sockets
    const al = wsProp('ws_rivet_arm'), ar = wsProp('ws_rivet_arm');
    this.armL.add(al); this.armR.add(ar);
    this.armL.position.set(-0.29, -0.13, 0.08); this.armL.rotation.z = -0.3;
    this.armR.position.set(0.29, -0.13, 0.08); this.armR.rotation.z = 0.3;
    this.root.add(this.armL, this.armR);
    // hover jet
    this.jet = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.3, 12, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(CY).multiplyScalar(2.2), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.jet.position.y = -0.56; this.jet.rotation.x = Math.PI;
    this.root.add(this.jet);
    this.drawFace();
  }

  setMood(m: Mood, secs = 2.5) { this.mood = m; this.moodT = secs; }
  get currentMood() { return this.mood; }

  /** 0 = arm down .. 1 = salute */
  salute(k: number) { this.armL.rotation.z = -0.3 - k * 2.5; this.armL.rotation.x = -k * 0.6; }

  update(dt: number) {
    this.t += dt;
    if (this.moodT > 0) { this.moodT -= dt; if (this.moodT <= 0 && this.mood !== 'sleep') this.mood = 'idle'; }
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blinking = 0.13; this.blinkT = 2.2 + Math.random() * 3; }
    if (this.blinking > 0) this.blinking -= dt;
    // the face redraws only when something changes (mouth moves at ~12 fps while talking)
    const mouth = this.talking ? Math.round((0.5 + 0.5 * Math.sin(this.t * 19) * Math.sin(this.t * 7.3)) * 4) : -1;
    const key = this.mood + (this.blinking > 0 ? 'b' : '') + mouth;
    if (key !== this.drawn) { this.drawn = key; this.drawFace(mouth); }
    // jet flicker
    const f = 0.85 + Math.sin(this.t * 40) * 0.08 + Math.random() * 0.1;
    this.jet.scale.set(1, this.mood === 'sleep' ? 0.3 : f, 1);
    // right arm: point at something, or hang and swing a little
    this.pointK += ((this.pointAt ? 1 : 0) - this.pointK) * (1 - Math.exp(-dt * 6));
    if (this.pointAt && this.pointK > 0.01) {
      this.root.updateWorldMatrix(true, false);
      const local = this.root.worldToLocal(this.pointAt.clone()).sub(this.armR.position).normalize();
      this.qTmp.setFromUnitVectors(new THREE.Vector3(0, -1, 0), local);
      this.armR.quaternion.copy(this.qRest).slerp(this.qTmp, this.pointK);
    } else {
      this.armR.rotation.set(Math.sin(this.t * 1.7) * 0.15, 0, 0.3 + Math.sin(this.t * 1.1) * 0.08);
    }
  }

  private drawFace(mouth = -1) {
    const g = this.faceCv.getContext('2d')!;
    const W = 256, H = 208;
    const bg = g.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, 150);
    bg.addColorStop(0, '#0b2230'); bg.addColorStop(1, '#03080d');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // faint scan lines
    g.fillStyle = 'rgba(64,242,255,0.06)';
    for (let y = 0; y < H; y += 6) g.fillRect(0, y, W, 2);
    g.save();
    g.shadowColor = CY; g.shadowBlur = 14;
    g.strokeStyle = CY; g.fillStyle = CY; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = 13;
    const ex = [84, 172], ey = 88;
    const blink = this.blinking > 0;
    const pill = (x: number, y: number, w: number, h: number) => {
      const r = Math.min(w, h) / 2;
      g.beginPath();
      if (h >= w) { g.arc(x, y - h / 2 + r, r, Math.PI, 0); g.arc(x, y + h / 2 - r, r, 0, Math.PI); }
      else { g.arc(x - w / 2 + r, y, r, Math.PI / 2, Math.PI * 1.5); g.arc(x + w / 2 - r, y, r, -Math.PI / 2, Math.PI / 2); }
      g.closePath(); g.fill();
    };
    const arcUp = (x: number, y: number, r: number) => { g.beginPath(); g.arc(x, y + r * 0.5, r, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); };
    const heart = (x: number, y: number, s: number) => {
      g.beginPath(); g.moveTo(x, y + s * 0.9);
      g.bezierCurveTo(x - s * 1.6, y - s * 0.1, x - s * 0.7, y - s * 1.3, x, y - s * 0.45);
      g.bezierCurveTo(x + s * 0.7, y - s * 1.3, x + s * 1.6, y - s * 0.1, x, y + s * 0.9); g.fill();
    };
    const m = this.mood;
    if (m === 'sleep') {
      for (const x of ex) { g.beginPath(); g.moveTo(x - 20, ey + 6); g.lineTo(x + 20, ey + 6); g.stroke(); }
      g.font = '900 34px system-ui'; g.shadowBlur = 8; g.fillText('z', 200, 50); g.font = '900 24px system-ui'; g.fillText('z', 224, 30);
    } else if (blink) {
      for (const x of ex) { g.beginPath(); g.moveTo(x - 18, ey); g.lineTo(x + 18, ey); g.stroke(); }
    } else if (m === 'happy') {
      for (const x of ex) arcUp(x, ey, 22);
    } else if (m === 'wow') {
      for (const x of ex) { g.beginPath(); g.arc(x, ey, 28, 0, Math.PI * 2); g.lineWidth = 10; g.stroke(); g.beginPath(); g.arc(x, ey, 12, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(ex[0] + 12, ey - 12, 6, 0, 7); g.arc(ex[1] + 12, ey - 12, 6, 0, 7); g.fill(); g.fillStyle = CY;
    } else if (m === 'wink') {
      pill(ex[0], ey, 32, 50); arcUp(ex[1], ey, 22);
    } else if (m === 'love') {
      g.fillStyle = '#ff5ab4'; g.shadowColor = '#ff5ab4';
      for (const x of ex) heart(x, ey, 24);
      g.fillStyle = CY; g.shadowColor = CY;
    } else if (m === 'focus') {
      for (const x of ex) pill(x, ey + 4, 34, 40);
      g.save(); g.shadowBlur = 0; g.fillStyle = '#05121a';
      g.beginPath(); g.moveTo(ex[0] - 30, ey - 30); g.lineTo(ex[0] + 26, ey - 30); g.lineTo(ex[0] + 26, ey - 6); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(ex[1] + 30, ey - 30); g.lineTo(ex[1] - 26, ey - 30); g.lineTo(ex[1] - 26, ey - 6); g.closePath(); g.fill();
      g.restore();
    } else {
      for (const x of ex) pill(x, ey, 32, 50);
    }
    // mouth
    const my = 156;
    g.lineWidth = 10;
    if (mouth >= 0 && m !== 'sleep') {
      const h = 6 + mouth * 7;
      g.beginPath(); g.ellipse(W / 2, my, 22, h / 2 + 2, 0, 0, Math.PI * 2); g.fill();
    } else if (m === 'wow') {
      g.beginPath(); g.ellipse(W / 2, my, 13, 16, 0, 0, Math.PI * 2); g.stroke();
    } else if (m === 'focus') {
      g.beginPath(); g.moveTo(W / 2 - 18, my); g.lineTo(W / 2 + 18, my - 4); g.stroke();
    } else if (m === 'sleep') {
      g.beginPath(); g.ellipse(W / 2, my, 8, 6, 0, 0, Math.PI * 2); g.stroke();
    } else {
      const wide = m === 'happy' || m === 'love' || m === 'wink' ? 34 : 24;
      g.beginPath(); g.arc(W / 2, my - wide * 0.7, wide, Math.PI * 0.25, Math.PI * 0.75); g.stroke();
    }
    if (m === 'happy' || m === 'love' || m === 'wink') {
      g.shadowBlur = 0; g.fillStyle = 'rgba(255,133,20,0.55)';
      g.beginPath(); g.ellipse(40, 132, 16, 9, 0, 0, 7); g.ellipse(216, 132, 16, 9, 0, 0, 7); g.fill();
    }
    g.restore();
    this.faceTex.needsUpdate = true;
  }
}
