/* Real-browser coverage of the editable component library. */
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
      '/user-profile.js': ['user-profile.js', 'text/javascript'], '/app.js': ['app.js', 'text/javascript'], '/board-tools.js': ['board-tools.js', 'text/javascript'], '/uml-editor.js': ['uml-editor.js', 'text/javascript'],
      '/wireframe-library.js': ['wireframe-library.js', 'text/javascript'], '/assets/denkbrett-icon.svg': ['assets/denkbrett-icon.svg', 'image/svg+xml'] };
    if (!files[name]) { response.writeHead(404); response.end(); return; }
    const [file, type] = files[name]; let content = fs.readFileSync(path.join(root, file), 'utf8');
    if (file === 'app.js') content = content.replace('  features.setup();\n  init();',
      '  globalThis.testAPI = { state, wireframes, features, newBoard, validateBoard, render, beginTextEdit, finishTextEdit, setTool, saveNow, loadBoard }; features.setup(); init();');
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
  await reset();
});
afterEach(async () => { try { assert.deepEqual(errors, []); } finally { await context?.close(); } });
async function reset() {
  await page.evaluate(() => {
    const a = testAPI; a.finishTextEdit(true); a.state.board = a.newBoard('Wireframes'); a.state.boards = [a.state.board]; a.state.selection = [];
    a.state.undo = []; a.state.redo = []; a.state.view = { x: 0, y: 0, zoom: 1 }; a.state.contextFlyout = null; a.setTool('select'); a.render();
  });
}
async function choose(kind) {
  if (!await page.locator('#library-drawer').isVisible()) await page.locator('#library-button').click();
  await page.locator('#library-search').fill('');
  await page.locator('#library-categories button').filter({ hasText: /^Alle$/ }).click();
  const card = page.locator(`#library-list [data-wireframe-kind="${kind}"]`); await card.click();
}
async function place(kind, x = 500, y = 250, size = null) {
  await choose(kind); await page.mouse.move(x, y); await page.mouse.down();
  if (size) await page.mouse.move(x + size[0], y + size[1], { steps: 5 });
  await page.mouse.up(); return (await snapshot()).elements.at(-1);
}
async function commit(text = null) {
  const editor = page.locator('.inline-editor-input');
  if (await editor.count()) { if (text !== null) await editor.fill(text); await editor.press('Control+Enter'); }
}
async function snapshot() { return page.evaluate(() => ({ elements: structuredClone(testAPI.state.board.elements), selection: [...testAPI.state.selection], undo: testAPI.state.undo.length, editing: testAPI.state.editing?.path })); }
async function labelEdit(item, labelPath, value) {
  const group = page.locator(`.board-element[data-element-id="${item.id}"] [data-wireframe-label]`).filter({ has: page.locator('text') });
  const box = await group.evaluateAll((nodes, wanted) => {
    const node = nodes.find(n => n.dataset.wireframeLabel === JSON.stringify(wanted)), r = node.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, labelPath);
  await page.mouse.dblclick(box.x, box.y);
  assert.deepEqual((await snapshot()).editing, labelPath); await commit(value);
}
async function flyout(kind) { await page.locator(`.context-toolbar [data-flyout="${kind}"]`).click(); }

test('toolbar replaces templates with searchable and categorized real component previews', async () => {
  assert.equal(await page.locator('[data-panel="templates"]').count(), 0);
  await page.locator('#library-button').click();
  assert.equal(await page.locator('#library-list .library-card').count(), 47);
  assert.equal(await page.locator('#library-list .library-preview svg').count(), 47);
  await page.locator('#library-search').fill('button'); assert.equal(await page.locator('#library-list .library-card').count(), 5);
  await page.locator('#library-search').fill('');
  await page.locator('#library-categories button').filter({ hasText: /^Eingaben$/ }).click();
  assert.equal(await page.locator('#library-list .library-card').count(), 11);
  assert.equal(await page.locator('#library-list [data-wireframe-kind="text-input"]').count(), 1);
  await page.locator('#library-search').fill('existiert nicht'); assert.equal(await page.locator('#library-list .library-card').count(), 0);
});

test('W toggles wireframes, is documented and leaves text entry and browser shortcuts alone', async () => {
  assert.equal(await page.locator('#library-button').getAttribute('title'), 'Wireframebibliothek (W)');
  await page.keyboard.press('w');
  assert.equal(await page.locator('#library-drawer').isVisible(), true);
  assert.equal(await page.locator('#library-button').getAttribute('aria-expanded'), 'true');
  await page.locator('#library-search').press('w');
  assert.equal(await page.locator('#library-search').inputValue(), 'w');
  assert.equal(await page.locator('#library-drawer').isVisible(), true);
  await page.locator('#library-search').evaluate(n => n.blur());
  await page.keyboard.press('Shift+W');
  assert.equal(await page.locator('#library-drawer').isVisible(), false);
  const modifiers = await page.evaluate(() => ['ctrlKey', 'metaKey', 'altKey'].map(modifier => {
    let prevented = false;
    const handled = testAPI.features.key({ key:'w', [modifier]:true, preventDefault() { prevented = true; } });
    return { handled, prevented };
  }));
  assert.deepEqual(modifiers, Array.from({length:3}, () => ({handled:false, prevented:false})));
  await page.getByRole('button', {name:'Text (T)', exact:true}).click();
  await page.mouse.move(550, 350); await page.mouse.down();
  await page.mouse.move(750, 430, {steps:5}); await page.mouse.up();
  await page.locator('.inline-editor-input').fill('w');
  await page.locator('.inline-editor-input').press('w');
  assert.equal(await page.locator('.inline-editor-input').inputValue(), 'ww');
  assert.equal(await page.locator('#library-drawer').isVisible(), false);
  await commit();
  await page.locator('#board-options').click();
  await page.getByRole('button', {name:'Boardnamen bearbeiten', exact:true}).click();
  await page.locator('.board-name-input').fill('W');
  await page.locator('.board-name-input').press('w');
  assert.equal(await page.locator('.board-name-input').inputValue(), 'Ww');
  assert.equal(await page.locator('#library-drawer').isVisible(), false);
  await page.locator('.board-name-input').press('Enter');
  await page.getByRole('button', {name:'Tastenkürzel', exact:true}).click();
  assert.match(await page.locator('#content-fields').textContent(), /W · Wireframebibliothek/);
  await page.keyboard.press('w');
  assert.equal(await page.locator('#library-drawer').isVisible(), false);
});

test('every component can be chosen and placed by click, with its own editable model', async () => {
  const catalog = await page.evaluate(() => testAPI.wireframes.catalog.map(c => ({ id: c.id, w: c.w, h: c.h })));
  for (const config of catalog) {
    await reset(); const item = await place(config.id);
    assert.equal(item.wireframeKind, config.id); assert.equal(item.w, config.w); assert.equal(item.h, config.h); assert.equal(item.children, undefined);
    assert.deepEqual((await snapshot()).selection, [item.id]);
    assert.equal(await page.locator('#library-drawer').isVisible(), true);
    if (!['app-screen', 'tablet-screen', 'browser-window', 'container', 'keyboard', 'divider', 'loading'].includes(config.id)) {
      assert.equal(await page.locator('.inline-editor-input').isVisible(), true);
      const selected = await page.locator('.inline-editor-input').evaluate(n => n.selectionEnd - n.selectionStart === n.value.length); assert.equal(selected, true);
    }
    await commit();
  }
});

test('drag sizing, inline editing, resizing and colors update the selected button', async () => {
  let item = await place('button', 500, 250, [240, 80]); assert.equal(item.w, 240); assert.equal(item.h, 96);
  await commit('Anmelden'); item = (await snapshot()).elements[0]; assert.equal(item.text, 'Anmelden');
  const handle = await page.locator('#selection-ui [data-handle="se"]').boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2); await page.mouse.down();
  await page.mouse.move(handle.x + 82, handle.y + 42, { steps: 5 }); await page.mouse.up();
  let resized = (await snapshot()).elements[0]; assert.ok(resized.w > item.w); assert.ok(resized.h > item.h); assert.equal(resized.text, 'Anmelden');
  await flyout('color'); const swatch = page.locator('#context-content .color-swatch').nth(3);
  const paint = await swatch.evaluate(n => n.style.backgroundColor); await swatch.click();
  resized = (await snapshot()).elements[0]; assert.notEqual(resized.fill, item.fill);
  const rendered = await page.locator(`.board-element[data-element-id="${item.id}"] rect[rx="7"]`).evaluate(n => getComputedStyle(n).fill);
  assert.equal(rendered, paint);
  await page.locator('[data-flyout="color"]').click(); await labelEdit(resized, ['text'], 'Weiter');
  assert.equal((await snapshot()).elements[0].text, 'Weiter');
});

test('field labels, card actions, navigation entries and table cells edit independently', async () => {
  let item = await place('text-input'); await commit('mail@example.de');
  await labelEdit(item, ['label'], 'E-Mail'); item = (await snapshot()).elements[0]; assert.equal(item.label, 'E-Mail'); assert.equal(item.text, 'mail@example.de');
  await reset(); item = await place('card'); await commit('Projekt');
  await labelEdit(item, ['buttonText'], 'Öffnen'); item = (await snapshot()).elements[0]; assert.equal(item.title, 'Projekt'); assert.equal(item.buttonText, 'Öffnen');
  await reset(); item = await place('tabs'); await commit('Start');
  await labelEdit(item, ['items', 1], 'Termine'); item = (await snapshot()).elements[0]; assert.deepEqual(item.items, ['Start', 'Termine', 'Aktivität']);
  await reset(); item = await place('table'); await commit('Projekt');
  await labelEdit(item, ['cells', 1, 1], 'In Arbeit'); item = (await snapshot()).elements[0]; assert.equal(item.cells[0][0], 'Projekt'); assert.equal(item.cells[1][1], 'In Arbeit');
});

test('content properties support control state, accent color and custom list entries', async () => {
  await place('checkbox'); await commit('Ich stimme zu'); await flyout('content');
  await page.getByRole('checkbox', { name: 'Aktiviert', exact: true }).check();
  assert.equal((await snapshot()).elements[0].checked, true);
  await page.getByRole('group', { name: 'Akzentfarbe', exact: true }).getByRole('button', { name: 'Rot Stark', exact: true }).click();
  assert.equal((await snapshot()).elements[0].accent, '#dc6464');
  await reset(); await place('tabs'); await commit(); await flyout('content');
  const entries = page.getByLabel('Einträge (eine Zeile pro Eintrag)', { exact: true }); await entries.fill('Posteingang\nArchiv\nEntwürfe\nGesendet'); await entries.press('Tab');
  assert.deepEqual((await snapshot()).elements[0].items, ['Posteingang', 'Archiv', 'Entwürfe', 'Gesendet']);
  await page.getByLabel('Aktiver Eintrag', { exact: true }).fill('3'); await page.getByLabel('Aktiver Eintrag', { exact: true }).press('Tab');
  assert.equal((await snapshot()).elements[0].activeIndex, 2);
});

test('native library drag and drop places a component at the drop position', async () => {
  await page.locator('#library-button').click();
  const source = page.locator('#library-list [data-wireframe-kind="button"]');
  await source.dragTo(page.locator('#canvas'), { targetPosition: { x: 700, y: 300 } });
  await commit('Speichern'); const item = (await snapshot()).elements[0];
  assert.equal(item.wireframeKind, 'button'); assert.equal(item.text, 'Speichern'); assert.equal(item.w, 160); assert.ok(Math.abs(item.x - 700) <= 12);
  assert.equal(await page.locator('#library-drawer').isVisible(), true);
});

test('screen frames contain components, preserve JSON and local storage, and duplicate independently', async () => {
  const frame = await place('app-screen', 480, 150);
  const button = await place('button', 528, 600); await commit('Weiter');
  assert.equal((await snapshot()).elements[1].frameId, frame.id);
  await page.locator('#canvas').focus(); await page.keyboard.press('Control+d');
  let data = await snapshot(); assert.equal(data.elements.length, 3); assert.equal(data.elements[2].wireframeKind, 'button'); assert.equal(data.elements[2].text, 'Weiter');
  await labelEdit(data.elements[2], ['text'], 'Kopie');
  data = await snapshot(); assert.equal(data.elements[1].text, 'Weiter'); assert.equal(data.elements[2].text, 'Kopie');
  await page.evaluate(async () => {
    const a = testAPI, restored = a.validateBoard(JSON.parse(JSON.stringify(a.state.board)));
    if (restored.elements[1].frameId !== restored.elements[0].id) throw Error('Wireframe-Frame-Zuordnung verloren');
    a.state.board.view = { ...a.state.view }; await a.saveNow();
  });
  await page.reload(); await page.waitForFunction(() => window.testAPI?.state.board?.elements.length === 3);
  data = await snapshot(); assert.equal(data.elements[0].wireframeKind, 'app-screen'); assert.equal(data.elements[1].frameId, frame.id); assert.equal(data.elements[1].id, button.id); assert.equal(data.elements[2].text, 'Kopie');
  const surface = await page.evaluate(id => {
    const item = testAPI.state.board.elements.find(e => e.id === id), v = testAPI.state.view, r = document.querySelector('#canvas').getBoundingClientRect();
    return { x: r.x + v.x + (item.x + 12) * v.zoom, y: r.y + v.y + (item.y + 140) * v.zoom };
  }, frame.id);
  await page.mouse.click(surface.x, surface.y); assert.deepEqual((await snapshot()).selection, [frame.id]);
});

test('small viewports retain the library and leave room for placing and editing components', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { testAPI.state.view.zoom = .5; testAPI.render(); });
  await choose('text-input'); assert.equal(await page.locator('#library-drawer').isVisible(), true);
  const drawer = await page.locator('#library-drawer').boundingBox(); assert.ok(drawer.x + drawer.width < 230);
  await page.mouse.click(230, 200); await commit('Mobil');
  const item = (await snapshot()).elements[0]; assert.equal(item.wireframeKind, 'text-input'); assert.equal(item.text, 'Mobil');
  await labelEdit(item, ['label'], 'Name'); assert.equal((await snapshot()).elements[0].label, 'Name');
  assert.equal(await page.locator('#library-drawer').isVisible(), true);
  await page.locator('#close-library').click(); assert.equal(await page.locator('#library-drawer').isVisible(), false);
});

test('the library preserves filters and scroll through repeated placements and closes only on request', async () => {
  await page.locator('#library-button').click(); await page.locator('#library-search').fill('button');
  await page.locator('#library-list [data-wireframe-kind="button"]').click();
  await page.mouse.click(500, 250); await commit('Erster Button');
  assert.equal(await page.locator('#library-search').inputValue(), 'button');
  assert.equal(await page.locator('#library-button').getAttribute('aria-expanded'), 'true');
  await page.locator('#library-list [data-wireframe-kind="button-outline"]').click();
  await page.mouse.move(750, 250); await page.mouse.down(); await page.mouse.move(990, 322, { steps: 4 }); await page.mouse.up(); await commit('Zweiter Button');
  assert.equal((await snapshot()).elements.length, 2);
  await page.locator('#library-search').fill('');
  const card = page.locator('#library-list [data-wireframe-kind="dialog"]'); await card.scrollIntoViewIfNeeded();
  const scroll = await page.locator('#library-list').evaluate(n => n.scrollTop); assert.ok(scroll > 0);
  await card.click(); await page.mouse.click(850, 500); await commit('Dialog');
  assert.equal(await page.locator('#library-list').evaluate(n => n.scrollTop), scroll);
  assert.equal(await page.locator('#library-drawer').isVisible(), true);
  await page.locator('#close-library').click();
  assert.equal(await page.locator('#library-drawer').isVisible(), false); assert.equal(await page.locator('#library-button').getAttribute('aria-expanded'), 'false');
  await page.locator('#library-button').click(); assert.equal(await page.locator('#library-drawer').isVisible(), true);
  await page.locator('#library-button').click(); assert.equal(await page.locator('#library-drawer').isVisible(), false);
});

test('Further functions and shapes remain accessible beside an open wireframe library', async () => {
  assert.equal(await page.locator('.tool-rail [data-panel="layers"]').count(), 0);
  await page.locator('#library-button').click(); await page.getByRole('button', { name: 'Weitere Funktionen', exact: true }).click();
  const library = await page.locator('#library-drawer').boundingBox(), menu = await page.locator('#feature-panel').boundingBox();
  assert.ok(menu.x >= library.x + library.width + 10);
  assert.equal(await page.locator('#feature-title').textContent(), 'Weitere Funktionen');
  for (const name of ['Frames & Ebenen', 'Linien & Pfeile', 'Mehrere Haftnotizen erstellen']) assert.equal(await page.locator('#feature-panel').getByRole('button', { name, exact:true }).count(), 0);
  await page.locator('#close-feature').click();
  await page.getByRole('button', { name: 'Haftnotizen (N)', exact: true }).click();
  assert.equal(await page.locator('#library-drawer').isVisible(), true); assert.equal(await page.locator('#library-button').getAttribute('aria-expanded'), 'true');
  await page.getByRole('button', { name: 'Formen (S)', exact: true }).click();
  const shapes = await page.locator('#shape-popover').boundingBox(); assert.ok(shapes.x >= library.x + library.width + 10);
  assert.equal(await page.locator('#library-drawer').isVisible(), true);
});
