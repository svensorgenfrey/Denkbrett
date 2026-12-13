/* Real SVG-to-PNG rendering. Only the native filesystem picker is simulated. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const files = new Set(['index.html', 'app.js', 'board-tools.js', 'wireframe-library.js', 'uml-editor.js', 'user-profile.js', 'styles.css', 'canvasboard.css', 'assets/denkbrett-icon.svg']);
let server, browser, origin;
before(async () => {
  server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const name = pathname.replace(/^\/denkbrett\//, '') || 'index.html';
    if (!pathname.startsWith('/denkbrett/') || !files.has(name)) { response.writeHead(404); response.end(); return; }
    const type = name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : name.endsWith('.svg') ? 'image/svg+xml' : 'text/html';
    response.writeHead(200, { 'Content-Type': type }); response.end(fs.readFileSync(path.join(root, name)));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}/denkbrett/`;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); server?.closeAllConnections(); if (server) await new Promise(resolve => server.close(resolve)); });
async function fixture(mode, run, { rotation = 0, zoom = .8, locked = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, acceptDownloads: true, deviceScaleFactor: 2 });
  const page = await context.newPage(), requests = [], errors = [], dialogs = [], downloads = [];
  page.on('request', request => requests.push(request.url()));
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', async dialog => { dialogs.push(dialog.message()); await dialog.dismiss(); });
  page.on('download', download => downloads.push(download.suggestedFilename()));
  try {
    await page.goto(mode === 'file' ? pathToFileURL(path.join(root, 'index.html')).href : origin);
    await page.locator('#profile-dialog[open]').waitFor(); await page.locator('#profile-name').fill('PNG-Test');
    await page.locator('#profile-submit').click(); await page.locator('#profile-dialog').waitFor({ state: 'hidden' });
    const image = await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 4;
      const c = canvas.getContext('2d'); c.fillStyle = '#00bcd4'; c.fillRect(0, 0, 4, 4); return canvas.toDataURL();
    });
    const board = {
      name: 'PNG-Test', view: { x: 30, y: 30, zoom }, settings: { grid: 'dots', snap: false },
      layers: [{ id: 'default', name: 'Inhalte', visible: true, locked: false }, { id: 'invisible', name: 'Unsichtbar', visible: false, locked: false }],
      elements: [
        { id: 'frame', frameId: null, type: 'frame', x: 200, y: 200, w: 600, h: 400, text: 'Produkt & Strategie', fill: '#ffffff', stroke: '#111111', strokeWidth: 2, locked },
        { id: 'inner', frameId: 'frame', type: 'frame', x: 520, y: 240, w: 220, h: 210, text: 'Teilframe', fill: '#ddeeff' },
        { id: 'nested', frameId: 'inner', type: 'rect', x: 560, y: 300, w: 80, h: 60, fill: '#00ff00' },
        { id: 'red', frameId: 'frame', type: 'rect', x: 240, y: 240, w: 100, h: 70, fill: '#ff0000', locked: true },
        { id: 'hidden', frameId: 'frame', type: 'rect', x: 240, y: 440, w: 80, h: 60, fill: '#ff00ff', hidden: true },
        { id: 'layer-hidden', frameId: 'frame', layerId: 'invisible', type: 'rect', x: 340, y: 440, w: 80, h: 60, fill: '#ff00ff' },
        { id: 'group', frameId: 'frame', type: 'group', x: 340, y: 300, w: 140, h: 90, baseW: 70, baseH: 45, fill: 'transparent', children: [
          { id: 'group-child', type: 'rect', x: 0, y: 0, w: 70, h: 45, fill: '#ffff00' }
        ] },
        { id: 'image', frameId: 'frame', type: 'image', x: 440, y: 450, w: 60, h: 60, src: image },
        { id: 'arrow', frameId: 'frame', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromPoint: { x: 260, y: 400 }, toPoint: { x: 440, y: 400 }, stroke: '#123456', strokeWidth: 4, arrow: true },
        { id: 'note', frameId: 'frame', type: 'note-square', x: 520, y: 480, w: 96, h: 96, text: 'Idee', fontSize: 20, fill: '#fff2b7', tag: { id: 'sketch', label: 'Skizze', color: '#9370db' } },
        { id: 'outside', frameId: null, type: 'rect', x: 740, y: 500, w: 100, h: 60, fill: '#ff00ff' }
      ]
    };
    if (rotation) {
      const angle = rotation * Math.PI / 180, rotate = p => ({ x: 500 + Math.cos(angle) * (p.x - 500) - Math.sin(angle) * (p.y - 400), y: 400 + Math.sin(angle) * (p.x - 500) + Math.cos(angle) * (p.y - 400) });
      board.elements[0].rotation = rotation;
      for (const item of board.elements.slice(1).filter(item => item.frameId)) {
        if (item.type === 'connector') { item.fromPoint = rotate(item.fromPoint); item.toPoint = rotate(item.toPoint); }
        else { const center = rotate({ x: item.x + item.w / 2, y: item.y + item.h / 2 }); item.x = center.x - item.w / 2; item.y = center.y - item.h / 2; item.rotation = rotation; }
      }
    }
    await page.locator('#file-input').setInputFiles({ name: 'frames.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(board)) });
    await page.waitForFunction(() => document.querySelector('#board-title').textContent === 'PNG-Test');
    const frame = page.locator('.board-element[data-type="frame"]').first();
    await frame.locator('[data-frame-title]').click();
    await page.getByRole('button', { name: 'Frame als PNG speichern', exact: true }).waitFor();
    await page.evaluate(() => document.querySelector('#toast-stack').replaceChildren());
    await run({ page, dialogs, downloads });
    assert.deepEqual(errors, []); assert.deepEqual(dialogs, []);
    assert.equal(await page.locator('dialog[open]').count(), 0);
    for (const url of requests) {
      if (url.startsWith('blob:') || url.startsWith('data:')) continue;
      const parsed = new URL(url);
      if (mode === 'file') { assert.equal(parsed.protocol, 'file:'); assert.ok(files.has(path.relative(root, decodeURIComponent(parsed.pathname))), url); }
      else { assert.equal(parsed.origin, new URL(origin).origin); assert.ok(files.has(parsed.pathname.replace(/^\/denkbrett\//, '') || 'index.html'), url); }
    }
  } finally { await context.close(); }
}
async function picker(page, behavior = 'save') {
  await page.evaluate(behavior => {
    window.pickerCalls = 0; window.writeClosed = false; window.writeAborted = false; window.savedPng = null;
    window.showSaveFilePicker = async options => {
      window.pickerCalls++; window.pickerOptions = options; window.pickerActivated = navigator.userActivation.isActive;
      if (behavior === 'cancel') throw new DOMException('Abgebrochen', 'AbortError');
      return { createWritable: async () => ({
        write: async blob => { if (behavior === 'error') throw new Error('Datenträger voll'); window.savedPng = blob; },
        close: async () => { window.writeClosed = true; }, abort: async () => { window.writeAborted = true; }
      }) };
    };
  }, behavior);
}
async function pixels(page, key = 'savedPng') {
  return page.evaluate(async key => {
    const blob = window[key], image = await createImageBitmap(blob), canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height; const c = canvas.getContext('2d'); c.drawImage(image, 0, 0); image.close();
    const points = [[10, 390], [60, 60], [160, 120], [260, 270], [400, 130], [100, 200], [60, 260], [160, 260], [560, 320]];
    const note = c.getImageData(320, 280, 96, 96).data; let noteInk = 0, noteTag = 0;
    for (let i = 0; i < note.length; i += 4) {
      if (note[i] < 100 && note[i + 1] < 100 && note[i + 2] < 100 && note[i + 3] === 255) noteInk++;
      if (note[i] === 147 && note[i + 1] === 112 && note[i + 2] === 219) noteTag++;
    }
    return { noteInk, noteTag, type: blob.type, signature: [...new Uint8Array(await blob.arrayBuffer()).slice(0, 8)], width: canvas.width, height: canvas.height,
      colors: points.map(([x, y]) => [...c.getImageData(x, y, 1, 1).data]) };
  }, key);
}
function assertPng(value) {
  assert.equal(value.type, 'image/png'); assert.deepEqual(value.signature, [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual([value.width, value.height], [600, 400]);
  assert.ok(value.noteInk > 30, 'Sticky-note text must be rendered');
  assert.ok(value.noteTag > 100, 'Sticky-note tag color must be rendered');
  assert.deepEqual(value.colors, [
    [255, 255, 255, 255], [255, 0, 0, 255], [255, 255, 0, 255], [0, 188, 212, 255], [0, 255, 0, 255],
    [18, 52, 86, 255], [255, 255, 255, 255], [255, 255, 255, 255], [255, 255, 255, 255]
  ]);
}
for (const mode of ['file', 'http']) {
  test(`${mode}: frame PNG contains descendants, groups, images and arrows at frame resolution`, async () => fixture(mode, async ({ page, downloads }) => {
    await picker(page); await page.getByRole('button', { name: 'Frame als PNG speichern', exact: true }).click();
    await page.waitForFunction(() => window.writeClosed);
    assertPng(await pixels(page));
    const call = await page.evaluate(() => ({ calls: pickerCalls, activated: pickerActivated, options: pickerOptions }));
    assert.equal(call.calls, 1); assert.equal(call.activated, true);
    assert.equal(call.options.suggestedName, 'produkt-strategie.png');
    assert.deepEqual(call.options.types, [{ description: 'Frame als PNG speichern', accept: { 'image/png': ['.png'] } }]);
    assert.equal(call.options.excludeAcceptAllOption, true);
    assert.deepEqual(downloads, []); assert.equal(await page.locator('#toast-stack').textContent(), '');
  }, { locked: true }));
}

test('rotated frames export in their own coordinates independently of viewport zoom', async () => fixture('http', async ({ page }) => {
  await picker(page); await page.getByRole('button', { name: 'Frame als PNG speichern', exact: true }).click();
  await page.waitForFunction(() => window.writeClosed); assertPng(await pixels(page));
}, { rotation: 90, zoom: .5 }));

test('cancelling the save picker is silent and leaves the board and selection unchanged', async () => fixture('http', async ({ page, downloads }) => {
  const before = await page.locator('#canvas').innerHTML();
  await picker(page, 'cancel'); await page.getByRole('button', { name: 'Frame als PNG speichern', exact: true }).click();
  await page.waitForFunction(() => window.pickerCalls === 1 && !document.querySelector('[data-export-frame]').disabled);
  assert.equal(await page.locator('#canvas').innerHTML(), before);
  assert.equal(await page.evaluate(() => window.savedPng), null); assert.deepEqual(downloads, []);
  assert.equal(await page.locator('#toast-stack').textContent(), '');
}));

test('write failures abort the writable file and allow retry without another app dialog', async () => fixture('http', async ({ page }) => {
  await picker(page, 'error'); await page.getByRole('button', { name: 'Frame als PNG speichern', exact: true }).click();
  await page.waitForFunction(() => window.writeAborted);
  assert.match(await page.locator('#toast-stack').textContent(), /PNG-Export fehlgeschlagen: Datenträger voll/);
  assert.equal(await page.getByRole('button', { name: 'Frame als PNG speichern', exact: true }).isEnabled(), true);
  await picker(page); await page.getByRole('button', { name: 'Frame als PNG speichern', exact: true }).click();
  await page.waitForFunction(() => window.writeClosed); assertPng(await pixels(page));
}));

test('browsers without a save picker download the same PNG without extra dialogs', async () => fixture('file', async ({ page }) => {
  await page.evaluate(() => {
    delete window.showSaveFilePicker;
    const create = URL.createObjectURL;
    URL.createObjectURL = function (blob) { if (blob.type === 'image/png') window.downloadedPng = blob; return create.call(this, blob); };
  });
  const downloaded = page.waitForEvent('download'); await page.getByRole('button', { name: 'Frame als PNG speichern', exact: true }).click();
  assert.equal((await downloaded).suggestedFilename(), 'produkt-strategie.png'); assertPng(await pixels(page, 'downloadedPng'));
}));


test('export is offered only for a single frame and cannot open multiple pending pickers', async () => fixture('http', async ({ page }) => {
  const button = page.locator('[data-export-frame]');
  await page.locator('.board-element[data-type="rect"]').first().click();
  assert.equal(await button.isVisible(), false);
  const title = page.locator('.board-element[data-type="frame"]').first().locator('[data-frame-title]');
  await title.click(); assert.equal(await button.isVisible(), true);
  await page.locator('.board-element[data-type="frame"]').nth(1).locator('[data-frame-title]').click({ modifiers: ['Shift'] });
  assert.equal(await button.isVisible(), false);
  await title.click(); assert.equal(await button.isVisible(), true);
  await page.evaluate(() => {
    window.pickerCalls = 0;
    window.showSaveFilePicker = () => { window.pickerCalls++; return new Promise((resolve, reject) => { window.cancelPicker = () => reject(new DOMException('Abgebrochen', 'AbortError')); }); };
  });
  await button.click(); assert.equal(await button.isDisabled(), true);
  await button.dispatchEvent('click'); assert.equal(await page.evaluate(() => window.pickerCalls), 1);
  await page.evaluate(() => window.cancelPicker());
  await page.waitForFunction(() => !document.querySelector('[data-export-frame]').disabled);
  assert.equal(await page.locator('#toast-stack').textContent(), '');
}));

for (const mode of ['file', 'http']) {
  test(`${mode}: whole-board PNG includes all visible content, external frame objects and titles`, async () => fixture(mode, async ({ page, downloads }) => {
    await picker(page);
    await page.evaluate(() => {
      const create = URL.createObjectURL;
      URL.createObjectURL = function (blob) { if (blob.type.startsWith('image/svg+xml')) window.pngSvg = blob.text(); return create.call(this, blob); };
    });
    await page.locator('#board-options').click();
    await page.getByRole('button', { name: 'Board als PNG speichern', exact: true }).click();
    await page.waitForFunction(() => window.writeClosed);
    const result = await page.evaluate(async () => {
      const image = await createImageBitmap(window.savedPng), canvas = document.createElement('canvas');
      canvas.width = image.width; canvas.height = image.height; const c = canvas.getContext('2d'); c.drawImage(image, 0, 0); image.close();
      const source = new DOMParser().parseFromString(await window.pngSvg, 'image/svg+xml'), box = source.documentElement.viewBox.baseVal;
      const point = (x, y) => [Math.round((x - box.x) * canvas.width / box.width), Math.round((y - box.y) * canvas.height / box.height)];
      const color = (x, y) => [...c.getImageData(...point(x, y), 1, 1).data];
      const [x, y] = point(210, 160), title = c.getImageData(x, y, 190, 30).data; let ink = 0;
      for (let i = 0; i < title.length; i += 4) if (title[i] < 200 && title[i + 1] < 200 && title[i + 2] < 200) ink++;
      return { width: canvas.width, height: canvas.height, colors: [[260, 260], [360, 320], [460, 470], [600, 330], [300, 400], [770, 530], [260, 460]].map(([x, y]) => color(x, y)),
        ink, options: window.pickerOptions, overlays: source.querySelectorAll('#selection-ui, .context-menu, .selection-handle').length, temporary: document.querySelectorAll('body > svg').length };
    });
    assert.deepEqual([result.width, result.height], [688, 491]);
    assert.deepEqual(result.colors, [[255, 0, 0, 255], [255, 255, 0, 255], [0, 188, 212, 255], [0, 255, 0, 255], [18, 52, 86, 255], [255, 0, 255, 255], [255, 255, 255, 255]]);
    assert.ok(result.ink > 40, 'Frame title must be included in the board export');
    assert.equal(result.overlays, 0); assert.equal(result.temporary, 0);
    assert.equal(result.options.suggestedName, 'png-test.png');
    assert.equal(result.options.types[0].description, 'Board als PNG speichern');
    assert.deepEqual(downloads, []);
  }));
}

test('empty boards export a plain PNG without requiring a frame or an additional dialog', async () => fixture('http', async ({ page }) => {
  await page.locator('#file-input').setInputFiles({ name: 'empty.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ name: 'Leeres Board', elements: [] })) });
  await page.waitForFunction(() => document.querySelector('#board-title').textContent === 'Leeres Board');
  await picker(page); await page.locator('#board-options').click();
  await page.getByRole('button', { name: 'Board als PNG speichern', exact: true }).click();
  await page.waitForFunction(() => window.writeClosed);
  const result = await page.evaluate(async () => {
    const image = await createImageBitmap(window.savedPng), canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
    const c = canvas.getContext('2d'); c.drawImage(image, 0, 0); image.close();
    return { width: canvas.width, height: canvas.height, color: [...c.getImageData(400, 300, 1, 1).data] };
  });
  assert.deepEqual(result, { width: 800, height: 600, color: [255, 255, 255, 255] });
}));
