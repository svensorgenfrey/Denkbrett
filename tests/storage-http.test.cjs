/* Exercise the real PHP endpoint and cURL against protected/unprotected webspace responses. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
let directory, app, php, front, origin, backend, mode = 'public', logs = '';
async function unusedPort() {
  const listener = net.createServer(); await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve)); const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve)); return port;
}
before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'denkbrett-webspace-')); app = directory + '/web/denkbrett';
  fs.mkdirSync(app + '/server/private', { recursive: true }); fs.mkdirSync(app + '/assets');
  for (const file of ['drive-api.php', 'server/Drive.php', '.htaccess', 'server/.htaccess', 'server/private/.htaccess', 'server/private/access-check', 'server/private/access-check.json', 'assets/denkbrett-icon.svg']) fs.copyFileSync(path.join(root, file), path.join(app, file));
  const phpPort = await unusedPort(); backend = `http://127.0.0.1:${phpPort}`;
  front = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname === '/denkbrett/drive-api.php') {
        let body = ''; for await (const chunk of request) body += chunk;
        const upstream = await fetch(backend + request.url, { method: request.method, headers: request.headers, body: body || undefined, redirect: 'manual' });
        const headers = { 'Content-Type': upstream.headers.get('content-type') || 'text/plain' };
        if (upstream.headers.get('set-cookie')) headers['Set-Cookie'] = upstream.headers.get('set-cookie');
        response.writeHead(upstream.status, headers); response.end(Buffer.from(await upstream.arrayBuffer())); return;
      }
      if (url.pathname === '/denkbrett/assets/denkbrett-icon.svg') { response.writeHead(200); response.end(fs.readFileSync(app + '/assets/denkbrett-icon.svg')); return; }
      const match = url.pathname.match(/^\/denkbrett\/server\/private\/(access-check(?:\.json)?)$/);
      if (match) {
        const denied = mode === 'protected' || mode === 'json-only' && match[1].endsWith('.json');
        response.writeHead(denied ? 403 : 200); response.end(denied ? 'Forbidden' : fs.readFileSync(app + '/server/private/' + match[1])); return;
      }
      response.writeHead(404); response.end();
    } catch (error) { response.writeHead(500); response.end(error.message); }
  });
  await new Promise(resolve => front.listen(0, '127.0.0.1', resolve)); origin = `http://127.0.0.1:${front.address().port}`;
  const settings = { public_url: origin + '/denkbrett/', google_client_id: 'configured-client-id', google_client_secret: 'never-public-secret', google_picker_api_key: 'public-key', google_project_number: '12345' };
  const config = app + '/server/private/config.php'; fs.writeFileSync(config, '<?php return json_decode(' + JSON.stringify(JSON.stringify(settings)) + ', true);');
  php = spawn(process.env.PHP_BIN || 'php', ['-S', `127.0.0.1:${phpPort}`, '-t', directory + '/web'], { env: { ...process.env, DENKBRETT_CONFIG_FILE: '' }, stdio: ['ignore', 'ignore', 'pipe'] });
  php.stderr.on('data', chunk => logs += chunk); let failure; php.on('error', error => failure = error);
  for (let attempt = 0; attempt < 100; attempt++) {
    if (failure) throw failure;
    try { if ((await fetch(backend + '/denkbrett/drive-api.php?action=config')).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('PHP test server did not start: ' + logs);
});
after(async () => {
  if (php && php.exitCode === null) { php.kill(); await new Promise(resolve => php.once('exit', resolve)); }
  front?.closeAllConnections(); if (front) await new Promise(resolve => front.close(resolve));
  if (directory) fs.rmSync(directory, { recursive: true, force: true });
});
async function session() { return fetch(origin + '/denkbrett/drive-api.php?action=session'); }
test('configuration is automatically loaded from server/private/config.php without an environment override or manual storage path', async () => {
  const response = await fetch(origin + '/denkbrett/drive-api.php?action=config');
  assert.equal((await response.json()).configured, true); assert.equal(response.headers.get('set-cookie'), null);
});
test('an ignored htaccess fails closed before creating any PHP session', async () => {
  const response = await session(); assert.equal(response.status, 503);
  assert.equal((await response.json()).reason, 'storage_unverified'); assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(fs.existsSync(app + '/server/private/sessions'), false);
});
test('protecting JSON alone is insufficient for session storage', async () => {
  mode = 'json-only'; const response = await session(); assert.equal(response.status, 503);
  assert.equal(response.headers.get('set-cookie'), null); assert.equal(fs.existsSync(app + '/server/private/sessions'), false);
});
test('protected webspace passes real cURL checks and stores its session in server/private', async () => {
  mode = 'protected'; const response = await session(); const data = await response.json();
  assert.equal(response.status, 200, JSON.stringify(data)); assert.equal(data.user, null); assert.match(data.csrf, /^[a-f0-9]{64}$/);
  assert.match(response.headers.get('set-cookie'), /path=\/denkbrett\//i);
  assert.ok(fs.readdirSync(app + '/server/private/sessions').some(file => file.startsWith('sess_')));
  for (const file of ['access-check', 'access-check.json']) assert.equal((await fetch(origin + '/denkbrett/server/private/' + file)).status, 403);
});
test('changing protection files forces fresh verification instead of trusting a cached success', async () => {
  mode = 'public'; fs.appendFileSync(app + '/server/private/.htaccess', '\n# changed\n');
  const response = await session(); assert.equal(response.status, 503); assert.equal(response.headers.get('set-cookie'), null);
  assert.equal((await response.json()).reason, 'storage_unverified');
});
