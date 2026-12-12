/* Real app and IndexedDB with a deterministic Drive/PHP boundary; PHP locking is tested separately. */
const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
let server, browser, context, page, origin, cloud, calls, errors;
const initialBoard = () => ({ id: 'original-board', name: 'Geteiltes Teamboard', schemaVersion: 1, createdAt: '2026-12-12T10:00:00Z', updatedAt: '2026-12-12T10:00:00Z', view: { x: 0, y: 0, zoom: 1 }, layers: [{ id: 'default', name: 'Inhalte', visible: true, locked: false }], settings: { grid: 'dots', snap: true, snapVersion: 1 }, elements: [{ id: 'stable-note', type: 'note-square', x: 0, y: 0, w: 168, h: 168, text: 'Gemeinsame Idee', fill: '#fff2b7', stroke: 'none', fontSize: 18, layerId: 'default' }] });
function result(response, status, value) { response.writeHead(status, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(value)); }
function snapshot() { return { board: structuredClone(cloud.board), version: String(cloud.version), canEdit: cloud.canEdit, canShare: true, blocked: false, lease: cloud.lease ? { name: cloud.lease.name || 'Anna Google', expiresAt: Math.floor(Date.now() / 1000) + 120 } : null }; }
before(async () => {
  server = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/denkbrett/drive-api.php') {
      const action = url.searchParams.get('action');
      const actor = request.headers['x-test-user'] || 'anna';
      const call = { action, actor, url: request.url, method: request.method }; calls.push(call);
      let body = {}; for await (const chunk of request) body.raw = (body.raw || '') + chunk;
      if (body.raw) body = JSON.parse(body.raw);
      call.fileId = body.fileId || url.searchParams.get('fileId');
      if (request.method === 'POST' && request.headers['x-denkbrett-csrf'] !== 'csrf-test') return result(response, 403, { error: 'CSRF missing' });
      if (action === 'config') return result(response, 200, { configured: cloud.configured, publicUrl: origin + '/denkbrett/' });
      if (action === 'session') return result(response, 200, { user: cloud.account ? { id: 'google-' + actor, name: actor === 'ben' ? 'Ben Google' : 'Anna Google', email: actor + '@example.com' } : null, csrf: 'csrf-test', pickerApiKey: 'key', projectNumber: '123' });
      if (action === 'login') { response.writeHead(303, { Location: '/denkbrett/#share=1' }); response.end(); return; }
      if (action === 'picker-token') return result(response, 200, { accessToken: 'picker-only-token' });
      if (action === 'open') {
        if (cloud.deniedUsers?.has(actor)) return result(response, 404, { error: 'Datei nicht erreichbar. Bitte das geteilte Board in Google Drive auswählen.' });
        return result(response, 200, snapshot());
      }
      if (action === 'create') { cloud.created = structuredClone(body); cloud.board = body.board; return result(response, 201, { ...snapshot(), fileId: 'file-created' }); }
      if (action === 'invite') { cloud.invite = body; return result(response, 200, { invited: true }); }
      if (action === 'logout') { cloud.account = false; return result(response, 200, { disconnected: true }); }
      if (action === 'acquire') {
        if (!cloud.canEdit) return result(response, 403, { error: 'Nur Leserechte' });
        if (cloud.lease) return result(response, 423, { error: 'Anna Google bearbeitet dieses Board bereits.' });
        cloud.lease = { token: 'lease-private-token', tab: body.tab, actor, name: actor === 'ben' ? 'Ben Google' : 'Anna Google' };
        return result(response, 200, { ...snapshot(), lease: { token: cloud.lease.token, expiresAt: Math.floor(Date.now() / 1000) + 120 } });
      }
      if (cloud.failWrites) return result(response, 409, { error: 'Die Bearbeitungssperre ist abgelaufen.', reason: 'lease_lost' });
      if (!cloud.lease || body.tab !== cloud.lease.tab || body.token !== cloud.lease.token) return result(response, 409, { error: 'Andere Sitzung', reason: 'lease_lost' });
      if (action === 'release') { cloud.lease = null; return result(response, 200, { released: true }); }
      if (action === 'save') {
        if (body.version !== String(cloud.version)) return result(response, 409, { error: 'Konflikt', reason: 'conflict' });
        if (cloud.holdSave) await new Promise(resolve => cloud.finishSave = resolve);
        cloud.board = body.board; cloud.version++;
      }
      return result(response, 200, { version: String(cloud.version), expiresAt: Math.floor(Date.now() / 1000) + 120 });
    }
    const relative = url.pathname.replace(/^\/denkbrett\//, '') || 'index.html';
    const allowed = new Set(['index.html', 'app.js', 'board-tools.js', 'wireframe-library.js', 'uml-editor.js', 'user-profile.js', 'google-drive.js', 'styles.css', 'canvasboard.css', 'assets/denkbrett-icon.svg']);
    if (!allowed.has(relative)) { response.writeHead(404); response.end(); return; }
    let content = fs.readFileSync(path.join(root, relative), 'utf8');
    if (relative === 'app.js') content = content.replace('  features.setup();\n  init();', '  globalThis.testAPI = { state, sharing, canEditBoard, features, uml, setTool, markChanged, newBoard, createBoard, loadBoard, renameBoard, duplicateBoard, exportBoard, updateSelected, beginTextEdit, finishTextEdit, saveNow, render, validateBoard, portableBoard }; features.setup(); init();');
    response.writeHead(200, { 'Content-Type': relative.endsWith('.js') ? 'text/javascript' : relative.endsWith('.css') ? 'text/css' : relative.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); response.end(content);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); server?.closeAllConnections(); if (server) await new Promise(resolve => server.close(resolve)); });
beforeEach(async () => {
  cloud = { configured: true, account: true, board: initialBoard(), version: 1, canEdit: true, lease: null, failWrites: false };
  calls = []; errors = [];
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
});
afterEach(async () => { try { assert.deepEqual(errors, []); } finally { cloud.finishSave?.(); await context.close(); } });
async function open(hash = '', target = page) {
  await target.goto(origin + '/denkbrett/' + hash);
  await target.waitForFunction(() => window.testAPI?.state.user.ready && window.testAPI.state.board);
  if (await target.locator('#profile-dialog').isVisible()) {
    await target.locator('#profile-name').fill('Anna Lokal'); await target.locator('#profile-submit').click();
    await target.locator('#profile-dialog').waitFor({ state: 'hidden' });
  }
  if (hash.includes('drive=')) await target.waitForFunction(() => testAPI.state.board.drive?.loaded === true);
}
async function driveAction(id, target = page) {
  if (!await target.locator('#drive-status').evaluate(node => node.open)) await target.locator('#drive-menu-toggle').click();
  await target.locator('#' + id).click();
}
async function start() { await driveAction('drive-edit'); await page.waitForFunction(() => testAPI.sharing.canEdit(testAPI.state.board)); }
async function change(text = 'Neue gemeinsame Idee') {
  await page.evaluate(value => { const a = testAPI; a.state.selection = ['stable-note']; a.updateSelected(item => item.text = value); }, text);
}
const googlePickerScript = `globalThis.gapi = { load: (_, options) => options.callback() }; globalThis.google = { picker: {
  Action: { PICKED: 'picked', CANCEL: 'cancel' }, ViewId: { FOLDERS: 'folders', DOCS: 'docs' },
  DocsView: class { constructor(kind) { this.kind = kind; } setIncludeFolders() { return this; } setSelectFolderEnabled() { return this; } setMimeTypes() { return this; } },
  PickerBuilder: class { setAppId() { return this; } setDeveloperKey() { return this; } setOAuthToken() { return this; } setOrigin() { return this; }
    addView(view) { this.view = view; return this; } setTitle() { return this; } setCallback(cb) { this.cb = cb; return this; }
    build() { return { dispose() {}, setVisible: () => setTimeout(() => this.cb({action: 'picked', docs: [{id: this.view.kind === 'folders' ? 'folder-chosen' : 'file-shared'}]}), 20) }; }
  } } };`;

test('local boards make zero PHP or Google requests, including edits and reload', async () => {
  const network = []; page.on('request', request => { if (request.url().includes('drive-api.php') || new URL(request.url()).hostname.endsWith('google.com') || new URL(request.url()).hostname.endsWith('googleapis.com')) network.push(request.url()); });
  await open();
  page.once('dialog', dialog => dialog.accept('Lokales Testboard'));
  await page.evaluate(() => testAPI.createBoard());
  await page.evaluate(async () => { testAPI.state.board.name = 'Bleibt lokal'; testAPI.markChanged(); await testAPI.saveNow(); });
  await page.reload(); await page.waitForFunction(() => testAPI.state.board?.name === 'Bleibt lokal');
  assert.deepEqual(calls, []); assert.deepEqual(network, []);
  assert.equal(await page.locator('#drive-status').isVisible(), false);
});

test('deep links use the subdirectory, retain IDs and block editing until explicit acquisition', async () => {
  await open('#drive=file-shared');
  const before = await page.evaluate(() => JSON.stringify(testAPI.state.board.elements));
  await page.evaluate(() => {
    const a = testAPI; a.state.selection = ['stable-note']; a.updateSelected(item => item.text = 'forbidden');
    a.beginTextEdit(a.state.board.elements[0]); a.features.duplicate(); a.uml.open(); a.setTool('note');
  });
  assert.equal(await page.evaluate(() => JSON.stringify(testAPI.state.board.elements)), before);
  assert.equal(await page.locator('#uml-dialog').isVisible(), false);
  assert.equal(await page.locator('[data-tool="note"]').isDisabled(), true);
  assert.equal(calls.some(call => call.action === 'acquire'), false);
  await page.locator('#share-button').click();
  assert.equal(await page.locator('#drive-link').inputValue(), origin + '/denkbrett/#drive=file-shared');
});

test('exclusive edits autosave to the same Drive file and finishing restores read-only controls', async () => {
  await open('#drive=file-shared'); await start(); await change();
  await page.evaluate(() => testAPI.sharing.flush());
  assert.equal(cloud.board.elements[0].text, 'Neue gemeinsame Idee');
  assert.equal(cloud.board.id, 'original-board'); assert.equal(cloud.board.elements[0].id, 'stable-note');
  assert.deepEqual(cloud.board.view, { x: 0, y: 0, zoom: 1 }); assert.equal(cloud.board.drive, undefined);
  await driveAction('drive-finish'); await page.waitForFunction(() => !testAPI.sharing.isEditing());
  assert.equal(cloud.lease, null); assert.equal(await page.locator('[data-tool="note"]').isDisabled(), true);
  const stored = await page.evaluate(() => JSON.stringify(testAPI.state.boards));
  assert.ok(!stored.includes('lease-private-token') && !stored.includes('picker-only-token'));
});

test('shared table row growth saves content and geometry, while read-only opening never uploads a layout change', async () => {
  cloud.board.elements = [{ id: 'shared-table', type: 'table', x: 0, y: 0, w: 600, h: 500, fontSize: 15,
    columnWidths: [300, 100, 200], headerFill: '#dceaff', cells: [['Aufgabe', 'Person', 'Status'], ['Planen', 'Anna', 'Offen']] }];
  await open('#drive=file-shared');
  assert.equal(cloud.board.elements[0].h, 500);
  assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].h), 72);
  assert.equal(calls.some(call => call.action === 'save'), false);
  await start();
  const point = await page.locator('[data-element-id="shared-table"]').evaluate(node => {
    const p = new DOMPoint(100, 54).matrixTransform(node.getScreenCTM()); return { x: p.x, y: p.y };
  });
  await page.mouse.dblclick(point.x, point.y);
  await page.locator('.inline-editor-input').fill('Erste Zeile\nZweite Zeile\nDritte Zeile');
  await page.keyboard.press('Control+Enter'); await page.evaluate(() => testAPI.sharing.flush());
  assert.equal(cloud.board.elements[0].h, 111);
  assert.equal(cloud.board.elements[0].cells[1][0], 'Erste Zeile\nZweite Zeile\nDritte Zeile');
  assert.deepEqual(cloud.board.elements[0].columnWidths, [300, 100, 200]);
  await driveAction('drive-finish'); await page.waitForFunction(() => !testAPI.sharing.isEditing());
  const writes = calls.filter(call => call.action === 'save').length;
  await page.reload(); await page.waitForFunction(() => window.testAPI?.state.board?.drive?.loaded === true);
  assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].h), 111);
  assert.equal(calls.filter(call => call.action === 'save').length, writes);
});

test('automatic text height and text colors survive exclusive Drive saves and reload without unsolicited uploads', async () => {
  cloud.board.elements = [{ id: 'shared-text', type: 'text', x: 0, y: 0, w: 400, h: 999, autoHeight: true, fontSize: 24, alignX: 'left', alignY: 'top', fill: '#9370db', text: 'Einzeilig' }];
  await open('#drive=file-shared');
  assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].h), 48);
  assert.equal(cloud.board.elements[0].h, 999); assert.equal(calls.some(call => call.action === 'save'), false);
  await start();
  const point = await page.locator('[data-element-id="shared-text"]').evaluate(node => {
    const p = new DOMPoint(100, 24).matrixTransform(node.getScreenCTM()); return { x: p.x, y: p.y };
  });
  await page.mouse.dblclick(point.x, point.y);
  await page.locator('.inline-editor-input').fill('Erste Zeile\nZweite Zeile\nDritte Zeile');
  await page.keyboard.press('Control+Enter'); await page.evaluate(() => testAPI.sharing.flush());
  assert.equal(cloud.board.elements[0].h, 110); assert.equal(cloud.board.elements[0].autoHeight, true); assert.equal(cloud.board.elements[0].fill, '#9370db');
  await driveAction('drive-finish'); await page.waitForFunction(() => !testAPI.sharing.isEditing());
  const writes = calls.filter(call => call.action === 'save').length;
  await page.reload(); await page.waitForFunction(() => window.testAPI?.state.board?.drive?.loaded === true);
  assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].h), 110);
  assert.equal(calls.filter(call => call.action === 'save').length, writes);
});

test('one shared tag catalog and single note assignments survive exclusive Drive saves and read-only reload', async () => {
  cloud.board.elements.push({ ...structuredClone(cloud.board.elements[0]), id: 'second-note', x: 230, text: 'Zweite Idee' });
  await open('#drive=file-shared'); await start();
  await page.evaluate(() => { testAPI.state.selection = ['stable-note']; testAPI.render(); });
  await page.locator('[data-flyout="tags"]').click();
  await page.getByRole('button', { name: '+ Tag anlegen', exact: true }).click();
  await page.getByLabel('Label von Tag 1').fill('Gemeinsamer Tag'); await page.getByLabel('Label von Tag 1').press('Tab');
  await page.getByLabel('Hintergrundfarbe von Tag 1').click();
  await page.locator('.tag-color-picker [data-color="#9370db"]').click();
  const tagId = await page.evaluate(() => testAPI.state.board.tagDefinitions[0].id);
  await page.evaluate(() => { testAPI.state.selection = ['second-note']; testAPI.render(); });
  await page.locator('[data-flyout="tags"]').click(); await page.getByLabel('Tag für die Auswahl').selectOption(tagId);
  await page.evaluate(() => testAPI.sharing.flush());
  assert.deepEqual(cloud.board.tagDefinitions, [{ id: tagId, label: 'Gemeinsamer Tag', color: '#9370db' }]);
  assert.ok(cloud.board.elements.every(note => note.tag.id === tagId && !note.tags));
  await driveAction('drive-finish'); await page.waitForFunction(() => !testAPI.sharing.isEditing());
  const writes = calls.filter(call => call.action === 'save').length;
  await page.reload(); await page.waitForFunction(() => window.testAPI?.state.board?.drive?.loaded === true);
  assert.equal(await page.locator('.note-tag').count(), 2);
  assert.deepEqual(await page.locator('.note-tag rect').evaluateAll(nodes => nodes.map(n => n.getAttribute('fill'))), ['#9370db', '#9370db']);
  assert.equal(calls.filter(call => call.action === 'save').length, writes);
});

test('a second tab of the same browser cannot acquire the existing exclusive lease', async () => {
  await open('#drive=file-shared'); await start();
  const other = await context.newPage(); other.on('pageerror', error => errors.push(error.message)); await other.goto(origin + '/denkbrett/#drive=file-shared');
  await other.waitForFunction(() => !!window.testAPI?.state.board?.drive); await driveAction('drive-edit', other);
  await other.locator('.toast').filter({ hasText: 'Anna Google bearbeitet dieses Board bereits.' }).waitFor();
  assert.equal(await other.evaluate(() => testAPI.sharing.isEditing()), false);
  assert.equal(await page.evaluate(() => testAPI.sharing.isEditing()), true);
});

test('a failed save produces a durable independent local draft and reloads the remote board', async () => {
  await open('#drive=file-shared'); await start(); await change('Mein nicht übertragener Text'); cloud.failWrites = true;
  await page.evaluate(() => testAPI.sharing.flush().catch(() => {}));
  await page.waitForFunction(() => !testAPI.sharing.isEditing() && testAPI.state.board.elements[0].text === 'Gemeinsame Idee');
  const draft = await page.evaluate(() => testAPI.state.boards.find(board => !board.drive && board.name.endsWith('(lokaler Entwurf)')));
  assert.equal(draft.elements[0].text, 'Mein nicht übertragener Text');
  await page.reload(); await page.waitForFunction(() => window.testAPI?.state.user.ready);
  assert.equal(await page.evaluate(id => testAPI.state.boards.find(board => board.id === id)?.elements[0].text, draft.id), 'Mein nicht übertragener Text');
});

test('switching to a local board flushes and releases; subsequent local edits do not call PHP', async () => {
  await open('#drive=file-shared'); await start(); await change();
  page.once('dialog', dialog => dialog.accept('Lokales Testboard'));
  await page.evaluate(() => testAPI.createBoard());
  await page.waitForFunction(() => !testAPI.state.board.drive && !testAPI.sharing.isEditing());
  assert.equal(cloud.board.elements[0].text, 'Neue gemeinsame Idee'); assert.equal(cloud.lease, null);
  calls.length = 0;
  await page.evaluate(async () => { testAPI.state.board.name = 'Lokal'; testAPI.markChanged(); await testAPI.saveNow(); });
  await page.waitForTimeout(1400); assert.deepEqual(calls, []);
});

test('publishing uses the chosen folder and only the explicitly selected board; invitations carry the chosen role', async () => {
  await page.route('https://apis.google.com/js/api.js', route => route.fulfill({ contentType: 'text/javascript', body: googlePickerScript }));
  await open(); const selectedId = await page.evaluate(() => testAPI.state.board.id);
  await page.locator('#share-button').click(); await page.locator('#drive-publish').waitFor({ state: 'visible' }); await page.locator('#drive-publish').click();
  await page.waitForFunction(() => testAPI.state.board.drive?.fileId === 'file-created');
  assert.equal(cloud.created.folderId, 'folder-chosen'); assert.equal(cloud.created.board.id, selectedId); assert.equal(cloud.created.board.drive, undefined);
  await page.locator('#drive-email').fill('ben@example.com'); await page.locator('#drive-role').selectOption('writer'); await page.locator('#drive-invite-form button').click();
  await page.waitForFunction(() => document.querySelector('#drive-message').textContent.includes('Einladung gesendet'));
  assert.equal(cloud.invite.email, 'ben@example.com'); assert.equal(cloud.invite.role, 'writer'); assert.equal(cloud.invite.fileId, 'file-created');
});

test('missing PHP configuration leaves local boards usable and explains setup only after sharing is requested', async () => {
  cloud.configured = false; await open(); assert.deepEqual(calls, []);
  await page.locator('#share-button').click();
  await page.getByText('Google Drive ist noch nicht eingerichtet. Bitte die Serverkonfiguration vervollständigen.', { exact: true }).waitFor();
  assert.equal(await page.locator('#drive-login').isDisabled(), true);
  await page.locator('#share-close').click(); assert.equal(await page.locator('[data-tool="note"]').isEnabled(), true);
});

test('readers cannot start editing, but can open the shared board without changing the local username', async () => {
  cloud.canEdit = false; await open('#drive=file-shared');
  assert.equal(await page.locator('#drive-edit').isDisabled(), true);
  assert.equal(await page.evaluate(() => testAPI.state.user.name), 'Anna Lokal');
  assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].text), 'Gemeinsame Idee');
});

test('editing is frozen during the final upload so no last-second change can be discarded', async () => {
  await open('#drive=file-shared'); await start(); await change('Finaler Text'); cloud.holdSave = true;
  await driveAction('drive-finish'); await page.waitForFunction(() => !testAPI.canEditBoard());
  await change('Darf nicht hinein'); assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].text), 'Finaler Text');
  cloud.finishSave(); await page.waitForFunction(() => !testAPI.sharing.isEditing());
  assert.equal(cloud.board.elements[0].text, 'Finaler Text');
});


test('navigation and refreshed remote contents do not acquire a lease or rewrite note attribution', async () => {
  cloud.board.elements[0].lastEditedBy = 'Ben';
  await open('#drive=file-shared');
  await page.evaluate(() => { testAPI.state.view.x += 50; testAPI.markChanged(); });
  assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].lastEditedBy), 'Ben');
  cloud.board.elements[0].text = 'Bens neue Fassung'; cloud.version++;
  await driveAction('drive-refresh');
  await page.waitForFunction(() => testAPI.state.board.elements[0].text === 'Bens neue Fassung');
  await start();
  await page.evaluate(async () => { testAPI.state.view.zoom = 2; testAPI.markChanged(); await testAPI.sharing.flush(); });
  assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].lastEditedBy), 'Ben');
  assert.equal(calls.some(call => call.action === 'save'), false);
});

test('a lost lease preserves unsaved UML work inside the independent local draft', async () => {
  await open('#drive=file-shared'); await start();
  await page.evaluate(() => testAPI.uml.open());
  await page.locator('#uml-name').fill('Noch nicht übernommenes Diagramm');
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.waitForFunction(() => !testAPI.sharing.isEditing());
  const draft = await page.evaluate(() => testAPI.state.boards.find(board => !board.drive && board.name.endsWith('(lokaler Entwurf)')));
  assert.equal(draft.elements.find(item => item.uml)?.uml.name, 'Noch nicht übernommenes Diagramm');
  assert.equal(cloud.board.elements.some(item => item.uml), false);
});

test('sharing legacy groups assigns stable IDs to their children', async () => {
  await page.route('https://apis.google.com/js/api.js', route => route.fulfill({ contentType: 'text/javascript', body: googlePickerScript }));
  await open();
  await page.evaluate(() => { testAPI.state.board.elements = [{ id: 'group-stable', type: 'group', x: 0, y: 0, w: 200, h: 200, baseW: 200, baseH: 200, children: [{type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#fff'}] }]; });
  await page.locator('#share-button').click(); await page.locator('#drive-publish').waitFor({ state: 'visible' }); await page.locator('#drive-publish').click();
  await page.waitForFunction(() => testAPI.state.board.drive?.fileId === 'file-created');
  const childId = cloud.board.elements[0].children[0].id; assert.ok(childId);
  await page.locator('#share-close').click(); await driveAction('drive-refresh');
  await page.waitForFunction(id => testAPI.state.board.elements[0].children[0].id === id, childId);
});

test('sharing and status controls fit on a small screen', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open('#drive=file-shared');
  const share = await page.locator('#share-button').boundingBox();
  assert.ok(share.x >= 0 && share.x + share.width <= 390, 'Share button off screen');
  await page.locator('#drive-menu-toggle').click();
  const menu = await page.locator('#drive-menu-panel').boundingBox();
  assert.ok(menu.x >= 9 && menu.x + menu.width <= 381, 'Drive menu off screen');
  await page.screenshot({path: '/tmp/denkbrett-drive-menu-mobile.png'});
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#drive-status').evaluate(node => node.open), false);
  await page.locator('#share-button').click(); await page.screenshot({path: '/tmp/denkbrett-drive-mobile.png'});
  const dialog = await page.locator('#share-dialog').boundingBox(); assert.ok(dialog.x >= 0 && dialog.x + dialog.width <= 390);
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.screenshot({path: '/tmp/denkbrett-drive-desktop.png'});
  await page.locator('#share-close').click();
  const toggle = await page.locator('#drive-menu-toggle').boundingBox();
  const history = await page.locator('.history-controls').boundingBox();
  const save = await page.locator('#save-state').boundingBox();
  assert.ok(history.x + history.width <= toggle.x && toggle.x + toggle.width <= save.x && Math.abs(toggle.y - save.y) < 20, 'Drive control must be between undo/redo and the save status in the header');
  await page.locator('#drive-menu-toggle').click();
  await page.screenshot({path: '/tmp/denkbrett-drive-menu-desktop.png'});
  await page.locator('#canvas').click({position: {x: 400, y: 200}});
  assert.equal(await page.locator('#drive-status').evaluate(node => node.open), false);
});


test('a failed shared link never exposes the editable local example as the shared board', async () => {
  await open();
  cloud.deniedUsers = new Set(['anna']);
  await page.goto(origin + '/denkbrett/#drive=file-shared');
  await page.waitForFunction(() => window.testAPI?.state.user.ready);
  if (await page.locator('#profile-dialog').isVisible()) {
    await page.locator('#profile-name').fill('Anna Lokal'); await page.locator('#profile-submit').click();
    await page.locator('#profile-dialog').waitFor({ state: 'hidden' });
  }
  await page.locator('#share-dialog').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.querySelector('#drive-message').textContent.includes('Datei nicht erreichbar'));
  const active = await page.evaluate(() => ({ drive: testAPI.state.board.drive, name: testAPI.state.board.name, editable: testAPI.canEditBoard(), count: testAPI.state.board.elements.length }));
  assert.equal(active.drive?.fileId, 'file-shared'); assert.equal(active.editable, false); assert.equal(active.count, 0);
  assert.notEqual(active.name, 'Produktstrategie'); assert.equal(await page.locator('#drive-publish').isVisible(), false);
  await page.locator('#share-close').click();
  assert.equal(await page.locator('[data-tool="note"]').isDisabled(), true);
});


test('a failed shared link on first use does not cover the required profile dialog', async () => {
  cloud.deniedUsers = new Set(['anna']);
  await page.goto(origin + '/denkbrett/#drive=file-shared');
  await page.waitForFunction(() => window.testAPI?.state.user.ready && document.querySelector('#drive-message').textContent.includes('Datei nicht erreichbar'));
  assert.equal(await page.locator('#profile-dialog').isVisible(), true);
  assert.equal(await page.locator('#share-dialog').isVisible(), false);
  assert.equal(await page.evaluate(() => testAPI.canEditBoard()), false);
  await page.locator('#profile-name').fill('Anna Lokal'); await page.locator('#profile-submit').click();
  await page.locator('#share-dialog').waitFor({ state: 'visible' });
});

test('two independent users authorize the same file, exchange updates and cannot edit concurrently', async () => {
  await open('#drive=file-shared'); await start(); await change('Annas gemeinsamer Stand');
  await page.evaluate(() => testAPI.sharing.flush());
  const benContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, extraHTTPHeaders: { 'X-Test-User': 'ben' } });
  const ben = await benContext.newPage(); ben.on('pageerror', error => errors.push(error.message));
  try {
    await open('', ben);
    cloud.deniedUsers = new Set(['ben']);
    await ben.goto(origin + '/denkbrett/#drive=file-shared');
    await ben.locator('#share-dialog').waitFor({ state: 'visible' });
    assert.equal(await ben.evaluate(() => testAPI.canEditBoard()), false);
    assert.equal(await ben.evaluate(() => testAPI.state.board.elements.length), 0);
    await ben.route('https://apis.google.com/js/api.js', route => route.fulfill({ contentType: 'text/javascript', body: googlePickerScript }));
    // Selecting the file grants drive.file access at Google's boundary.
    cloud.deniedUsers.delete('ben');
    await ben.locator('#drive-open').click();
    await ben.waitForFunction(() => testAPI.state.board.drive?.loaded === true);
    assert.equal(await ben.evaluate(() => testAPI.state.board.elements[0].text), 'Annas gemeinsamer Stand');
    await driveAction('drive-edit', ben);
    await ben.locator('.toast').filter({ hasText: 'Anna Google bearbeitet dieses Board bereits.' }).waitFor();
    assert.equal(await ben.evaluate(() => testAPI.sharing.isEditing()), false);
    assert.equal(await page.evaluate(() => testAPI.sharing.isEditing()), true);
    await driveAction('drive-finish'); await page.waitForFunction(() => !testAPI.sharing.isEditing());
    await driveAction('drive-edit', ben); await ben.waitForFunction(() => testAPI.canEditBoard());
    await ben.evaluate(async () => { testAPI.state.selection = ['stable-note']; testAPI.updateSelected(item => item.text = 'Bens gemeinsamer Stand'); await testAPI.sharing.flush(); });
    await driveAction('drive-refresh');
    await page.waitForFunction(() => testAPI.state.board.elements[0].text === 'Bens gemeinsamer Stand');
    assert.ok(calls.filter(call => ['open', 'save', 'acquire', 'release'].includes(call.action)).every(call => call.fileId === 'file-shared'));
    await driveAction('drive-finish', ben);
  } finally { await benContext.close(); }
});

test('authorizing a pending shared link cannot silently switch to a different Drive file', async () => {
  await open(); cloud.deniedUsers = new Set(['anna']);
  await page.goto(origin + '/denkbrett/#drive=file-shared');
  await page.locator('#share-dialog').waitFor({ state: 'visible' });
  await page.route('https://apis.google.com/js/api.js', route => route.fulfill({ contentType: 'text/javascript', body: googlePickerScript.replace("'file-shared'", "'file-other'") }));
  await page.locator('#drive-open').click();
  await page.waitForFunction(() => document.querySelector('#drive-message').textContent.includes('andere Drive-Datei'));
  assert.equal(await page.evaluate(() => testAPI.state.board.drive.fileId), 'file-shared');
  assert.equal(await page.evaluate(() => testAPI.canEditBoard()), false);
  assert.ok(!calls.some(call => call.action === 'open' && call.fileId === 'file-other'));
});


test('sign-in keeps the incoming shared link even when another shared board was cached', async () => {
  await open('#drive=file-other');
  await page.evaluate(() => testAPI.saveNow());
  cloud.account = false;
  await page.goto(origin + '/denkbrett/#drive=file-shared');
  await page.reload();
  await page.locator('#share-dialog').waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => testAPI.state.board.drive.fileId), 'file-shared');
  assert.equal(await page.evaluate(() => testAPI.canEditBoard()), false);
  await page.locator('#drive-login').click();
  await page.waitForURL('**/#share=1');
  const login = calls.findLast(call => call.action === 'login');
  assert.equal(new URL(login.url, origin).searchParams.get('return'), '#drive=file-shared');
});
