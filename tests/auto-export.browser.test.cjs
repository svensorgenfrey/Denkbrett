/* Real IndexedDB and file streams, with the directory picker replaced by OPFS. */
const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
let server, browser, context, page, origin, errors;
before(async () => {
  const files = new Set(['index.html', 'app.js', 'board-tools.js', 'wireframe-library.js', 'uml-editor.js', 'user-profile.js', 'styles.css', 'canvasboard.css', 'assets/denkbrett-icon.svg']);
  server = http.createServer((request, response) => {
    const name = new URL(request.url, 'http://localhost').pathname.slice(1) || 'index.html';
    if (!files.has(name)) { response.writeHead(404); response.end(); return; }
    let content = fs.readFileSync(path.join(root, name), 'utf8');
    if (name === 'app.js') content = content.replace('  features.setup();\n  init();', '  globalThis.testAPI = { state, markChanged, newBoard, validateBoard, importFile, createBoard, renameBoard, duplicateBoard, deleteBoard }; features.setup(); init();');
    const type = name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : name.endsWith('.svg') ? 'image/svg+xml' : 'text/html';
    response.writeHead(200, { 'Content-Type': type }); response.end(content);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); server?.closeAllConnections(); if (server) await new Promise(resolve => server.close(resolve)); });
beforeEach(async () => {
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Europe/Berlin' });
  await context.addInitScript(() => {
    window.backupPermission = sessionStorage.getItem('backupPermission') || 'granted';
    window.pickerCalls = 0; window.permissionRequests = 0; window.backupWrites = 0; window.openWriters = 0; window.maxWriters = 0;
    FileSystemHandle.prototype.queryPermission = async () => window.backupPermission;
    FileSystemHandle.prototype.requestPermission = async () => {
      window.permissionRequests++; window.backupPermission = window.denyRequest ? 'denied' : 'granted';
      sessionStorage.setItem('backupPermission', window.backupPermission); return window.backupPermission;
    };
    window.showDirectoryPicker = async options => {
      window.pickerCalls++; window.pickerOptions = options;
      if (window.cancelPicker) throw new DOMException('Abgebrochen', 'AbortError');
      return (await navigator.storage.getDirectory()).getDirectoryHandle(window.backupName || 'Sicherungen', { create: true });
    };
    const createWritable = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = async function (options) {
      if (window.failWrite) throw new DOMException('Datenträger voll', 'QuotaExceededError');
      const stream = await createWritable.call(this, options);
      window.openWriters++; window.maxWriters = Math.max(window.maxWriters, window.openWriters);
      return {
        async write(data) {
          if (window.holdWrite) await new Promise(resolve => { window.releaseWrite = resolve; });
          await stream.write(data);
        },
        async close() { try { await stream.close(); window.backupWrites++; } finally { window.openWriters--; } },
        async abort() { try { await stream.abort(); } finally { window.openWriters--; } }
      };
    };
  });
  page = await context.newPage(); errors = [];
  page.on('pageerror', error => errors.push(error.message)); await page.goto(origin);
  await page.locator('#profile-dialog[open]').waitFor(); await page.locator('#profile-name').fill('Sicherungstest'); await page.locator('#profile-submit').click();
  await page.locator('#profile-dialog').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => !document.querySelector('#auto-export-directory').disabled);
  await page.locator('#privacy-button').click();
});
afterEach(async () => { try { assert.deepEqual(errors, []); } finally { await context?.close(); } });
async function enable() { await page.locator('#auto-export-directory').click(); await saved(); }
async function saved() { await page.waitForFunction(() => document.querySelector('#auto-export-status').textContent.startsWith('Zuletzt gesichert:')); }
async function files(folder = 'Sicherungen') {
  return page.evaluate(async folder => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
    const result = {};
    for await (const [name, handle] of dir.entries()) result[name] = await (await handle.getFile()).text();
    return result;
  }, folder);
}
async function payload(folder) { const result = await files(folder); assert.equal(Object.keys(result).length, 1); return JSON.parse(Object.values(result)[0]); }
async function change(name) { await page.evaluate(name => { testAPI.state.board.name = name; testAPI.markChanged(); }, name); await saved(); }

test('selecting a folder enables a valid all-board JSON export and edits update the same daily file', async () => {
  await enable();
  assert.equal(await page.locator('#auto-export-enabled').isChecked(), true);
  assert.match(await page.locator('#auto-export-folder').textContent(), /Sicherungen/);
  const initial = await payload(); assert.equal(initial.format, 'folio-whiteboard'); assert.equal(initial.version, 1);
  assert.ok(initial.boards[0].elements.length > 0);
  assert.equal(await page.evaluate(() => window.pickerOptions.mode), 'readwrite');
  const firstFiles = Object.keys(await files());
  await change('Geändert'); const updated = await payload(); assert.equal(updated.boards[0].name, 'Geändert');
  assert.deepEqual(Object.keys(await files()), firstFiles);
  // The actual importer can read the automatic export, including an embedded image.
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=';
  await page.evaluate(async image => {
    await testAPI.importFile(new File([JSON.stringify({ name: 'Mit Bild', elements: [{ id: 'image', type: 'image', x: 0, y: 0, w: 100, h: 100, src: image }] })], 'bild.json'));
  }, image);
  await saved(); const withImage = await payload();
  assert.equal(withImage.boards.length, 2); assert.equal(withImage.boards.find(b => b.name === 'Mit Bild').elements[0].src, image);
  await page.evaluate(async content => testAPI.importFile(new File([content], 'backup.json')), JSON.stringify(withImage));
  await saved(); assert.equal((await payload()).boards.length, 4);
});

test('creating, renaming, duplicating and deleting boards also refreshes the backup', async () => {
  await enable();
  page.once('dialog', dialog => dialog.accept('Neues Board'));
  await page.evaluate(() => testAPI.createBoard()); await saved();
  assert.equal((await payload()).boards.length, 2);
  page.once('dialog', dialog => dialog.accept('Umbenannt'));
  await page.evaluate(() => testAPI.renameBoard(testAPI.state.board)); await saved();
  assert.ok((await payload()).boards.some(b => b.name === 'Umbenannt'));
  await page.evaluate(() => testAPI.duplicateBoard(testAPI.state.board)); await saved();
  assert.ok((await payload()).boards.some(b => b.name === 'Umbenannt (Kopie)'));
  page.once('dialog', dialog => dialog.accept());
  await page.evaluate(() => testAPI.deleteBoard(testAPI.state.board)); await saved();
  assert.equal((await payload()).boards.length, 2);
  assert.ok(!(await payload()).boards.some(b => b.name === 'Umbenannt (Kopie)'));
});

test('a local midnight creates a fresh file without edits and leaves yesterday unchanged', async () => {
  await page.clock.install({ time: new Date('2026-12-13T23:59:58+01:00') });
  await enable(); const yesterday = (await files())['denkbrett-boards-2026-12-13.json']; assert.ok(yesterday);
  await page.clock.runFor(2500); await saved();
  const today = await files(); assert.equal(Object.keys(today).length, 2);
  assert.equal(today['denkbrett-boards-2026-12-13.json'], yesterday);
  assert.ok(today['denkbrett-boards-2026-12-14.json']);
  await change('Heute');
  const changed = await files(); assert.equal(changed['denkbrett-boards-2026-12-13.json'], yesterday);
  assert.equal(JSON.parse(changed['denkbrett-boards-2026-12-14.json']).boards[0].name, 'Heute');
});

test('the selected directory survives reload, pauses for permission and resumes only from a click', async () => {
  await enable(); await page.evaluate(() => sessionStorage.setItem('backupPermission', 'prompt'));
  await page.reload(); await page.waitForFunction(() => window.testAPI?.state.user.ready);
  await page.locator('#privacy-button').click(); await page.locator('#auto-export-resume').waitFor();
  assert.equal(await page.evaluate(() => window.pickerCalls), 0);
  assert.equal(await page.evaluate(() => window.permissionRequests), 0);
  assert.equal(await page.evaluate(() => window.backupWrites), 0);
  await page.evaluate(() => { testAPI.state.board.name = 'Während Pause'; testAPI.markChanged(); window.denyRequest = true; });
  await page.locator('#auto-export-resume').click();
  await page.waitForFunction(() => window.permissionRequests === 1 && !document.querySelector('#auto-export-resume').disabled);
  assert.equal(await page.evaluate(() => window.backupWrites), 0);
  await page.evaluate(() => { window.denyRequest = false; }); await page.locator('#auto-export-resume').click(); await saved();
  assert.equal((await payload()).boards[0].name, 'Während Pause');
  await page.reload(); await saved();
  assert.equal(await page.evaluate(() => window.pickerCalls), 0);
  assert.equal(await page.evaluate(() => window.permissionRequests), 0);
});

test('turning off persists and changing directories directs subsequent backups to the new folder', async () => {
  await enable(); const old = await files();
  await page.locator('#auto-export-enabled').uncheck();
  await page.waitForFunction(() => !document.querySelector('#auto-export-enabled').disabled);
  await page.evaluate(() => { testAPI.state.board.name = 'Ausgeschaltet'; testAPI.markChanged(); });
  await page.reload(); await page.waitForFunction(() => window.testAPI?.state.user.ready);
  await page.locator('#privacy-button').click();
  assert.equal(await page.locator('#auto-export-enabled').isChecked(), false);
  assert.deepEqual(await files(), old); assert.equal(await page.evaluate(() => window.backupWrites), 0);
  await page.evaluate(() => { window.backupName = 'Anderer Ordner'; });
  await page.locator('#auto-export-directory').click(); await saved();
  await change('Neuer Zielordner');
  assert.equal((await payload('Anderer Ordner')).boards[0].name, 'Neuer Zielordner');
  assert.deepEqual(await files(), old);
});

test('cancelling the picker preserves settings and browsers without directory access offer a manual backup', async () => {
  await page.evaluate(() => { window.cancelPicker = true; });
  await page.locator('#auto-export-enabled').click();
  await page.waitForFunction(() => window.pickerCalls === 1 && !document.querySelector('#auto-export-enabled').disabled);
  assert.equal(await page.locator('#auto-export-enabled').isChecked(), false);
  assert.equal(await page.locator('#toast-stack').textContent(), '');
  await page.evaluate(() => { window.cancelPicker = false; }); await enable();
  await page.evaluate(() => { window.cancelPicker = true; }); await page.locator('#auto-export-directory').click();
  await page.waitForFunction(() => !document.querySelector('#auto-export-directory').disabled);
  assert.equal(await page.locator('#auto-export-enabled').isChecked(), true);
  await change('Nach Abbruch'); assert.equal((await payload()).boards[0].name, 'Nach Abbruch');
  await page.addInitScript(() => { window.showDirectoryPicker = undefined; }); await page.reload();
  await page.waitForFunction(() => window.testAPI?.state.user.ready); await page.locator('#privacy-button').click();
  assert.equal(await page.locator('#auto-export-directory').isVisible(), false);
  assert.equal(await page.locator('#auto-export-enabled').isVisible(), false);
  assert.match(await page.locator('#auto-export-status').textContent(), /unterstützt keine automatische Sicherung/);
  await page.evaluate(() => {
    const create = URL.createObjectURL;
    URL.createObjectURL = blob => { window.manualBackup = blob.text(); return create.call(URL, blob); };
  });
  const downloaded = page.waitForEvent('download');
  await page.locator('#auto-export-manual').click();
  const download = await downloaded; assert.equal(download.suggestedFilename(), 'folio-boards-backup.json');
  const backup = JSON.parse(await page.evaluate(() => window.manualBackup));
  assert.equal(backup.format, 'folio-whiteboard'); assert.equal(backup.boards[0].name, 'Nach Abbruch');
});

test('write failures pause with a visible error and retry saves the latest changes', async () => {
  await enable(); const previous = await files();
  await page.evaluate(() => { window.failWrite = true; testAPI.state.board.name = 'Noch nicht gesichert'; testAPI.markChanged(); });
  await page.waitForFunction(() => document.querySelector('#auto-export-status').textContent.includes('Datenträger voll'));
  assert.match(await page.locator('#toast-stack').textContent(), /Automatischer JSON-Export fehlgeschlagen/);
  assert.deepEqual(await files(), previous);
  await page.evaluate(() => { testAPI.state.board.name = 'Neuester Stand'; testAPI.markChanged(); window.failWrite = false; });
  await page.locator('#auto-export-resume').click(); await saved();
  assert.equal((await payload()).boards[0].name, 'Neuester Stand');
  await page.evaluate(() => { window.backupPermission = 'denied'; testAPI.markChanged(); });
  await page.locator('#auto-export-resume').waitFor();
  assert.match(await page.locator('#auto-export-status').textContent(), /Ordnerzugriff/);
});

test('slow writes are serialized and a change during a write cannot be lost', async () => {
  await enable();
  await page.evaluate(() => { window.holdWrite = true; testAPI.state.board.name = 'Erster Stand'; testAPI.markChanged(); });
  await page.waitForFunction(() => !!window.releaseWrite);
  await page.evaluate(() => { testAPI.state.board.name = 'Letzter Stand'; testAPI.markChanged(); window.holdWrite = false; window.releaseWrite(); });
  await saved();
  assert.equal((await payload()).boards[0].name, 'Letzter Stand');
  assert.equal(await page.evaluate(() => window.maxWriters), 1);
  await page.setViewportSize({ width: 390, height: 700 });
  const bounds = await page.locator('#user-menu').boundingBox(); assert.ok(bounds.x >= 0); assert.ok(bounds.x + bounds.width <= 390);
  assert.equal(await page.locator('#user-menu').evaluate(n => n.scrollWidth <= n.clientWidth), true);
  await page.screenshot({ path: '/tmp/denkbrett-auto-export-menu.png' });
});
