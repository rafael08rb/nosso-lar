/**
 * Servidor de teste E2E: serve o frontend REAL e expõe POST /api ligado ao backend
 * REAL (.gs) rodando sobre o ambiente Google simulado (tests/gas-env.js).
 *
 * Só o necessário é substituído:
 *  - js/config.js -> aponta para /api e um Client ID de teste;
 *  - /__token -> "emite" um ID token que o tokeninfo simulado aceita (papel do Google).
 * Nada disso existe no código de produção.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { setupEnv } = require('../gas-env');

const FRONT = path.join(__dirname, '..', '..', 'frontend');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

function start(port = 0, adminEmail = 'rafael@gmail.com') {
  const env = setupEnv(adminEmail);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && url.pathname === '/api') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        // latência artificial pequena para exercitar estados de carregamento
        setTimeout(() => {
          const out = env.ctx.doPost({ postData: { contents: body } });
          res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          res.end(out.getContent());
        }, 60);
      });
      return;
    }
    if (url.pathname === '/__token') {
      const tok = env.googleToken(url.searchParams.get('email'), url.searchParams.get('sub') ? { sub: url.searchParams.get('sub') } : {});
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(tok);
    }
    if (url.pathname === '/js/config.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript' });
      return res.end(`export const CONFIG = { API_URL: '/api', GOOGLE_CLIENT_ID: '${env.props.get('GOOGLE_CLIENT_ID')}' };`);
    }
    let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
    if (p === '/' || p === '\\') p = '/index.html';
    const file = path.join(FRONT, p);
    if (!file.startsWith(FRONT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, () => resolve({ server, env, port: server.address().port })));
}

module.exports = { start };
if (require.main === module) start(8080).then(({ port }) => console.log('E2E server em http://localhost:' + port));
