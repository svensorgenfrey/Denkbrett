/* Local end-to-end UML tests. Requires Playwright; optionally set CHROMIUM_PATH. */
const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
let browser, server, origin, context, page, errors;
before(async () => {
  server = http.createServer((request, response) => {
    const name = new URL(request.url, 'http://localhost').pathname;
    const files = { '/': ['index.html', 'text/html'], '/styles.css': ['styles.css', 'text/css'], '/canvasboard.css': ['canvasboard.css', 'text/css'],
      '/user-profile.js': ['user-profile.js', 'text/javascript'], '/app.js': ['app.js', 'text/javascript'], '/board-tools.js': ['board-tools.js', 'text/javascript'], '/uml-editor.js': ['uml-editor.js', 'text/javascript'], '/wireframe-library.js': ['wireframe-library.js', 'text/javascript'],
      '/assets/denkbrett-icon.svg': ['assets/denkbrett-icon.svg', 'image/svg+xml'] };
    if (!files[name]) { response.writeHead(404); response.end(); return; }
    const [file, type] = files[name]; let content = fs.readFileSync(path.join(root, file), 'utf8');
    if (file === 'app.js') content = content.replace('  features.setup();\n  init();',
      '  globalThis.testAPI = { state, uml, features, newBoard, validateBoard, render, beginTextEdit, finishTextEdit, setTool, saveNow, loadBoard }; features.setup(); init();');
    response.writeHead(200, { 'Content-Type': type }); response.end(content);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); server?.closeAllConnections(); if (server) await new Promise(resolve => server.close(resolve)); });
beforeEach(async () => {
  context = await browser.newContext({ viewport: { width: 1440, height: 1100 } }); page = await context.newPage(); errors = [];
  page.on('pageerror', error => errors.push(error.message)); await page.goto(origin);
  await page.waitForFunction(() => window.testAPI?.state.board && window.testAPI.state.db);
  await page.locator('#profile-dialog[open]').waitFor(); await page.getByLabel('Dein Name', { exact: true }).fill('Testperson'); await page.locator('#profile-submit').click(); await page.locator('#profile-dialog').waitFor({ state: 'hidden' });
  await page.evaluate(() => {
    const a = testAPI; a.state.board = a.newBoard('UML-Test'); a.state.boards = [a.state.board]; a.state.selection = [];
    a.state.undo = []; a.state.redo = []; a.state.view = { x: 0, y: 0, zoom: 1 }; a.setTool('select'); a.render();
  });
});
afterEach(async () => { try { assert.deepEqual(errors, []); } finally { await context?.close(); } });
async function open() {
  await page.getByRole('button', { name: 'UML-Editor', exact: true }).click();
  assert.equal(await page.locator('#uml-dialog').isVisible(), true);
}
async function create(type = 'class') {
  await open(); if (type !== 'class') await page.getByLabel('Diagrammtyp', { exact: true }).selectOption(type);
  await page.locator('#uml-save').click(); assert.equal(await page.locator('#uml-dialog').isVisible(), false);
}
async function snapshot() { return page.evaluate(() => ({ elements: structuredClone(testAPI.state.board.elements), undo: testAPI.state.undo.length, selection: [...testAPI.state.selection] })); }
async function clickNode(index) { await page.locator('#uml-canvas [data-uml-node]').nth(index).click({ position: { x: 20, y: 20 } }); }

test('toolbar editor creates a managed frame with classes, attributes, methods and typed relationships', async () => {
  await open(); assert.equal((await snapshot()).elements.length, 0);
  await page.getByLabel('Diagrammname', { exact: true }).fill('Bestellsystem');
  await page.getByRole('button', { name: 'Klasse hinzufügen', exact: true }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Kunde');
  await page.getByLabel('Attribute (eine Zeile pro Attribut)', { exact: true }).fill('+ name: String\n- kennung: UUID');
  await page.getByLabel('Methoden (eine Zeile pro Methode)', { exact: true }).fill('+ bestellen(): Bestellung');
  await page.getByLabel('Verbindung von', { exact: true }).selectOption({ label: 'Kunde' });
  await page.getByLabel('Verbindung nach', { exact: true }).selectOption({ label: 'Bestellung' });
  await page.getByLabel('Verbindungstyp', { exact: true }).selectOption('association');
  await page.getByRole('button', { name: 'Verbindung hinzufügen', exact: true }).click();
  await page.getByLabel('Beschriftung', { exact: true }).fill('gibt auf');
  await page.getByLabel('Multiplizität am Start', { exact: true }).fill('1');
  await page.getByLabel('Multiplizität am Ziel', { exact: true }).fill('0..*');
  await page.locator('#uml-save').click();
  const saved = await snapshot(); assert.equal(saved.elements.length, 1); assert.equal(saved.undo, 1);
  const frame = saved.elements[0]; assert.equal(frame.type, 'frame'); assert.equal(frame.uml.name, 'Bestellsystem');
  assert.equal(frame.uml.nodes.length, 3); assert.equal(frame.uml.edges.length, 2);
  assert.equal(frame.uml.nodes.at(-1).name, 'Kunde'); assert.equal(frame.uml.edges.at(-1).toMultiplicity, '0..*');
  assert.equal(await page.locator('#canvas .board-element').count(), 1);
  assert.equal(await page.locator('#canvas [data-uml-node]').count(), 0);
  assert.match(await page.locator('#canvas').textContent(), /bestellen\(\): Bestellung/);
});
test('all six UML diagram types render, save and reopen with their structured data', async () => {
  for (const type of ['class', 'usecase', 'sequence', 'activity', 'state', 'component']) {
    await page.evaluate(() => { testAPI.state.board.elements = []; testAPI.state.selection = []; testAPI.render(); });
    await create(type); const frame = (await snapshot()).elements[0];
    assert.equal(frame.uml.type, type); assert.ok(frame.uml.nodes.length >= 2); assert.ok(frame.uml.edges.length >= 1);
    await page.evaluate(() => testAPI.uml.validate(testAPI.state.board.elements[0].uml));
    await open(); assert.equal(await page.getByLabel('Diagrammtyp', { exact: true }).inputValue(), type);
    assert.equal(await page.locator('#uml-canvas [data-uml-node]').count(), frame.uml.nodes.length);
    await page.locator('#uml-cancel').click();
  }
});
test('UML content opens exclusively in its editor through double-click, Enter and the contextual button', async () => {
  await create(); const source = JSON.stringify((await snapshot()).elements[0].uml);
  await page.locator('#canvas [data-uml-diagram]').dblclick({ position: { x: 60, y: 60 } });
  assert.equal(await page.locator('#uml-dialog').isVisible(), true); await page.locator('#uml-cancel').click();
  await page.getByRole('button', { name: 'UML bearbeiten', exact: true }).click();
  assert.equal(await page.locator('#uml-dialog').isVisible(), true); await page.locator('#uml-cancel').click();
  await page.locator('#canvas').focus(); await page.keyboard.press('Enter');
  assert.equal(await page.locator('#uml-dialog').isVisible(), true); await page.locator('#uml-cancel').click();
  await page.evaluate(() => testAPI.beginTextEdit(testAPI.state.board.elements[0]));
  assert.equal(await page.locator('#uml-dialog').isVisible(), true);
  assert.equal(await page.locator('.inline-editor').count(), 0); await page.locator('#uml-cancel').click();
  for (const kind of ['text', 'color', 'style', 'tags']) assert.equal(await page.locator(`.context-toolbar [data-flyout="${kind}"]`).isVisible(), false);
  assert.equal(JSON.stringify((await snapshot()).elements[0].uml), source);
  await page.evaluate(() => { testAPI.state.board.elements[0].locked = true; testAPI.render(); });
  assert.equal(await page.getByRole('button', { name: 'UML bearbeiten', exact: true }).isDisabled(), true);
  await page.locator('#canvas [data-uml-diagram]').dblclick({ position: { x: 60, y: 60 } });
  assert.equal(await page.locator('#uml-dialog').isVisible(), false);
});
test('cancellation and draft undo never mutate the board; applying edits is one undoable operation', async () => {
  await open(); await page.getByRole('button', { name: 'Klasse hinzufügen', exact: true }).click(); await page.locator('#uml-cancel').click();
  assert.equal((await snapshot()).elements.length, 0); assert.equal((await snapshot()).undo, 0);
  await create(); const before = await snapshot(); await open(); await clickNode(0);
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Neue Klasse');
  assert.deepEqual((await snapshot()).elements, before.elements);
  await page.locator('#uml-cancel').click(); assert.deepEqual((await snapshot()).elements, before.elements);
  await open(); await page.getByRole('button', { name: 'Klasse hinzufügen', exact: true }).click();
  await page.locator('#uml-undo').click(); assert.equal(await page.locator('#uml-canvas [data-uml-node]').count(), 2);
  await page.locator('#uml-redo').click(); assert.equal(await page.locator('#uml-canvas [data-uml-node]').count(), 3);
  await page.locator('#uml-canvas').focus(); await page.keyboard.press('Delete');
  assert.deepEqual((await snapshot()).elements, before.elements);
  await page.getByLabel('Diagrammname', { exact: true }).fill('Überarbeitet'); await page.locator('#uml-save').click();
  assert.equal((await snapshot()).undo, before.undo + 1);
  await page.locator('#undo-button').click(); assert.deepEqual((await snapshot()).elements, before.elements);
  await page.locator('#redo-button').click(); assert.equal((await snapshot()).elements[0].uml.name, 'Überarbeitet');
});
test('nodes can be dragged, connected visually, deleted and restored inside the editor', async () => {
  await open(); const nodes = page.locator('#uml-canvas [data-uml-node]');
  const original = await nodes.first().getAttribute('transform'), box = await nodes.first().boundingBox();
  await page.mouse.move(box.x + 25, box.y + 25); await page.mouse.down(); await page.mouse.move(box.x + 95, box.y + 65, { steps: 6 }); await page.mouse.up();
  assert.notEqual(await nodes.first().getAttribute('transform'), original);
  await page.locator('#uml-undo').click(); assert.equal(await nodes.first().getAttribute('transform'), original);
  await page.locator('#uml-connect').click(); await clickNode(1); await clickNode(0);
  assert.equal(await page.locator('#uml-canvas [data-uml-edge]').count(), 2);
  await page.getByLabel('Beziehung', { exact: true }).selectOption('generalization');
  await page.locator('#uml-canvas').focus(); await page.keyboard.press('Delete');
  assert.equal(await page.locator('#uml-canvas [data-uml-edge]').count(), 1);
  await page.locator('#uml-undo').click(); assert.equal(await page.locator('#uml-canvas [data-uml-edge]').count(), 2);
  await page.locator('#uml-save').click(); assert.equal((await snapshot()).elements[0].uml.edges.at(-1).kind, 'generalization');
});
test('board movement, resizing and duplication keep UML models atomic and independent', async () => {
  await create(); const original = (await snapshot()).elements[0];
  await page.locator('#canvas').focus(); await page.keyboard.press('ArrowRight');
  let frame = (await snapshot()).elements[0]; assert.notEqual(frame.x, original.x); assert.deepEqual(frame.uml, original.uml);
  const handle = page.locator('#selection-ui [data-handle="se"]'), box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(box.x + 55, box.y + 40, { steps: 5 }); await page.mouse.up();
  frame = (await snapshot()).elements[0]; assert.deepEqual(frame.uml, original.uml);
  assert.ok(Math.abs(frame.w / frame.h - frame.uml.width / frame.uml.height) < 1e-8);
  await page.locator('#canvas').focus(); await page.keyboard.press('Control+d');
  const copy = (await snapshot()).elements[1]; assert.deepEqual(copy.uml, original.uml); assert.notEqual(copy.id, frame.id);
  await open(); await page.getByLabel('Diagrammname', { exact: true }).fill('Kopie'); await page.locator('#uml-save').click();
  const after = await snapshot(); assert.equal(after.elements[0].uml.name, original.uml.name); assert.equal(after.elements[1].uml.name, 'Kopie');
  const ids = await page.locator('#canvas defs [id]').evaluateAll(nodes => nodes.map(n => n.id)); assert.equal(new Set(ids).size, ids.length);
});
test('UML data survives IndexedDB reload and JSON import without losing internal references', async () => {
  await create('sequence'); const before = (await snapshot()).elements[0];
  const boardId = await page.evaluate(async () => { await testAPI.saveNow(); testAPI.loadBoard(testAPI.state.board.id); return testAPI.state.board.id; });
  await page.reload(); await page.waitForFunction(boardId => testAPI?.state.board?.id === boardId, boardId);
  const loaded = (await snapshot()).elements[0]; assert.deepEqual(loaded.uml, before.uml);
  const imported = await page.evaluate(() => testAPI.validateBoard(structuredClone(testAPI.state.board)));
  assert.notEqual(imported.elements[0].id, loaded.id); assert.deepEqual(imported.elements[0].uml, before.uml);
  await page.locator('#canvas [data-uml-diagram]').dblclick({ position: { x: 50, y: 50 } });
  assert.equal(await page.getByLabel('Diagrammtyp', { exact: true }).inputValue(), 'sequence');
});
test('small screens retain editable properties, zoom, panning and the save action', async () => {
  await page.setViewportSize({ width: 390, height: 844 }); await open();
  for (const selector of ['#uml-dialog', '#uml-canvas', '#uml-save']) {
    const box = await page.locator(selector).boundingBox(); assert.ok(box.width > 0 && box.height > 0); assert.ok(box.x >= 0 && box.x + box.width <= 390.1);
  }
  await page.locator('#uml-zoom-in').click(); assert.notEqual(await page.locator('#uml-zoom-value').innerText(), '100%');
  await page.locator('#uml-fit').click(); assert.equal(await page.locator('#uml-zoom-value').innerText(), '100%');
  const view = await page.locator('#uml-canvas').getAttribute('viewBox');
  const p = await page.locator('#uml-canvas').evaluate(svg => { const p = new DOMPoint(30, 560).matrixTransform(svg.getScreenCTM()); return { x: p.x, y: p.y }; });
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + 30, p.y - 20, { steps: 4 }); await page.mouse.up();
  assert.notEqual(await page.locator('#uml-canvas').getAttribute('viewBox'), view);
  await page.locator('#uml-fit').click();
  await clickNode(0); await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Mobil bearbeitet');
  await page.locator('#uml-save').click(); assert.equal((await snapshot()).elements[0].uml.nodes[0].name, 'Mobil bearbeitet');
});
test('sequence messages can change their type and temporal order', async () => {
  await create('sequence'); await open();
  await page.getByLabel('Verbindungstyp', { exact: true }).selectOption('async');
  await page.getByRole('button', { name: 'Verbindung hinzufügen', exact: true }).click();
  await page.getByLabel('Beschriftung', { exact: true }).fill('benachrichtigen()');
  await page.getByRole('button', { name: 'Nachricht nach oben', exact: true }).click();
  assert.match(await page.locator('#uml-canvas [data-uml-edge]').nth(3).textContent(), /benachrichtigen/);
  await page.getByLabel('Beziehung', { exact: true }).selectOption('return');
  assert.equal(await page.locator('#uml-canvas [data-uml-edge]').nth(3).locator('path[stroke-dasharray]').count(), 1);
  await page.locator('#uml-save').click(); const model = (await snapshot()).elements[0].uml;
  assert.equal(model.edges[3].label, 'benachrichtigen()'); assert.equal(model.edges[3].kind, 'return');
});
