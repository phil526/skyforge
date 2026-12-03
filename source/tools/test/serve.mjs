import http from 'http'; import fs from 'fs';
const file = process.argv[2], port = +process.argv[3] || 8765;
http.createServer((q, r) => {
  r.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "default-src 'self'; script-src 'unsafe-inline' 'self' 'wasm-unsafe-eval'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; img-src 'self' data: blob:" });
  r.end(fs.readFileSync(file));
}).listen(port, () => console.log('serving', port));
