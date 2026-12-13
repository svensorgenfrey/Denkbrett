/* Exercise the unchanged application from disk and a static hosting subdirectory. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const files = new Set(['index.html', 'app.js', 'board-tools.js', 'wireframe-library.js', 'uml-editor.js', 'user-profile.js', 'styles.css', 'canvasboard.css', 'assets/denkbrett-icon.svg']);
const prefix = '/nested/denkbrett/';
let server, browser, origin;
before(async () => {
  server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const name = pathname.slice(prefix.length) || 'index.html';
    if (!pathname.startsWith(prefix) || !files.has(name)) { response.writeHead(404); response.end(); return; }
    const type = name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : name.endsWith('.svg') ? 'image/svg+xml' : 'text/html';
    response.writeHead(200, { 'Content-Type': type }); response.end(fs.readFileSync(path.join(root, name)));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); server?.closeAllConnections(); if (server) await new Promise(resolve => server.close(resolve)); });
async function open(mode, run) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true, offline: mode === 'file' });
  const page = await context.newPage(), requests = [], errors = [];
  context.on('request', request => requests.push({ url: request.url(), type: request.resourceType() }));
  page.on('websocket', socket => errors.push(`Unexpected socket: ${socket.url()}`));
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(mode === 'file' ? pathToFileURL(path.join(root, 'index.html')).href : origin + prefix);
    await page.locator('#profile-dialog[open]').waitFor();
    await page.locator('#profile-name').fill('Lokaler Test'); await page.locator('#profile-submit').click();
    await page.locator('#profile-dialog').waitFor({ state: 'hidden' });
    await run(page, context);
    assert.deepEqual(errors, []);
    assert.ok(requests.length > 5, 'Record the actual document and asset requests');
    for (const request of requests) {
      const url = new URL(request.url);
      if (url.protocol === 'blob:') continue; // Local JSON downloads do not use the network.
      assert.ok(['document', 'script', 'stylesheet', 'image'].includes(request.type) ||
        (request.type === 'other' && url.pathname.endsWith('/assets/denkbrett-icon.svg')), JSON.stringify(request));
      if (mode === 'file') {
        assert.equal(url.protocol, 'file:');
        assert.ok(files.has(path.relative(root, decodeURIComponent(url.pathname))), url.href);
      } else {
        assert.equal(url.origin, origin);
        assert.ok(url.pathname.startsWith(prefix));
        assert.ok(files.has(url.pathname.slice(prefix.length) || 'index.html'), url.href);
      }
    }
  } finally { await context.close(); }
}
async function exported(page) {
  // Capture the generated Blob as well as the download event. This also works
  // when a sandboxed browser has a separate download filesystem.
  await page.evaluate(() => {
    const create = URL.createObjectURL;
    URL.createObjectURL = function (blob) {
      window.exportedJson = blob.text(); URL.createObjectURL = create;
      return create.call(this, blob);
    };
  });
  const downloaded = page.waitForEvent('download'); await page.locator('#export-button').click();
  await downloaded;
  return JSON.parse(await page.evaluate(() => window.exportedJson));
}
async function stored(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('folio-whiteboard-local', 1);
    request.onerror = () => reject(request.error.message);
    request.onsuccess = () => {
      const db = request.result, tx = db.transaction('boards'), read = tx.objectStore('boards').getAll();
      tx.oncomplete = () => { db.close(); resolve(read.result); };
      tx.onerror = () => { db.close(); reject(tx.error.message); };
    };
  }));
}
for (const mode of ['file', 'http']) {
  test(`${mode}: create, edit, persist and JSON round-trip without backend requests`, async () => open(mode, async (page, context) => {
    assert.equal(await page.locator('#share-button, #share-dialog, #drive-status, .user-menu-links').count(), 0);
    assert.equal(await page.getByRole('link', { name: /Datenschutz|Nutzungsbedingungen/ }).count(), 0);
    await page.locator('#board-trigger').click();
    page.once('dialog', dialog => dialog.accept('Rein lokal'));
    await page.locator('#modal-new-board').click();
    await page.waitForFunction(() => document.querySelector('#board-title').textContent === 'Rein lokal');
    // All editing must also work with the network disabled after static asset loading.
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Haftnotizen (N)', exact: true }).click();
    await page.mouse.move(500, 250); await page.mouse.down(); await page.mouse.move(692, 442, { steps: 4 }); await page.mouse.up();
    await page.locator('.inline-editor-input').fill('Offline gespeicherte Idee');
    await page.locator('.inline-editor-input').press('Control+Enter');
    await page.waitForFunction(() => document.querySelector('#save-label').textContent === 'Gespeichert');
    const payload = await exported(page), board = payload.boards[0];
    assert.equal(board.name, 'Rein lokal'); assert.equal(board.elements[0].text, 'Offline gespeicherte Idee');
    if (mode === 'http') await context.setOffline(false);
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#board-title').textContent === 'Rein lokal' && !document.querySelector('#profile-dialog').open);
    assert.equal((await stored(page)).find(item => item.id === board.id).elements[0].text, 'Offline gespeicherte Idee');
    await page.locator('#file-input').setInputFiles({ name: 'backup.folio.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)) });
    await page.waitForFunction(() => document.querySelector('#toast-stack').textContent.includes('Board importiert'));
    const imported = (await exported(page)).boards[0];
    assert.notEqual(imported.id, board.id); assert.notEqual(imported.elements[0].id, board.elements[0].id);
    assert.equal(imported.elements[0].text, board.elements[0].text);
  }));

  test(`${mode}: previously linked boards keep local contents and become editable`, async () => open(mode, async page => {
    await page.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open('folio-whiteboard-local', 1);
      request.onerror = () => reject(request.error.message);
      request.onsuccess = () => {
        const db = request.result, tx = db.transaction(['boards', 'settings'], 'readwrite');
        for (const id of ['legacy-a', 'legacy-b']) tx.objectStore('boards').put({
          id, name: id, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', schemaVersion: 1,
          drive: { fileId: id, coordinator: 'https://obsolete.invalid/', version: '1' },
          view: { x: 30, y: 30, zoom: 1 }, layers: [{ id: 'default', name: 'Inhalte', visible: true, locked: false }], settings: { grid: 'none', snap: false },
          elements: [
            { id: 'legacy-note', type: 'note-square', x: 200, y: 180, w: 200, h: 200, text: 'Bestehende Idee', fill: '#fff2b7' },
            { id: 'legacy-link', type: 'embed', x: 600, y: 180, w: 300, h: 180, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', text: 'Videolink' }
          ]
        });
        tx.objectStore('settings').put({ key: 'lastBoardId', value: 'legacy-a' });
        tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => { db.close(); reject(tx.error.message); };
      };
    }));
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#board-title').textContent === 'legacy-a');
    const boards = (await stored(page)).filter(board => board.id.startsWith('legacy-'));
    assert.equal(boards.length, 2);
    for (const board of boards) { assert.equal('drive' in board, false); assert.equal(board.elements[0].id, 'legacy-note'); assert.equal(board.elements[0].text, 'Bestehende Idee'); }
    await page.locator('[data-element-id="legacy-note"]').dblclick({ position: { x: 80, y: 80 } });
    await page.locator('.inline-editor-input').fill('Wieder lokal bearbeitbar');
    await page.locator('.inline-editor-input').press('Control+Enter');
    await page.waitForFunction(() => document.querySelector('#save-label').textContent === 'Gespeichert');
    const payload = await exported(page);
    assert.equal(payload.boards[0].id, 'legacy-a'); assert.equal(payload.boards[0].elements[0].text, 'Wieder lokal bearbeitbar');
    assert.equal('drive' in payload.boards[0], false);
    await page.locator('[data-element-id="legacy-link"]').click({ position: { x: 60, y: 60 } });
    await page.locator('[data-flyout="content"]').click();
    assert.equal(await page.getByRole('link', { name: 'In neuem Tab öffnen' }).getAttribute('href'), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    assert.equal(await page.getByRole('button', { name: 'Video auf dem Canvas abspielen' }).count(), 0);
    assert.equal(await page.locator('iframe').count(), 0);
    await page.locator('#board-trigger').click();
    await page.locator('.board-card').filter({ hasText: 'legacy-b' }).click();
    await page.waitForFunction(() => document.querySelector('#board-title').textContent === 'legacy-b');
  }));
}
