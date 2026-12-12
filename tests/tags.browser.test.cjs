/* Shared board tag definitions, one tag per sticky note, and durable round trips. */
const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
let server, browser, context, page, origin, errors;
before(async () => {
  const files = new Set(['index.html', 'app.js', 'google-drive.js', 'board-tools.js', 'wireframe-library.js', 'uml-editor.js', 'user-profile.js', 'styles.css', 'canvasboard.css', 'assets/denkbrett-icon.svg']);
  server = http.createServer((request, response) => {
    const name = new URL(request.url, 'http://localhost').pathname.slice(1) || 'index.html';
    if (!files.has(name)) { response.writeHead(404); response.end(); return; }
    let source = fs.readFileSync(path.join(root, name), 'utf8');
    if (name === 'app.js') source = source.replace('  features.setup();\n  init();', '  globalThis.testAPI = { state, newBoard, loadBoard, saveBoardDirect, saveNow, render, features, validateBoard, portableBoard, undo, redo }; features.setup(); init();');
    response.writeHead(200, { 'Content-Type': name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : name.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); response.end(source);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); server?.closeAllConnections(); if (server) await new Promise(resolve => server.close(resolve)); });
beforeEach(async () => {
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); page = await context.newPage(); errors = [];
  page.on('pageerror', error => errors.push(error.message)); await page.goto(origin);
  await page.waitForFunction(() => window.testAPI?.state.user.ready && testAPI.state.board);
  await page.locator('#profile-name').fill('Anna'); await page.locator('#profile-submit').click();
  await page.locator('#profile-dialog').waitFor({ state: 'hidden' });
  await page.evaluate(async () => {
    const a = testAPI, board = a.newBoard('Tag-Board');
    board.settings.snap = false;
    board.elements = [
      { id: 'one', type: 'note-square', x: 200, y: 180, w: 200, h: 200, text: 'Erste Idee', fill: '#fff0a6' },
      { id: 'two', type: 'note', x: 500, y: 180, w: 320, h: 180, text: 'Zweite Idee', fill: '#c8eedb' },
      { id: 'shape', type: 'rect', x: 200, y: 480, w: 200, h: 120, text: 'Form', fill: '#fff' }
    ];
    a.state.boards.push(board); await a.saveBoardDirect(board); a.loadBoard(board.id);
    a.state.view = { x: 25, y: 25, zoom: 1 }; a.state.selection = ['one']; a.render();
  });
});
afterEach(async () => { try { assert.deepEqual(errors, []); } finally { await context?.close(); } });
const data = () => page.evaluate(() => structuredClone(testAPI.state.board));
async function select(ids) {
  await page.evaluate(ids => { testAPI.state.selection = Array.isArray(ids) ? ids : [ids]; testAPI.render(); }, ids);
}
async function openTags() {
  if (!await page.locator('[data-flyout="tags"]').evaluate(node => node.getAttribute('aria-expanded') === 'true')) await page.locator('[data-flyout="tags"]').click();
}
async function addTag(label) {
  await openTags(); await page.getByRole('button', { name: '+ Tag anlegen', exact: true }).click();
  const input = page.locator('[data-tag-label]').last(); await input.fill(label); await input.press('Tab');
  return (await data()).tagDefinitions.at(-1);
}
async function color(index, value) {
  const picker = page.locator('.tag-color-picker').nth(index - 1);
  await picker.locator('summary').click(); await picker.locator(`[data-color="${value}"]`).click();
}

test('one shared tag set is reusable by both sticky formats and assignment always replaces the previous tag', async () => {
  const idea = await addTag('Idee'), urgent = await addTag('Dringend');
  let board = await data(); assert.equal(board.tagDefinitions.length, 2); assert.equal(board.elements[0].tag.id, urgent.id);
  assert.equal(await page.locator('[data-element-id="one"] .note-tag').count(), 1);
  await select('two'); await openTags();
  assert.equal(await page.getByLabel('Tag für die Auswahl').locator('option').count(), 3);
  await page.getByLabel('Tag für die Auswahl').selectOption(idea.id);
  board = await data(); assert.equal(board.elements[1].tag.id, idea.id); assert.equal(board.elements[0].tag.id, urgent.id);
  await page.getByLabel('Tag für die Auswahl').selectOption(urgent.id);
  assert.equal((await data()).elements[1].tag.id, urgent.id); assert.equal(await page.locator('[data-element-id="two"] .note-tag').count(), 1);
  await page.getByLabel('Tag für die Auswahl').selectOption('');
  board = await data(); assert.equal(board.elements[1].tag, undefined); assert.equal(board.tagDefinitions.length, 2);
});

test('editing a definition updates labels and backgrounds everywhere, with board-wide deletion and undo/redo', async () => {
  const tag = await addTag('Priorität');
  await select('two'); await openTags(); await page.getByLabel('Tag für die Auswahl').selectOption(tag.id);
  await page.getByLabel('Label von Tag 1').fill('Wichtig'); await page.getByLabel('Label von Tag 1').press('Tab');
  await color(1, '#000000');
  let board = await data(); assert.ok(board.elements.slice(0, 2).every(note => note.tag.label === 'Wichtig' && note.tag.color === '#000000'));
  assert.deepEqual(await page.locator('.note-tag rect').evaluateAll(nodes => nodes.map(n => n.getAttribute('fill'))), ['#000000', '#000000']);
  assert.deepEqual(await page.locator('.note-tag text').evaluateAll(nodes => nodes.map(n => n.getAttribute('fill'))), ['#ffffff', '#ffffff']);
  await page.evaluate(() => testAPI.undo()); assert.notEqual((await data()).tagDefinitions[0].color, '#000000');
  await page.evaluate(() => testAPI.redo()); assert.ok((await data()).elements.slice(0, 2).every(note => note.tag.color === '#000000'));
  await page.getByRole('button', { name: 'Tag Wichtig vom Board löschen', exact: true }).click();
  board = await data(); assert.equal(board.tagDefinitions.length, 0); assert.ok(board.elements.every(item => !item.tag));
  await page.evaluate(() => testAPI.undo()); board = await data();
  assert.equal(board.tagDefinitions[0].id, tag.id); assert.ok(board.elements.slice(0, 2).every(note => note.tag.id === tag.id));
});

test('only sticky notes expose tags, and assignments respect locks and mixed selections', async () => {
  const tag = await addTag('Team');
  await select('shape'); assert.equal(await page.locator('[data-flyout="tags"]').isVisible(), false);
  await select(['one', 'shape']); assert.equal(await page.locator('[data-flyout="tags"]').isVisible(), false);
  await select(['one', 'two']); await openTags();
  assert.equal(await page.getByLabel('Tag für die Auswahl').inputValue(), '__mixed__');
  await page.getByLabel('Tag für die Auswahl').selectOption(tag.id);
  assert.ok((await data()).elements.slice(0, 2).every(note => note.tag.id === tag.id));
  await page.evaluate(() => { testAPI.state.board.elements[1].locked = true; testAPI.render(); });
  await page.getByLabel('Tag für die Auswahl').selectOption('');
  const board = await data(); assert.equal(board.elements[0].tag, undefined); assert.equal(board.elements[1].tag.id, tag.id);
  await select('two'); await openTags(); assert.equal(await page.getByLabel('Tag für die Auswahl').isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: '+ Tag anlegen', exact: true }).isDisabled(), true);
});

test('tags persist through reload and export/import and stay local to their board', async () => {
  const tag = await addTag('Interview'); await color(1, '#9370db');
  await page.evaluate(async () => { testAPI.state.board.view = { ...testAPI.state.view }; await testAPI.saveNow(); });
  await page.reload(); await page.waitForFunction(() => window.testAPI?.state.board?.name === 'Tag-Board');
  let board = await data(); assert.equal(board.elements[0].tag.id, tag.id); assert.equal(board.tagDefinitions[0].color, '#9370db');
  const imported = await page.evaluate(() => testAPI.validateBoard(testAPI.portableBoard(testAPI.state.board)));
  assert.deepEqual(imported.tagDefinitions, board.tagDefinitions); assert.deepEqual(imported.elements[0].tag, board.elements[0].tag);
  await page.evaluate(async () => { const a = testAPI, board = a.newBoard('Anderes Board'); board.elements = [{ id: 'other', type: 'note-square', x: 200, y: 180, w: 200, h: 200, text: 'Andere Idee', fill: '#fff0a6' }]; a.state.boards.push(board); await a.saveBoardDirect(board); a.loadBoard(board.id); a.state.selection = ['other']; a.render(); });
  board = await data(); assert.equal(board.tagDefinitions.length, 0); assert.equal(board.elements[0].tag, undefined);
});

test('copying a tagged sticky note to another board carries its tag definition in one undoable action', async () => {
  const tag = await addTag('Übertragbar'); await page.locator('#canvas').focus();
  await page.evaluate(() => {
    const a = testAPI; a.features.key({ key: 'c', ctrlKey: true, preventDefault() {} });
    const board = a.newBoard('Zielboard'); a.state.boards.push(board); a.loadBoard(board.id);
    a.features.key({ key: 'v', ctrlKey: true, preventDefault() {} });
  });
  let board = await data(); assert.equal(board.elements.length, 1); assert.equal(board.elements[0].tag.id, tag.id); assert.equal(board.tagDefinitions[0].id, tag.id);
  await page.evaluate(() => testAPI.undo()); board = await data(); assert.equal(board.elements.length, 0); assert.equal(board.tagDefinitions.length, 0);
  await page.evaluate(() => testAPI.redo()); board = await data(); assert.equal(board.elements[0].tag.id, tag.id); assert.equal(board.tagDefinitions[0].id, tag.id);
});

test('import rejects unsafe colors, duplicate tag ids and tag assignments on other objects', async () => {
  const rejected = await page.evaluate(() => {
    return ['color', 'duplicate', 'shape'].map(kind => {
      const board = testAPI.portableBoard(testAPI.state.board), tag = { id: 'test-tag', label: 'Test', color: '#9370db' };
      board.tagDefinitions = [tag];
      if (kind === 'color') tag.color = 'url(https://example.com/image)';
      if (kind === 'duplicate') board.tagDefinitions.push({ ...tag });
      if (kind === 'shape') board.elements[2].tag = { ...tag };
      try { testAPI.validateBoard(board); return false; } catch { return true; }
    });
  });
  assert.deepEqual(rejected, [true, true, true]);
});

test('tags stay at the bottom left of both note formats when author attribution is displayed', async () => {
  const tag = await addTag('Team');
  await select('two'); await openTags(); await page.getByLabel('Tag für die Auswahl').selectOption(tag.id);
  for (const showEditors of [false, true]) {
    await page.evaluate(show => { testAPI.state.user.showNoteEditors = show; testAPI.state.board.elements.slice(0, 2).forEach(note => note.lastEditedBy = 'Anna'); testAPI.render(); }, showEditors);
    for (const id of ['one', 'two']) {
      const board = await data(), note = board.elements.find(item => item.id === id);
      const rect = page.locator(`[data-element-id="${id}"] .note-tag rect`);
      assert.equal(Number(await rect.getAttribute('x')), 9);
      assert.equal(Number(await rect.getAttribute('y')), note.h - 25);
      if (showEditors) {
        const author = await page.locator(`[data-element-id="${id}"] .note-editor`).boundingBox(), label = await rect.boundingBox();
        assert.ok(author.y + author.height < label.y, 'Author stays above the tag');
      }
    }
  }
});

test('the tag editor remains usable on a phone with a scrollable library and stable toolbar', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { testAPI.state.view = { x: -40, y: 30, zoom: .6 }; testAPI.render(); });
  await addTag('Idee'); await addTag('Priorität'); await addTag('Interview');
  const bounds = await page.locator('#context-flyout').boundingBox();
  assert.ok(bounds.x >= 48); assert.ok(bounds.x + bounds.width <= 390); assert.ok(bounds.y >= 46); assert.ok(bounds.y + bounds.height <= 844);
  const overflow = await page.locator('#context-content').evaluate(node => ({ width: node.clientWidth, total: node.scrollWidth, height: node.clientHeight, totalHeight: node.scrollHeight }));
  assert.ok(overflow.total <= overflow.width + 1); assert.ok(overflow.totalHeight > overflow.height);
  await page.getByLabel('Label von Tag 3').fill('Interview führen'); await page.getByLabel('Label von Tag 3').press('Tab');
  assert.equal((await data()).tagDefinitions[2].label, 'Interview führen');
  await page.getByLabel('Hintergrundfarbe von Tag 3').click();
  const picker = page.locator('.tag-color-picker').nth(2);
  assert.equal(await picker.locator('.color-swatch').count(), 26);
  assert.deepEqual(await picker.locator('.color-family-label').allTextContents(), ['Gelb', 'Orange', 'Rot', 'Grün', 'Blaugrün', 'Blau', 'Lila', 'Grau']);
  const paletteOverflow = await page.locator('#context-content').evaluate(node => node.scrollWidth - node.clientWidth);
  assert.ok(paletteOverflow <= 1, 'Expanded palette fits the narrow flyout');
  await picker.getByRole('button', { name: 'Blaugrün Stark', exact: true }).click();
  assert.equal((await data()).tagDefinitions[2].color, '#2c9f90');
});
