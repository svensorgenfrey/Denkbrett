const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
let server, origin, folder, settings, cookie, csrf, configFile;
before(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'denkbrett-api-'));
  const listener = net.createServer(); await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve)); const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve)); origin = `http://127.0.0.1:${port}`;
  settings = { public_url: origin + '/denkbrett/', private_dir: folder + '/private', google_client_id: 'configured-client-id', google_client_secret: 'never-public-secret', google_picker_api_key: 'picker-public-key', google_project_number: '12345' };
  configFile = folder + '/config.php'; fs.writeFileSync(configFile, '<?php return json_decode(' + JSON.stringify(JSON.stringify(settings)) + ', true);');
  server = spawn(process.env.PHP_BIN || 'php', ['-S', `127.0.0.1:${port}`, path.join(__dirname, 'fixtures/drive-php-router.php')], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, DENKBRETT_CONFIG_FILE: configFile }, stdio: 'ignore' });
  let failure; server.on('error', error => failure = error);
  for (let attempt = 0; attempt < 100; attempt++) {
    if (failure) throw failure;
    try { if ((await fetch(origin + '/denkbrett/drive-api.php?action=config')).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('PHP test server did not start');
});
after(async () => { if (server) { server.kill(); await new Promise(resolve => server.once('exit', resolve)); } if (folder) fs.rmSync(folder, { recursive: true, force: true }); });
async function request(action, { method = 'GET', body, token = csrf, originHeader = origin, redirect = 'follow' } = {}) {
  return fetch(origin + '/denkbrett/drive-api.php?action=' + action, { method, redirect, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(method === 'POST' ? { 'Content-Type': 'application/json', 'X-Denkbrett-CSRF': token || '', Origin: originHeader } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
}
test('public config exposes neither secrets nor a session cookie', async () => {
  const response = await request('config'); const text = await response.text();
  assert.equal(response.status, 200); assert.equal(JSON.parse(text).configured, true);
  assert.equal(response.headers.get('set-cookie'), null); assert.ok(!text.includes(settings.google_client_secret));
  assert.equal(JSON.parse(text).publicUrl, origin + '/denkbrett/');
});
test('PHP creates a private, subdirectory-scoped session and an independent CSRF token', async () => {
  const response = await request('session'); const session = await response.json();
  cookie = response.headers.get('set-cookie').split(';')[0]; csrf = session.csrf;
  assert.match(response.headers.get('set-cookie'), /path=\/denkbrett\//i);
  assert.match(response.headers.get('set-cookie'), /httponly/i); assert.match(response.headers.get('set-cookie'), /samesite=lax/i);
  assert.match(csrf, /^[a-f0-9]{64}$/); assert.equal(session.user, null);
  assert.ok(!JSON.stringify(session).includes(settings.google_client_secret));
});
test('CSRF, cross-origin writes, unsupported methods and unauthenticated Drive access are rejected', async () => {
  assert.equal((await request('create', { method: 'POST', body: {}, token: 'bad' })).status, 403);
  assert.equal((await request('create', { method: 'POST', body: {}, originHeader: 'https://other.invalid' })).status, 403);
  assert.equal((await request('create', { method: 'POST', body: {} })).status, 401);
  assert.equal((await request('picker-token')).status, 401);
  assert.equal((await request('save')).status, 405);
  assert.equal((await request('unknown')).status, 404);
});
test('OAuth uses a verifier, bounded state and the exact callback URL below /denkbrett/', async () => {
  const response = await request('login&return=' + encodeURIComponent('#drive=file-shared'), { redirect: 'manual' });
  assert.equal(response.status, 303); const url = new URL(response.headers.get('location'));
  assert.equal(url.origin, 'https://accounts.google.com'); assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256'); assert.match(url.searchParams.get('state'), /^[a-f0-9]{64}$/);
  assert.match(url.searchParams.get('code_challenge'), /^[a-zA-Z0-9_-]{43}$/);
  assert.equal(url.searchParams.get('redirect_uri'), origin + '/denkbrett/drive-api.php?action=callback');
  assert.equal(url.searchParams.get('scope'), 'openid email profile https://www.googleapis.com/auth/drive.file');
  assert.ok(!url.href.includes(settings.google_client_secret));
  const rejected = await request('callback&code=fake-code&state=wrong'); assert.equal(rejected.status, 400);
});
test('logout destroys only the authenticated app session', async () => {
  assert.equal((await request('logout', { method: 'POST', body: {} })).status, 200);
  assert.equal((await request('picker-token')).status, 401);
});
