/* Table geometry, editing, history and persisted data through the real browser app. */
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
    if (name === 'app.js') content = content.replace('  features.setup();\n  init();', '  globalThis.testAPI = { state, newBoard, render, features, loadBoard, saveBoardDirect, saveNow, portableBoard, validateBoard, undo, redo }; features.setup(); init();');
    response.writeHead(200, { 'Content-Type': name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : name.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); response.end(content);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); server?.closeAllConnections(); if (server) await new Promise(resolve => server.close(resolve)); });
beforeEach(async () => {
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); page = await context.newPage(); errors = [];
  page.on('pageerror', error => errors.push(error.message)); await page.goto(origin);
  await page.waitForFunction(() => window.testAPI?.state.user.ready && testAPI.state.board);
  await page.locator('#profile-name').fill('Tabellentest'); await page.locator('#profile-submit').click();
  await page.locator('#profile-dialog').waitFor({ state: 'hidden' }); await seed();
});
afterEach(async () => { try { assert.deepEqual(errors, []); } finally { await context?.close(); } });
async function seed(extra = {}) {
  await page.evaluate(async extra => {
    const a = testAPI, board = a.newBoard('Tabellenbreiten');
    board.settings.snap = false;
    board.elements = [{ id: 'table', type: 'table', x: 220, y: 180, w: 600, h: 180, fill: '#fff', cells: [['Aufgabe', 'Person', 'Status'], ['Planen', 'Anna', 'Offen'], ['Bauen', 'Ben', 'Erledigt']], ...extra }];
    a.state.boards.push(board); await a.saveBoardDirect(board); a.loadBoard(board.id);
    a.state.view = { x: 30, y: 30, zoom: 1 }; a.state.selection = ['table']; a.render();
  }, extra);
}
const table = () => page.evaluate(() => structuredClone(testAPI.state.board.elements[0]));
async function content() {
  if (!await page.locator('[data-flyout="content"]').evaluate(node => node.getAttribute('aria-expanded') === 'true')) await page.locator('[data-flyout="content"]').click();
}
async function number(label, value) {
  await page.getByLabel(label, { exact: true }).fill(String(value)); await page.getByLabel(label, { exact: true }).press('Tab');
}
async function drag(column, dx, dy = 0, cancel = false) {
  const handle = page.locator(`[data-table-column="${column}"]`), box = await handle.boundingBox();
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(start.x, start.y); await page.mouse.down();
  await page.mouse.move(start.x + dx, start.y + dy, { steps: 6 });
  if (cancel) await page.locator('#canvas').dispatchEvent('pointercancel', { pointerId: 1, pointerType: 'mouse' });
  await page.mouse.up();
}

test('toolbar places wireframes under UML and table/task tools between drawing and frames', async () => {
  const tools=await page.locator('.tool-rail .tool-button').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label')));
  const uml=tools.indexOf('UML-Editor');
  assert.deepEqual(tools.slice(uml,uml+6),['UML-Editor','Wireframebibliothek (W)','Zeichnen (P)','Tabelle','Aufgabenkarte','Frames (F)']);
  await page.getByRole('button',{name:'Weitere Funktionen',exact:true}).click();
  assert.deepEqual(await page.locator('#feature-content .panel-card').allTextContents(),['▥Kanban','☷Zeitleiste']);
  await page.getByRole('button',{name:'Tabelle',exact:true}).click();
  assert.equal(await page.locator('#feature-panel').isVisible(),false);
  assert.equal(await page.getByRole('button',{name:'Tabelle',exact:true}).evaluate(node=>node.classList.contains('active')),true);
  await page.mouse.move(450,400);await page.mouse.down();await page.mouse.move(950,620,{steps:5});await page.mouse.up();
  assert.equal(await page.evaluate(()=>testAPI.state.board.elements.at(-1).type),'table');
  await page.getByRole('button',{name:'Aufgabenkarte',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Aufgabenkarte',exact:true}).evaluate(node=>node.classList.contains('active')),true);
  await page.mouse.move(550,150);await page.mouse.down();await page.mouse.move(850,350,{steps:5});await page.mouse.up();
  const task=await page.evaluate(()=>testAPI.state.board.elements.at(-1));
  assert.equal(task.type,'task');assert.equal(task.assignee,'');
});

test('task assignees edit on the card and in properties, preserve history and survive reload and JSON', async () => {
  await page.evaluate(()=>{const a=testAPI;a.state.board.elements=[];a.state.selection=[];a.render();});
  await page.getByRole('button',{name:'Aufgabenkarte',exact:true}).click();
  await page.mouse.move(450,250);await page.mouse.down();await page.mouse.move(810,490,{steps:5});await page.mouse.up();
  const card=page.locator('.board-element[data-type="task"]');
  assert.match(await card.textContent(),/Verantwortlich:/);
  await page.evaluate(()=>{const item=testAPI.state.board.elements[0];item.text='Freigabe einholen';item.due='2026-12-20';item.rotation=20;testAPI.state.view.zoom=.8;testAPI.render();});
  const editAssignee=async()=>{
    const point=await card.locator('[data-task-assignee] rect').evaluate(node=>{
      const box=node.getBBox(),point=new DOMPoint(box.x+box.width/2,box.y+box.height/2).matrixTransform(node.getScreenCTM());return{x:point.x,y:point.y};
    });
    await page.mouse.dblclick(point.x,point.y);
    assert.deepEqual(await page.evaluate(()=>testAPI.state.editing?.path),['assignee']);
  };
  await editAssignee();await page.getByRole('textbox',{name:'Verantwortlich',exact:true}).fill('Anna Müller');await page.keyboard.press('Control+Enter');
  assert.equal((await table()).assignee,'Anna Müller');assert.match(await card.textContent(),/Anna Müller/);
  assert.equal((await table()).text,'Freigabe einholen');assert.equal((await table()).due,'2026-12-20');
  await page.evaluate(()=>testAPI.undo());assert.equal((await table()).assignee,'');
  await page.evaluate(()=>testAPI.redo());assert.equal((await table()).assignee,'Anna Müller');
  await editAssignee();await page.getByRole('textbox',{name:'Verantwortlich',exact:true}).fill('Abgebrochen');await page.keyboard.press('Escape');
  assert.equal((await table()).assignee,'Anna Müller');
  await content();await page.getByRole('textbox',{name:'Verantwortlich',exact:true}).fill('Ben');await page.getByRole('textbox',{name:'Verantwortlich',exact:true}).press('Tab');
  assert.equal((await table()).assignee,'Ben');assert.match(await card.textContent(),/Ben/);
  await page.evaluate(async()=>{await testAPI.saveNow();});await page.reload();
  await page.waitForFunction(()=>window.testAPI?.state.board?.elements[0]?.assignee==='Ben');
  assert.match(await page.locator('.board-element[data-type="task"]').textContent(),/Verantwortlich:.*Ben/);
  const imported=await page.evaluate(()=>testAPI.validateBoard(testAPI.portableBoard(testAPI.state.board)).elements[0]);
  assert.equal(imported.assignee,'Ben');assert.equal(imported.text,'Freigabe einholen');assert.equal(imported.due,'2026-12-20');
});

test('dragging a column boundary changes neighboring widths in one undo step without moving the table', async () => {
  const before = await table();
  await drag(0, 80);
  let value = await table(); assert.deepEqual(value.columnWidths, [280, 120, 200]);
  assert.deepEqual([value.x, value.y, value.w, value.h], [220, 180, 600, before.h]);
  assert.equal(await page.evaluate(() => testAPI.state.undo.length), 1);
  await page.evaluate(() => testAPI.undo()); assert.equal((await table()).columnWidths, undefined);
  await page.evaluate(() => testAPI.redo()); assert.deepEqual((await table()).columnWidths, [280, 120, 200]);
  await drag(0, 700); value = await table();
  assert.ok(Math.abs(value.columnWidths[0] - 376) < .01); assert.equal(value.columnWidths[1], 24); assert.equal(value.w, 600);
});

test('cancelled column drags and clicking a divider preserve the exact data and undo history', async () => {
  const before = await table();
  await drag(0, 65, 0, true); assert.deepEqual(await table(), before);
  assert.equal(await page.evaluate(() => testAPI.state.undo.length), 0);
  await drag(1, 0); assert.deepEqual(await table(), before);
  assert.equal(await page.evaluate(() => testAPI.state.undo.length), 0);
});

test('column dragging follows the rotated local axis and whole-table resizing preserves the proportions', async () => {
  await seed({ columnWidths: [280, 120, 200], rotation: 35 });
  await page.evaluate(() => { testAPI.state.view = { x: 60, y: 60, zoom: .65 }; testAPI.render(); });
  const angle = 35 * Math.PI / 180;
  await drag(0, 40 * .65 * Math.cos(angle), 40 * .65 * Math.sin(angle));
  let value = await table();
  assert.ok(Math.abs(value.columnWidths[0] - 320) < 1);
  assert.ok(Math.abs(value.columnWidths[1] - 80) < 1);
  assert.equal(value.columnWidths[2], 200);
  await page.evaluate(() => { const item = testAPI.state.board.elements[0]; testAPI.features.setObjectDimension(item, 'w', 1200); testAPI.render(); });
  const widths = await page.locator('[data-element-id="table"] [data-table-row="0"]').evaluateAll(nodes => nodes.map(n => Number(n.getAttribute('width'))));
  assert.ok(Math.abs(widths[0] - 640) < 2); assert.ok(Math.abs(widths[1] - 160) < 2); assert.equal(widths[2], 400);
});

test('numeric widths, added columns and equal distribution preserve cells and actual geometry', async () => {
  await content(); await number('Breite Spalte 1 (px)', 320);
  let value = await table(); assert.equal(value.w, 720); assert.deepEqual(value.columnWidths, [320, 200, 200]);
  await number('Zeilen', 4); value = await table(); assert.deepEqual(value.columnWidths, [320, 200, 200]);
  assert.deepEqual(value.cells[3], ['', '', '']);
  await number('Spalten', 4); value = await table(); assert.deepEqual(value.columnWidths, [320, 200, 200, 240]);
  assert.equal(value.w, 960); assert.equal(value.cells[1][1], 'Anna');
  await number('Spalten', 3); value = await table(); assert.deepEqual(value.columnWidths, [320, 200, 200]);
  await page.getByRole('button', { name: 'Spalten gleichmäßig verteilen', exact: true }).click();
  value = await table(); assert.equal(value.columnWidths, undefined); assert.equal(value.w, 720);
  const widths = await page.locator('[data-element-id="table"] [data-table-row="0"]').evaluateAll(nodes => nodes.map(node => Number(node.getAttribute('width'))));
  assert.deepEqual(widths, [240, 240, 240]);
});

test('resized columns target the correct cell while zoomed and rotated', async () => {
  for (const [zoom, rotation] of [[1, 0], [.65, 35]]) {
    await seed({ columnWidths: [300, 100, 200], rotation });
    await page.evaluate(zoom => { testAPI.state.view = { x: 60, y: 60, zoom }; testAPI.render(); }, zoom);
    const point = await page.locator('[data-element-id="table"]').evaluate(node => {
      const row = testAPI.features.tableLayout(testAPI.state.board.elements[0]).rows[1];
      const p = new DOMPoint(350, row.y + row.height / 2).matrixTransform(node.getScreenCTM()); return { x: p.x, y: p.y };
    });
    await page.mouse.dblclick(point.x, point.y);
    assert.deepEqual(await page.evaluate(() => testAPI.state.editing?.path), ['cells', 1, 1]);
    const region = await page.evaluate(() => testAPI.state.editing.region); assert.equal(region.x, 300); assert.equal(region.w, 100);
    await page.locator('.inline-editor-input').fill('Geändert'); await page.keyboard.press('Control+Enter');
    assert.equal((await table()).cells[1][1], 'Geändert'); assert.equal((await table()).cells[1][2], 'Offen');
  }
});

async function editCell(row, col) {
  const point = await page.locator('[data-element-id="table"]').evaluate((node, { row, col }) => {
    const region = testAPI.features.tableCellRegion(testAPI.state.board.elements[0], row, col);
    const p = new DOMPoint(region.x + region.w / 2, region.y + region.h / 2).matrixTransform(node.getScreenCTM());
    return { x: p.x, y: p.y };
  }, { row, col });
  await page.mouse.dblclick(point.x, point.y);
  assert.deepEqual(await page.evaluate(() => testAPI.state.editing?.path), ['cells', row, col]);
}
const rowHeights = () => page.locator('[data-element-id="table"] [data-table-cell="0"]').evaluateAll(nodes => nodes.map(n => Number(n.getAttribute('height'))));

test('new tables start with single-line rows and use content height instead of the drawn height', async () => {
  await page.evaluate(() => { const a = testAPI; a.state.board.elements = []; a.state.selection = []; a.state.tool = 'structured:table'; a.render(); });
  const canvas = await page.locator('#canvas').boundingBox();
  await page.mouse.move(canvas.x + 180, canvas.y + 150); await page.mouse.down();
  await page.mouse.move(canvas.x + 780, canvas.y + 450, { steps: 6 }); await page.mouse.up();
  const value = await table(); assert.equal(value.type, 'table'); assert.equal(value.h, 108);
  assert.deepEqual(value.cells.slice(1), [['', '', ''], ['', '', '']]);
  const heights = await page.locator('.board-element [data-table-cell="0"]').evaluateAll(nodes => nodes.map(n => Number(n.getAttribute('height'))));
  assert.deepEqual(heights, [36, 36, 36]);
  assert.equal(await page.locator('[data-handle="n"], [data-handle="s"]').count(), 0);
});

test('a row grows while typing newlines, moves subsequent rows and shrinks again with undo preserving geometry', async () => {
  assert.deepEqual(await rowHeights(), [36, 36, 36]);
  await editCell(1, 0); await page.locator('.inline-editor-input').fill('Zeile eins\nZeile zwei\nZeile drei');
  assert.deepEqual(await rowHeights(), [36, 75, 36]); assert.equal((await table()).h, 147);
  assert.equal(await page.locator('[data-table-row="2"][data-table-cell="0"]').getAttribute('y'), '111');
  const editor = await page.locator('.inline-editor').evaluate(node => ({ height: node.clientHeight, textHeight: node.querySelector('textarea').scrollHeight, textBoxHeight: node.querySelector('textarea').clientHeight }));
  assert.ok(editor.height >= editor.textHeight); assert.ok(editor.textHeight <= editor.textBoxHeight + 1);
  assert.equal(await page.evaluate(() => testAPI.state.undo.length), 1);
  await page.keyboard.press('Control+Enter');
  assert.equal(await page.locator('[data-table-text-row="1"][data-table-text-cell="0"] tspan').count(), 3);
  await page.evaluate(() => testAPI.undo()); assert.deepEqual(await rowHeights(), [36, 36, 36]);
  await page.evaluate(() => testAPI.redo()); assert.deepEqual(await rowHeights(), [36, 75, 36]);
  await editCell(1, 0); await page.locator('.inline-editor-input').fill('Kurz');
  assert.deepEqual(await rowHeights(), [36, 36, 36]); await page.keyboard.press('Control+Enter');
});

test('wrapping including long words responds to column widths, and Escape restores live row growth', async () => {
  await editCell(1, 0); await page.locator('.inline-editor-input').fill('W'.repeat(70)); await page.keyboard.press('Control+Enter');
  const originalHeight = (await rowHeights())[1]; assert.ok(originalHeight > 36);
  await content(); await number('Breite Spalte 1 (px)', 80);
  const narrowHeight = (await rowHeights())[1]; assert.ok(narrowHeight > originalHeight);
  const rendered = await page.locator('[data-table-text-row="1"][data-table-text-cell="0"] tspan').evaluateAll(nodes => ({ text: nodes.map(n => n.textContent).join(''), widths: nodes.map(n => n.getComputedTextLength()) }));
  assert.equal(rendered.text, 'W'.repeat(70)); assert.ok(rendered.widths.every(width => width <= 60.1));
  await number('Breite Spalte 1 (px)', 450); assert.ok((await rowHeights())[1] < originalHeight);
  await page.keyboard.press('Escape');
  await page.evaluate(() => { testAPI.state.selection = ['table']; testAPI.render(); });
  const before = await table(), history = await page.evaluate(() => testAPI.state.undo.length);
  await editCell(2, 1); await page.locator('.inline-editor-input').fill('A\nB\nC\nD'); assert.ok((await rowHeights())[2] > 36);
  await page.keyboard.press('Escape'); assert.deepEqual(await table(), before);
  assert.equal(await page.evaluate(() => testAPI.state.undo.length), history);
});

test('variable row heights preserve targeting and content through rotated editing, reload and JSON import', async () => {
  await seed({ rotation: 30, columnWidths: [300, 100, 200], cells: [['Titel', 'Person', 'Status'], ['Erste\nZweite\nDritte', 'Anna', 'Offen'], ['Danach', 'Ben', 'Geplant']] });
  await page.evaluate(() => { testAPI.state.view = { x: 90, y: 70, zoom: .8 }; testAPI.render(); });
  await editCell(2, 1); await page.locator('.inline-editor-input').fill('Ole'); await page.keyboard.press('Control+Enter');
  assert.equal((await table()).cells[2][1], 'Ole'); assert.equal((await table()).cells[1][1], 'Anna');
  await page.evaluate(async () => { testAPI.state.board.view = { ...testAPI.state.view }; await testAPI.saveNow(); });
  const heights = await rowHeights();
  await page.reload(); await page.waitForFunction(() => window.testAPI?.state.board?.name === 'Tabellenbreiten');
  assert.deepEqual(await rowHeights(), heights);
  const imported = await page.evaluate(() => { const board = testAPI.portableBoard(testAPI.state.board); board.elements[0].h = 1; return testAPI.validateBoard(board).elements[0]; });
  assert.equal(imported.h, heights.reduce((sum, height) => sum + height, 0));
  assert.equal(imported.cells[1][0], 'Erste\nZweite\nDritte'); assert.equal(imported.cells[2][1], 'Ole');
});

test('the color flyout changes only table headers and keeps color and widths through reload and export/import', async () => {
  await drag(0, 80); await page.locator('[data-flyout="color"]').click();
  assert.equal(await page.locator('#context-flyout-title').textContent(), 'Spaltentitel-Hintergrund');
  await page.getByRole('button', { name: 'Blau Leicht', exact: true }).click();
  const checkColors = async () => {
    assert.deepEqual(await page.locator('[data-element-id="table"] [data-table-row="0"]').evaluateAll(nodes => nodes.map(n => n.getAttribute('fill'))), ['#dceaff', '#dceaff', '#dceaff']);
    assert.deepEqual(await page.locator('[data-element-id="table"] [data-table-row="1"]').evaluateAll(nodes => nodes.map(n => n.getAttribute('fill'))), ['#fff', '#fff', '#fff']);
  };
  await checkColors(); await page.evaluate(() => testAPI.undo()); assert.equal((await table()).headerFill, undefined);
  await page.evaluate(() => testAPI.redo()); await checkColors();
  await page.evaluate(async () => { testAPI.state.board.view = { ...testAPI.state.view }; await testAPI.saveNow(); });
  await page.reload(); await page.waitForFunction(() => window.testAPI?.state.board?.name === 'Tabellenbreiten');
  await checkColors(); assert.deepEqual((await table()).columnWidths, [280, 120, 200]);
  const imported = await page.evaluate(() => testAPI.validateBoard(testAPI.portableBoard(testAPI.state.board)).elements[0]);
  assert.deepEqual(imported.columnWidths, [280, 120, 200]); assert.equal(imported.headerFill, '#dceaff');
});

test('column controls respect object locks, and malformed imports are rejected', async () => {
  await page.evaluate(() => { testAPI.state.board.elements[0].locked = true; testAPI.render(); });
  assert.equal(await page.locator('[data-table-column]').count(), 0);
  await content(); assert.equal(await page.getByLabel('Breite Spalte 1 (px)', { exact: true }).isDisabled(), true);
  const before = await table();
  await page.getByLabel('Breite Spalte 1 (px)', { exact: true }).evaluate(input => { input.value = '999'; input.dispatchEvent(new Event('change')); });
  assert.deepEqual(await table(), before);
  const results = await page.evaluate(() => [[], [100], [100, 0, 200], [100, -1, 200], [100, '200', 200], [100, 1e8, 200]].map(columnWidths => {
    const board = testAPI.portableBoard(testAPI.state.board); board.elements[0].columnWidths = columnWidths;
    try { testAPI.validateBoard(board); return false; } catch { return true; }
  }));
  assert.deepEqual(results, Array(6).fill(true));
});
