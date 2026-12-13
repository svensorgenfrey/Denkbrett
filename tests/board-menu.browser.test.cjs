/* Board settings through the actual static application, including file://. */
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
    const name = new URL(request.url, 'http://localhost').pathname.slice(1) || 'index.html';
    if (!files.has(name)) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'Content-Type': name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : name.endsWith('.svg') ? 'image/svg+xml' : 'text/html' });
    response.end(fs.readFileSync(path.join(root, name)));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); origin = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); server?.closeAllConnections(); if (server) await new Promise(resolve => server.close(resolve)); });
async function fixture(mode, run) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }), page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(mode === 'file' ? pathToFileURL(path.join(root, 'index.html')).href : origin);
    await page.locator('#profile-dialog[open]').waitFor(); await page.locator('#profile-name').fill('Menütest');
    await page.locator('#profile-submit').click(); await page.locator('#profile-dialog').waitFor({ state: 'hidden' });
    await page.locator('#board-options').click();
    await run(page); assert.deepEqual(errors, []);
  } finally { await context.close(); }
}
async function rename(page, value, key = 'Enter') {
  await page.getByRole('button', { name: 'Boardnamen bearbeiten', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Boardname', exact: true }); await input.fill(value); await input.press(key);
}
for (const mode of ['file', 'http']) {
  test(`${mode}: editable board title and independent grid checkboxes persist on reload`, async () => fixture(mode, async page => {
    assert.equal(await page.locator('#feature-title').textContent(), 'Beispielboard');
    assert.equal(await page.locator('#feature-eyebrow').isVisible(), false);
    assert.equal(await page.locator('#feature-content select').count(), 0);
    assert.deepEqual(await page.locator('#feature-content').getByRole('button').allTextContents(), ['Neues, leeres Board', 'Tastenkürzel', 'Board als PNG speichern']);
    assert.equal(await page.getByRole('heading', { name: 'Aktionen', exact: true }).isVisible(), true);
    await rename(page, '  Gemeinsame Ideen  ');
    assert.equal(await page.locator('#board-title').textContent(), 'Gemeinsame Ideen');
    assert.equal(await page.locator('#feature-title').textContent(), 'Gemeinsame Ideen');
    await rename(page, 'Verwerfen', 'Escape'); assert.equal(await page.locator('#board-title').textContent(), 'Gemeinsame Ideen');
    await rename(page, '   '); assert.equal(await page.locator('#board-title').textContent(), 'Gemeinsame Ideen');
    await page.getByRole('checkbox', { name: 'Punktraster ausblenden', exact: true }).check();
    assert.equal(await page.locator('#workspace').getAttribute('data-grid'), 'none');
    assert.equal(await page.getByRole('checkbox', { name: 'Am Raster einrasten', exact: true }).isChecked(), true);
    await page.getByRole('checkbox', { name: 'Am Raster einrasten', exact: true }).uncheck();
    await page.waitForFunction(() => document.querySelector('#save-label').textContent === 'Gespeichert');
    await page.reload(); await page.waitForFunction(() => document.querySelector('#board-title').textContent === 'Gemeinsame Ideen');
    await page.locator('#board-options').click();
    assert.equal(await page.locator('#feature-title').textContent(), 'Gemeinsame Ideen');
    assert.equal(await page.getByRole('checkbox', { name: 'Punktraster ausblenden', exact: true }).isChecked(), true);
    assert.equal(await page.getByRole('checkbox', { name: 'Am Raster einrasten', exact: true }).isChecked(), false);
    await page.getByRole('checkbox', { name: 'Punktraster ausblenden', exact: true }).uncheck();
    assert.equal(await page.locator('#workspace').getAttribute('data-grid'), 'dots');
    await page.locator('#undo-button').click();
    assert.equal(await page.locator('#workspace').getAttribute('data-grid'), 'none');
    assert.equal(await page.getByRole('checkbox', { name: 'Punktraster ausblenden', exact: true }).isChecked(), true);
    await page.locator('#redo-button').click();
    assert.equal(await page.locator('#workspace').getAttribute('data-grid'), 'dots');
    assert.equal(await page.getByRole('checkbox', { name: 'Am Raster einrasten', exact: true }).isChecked(), false);
  }));
}

test('title commits on blur, follows board switches and leaves other panel headings intact', async () => fixture('http', async page => {
  await page.getByRole('button', { name: 'Boardnamen bearbeiten', exact: true }).click();
  await page.getByRole('textbox', { name: 'Boardname', exact: true }).fill('Umbenannt');
  await page.getByRole('heading', { name: 'Aktionen', exact: true }).click();
  assert.equal(await page.locator('#feature-title').textContent(), 'Umbenannt');
  await page.locator('#file-input').setInputFiles({ name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ name: 'Import', elements: [], settings: { grid: 'lines', snap: false, snapVersion: 1 } })) });
  await page.waitForFunction(() => document.querySelector('#board-title').textContent === 'Import');
  assert.equal(await page.locator('#feature-title').textContent(), 'Import');
  assert.equal(await page.locator('#workspace').getAttribute('data-grid'), 'dots');
  assert.equal(await page.getByRole('checkbox', { name: 'Punktraster ausblenden', exact: true }).isChecked(), false);
  await page.locator('#board-trigger').click(); await page.locator('.board-card').filter({ hasText: 'Umbenannt' }).click();
  assert.equal(await page.locator('#feature-title').textContent(), 'Umbenannt');
  await page.getByRole('button', { name: 'Weitere Funktionen', exact: true }).click();
  assert.equal(await page.locator('#feature-title').textContent(), 'Weitere Funktionen');
  assert.equal(await page.locator('#feature-eyebrow').isVisible(), true);
}));

test('new-board and shortcut actions remain usable, and long titles fit narrow screens', async () => fixture('http', async page => {
  await page.getByRole('button', { name: 'Tastenkürzel', exact: true }).click();
  assert.equal(await page.locator('#content-dialog').isVisible(), true);
  await page.locator('#content-dialog').getByRole('button', { name: 'Schließen', exact: true }).click();
  page.once('dialog', dialog => dialog.accept('Neues Board'));
  await page.getByRole('button', { name: 'Neues, leeres Board', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#board-title').textContent === 'Neues Board');
  await page.locator('#board-options').click();
  await rename(page, 'Ein sehr langer Boardname mit vielen Ideen für die nächste gemeinsame Planungsrunde');
  await page.setViewportSize({ width: 390, height: 844 });
  const heading = await page.locator('#feature-title').boundingBox(), panel = await page.locator('#feature-panel').boundingBox();
  assert.ok(heading.x >= panel.x); assert.ok(heading.x + heading.width <= panel.x + panel.width);
  const overflow = await page.locator('#feature-panel').evaluate(node => node.scrollWidth > node.clientWidth);
  assert.equal(overflow, false);
}));

async function savedBoards(page) {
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
  test(`${mode}: empty-board help places the example in the same board and disappears with the first object`, async () => fixture(mode, async page => {
    page.once('dialog', dialog => dialog.accept('Leeres Lernboard'));
    await page.getByRole('button', { name: 'Neues, leeres Board', exact: true }).click();
    const help = page.locator('#canvas-empty'); await help.waitFor({ state: 'visible' });
    assert.match(await help.textContent(), /Leertaste \+ Ziehen/);
    const before = await savedBoards(page), empty = before.find(board => board.name === 'Leeres Lernboard');
    assert.deepEqual(empty.elements, []);
    if (mode === 'http') {
      await page.setViewportSize({ width: 390, height: 844 });
      const bounds = await help.boundingBox(); assert.ok(bounds.x >= 54); assert.ok(bounds.x + bounds.width <= 390);
    }
    await page.getByRole('button', { name: 'Beispiel platzieren' }).click();
    await help.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelector('#save-label').textContent === 'Gespeichert');
    const after = await savedBoards(page), board = after.find(board => board.id === empty.id);
    assert.equal(after.length, before.length); assert.equal(board.name, 'Leeres Lernboard');
    assert.ok(board.elements.length > 10); assert.ok(board.elements.some(item => item.type === 'frame')); assert.ok(board.elements.some(item => item.type === 'connector'));
    await page.locator('#undo-button').click(); await help.waitFor({ state: 'visible' });
    assert.equal(await page.locator('.board-element').count(), 0);
    await page.locator('#redo-button').click(); await help.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelector('#save-label').textContent === 'Gespeichert');
    await page.reload(); await page.waitForFunction(() => document.querySelector('#board-title').textContent === 'Leeres Lernboard');
    assert.equal(await help.isVisible(), false);
    assert.equal((await savedBoards(page)).find(board => board.id === empty.id).elements.length, board.elements.length);
  }));
}

test('drawing the first sticky note hides help, and deleting the last object restores it', async () => fixture('http', async page => {
  page.once('dialog', dialog => dialog.accept('Selbst zeichnen'));
  await page.getByRole('button', { name: 'Neues, leeres Board', exact: true }).click();
  const help = page.locator('#canvas-empty'); await help.waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Haftnotiz zeichnen' }).click();
  await page.mouse.move(500, 250); await page.mouse.down(); await page.mouse.move(692, 442, { steps: 4 }); await page.mouse.up();
  assert.equal(await help.isVisible(), false); assert.equal(await page.locator('.board-element').count(), 1);
  await page.locator('.inline-editor-input').fill('Meine Idee'); await page.locator('.inline-editor-input').press('Control+Enter');
  await page.keyboard.press('Delete'); await help.waitFor({ state: 'visible' });
  assert.equal(await page.locator('.board-element').count(), 0);
}));

for (const mode of ['file', 'http']) {
  test(`${mode}: mini-map toggles its actual visibility and still navigates after reopening`, async () => fixture(mode, async page => {
    await page.locator('#close-feature').click();
    const map = page.locator('#minimap'), toggle = page.getByRole('button', { name: 'Miniübersicht', exact: true });
    assert.equal(await map.isVisible(), true);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    await toggle.click(); assert.equal(await map.isVisible(), false);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    await page.getByRole('button', { name: 'Vergrößern', exact: true }).click();
    assert.equal(await map.isVisible(), false, 'Canvas rerenders must keep the mini-map hidden');
    await toggle.click(); assert.equal(await map.isVisible(), true);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    assert.ok(await map.locator('rect').count() > 0);
    const before = await page.locator('#world').getAttribute('transform'), zoom = await page.locator('#zoom-value').textContent();
    await map.click({ position: { x: 10, y: 10 } });
    assert.notEqual(await page.locator('#world').getAttribute('transform'), before);
    assert.equal(await page.locator('#zoom-value').textContent(), zoom);
    await toggle.click(); assert.equal(await map.isVisible(), false);
    await toggle.click(); assert.equal(await map.isVisible(), true);
  }));
}

test('full app name, board name and adjacent outline triangle stay visible and open the same board menu', async () => fixture('http', async page => {
  await page.locator('#close-feature').click();
  const brand = page.locator('.brand-name'), title = page.locator('#board-title'), caret = page.locator('.board-menu-caret');
  for (const width of [1440, 1000, 760, 390, 360]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.equal(await brand.textContent(), 'Denkbrett');
    assert.equal(await brand.isVisible(), true); assert.equal(await brand.locator('span').isVisible(), true);
    assert.equal(await title.textContent(), 'Beispielboard'); assert.equal(await caret.isVisible(), true);
    assert.equal(await title.evaluate(node => node.scrollWidth <= node.clientWidth + 1), true, `Current board name is clipped at ${width}`);
    const geometry = await page.evaluate(() => {
      const rect = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }; };
      return { brand: rect('.brand-name'), title: rect('#board-title'), caret: rect('.board-menu-caret'), header: rect('.board-header'), actions: rect('.header-actions'), fill: getComputedStyle(document.querySelector('.board-menu-caret')).fill };
    });
    assert.equal(geometry.fill, 'none');
    assert.ok(geometry.brand.right < geometry.title.left, `App and board names overlap at ${width}`);
    assert.ok(geometry.title.width > 20, `Board name is squeezed out at ${width}`);
    assert.ok(geometry.caret.left >= geometry.title.right && geometry.caret.left - geometry.title.right <= 7, `Triangle is not next to board name at ${width}`);
    assert.ok(geometry.header.right <= geometry.actions.left, `Header overlaps actions at ${width}`);
    assert.ok(geometry.actions.right <= width + 1, `Actions overflow at ${width}`);
    for (const target of [brand, title, caret]) {
      const url = page.url(); await target.click();
      assert.equal(await page.locator('#modal-backdrop').isVisible(), true);
      assert.equal(await page.locator('.brand').getAttribute('aria-expanded'), 'true');
      assert.equal(await page.locator('#board-trigger').getAttribute('aria-expanded'), 'true');
      assert.equal(page.url(), url);
      await page.locator('#close-modal').click();
      assert.equal(await page.locator('#board-trigger').getAttribute('aria-expanded'), 'false');
    }
  }
}));

test('board header tracks renamed and newly selected boards and supports keyboard opening', async () => fixture('file', async page => {
  await rename(page, 'Fokusboard'); await page.locator('#close-feature').click();
  assert.equal(await page.locator('#board-title').textContent(), 'Fokusboard');
  await page.locator('.brand').focus(); await page.keyboard.press('Enter');
  assert.equal(await page.locator('#modal-backdrop').isVisible(), true);
  page.once('dialog', dialog => dialog.accept('Zweites Board')); await page.locator('#modal-new-board').click();
  await page.waitForFunction(() => document.querySelector('#board-title').textContent === 'Zweites Board');
  await page.locator('#board-trigger').focus(); await page.keyboard.press('Space');
  assert.equal(await page.locator('#canvas').evaluate(node => node.classList.contains('is-hand')), false);
  assert.equal(await page.locator('#modal-backdrop').isVisible(), true);
  await page.locator('.board-card').filter({ hasText: 'Fokusboard' }).click();
  assert.equal(await page.locator('#board-title').textContent(), 'Fokusboard');
  assert.equal(await page.locator('.brand-name').textContent(), 'Denkbrett');
  assert.equal(await page.locator('.brand').getAttribute('aria-expanded'), 'false');
}));

for (const mode of ['file', 'http']) {
  test(`${mode}: save status stays visible at responsive breakpoints and reports saving and errors`, async () => fixture(mode, async page => {
    await page.waitForFunction(() => document.querySelector('#save-label').textContent === 'Gespeichert');
    const status = page.locator('#save-state');
    assert.equal(await status.getAttribute('role'), 'status'); assert.equal(await status.getAttribute('aria-live'), 'polite');
    for (const width of [1440, 1100, 1000, 760, 521, 520, 390, 360]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.equal(await status.isVisible(), true, `Save status hidden at ${width}`);
      assert.equal(await status.getAttribute('title'), 'Gespeichert');
      const geometry = await page.evaluate(() => {
        const s = document.querySelector('#save-state'), d = s.querySelector('.save-dot');
        return { width: innerWidth, statusRight: s.getBoundingClientRect().right, dotWidth: d.getBoundingClientRect().width,
          headerRight: document.querySelector('.board-header').getBoundingClientRect().right, actionsLeft: document.querySelector('.header-actions').getBoundingClientRect().left,
          actionsRight: document.querySelector('.header-actions').getBoundingClientRect().right, labelClip: getComputedStyle(document.querySelector('#save-label')).clipPath };
      });
      assert.ok(geometry.dotWidth > 0);
      assert.ok(geometry.statusRight <= geometry.width + 1); assert.ok(geometry.actionsRight <= geometry.width + 1);
      assert.ok(geometry.headerRight <= geometry.actionsLeft + 1);
      if (width > 520) assert.equal(geometry.labelClip, 'none'); else assert.notEqual(geometry.labelClip, 'none');
    }
    await page.setViewportSize({ width: 1000, height: 1000 });
    await rename(page, 'Speicherprobe');
    assert.equal(await status.getAttribute('title'), 'Speichert …');
    assert.equal(await status.evaluate(node => node.classList.contains('saving')), true);
    await page.waitForFunction(() => document.querySelector('#save-label').textContent === 'Gespeichert');
    assert.equal(await status.getAttribute('title'), 'Gespeichert');
    await page.evaluate(() => {
      window.originalTransaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (...args) { if (args[1] === 'readwrite') throw new Error('Simulierter Speicherfehler'); return window.originalTransaction.apply(this, args); };
    });
    try {
      await rename(page, 'Fehlerprobe');
      await page.waitForFunction(() => document.querySelector('#save-label').textContent === 'Speicherfehler');
      await page.setViewportSize({ width: 360, height: 1000 });
      assert.equal(await status.isVisible(), true); assert.equal(await status.getAttribute('title'), 'Speicherfehler');
      assert.equal(await status.evaluate(node => node.classList.contains('error')), true);
      assert.equal(await status.locator('.save-dot').evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(226, 114, 114)');
    } finally { await page.evaluate(() => { IDBDatabase.prototype.transaction = window.originalTransaction; }); }
  }));
}

for (const mode of ['file', 'http']) {
  test(`${mode}: first use creates Beispielboard once and never renames existing boards`, async () => fixture(mode, async page => {
    const initial = await savedBoards(page);
    assert.equal(initial.length, 1); assert.equal(initial[0].name, 'Beispielboard'); assert.ok(initial[0].elements.length > 10);
    await rename(page, 'Produktstrategie');
    await page.waitForFunction(() => document.querySelector('#save-label').textContent === 'Gespeichert');
    await page.reload(); await page.waitForFunction(() => document.querySelector('#board-title').textContent === 'Produktstrategie');
    const restored = await savedBoards(page);
    assert.equal(restored.length, 1); assert.equal(restored[0].id, initial[0].id); assert.equal(restored[0].name, 'Produktstrategie');
  }));
}
