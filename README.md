# Rocket Ronnie's Adventures

Build a powered-armour suit, then fly it (or land and walk about): races, rescues and a target range. Made for Ronnie.

**Play:** https://phil526.github.io/skyforge/ (iPad: Share → Add to Home Screen; works with touch or a Bluetooth controller; hold it sideways).

- Root: the built game (`index.html`, icons, manifest, offline cache `sw.js`).
- `source/`: TypeScript + Three.js source, Blender scripts (`tools/blender/`), models and audio.
  Build with `npm install && node build.mjs`; `dist/web/` is what goes at the root. Bump `VERSION` in `web-static/sw.js` each release.
