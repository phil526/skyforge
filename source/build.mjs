// Bundles the game into one self-contained HTML file: dist/skyforge.html
import * as esbuild from 'esbuild';
import fs from 'fs';
// Virtual module 'audio-bank': every mp3 under assets/audio/enc/<group>/ as base64, plus loop metadata.
const audioBank = {
  name: 'audio-bank',
  setup(b) {
    b.onResolve({ filter: /^audio-bank$/ }, () => ({ path: 'audio-bank', namespace: 'ab' }));
    b.onLoad({ filter: /.*/, namespace: 'ab' }, () => {
      const root = 'assets/audio/enc', bank = { music: {}, voice: {}, sfx: {}, meta: {} };
      for (const g of ['music', 'voice', 'sfx']) for (const f of fs.readdirSync(`${root}/${g}`).sort()) {
        if (f.endsWith('.mp3')) bank[g][f.slice(0, -4)] = fs.readFileSync(`${root}/${g}/${f}`).toString('base64');
      }
      bank.meta = JSON.parse(fs.readFileSync(`${root}/sfx/meta.json`, 'utf8'));
      return { contents: 'export default ' + JSON.stringify(bank), loader: 'js' };
    });
  },
};
const r = await esbuild.build({
  entryPoints: ['src/main.ts'], bundle: true, minify: true, format: 'iife', write: false, target: 'es2020',
  loader: { '.glb': 'base64', '.webp': 'dataurl', '.jpg': 'dataurl' }, legalComments: 'none', plugins: [audioBank],
});
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = fs.readFileSync('index.template.html', 'utf8').replace('/*BUNDLE*/', () => js);
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/skyforge.html', html);
console.log('dist/skyforge.html', (html.length / 1e6).toFixed(2), 'MB');
// Artifact version: the host adds its own <html>/<head>/<body> skeleton, so ship only the inner content.
const inner = html
  .replace(/<!doctype html>\s*/i, '').replace(/<html[^>]*>\s*/i, '').replace(/<\/html>\s*$/i, '')
  .replace(/<head>\s*/i, '').replace(/<\/head>\s*/i, '').replace(/<body>\s*/i, '').replace(/<\/body>\s*/i, '')
  .replace(/<meta charset="utf-8">\s*/i, '').replace(/<meta name="viewport"[^>]*>\s*/i, '');
fs.writeFileSync('dist/skyforge-artifact.html', inner);
console.log('dist/skyforge-artifact.html', (inner.length / 1e6).toFixed(2), 'MB');

// GitHub Pages / iPad home-screen build: same page plus app meta tags, icons and an offline cache
const head = `<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Rocket Ronnie">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="icon" href="icon-192.png">
<link rel="manifest" href="manifest.webmanifest">`;
const sw = `<script>if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');</script>`;
fs.mkdirSync('dist/web', { recursive: true });
fs.writeFileSync('dist/web/index.html', html.replace('</title>', () => '</title>\n' + head).replace('</body>', () => sw + '\n</body>'));
for (const f of fs.readdirSync('web-static')) fs.copyFileSync('web-static/' + f, 'dist/web/' + f);
fs.writeFileSync('dist/web/.nojekyll', '');
console.log('dist/web ready');
