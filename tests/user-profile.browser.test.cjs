/* Local identity, user menu and sticky-note attribution through the real app. */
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
    if (name === 'app.js') content = content.replace('  features.setup();\n  init();', '  globalThis.testAPI = { state, userProfile, newBoard, render, beginTextEdit, finishTextEdit, markChanged, pushHistory, undo, redo, saveNow, validateBoard, updateSelected, setTool }; features.setup(); init();');
    const type = name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : name.endsWith('.svg') ? 'image/svg+xml' : 'text/html';
    response.writeHead(200, { 'Content-Type': type }); response.end(content);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); server?.closeAllConnections(); if (server) await new Promise(resolve => server.close(resolve)); });
beforeEach(async () => {
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); page = await context.newPage(); errors = [];
  page.on('pageerror', error => errors.push(error.message)); await page.goto(origin);
  await page.waitForFunction(() => window.testAPI?.state.user.ready && window.testAPI.state.board);
});
afterEach(async () => { try { assert.deepEqual(errors, []); } finally { await context?.close(); } });
async function name(value = 'Anna Muster') {
  await page.getByLabel('Dein Name', { exact: true }).fill(value); await page.locator('#profile-submit').click();
  await page.locator('#profile-dialog').waitFor({ state: 'hidden' });
}
async function menu() { await page.getByRole('button', { name: 'Nutzermenü', exact: true }).click(); }
async function changeName(value) { await menu(); await page.getByRole('button', { name: 'Namen ändern', exact: true }).click(); await name(value); }
async function toggle(enabled) {
  await menu(); await page.getByRole('switch', { name: 'Letzten Bearbeiter auf Haftnotizen anzeigen', exact: true }).setChecked(enabled);
  await page.waitForFunction(value => testAPI.state.user.showNoteEditors === value, enabled); await page.locator('#close-user-menu').click();
}
async function freshBoard() {
  await page.evaluate(() => {
    const a = testAPI; a.state.board = a.newBoard('Namenstest'); a.state.boards = [a.state.board]; a.state.selection = []; a.state.undo = []; a.state.redo = [];
    a.state.view = { x: 0, y: 0, zoom: 1 }; a.userProfile.resetTracking(); a.render();
  });
}
async function createNote(text = 'Eine Idee') {
  await page.getByRole('button', { name: 'Haftnotizen (N)', exact: true }).click();
  await page.mouse.move(500, 250); await page.mouse.down(); await page.mouse.move(692, 442, { steps: 5 }); await page.mouse.up();
  await page.locator('.inline-editor-input').fill(text); await page.locator('.inline-editor-input').press('Control+Enter');
}
async function note() { return page.evaluate(() => structuredClone(testAPI.state.board.elements.find(e => e.type === 'note-square'))); }
async function badge() { return page.locator('.note-editor').evaluate(n => n.firstChild.textContent); }

test('first use requires a nonempty name, saves it locally and does not ask again on reload', async () => {
  assert.equal(await page.locator('#profile-dialog').isVisible(), true);
  assert.equal(await page.getByLabel('Dein Name', { exact: true }).evaluate(n => n === document.activeElement), true);
  await page.keyboard.press('Escape'); assert.equal(await page.locator('#profile-dialog').isVisible(), true);
  await page.getByLabel('Dein Name', { exact: true }).fill('   '); await page.locator('#profile-submit').click();
  assert.match(await page.locator('#profile-error').textContent(), /Namen/);
  await name('  Anna   Muster  '); assert.equal(await page.locator('#privacy-button').textContent(), 'AM');
  await page.reload(); await page.waitForFunction(() => window.testAPI?.state.user.ready);
  assert.equal(await page.locator('#profile-dialog').isVisible(), false);
  assert.equal(await page.evaluate(() => testAPI.state.user.name), 'Anna Muster');
  await menu(); assert.equal(await page.locator('#user-name').textContent(), 'Anna Muster');
});

test('the user toggle displays note editors in #333 at the top right without shifting content and persists separately from board history', async () => {
  await name(); await freshBoard(); await createNote();
  assert.equal((await note()).lastEditedBy, 'Anna Muster'); assert.equal(await page.locator('.note-editor').count(), 0);
  const bodyBefore = await page.locator('.board-element .object-label').boundingBox();
  const history = await page.evaluate(() => testAPI.state.undo.length); await toggle(true);
  assert.equal(await badge(), 'Anna Muster'); assert.equal(await page.evaluate(() => testAPI.state.undo.length), history);
  const layout = await page.locator('.note-editor').evaluate(n => ({ fill: n.getAttribute('fill'), anchor: n.getAttribute('text-anchor'), x: +n.getAttribute('x'), y: +n.getAttribute('y'), rect: n.getBoundingClientRect().toJSON() }));
  const data = await note(); assert.equal(layout.fill, '#333'); assert.equal(layout.anchor, 'end'); assert.ok(layout.x >= data.w - 10); assert.ok(layout.y < data.h * .2);
  const body = await page.locator('.board-element .object-label').boundingBox(); assert.deepEqual(body, bodyBefore, 'Attribution must not shift the note content');
  await page.evaluate(async () => { testAPI.state.board.view = { ...testAPI.state.view }; await testAPI.saveNow(); });
  await page.reload(); await page.waitForFunction(() => window.testAPI?.state.user.ready);
  assert.equal(await badge(), 'Anna Muster'); await toggle(false); assert.equal(await page.locator('.note-editor').count(), 0);
  await page.reload(); await page.waitForFunction(() => window.testAPI?.state.user.ready); assert.equal(await page.locator('.note-editor').count(), 0);
});

test('renaming the local user affects subsequent note edits while cancellation and undo restore previous authors', async () => {
  await name(); await freshBoard();
  await page.getByRole('button', { name: 'Haftnotizen (N)', exact: true }).click();
  await page.mouse.move(500, 250); await page.mouse.down(); await page.mouse.move(692, 442, { steps: 4 }); await page.mouse.up();
  await page.locator('.inline-editor-input').fill('Verwerfen'); await page.locator('.inline-editor-input').press('Escape');
  assert.equal((await note()).text, ''); assert.equal((await note()).lastEditedBy, 'Anna Muster');
  await freshBoard(); await createNote(); await toggle(true);
  await changeName('Ben Beispiel'); assert.equal((await note()).lastEditedBy, 'Anna Muster'); assert.equal(await badge(), 'Anna Muster');
  await page.mouse.dblclick(588, 330); await page.locator('.inline-editor-input').fill('Verwerfen');
  assert.equal((await note()).lastEditedBy, 'Ben Beispiel'); await page.locator('.inline-editor-input').press('Escape');
  assert.equal((await note()).lastEditedBy, 'Anna Muster'); assert.equal(await badge(), 'Anna Muster');
  await page.mouse.dblclick(588, 330); await page.locator('.inline-editor-input').fill('Neue Idee'); await page.locator('.inline-editor-input').press('Control+Enter');
  assert.equal((await note()).lastEditedBy, 'Ben Beispiel'); assert.equal(await badge(), 'Ben Beispiel');
  await page.locator('#canvas').focus(); await page.keyboard.press('Control+z'); assert.equal((await note()).lastEditedBy, 'Anna Muster'); assert.equal((await note()).text, 'Eine Idee');
  await page.keyboard.press('Control+Shift+z'); assert.equal((await note()).lastEditedBy, 'Ben Beispiel'); assert.equal((await note()).text, 'Neue Idee');
});

test('selection, panning and visibility toggles preserve attribution while color and geometry changes update only edited notes', async () => {
  await name(); await freshBoard(); await createNote();
  await page.evaluate(() => {
    const a=testAPI, first=a.state.board.elements[0]; a.pushHistory(); a.state.board.elements.push({...first,id:'other',x:850}); a.markChanged(); a.render();
  });
  await changeName('Ben'); await toggle(true); await toggle(false); await toggle(true);
  await page.mouse.click(588, 330); await page.mouse.move(1100, 700); await page.mouse.down({ button: 'middle' }); await page.mouse.move(1120, 720); await page.mouse.up({ button: 'middle' });
  let authors = await page.evaluate(() => testAPI.state.board.elements.map(n => n.lastEditedBy)); assert.deepEqual(authors, ['Anna Muster', 'Anna Muster']);
  await page.locator('.context-toolbar [data-flyout="color"]').click(); await page.locator('#context-content .color-swatch').nth(8).click();
  authors = await page.evaluate(() => testAPI.state.board.elements.map(n => n.lastEditedBy)); assert.deepEqual(authors, ['Ben', 'Anna Muster']);
  const before = await note(); await page.locator('[data-flyout="color"]').click();
  const box = await page.locator('.board-element').first().boundingBox(); await page.mouse.move(box.x + 30, box.y + 30); await page.mouse.down(); await page.mouse.move(box.x + 78, box.y + 54, { steps: 4 }); await page.mouse.up();
  assert.notEqual((await note()).x, before.x); assert.equal((await note()).lastEditedBy, 'Ben');
});

test('old and imported notes retain known editor names without attributing unknown notes to the current user', async () => {
  await name(); await freshBoard();
  await page.evaluate(() => {
    const a=testAPI,b=a.newBoard('Import');b.elements=[{id:'one',type:'note-square',x:480,y:240,w:192,h:192,text:'Alt',lastEditedBy:'Clara'},{id:'two',type:'note-square',x:780,y:240,w:192,h:192,text:'Unbekannt'}];
    const imported=a.validateBoard(b);a.state.board=imported;a.state.boards=[imported];a.userProfile.resetTracking();a.render();a.markChanged();
  });
  await toggle(true); assert.equal(await page.locator('.note-editor').count(), 1); assert.equal(await badge(), 'Clara');
  await page.evaluate(() => { const a=testAPI;a.pushHistory();a.state.board.elements[1].text='Jetzt bearbeitet';a.markChanged();a.render(); });
  assert.equal(await page.locator('.note-editor').count(), 2);
  assert.deepEqual(await page.evaluate(() => testAPI.state.board.elements.map(n => n.lastEditedBy)), ['Clara', 'Anna Muster']);
});

test('the user menu stays accessible on small screens and long names remain inside sticky notes', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await name('Alexandra von einem langen Beispielnamen');
  assert.equal(await page.getByRole('button', { name: 'Nutzermenü', exact: true }).isVisible(), true);
  await menu(); const menuBox = await page.locator('#user-menu').boundingBox(); assert.ok(menuBox.x >= 0); assert.ok(menuBox.x + menuBox.width <= 390);
  await page.getByRole('switch', { name: 'Letzten Bearbeiter auf Haftnotizen anzeigen', exact: true }).check(); await page.waitForFunction(() => testAPI.state.user.showNoteEditors); await page.locator('#close-user-menu').click();
  await freshBoard(); await page.evaluate(() => { const a=testAPI;a.pushHistory();a.state.board.elements.push({id:'small',type:'note-square',x:100,y:240,w:96,h:96,text:'Idee'});a.markChanged();a.render(); });
  const rootBox = await page.locator('.board-element').boundingBox(), labelBox = await page.locator('.note-editor').boundingBox();
  assert.ok(labelBox.x >= rootBox.x - 1); assert.ok(labelBox.x + labelBox.width <= rootBox.x + rootBox.width + 1); assert.match(await badge(), /…$/);
  await menu(); await page.keyboard.press('Escape'); assert.equal(await page.locator('#user-menu').isVisible(), false);
});


test('author and tag overlays preserve text positions and the full inline editor height in both note formats', async () => {
  await name(); await freshBoard(); await createNote('Mehrzeilige\nIdee');
  for (const type of ['note-square', 'note']) for (const alignY of ['top', 'middle', 'bottom']) {
    await page.evaluate(({type, alignY}) => {
      const a = testAPI, item = a.state.board.elements[0];
      Object.assign(item, { type, w: type === 'note' ? 320 : 192, h: type === 'note' ? 180 : 192, alignY });
      delete item.tag; a.state.user.showNoteEditors = false; a.render();
    }, {type, alignY});
    const body = await page.locator('.board-element .object-label').innerHTML();
    for (const withLabels of [true, false]) {
      await page.evaluate(withLabels => {
        const a = testAPI, item = a.state.board.elements[0]; a.state.user.showNoteEditors = withLabels;
        if (withLabels) item.tag = { id: 'overlay', label: 'Idee', color: '#9370db' }; else delete item.tag;
        a.render();
      }, withLabels);
      assert.equal(await page.locator('.board-element .object-label').innerHTML(), body, `${type}/${alignY}`);
      await page.evaluate(() => testAPI.beginTextEdit(testAPI.state.board.elements[0]));
      const editor = await page.locator('.inline-editor').evaluate(node => ({ height: parseFloat(node.style.height), top: parseFloat(node.style.top) }));
      const value = await page.evaluate(() => ({ h: testAPI.state.board.elements[0].h, zoom: testAPI.state.view.zoom }));
      assert.equal(editor.height, value.h * value.zoom);
      await page.evaluate(() => testAPI.finishTextEdit(false));
    }
  }
});
