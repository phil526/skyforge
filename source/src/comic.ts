// Comic-book lettering that pops up on screen: "POP!", "KA-BOOM!", "ZAP!" with a starburst behind.
import * as THREE from 'three';

let layer: HTMLElement | null = null;
function getLayer() {
  if (!layer) { layer = document.createElement('div'); layer.id = 'comicwords'; document.body.appendChild(layer); }
  return layer;
}

function burstPath(points = 12, r1 = 50, r2 = 34) {
  let d = '';
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 ? r2 + Math.random() * 4 : r1 + Math.random() * 8;
    d += (i ? 'L' : 'M') + (60 + Math.cos(a) * r).toFixed(1) + ',' + (60 + Math.sin(a) * r).toFixed(1);
  }
  return d + 'Z';
}

/** Show a word at screen position (CSS px). size is the font size in px. */
export function comicWord(text: string, x: number, y: number, opts: { size?: number; fill?: string; burst?: string; tilt?: number; life?: number } = {}) {
  const L = getLayer();
  if (L.childElementCount > 10) L.firstElementChild?.remove();
  const size = opts.size ?? 44;
  const el = document.createElement('div');
  el.className = 'cw';
  const w = size * Math.max(2.4, text.length * 0.62);
  el.style.cssText = `left:${x}px;top:${y}px;font-size:${size}px;--tilt:${opts.tilt ?? (Math.random() * 16 - 8)}deg;--fill:${opts.fill ?? '#ffd23a'}`;
  el.innerHTML = `<svg viewBox="0 0 120 120" preserveAspectRatio="none" style="width:${w * 1.25}px;height:${size * 2.4}px"><path d="${burstPath()}" fill="${opts.burst ?? '#ffffff'}" stroke="#14161c" stroke-width="3" vector-effect="non-scaling-stroke"/></svg><span>${text}</span>`;
  L.appendChild(el);
  setTimeout(() => el.remove(), (opts.life ?? 0.9) * 1000);
  return el;
}

const tmp = new THREE.Vector3();
/** Show a word at a 3D position, if it is on screen. */
export function comicWordAt(text: string, p: THREE.Vector3, cam: THREE.Camera, opts: Parameters<typeof comicWord>[3] = {}) {
  tmp.copy(p).project(cam);
  if (tmp.z > 1 || Math.abs(tmp.x) > 1.1 || Math.abs(tmp.y) > 1.1) return null;
  return comicWord(text, (tmp.x * 0.5 + 0.5) * innerWidth, (-tmp.y * 0.5 + 0.5) * innerHeight, opts);
}
