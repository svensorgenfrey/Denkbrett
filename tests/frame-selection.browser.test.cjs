/* Browser regressions. Requires Playwright; optionally set CHROMIUM_PATH. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
let browser, page;
before(async () => {
  browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ['--no-sandbox'] });
  page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  await page.setContent(fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<link\b[^>]*>/g, ''));
  for (const name of ['styles.css', 'canvasboard.css']) await page.addStyleTag({ content: fs.readFileSync(path.join(root, name), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'user-profile.js'), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'uml-editor.js'), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'wireframe-library.js'), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'board-tools.js'), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'app.js'), 'utf8').replace('  features.setup();\n  init();',
    '  globalThis.testAPI = { state, newBoard, render, features, setTool, undo, redo }; features.setup();') });
});
after(async () => { await browser?.close(); });

const family = ['frame', 'inner', 'a', 'note', 'hidden', 'locked', 'free', 'bound'];
async function fixture(zoom = 1) {
  await page.evaluate(zoom => {
    const api = window.testAPI;
    api.state.board = api.newBoard('Frames'); api.state.boards = [api.state.board];
    api.state.view = { x: 0, y: 0, zoom }; api.state.selection = []; api.state.undo = []; api.state.redo = [];
    api.state.board.elements = [
      { id: 'frame', frameId: null, type: 'frame', x: 240, y: 240, w: 480, h: 288, text: 'Frame', fill: '#fff' },
      { id: 'inner', frameId: 'frame', type: 'frame', x: 480, y: 288, w: 192, h: 192, text: 'Innerer Frame', fill: '#fff' },
      { id: 'a', frameId: 'frame', type: 'rect', x: 288, y: 288, w: 96, h: 72, text: 'Form', fontSize: 14, fill: '#dce9fc' },
      { id: 'note', frameId: 'inner', type: 'note-square', x: 504, y: 312, w: 96, h: 96, text: 'Notiz', fontSize: 18, fill: '#fff0aa' },
      { id: 'hidden', frameId: 'frame', type: 'rect', x: 288, y: 432, w: 72, h: 48, hidden: true, fill: '#fff' },
      { id: 'locked', frameId: 'frame', type: 'rect', x: 408, y: 432, w: 48, h: 48, locked: true, fill: '#cfebdd' },
      { id: 'free', frameId: 'frame', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromPoint: { x: 288, y: 408 }, toPoint: { x: 432, y: 408 }, arrow: true },
      { id: 'bound', frameId: 'frame', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: 'a', toId: 'note', fromSide: 'right', toSide: 'left', arrow: true },
      { id: 'outside', frameId: null, type: 'rect', x: 1100, y: 700, w: 96, h: 96, fill: '#fff' }
    ];
    api.setTool('select'); api.render();
  }, zoom);
}
async function state() {
  return page.evaluate(() => ({ selection: [...testAPI.state.selection], elements: structuredClone(testAPI.state.board.elements), view: { ...testAPI.state.view } }));
}
async function drag(from, to) {
  const zoom = await page.evaluate(() => testAPI.state.view.zoom);
  await page.mouse.move(from.x * zoom, from.y * zoom); await page.mouse.down();
  await page.mouse.move(to.x * zoom, to.y * zoom, { steps: 8 }); await page.mouse.up();
}
async function enclose() {
  await drag({ x: 216, y: 216 }, { x: 744, y: 552 });
  assert.deepEqual(new Set((await state()).selection), new Set(family));
}
function close(actual, expected, message = '') { assert.ok(Math.abs(actual - expected) < 1e-7, `${message}: ${actual} vs ${expected}`); }

test('border and free-background clicks select only the frame; its resize handles leave contents unchanged', async () => {
  for (const point of [{ x: 240, y: 500 }, { x: 690, y: 500 }, { x: 260, y: 214 }]) {
    await fixture(); const before = await state();
    await page.mouse.click(point.x, point.y);
    assert.deepEqual((await state()).selection, ['frame']);
    assert.equal(await page.locator('#selection-ui [data-handle="e"]').count(), 1);
    await drag({ x: 720, y: 384 }, { x: 816, y: 384 });
    const after = await state();
    assert.deepEqual(after.selection, ['frame']);
    assert.equal(after.elements[0].w, 576); assert.equal(after.elements[0].h, 288);
    assert.deepEqual(after.elements.slice(1), before.elements.slice(1));
    await page.locator('#undo-button').click(); assert.equal((await state()).elements[0].w, 480);
    await page.locator('#redo-button').click(); assert.equal((await state()).elements[0].w, 576);
  }
});
test('direct frame selection moves and duplicates only the frame; deleting it preserves its contents', async () => {
  await fixture(); const before = await state();
  await page.mouse.click(240, 500);
  await drag({ x: 690, y: 500 }, { x: 714, y: 524 });
  let after = await state();
  assert.equal(after.elements[0].x, 264); assert.equal(after.elements[0].y, 264);
  assert.deepEqual(after.elements.slice(1), before.elements.slice(1));
  await page.keyboard.press('Control+d'); after = await state();
  assert.equal(after.elements.length, before.elements.length + 1);
  assert.equal(after.selection.length, 1); assert.equal(after.elements.at(-1).type, 'frame');
  await page.keyboard.press('Control+c'); await page.keyboard.press('Control+v');
  after = await state(); assert.equal(after.elements.length, before.elements.length + 2); assert.equal(after.selection.length, 1);
  await fixture(); await page.mouse.click(240, 500); await page.keyboard.press('Delete');
  after = await state(); assert.equal(after.elements.length, before.elements.length - 1);
  assert.ok(after.elements.some(e => e.id === 'note')); assert.equal(after.elements.find(e => e.id === 'a').frameId, null);
  await page.locator('#undo-button').click(); assert.deepEqual((await state()).elements, before.elements);
});
test('an enclosing selection moves every descendant and free arrow with one shared grid translation', async () => {
  await fixture(); const before = await state(); await enclose();
  await drag({ x: 330, y: 320 }, { x: 367, y: 338 });
  const after = await state(); assert.deepEqual(new Set(after.selection), new Set(family));
  for (const item of before.elements) {
    const next = after.elements.find(e => e.id === item.id);
    if (!family.includes(item.id) || item.type === 'connector') continue;
    close(next.x, item.x + 48, item.id); close(next.y, item.y + 24, item.id);
  }
  assert.equal(after.elements.find(e => e.id === 'free').fromPoint.x, 336);
  assert.equal(after.elements.find(e => e.id === 'free').fromPoint.y, 432);
  assert.deepEqual(after.elements.at(-1), before.elements.at(-1));
});
test('enclosing selection duplicates complete nested families with their connection bindings', async () => {
  await fixture(); const before = await state(); await enclose(); await page.keyboard.press('Control+d');
  const after = await state(), copies = after.elements.slice(before.elements.length);
  assert.equal(copies.length, family.length); assert.equal(after.selection.length, family.length);
  assert.deepEqual(after.elements.slice(0, before.elements.length), before.elements);
  const outer = copies.find(e => e.type === 'frame' && e.text === 'Frame'), inner = copies.find(e => e.type === 'frame' && e.text === 'Innerer Frame');
  assert.equal(inner.frameId, outer.id);
  assert.equal(copies.find(e => e.type === 'note-square').frameId, inner.id);
  const connection = copies.find(e => e.type === 'connector' && e.fromId);
  assert.equal(connection.fromId, copies.find(e => e.text === 'Form').id);
  assert.equal(connection.toId, copies.find(e => e.type === 'note-square').id);
});
test('all group corners scale frames, children and free endpoints proportionally on the grid, without Shift', async () => {
  for (const zoom of [.5, 1]) for (const handle of ['nw', 'ne', 'se', 'sw']) {
    await fixture(zoom); const before = await state(); await enclose();
    const east = handle.includes('e'), south = handle.includes('s');
    const anchor = { x: east ? 240 : 720, y: south ? 240 : 528 };
    const from = { x: east ? 720 : 240, y: south ? 528 : 240 };
    const to = { x: anchor.x + (from.x - anchor.x) * 1.5 + 7, y: anchor.y + (from.y - anchor.y) * 1.5 - 11 };
    await drag(from, to); const after = await state();
    assert.deepEqual(new Set(after.selection), new Set(family));
    for (const item of before.elements.filter(e => family.includes(e.id))) {
      const next = after.elements.find(e => e.id === item.id);
      if (item.type === 'connector') {
        for (const end of ['from', 'to']) if (item[`${end}Point`]) {
          close(next[`${end}Point`].x, anchor.x + (item[`${end}Point`].x - anchor.x) * 1.5, `${handle} arrow x`);
          close(next[`${end}Point`].y, anchor.y + (item[`${end}Point`].y - anchor.y) * 1.5, `${handle} arrow y`);
        }
      } else {
        close(next.x, anchor.x + (item.x - anchor.x) * 1.5, `${handle} ${item.id} x`);
        close(next.y, anchor.y + (item.y - anchor.y) * 1.5, `${handle} ${item.id} y`);
        close(next.w, item.w * 1.5, `${handle} ${item.id} width`); close(next.h, item.h * 1.5, `${handle} ${item.id} height`);
        if (item.fontSize) close(next.fontSize, item.fontSize * 1.5, 'font size');
      }
    }
    const frame = after.elements[0]; close(frame.w % 24, 0); close(frame.h % 24, 0); close(frame.x % 24, 0); close(frame.y % 24, 0);
    assert.deepEqual(after.elements.at(-1), before.elements.at(-1));
    await page.locator('#undo-button').click(); assert.deepEqual((await state()).elements, before.elements);
    await page.locator('#redo-button').click(); assert.deepEqual((await state()).elements, after.elements);
  }
});
test('clicking the frame after a complete selection returns to frame-only selection', async () => {
  await fixture(); await enclose(); await page.mouse.click(240, 500);
  assert.deepEqual((await state()).selection, ['frame']);
  assert.equal(await page.locator('#selection-ui [data-handle="e"]').count(), 1);
});
test('a rectangle inside a frame selects only the enclosed objects', async () => {
  await fixture(); await drag({ x: 264, y: 264 }, { x: 408, y: 384 });
  assert.deepEqual((await state()).selection, ['a']);
});
test('shrinking only the frame preserves object geometry and releases contents now outside its bounds', async () => {
  await fixture(); const before = await state(); await page.mouse.click(240, 500);
  await drag({ x: 720, y: 384 }, { x: 432, y: 384 });
  const after = await state(); assert.equal(after.elements[0].w, 192);
  for (const item of before.elements.slice(1)) {
    const next = after.elements.find(e => e.id === item.id);
    for (const key of ['x', 'y', 'w', 'h', 'fontSize']) assert.equal(next[key], item[key], `${item.id} ${key}`);
  }
  assert.equal(after.elements.find(e => e.id === 'inner').frameId, null);
  assert.equal(after.elements.find(e => e.id === 'note').frameId, 'inner');
  assert.equal(after.elements.find(e => e.id === 'a').frameId, 'frame');
  await page.mouse.click(1000, 900);
  await drag({ x: 216, y: 216 }, { x: 456, y: 552 });
  assert.ok(!(await state()).selection.includes('inner'));
});

test('holding Alt draws a 16:9 frame in every direction and keeps it through undo/redo', async () => {
  for (const snap of [false, true]) for (const [dx, dy] of [[288, 96], [-288, 96], [144, -216], [-144, -216]]) {
    await page.evaluate(snap => {
      const a = testAPI; a.state.board = a.newBoard('16:9'); a.state.boards = [a.state.board]; a.state.board.settings.snap = snap;
      a.state.view = { x: 0, y: 0, zoom: 1 }; a.state.selection = []; a.state.undo = []; a.state.redo = [];
      a.setTool('frame'); a.render();
    }, snap);
    await page.keyboard.down('Alt');
    try { await page.mouse.move(600, 400); await page.mouse.down(); await page.mouse.move(600 + dx, 400 + dy, { steps: 6 }); await page.mouse.up(); }
    finally { await page.keyboard.up('Alt'); }
    const frame = (await state()).elements[0]; close(frame.w / frame.h, 16 / 9);
    assert.equal(await page.locator('.inline-editor').count(), 0);
    await page.locator('#undo-button').click(); assert.equal((await state()).elements.length, 0);
    await page.locator('#redo-button').click(); close((await state()).elements[0].w / (await state()).elements[0].h, 16 / 9);
  }
});

test('Alt constrains single-frame resize handles to 16:9 without moving their contents', async () => {
  for (const handle of ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']) {
    await fixture(.8);
    await page.evaluate(() => { testAPI.state.selection = ['frame']; testAPI.render(); });
    const before = await state(), box = await page.locator(`#selection-ui [data-handle="${handle}"]`).boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.keyboard.down('Alt');
    try { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + (handle.includes('w') ? -60 : 60), y + (handle.includes('n') ? -40 : 40), { steps: 6 }); await page.mouse.up(); }
    finally { await page.keyboard.up('Alt'); }
    const after = await state(), frame = after.elements[0]; close(frame.w / frame.h, 16 / 9, handle);
    for (const original of before.elements.slice(1)) {
      const current = after.elements.find(item => item.id === original.id);
      for (const key of ['x', 'y', 'w', 'h']) assert.equal(current[key], original[key], `${handle}/${original.id}/${key}`);
    }
    await page.locator('#undo-button').click(); assert.deepEqual((await state()).elements, before.elements);
    await page.locator('#redo-button').click(); close((await state()).elements[0].w / (await state()).elements[0].h, 16 / 9);
  }
});
