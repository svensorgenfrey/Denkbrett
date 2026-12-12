/* Browser regressions. Requires Playwright; optionally set CHROMIUM_PATH. */
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
let browser, page;

before(async () => {
  browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ['--no-sandbox']
  });
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.setContent(fs.readFileSync(path.join(root, 'index.html'), 'utf8')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<link\b[^>]*>/g, ''));
  for (const name of ['styles.css', 'canvasboard.css']) await page.addStyleTag({ content: fs.readFileSync(path.join(root, name), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'user-profile.js'), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'uml-editor.js'), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'wireframe-library.js'), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'board-tools.js'), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'app.js'), 'utf8').replace('  features.setup();\n  init();',
    '  globalThis.testAPI = { state, newBoard, render, features, setupObservers }; features.setup();') });
});
after(async () => { await browser?.close(); });
beforeEach(async () => { await page.setViewportSize({ width: 1280, height: 900 }); });

async function select({ elements, selection, zoom = 1, x = 0, y = 0, ...attributes } = {}) {
  await page.evaluate(({ elements, selection, zoom, x, y, attributes }) => {
    const api = window.testAPI;
    api.state.board = api.newBoard('Test'); api.state.boards = [api.state.board];
    api.state.view = { x, y, zoom }; api.state.board.view = { ...api.state.view };
    api.state.board.elements = elements || [{ id: 'object', type: 'rect', x: 350, y: 240, w: 200, h: 180, text: 'Beschriftung', fill: '#e5f1e5', ...attributes }];
    api.state.selection = selection || api.state.board.elements.map(e => e.id);
    api.state.contextFlyout = null; api.state.contextSelectionKey = '';
    api.state.undo = []; api.state.redo = [];
    api.render();
  }, { elements, selection, zoom, x, y, attributes });
}
async function open(name) {
  await page.locator(`.context-toolbar [data-flyout="${name}"]`).click();
  assert.equal(await page.locator('#context-flyout').isVisible(), true);
}

test('text color menus name their purpose and offer black, white and medium purple without coloring the background', async () => {
  await select({ elements: [{ id: 'label', type: 'text', x: 350, y: 240, w: 300, h: 60, text: 'Textfarbe', fill: '#343347', fontSize: 24 }] });
  const toggle = page.getByRole('button', { name: 'Textfarbe auswählen', exact: true });
  assert.equal(await toggle.getAttribute('title'), 'Textfarbe auswählen'); await toggle.click();
  assert.equal(await page.locator('#context-flyout-title').textContent(), 'Textfarbe auswählen');
  assert.equal(await page.locator('#context-content .color-swatch').count(), 26);
  for (const [name, value] of [['Schwarz', '#000000'], ['Weiß', '#ffffff'], ['Lila Mittel', '#9370db']]) {
    await page.getByRole('button', { name, exact: true }).click();
    assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].fill), value);
    assert.equal(await page.locator('[data-element-id="label"] .object-label').getAttribute('fill'), value);
    assert.equal(await page.locator('[data-element-id="label"] > rect').getAttribute('fill'), 'transparent');
    assert.equal(await page.getByRole('button', { name, exact: true }).evaluate(node => node.classList.contains('selected')), true);
  }
  await select(); await open('color');
  assert.equal(await page.locator('#context-flyout-title').textContent(), 'Flächenfarbe');
  assert.equal(await page.locator('#context-content .color-swatch').count(), 26);
});

test('all object palettes share eight color families in three strengths plus white and black', async () => {
  const expected = ['Gelb', 'Orange', 'Rot', 'Grün', 'Blaugrün', 'Blau', 'Lila', 'Grau']
    .flatMap(family => ['Leicht', 'Mittel', 'Stark'].map(strength => `${family} ${strength}`)).concat(['Weiß', 'Schwarz']);
  let colors;
  for (const type of ['rect', 'text', 'note-square', 'note', 'table', 'connector']) {
    await select({ elements: [{ id: 'object', type, x: 350, y: 240, w: 200, h: 180, text: 'Objekt', cells: [['A', 'B']], fromPoint: { x: 350, y: 240 }, toPoint: { x: 550, y: 420 } }] });
    await open('color');
    const swatches = await page.locator('#context-content .color-swatch').evaluateAll(nodes => nodes.map(n => ({ name: n.getAttribute('aria-label'), color: n.dataset.color })));
    assert.deepEqual(swatches.map(s => s.name), expected, type);
    if (!colors) colors = swatches.map(s => s.color);
    else assert.deepEqual(swatches.map(s => s.color), colors, type);
    assert.equal(new Set(swatches.map(s => s.color)).size, 26);
  }
});

test('canvas background deselects objects and closes flyouts without close buttons', async () => {
  for (const name of ['color', 'text', 'layers', 'arrange', 'tags']) {
    await select({ elements: [{ id: 'object', type: 'note-square', x: 350, y: 240, w: 180, h: 180, text: 'Idee' }] });
    await open(name);
    assert.equal(await page.locator('#context-menu button[aria-label*="Schließen"], #context-menu button[title*="Schließen"], #close-context-menu, #close-context-flyout').count(), 0);
    await page.locator('#canvas').click({ position: { x: 120, y: 100 } });
    assert.deepEqual(await page.evaluate(() => testAPI.state.selection), []);
    assert.equal(await page.locator('#context-menu').isVisible(), false);
    assert.equal(await page.locator('#context-flyout').isVisible(), false);
  }
});

test('arrow menus offer only stroke width, line color and layer order while preserving their bindings and routing', async () => {
  await select({ elements: [
    { id: 'source', type: 'rect', x: 200, y: 200, w: 120, h: 90, fill: '#fff' },
    { id: 'arrow', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: 'source', toId: 'target', fromSide: 'right', toSide: 'left', route: 'elbow', arrow: true, text: 'Verbindung', stroke: '#35364d', strokeWidth: 2 },
    { id: 'target', type: 'rect', x: 650, y: 380, w: 120, h: 90, fill: '#fff' }
  ], selection: ['arrow'] });
  assert.deepEqual(await page.locator('.context-toolbar [data-flyout]:visible').evaluateAll(nodes => nodes.map(n => n.dataset.flyout)), ['stroke', 'color', 'layers']);
  await open('stroke');
  await page.getByLabel('Strichbreite', { exact: true }).fill('7.5'); await page.getByLabel('Strichbreite', { exact: true }).press('Tab');
  assert.equal(await page.locator('[data-element-id="arrow"] > path[stroke]:not([stroke="transparent"])').getAttribute('stroke-width'), '7.5');
  await page.locator('#undo-button').click();
  assert.equal(await page.evaluate(() => testAPI.state.board.elements.find(item => item.id === 'arrow').strokeWidth), 2);
  await page.locator('#redo-button').click();
  await open('color'); assert.equal(await page.locator('#context-flyout-title').textContent(), 'Linienfarbe auswählen');
  await page.getByRole('button', { name: 'Schwarz', exact: true }).click();
  assert.equal(await page.locator('[data-element-id="arrow"] > path[stroke]:not([stroke="transparent"])').getAttribute('stroke'), '#000000');
  const arrow = await page.evaluate(() => testAPI.state.board.elements.find(item => item.id === 'arrow'));
  assert.deepEqual([arrow.fromId, arrow.toId, arrow.fromSide, arrow.toSide, arrow.route, arrow.arrow, arrow.text], ['source', 'target', 'right', 'left', 'elbow', true, 'Verbindung']);
  await open('layers'); await page.getByRole('button', { name: 'Ganz nach hinten' }).click();
  assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].id), 'arrow');
  await page.getByRole('button', { name: 'Ganz nach vorn' }).click();
  assert.equal(await page.evaluate(() => testAPI.state.board.elements.at(-1).id), 'arrow');
  await page.evaluate(() => { testAPI.state.contextFlyout = 'tags'; testAPI.render(); });
  assert.equal(await page.locator('#context-flyout').isVisible(), false);
});

test('legacy arrows, lines and a line-only multi-selection use the same restricted width controls', async () => {
  const entries = [
    { id: 'connector', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromPoint: { x: 200, y: 180 }, toPoint: { x: 500, y: 300 }, arrow: true, stroke: '#35364d', strokeWidth: 2 },
    { id: 'edge', type: 'edge', x: 200, y: 350, w: 300, h: 80, arrow: true, stroke: '#35364d', strokeWidth: 2 },
    { id: 'line', type: 'line', x: 200, y: 500, w: 300, h: 80, x1: 0, y1: 0, x2: 300, y2: 80, stroke: '#35364d', strokeWidth: 2 }
  ];
  for (const entry of entries) {
    await select({ elements: [entry] });
    assert.deepEqual(await page.locator('.context-toolbar [data-flyout]:visible').evaluateAll(nodes => nodes.map(n => n.dataset.flyout)), ['stroke', 'color', 'layers']);
  }
  await select({ elements: entries }); await open('stroke');
  await page.getByLabel('Strichbreite', { exact: true }).fill('99'); await page.getByLabel('Strichbreite', { exact: true }).press('Tab');
  assert.deepEqual(await page.evaluate(() => testAPI.state.board.elements.map(item => item.strokeWidth)), [30, 30, 30]);
  await page.getByLabel('Strichbreite', { exact: true }).fill('0.1'); await page.getByLabel('Strichbreite', { exact: true }).press('Tab');
  assert.deepEqual(await page.evaluate(() => testAPI.state.board.elements.map(item => item.strokeWidth)), [.5, .5, .5]);
  await select({ elements: [{ ...entries[0], locked: true }] }); await open('stroke');
  assert.equal(await page.getByLabel('Strichbreite', { exact: true }).isDisabled(), true);
  await select(); assert.equal(await page.locator('[data-flyout="stroke"]').isVisible(), false);
});
async function geometry() {
  return page.evaluate(() => {
    const rect = e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    const nodes = [...document.querySelectorAll('.board-element')].filter(e => testAPI.state.selection.includes(e.dataset.elementId));
    const boxes = nodes.map(rect);
    return { menu: rect(document.querySelector('#context-menu')), flyout: rect(document.querySelector('#context-flyout')),
      object: { left: Math.min(...boxes.map(r => r.left)), top: Math.min(...boxes.map(r => r.top)), right: Math.max(...boxes.map(r => r.right)), bottom: Math.max(...boxes.map(r => r.bottom)) },
      rail: rect(document.querySelector('.tool-rail')), header: rect(document.querySelector('.topbar')),
      side: document.querySelector('#context-menu').dataset.side,
      width: innerWidth, height: innerHeight, view: { ...testAPI.state.view }, elements: JSON.stringify(testAPI.state.board.elements) };
  });
}
function assertPlacement(g, label, allowObjectOverlap = false) {
  const { menu: m, object: o, flyout: f } = g;
  const gaps = [m.left - o.right, o.left - m.right, m.top - o.bottom, o.top - m.bottom];
  if (!allowObjectOverlap) assert.ok(Math.max(...gaps) >= 11.5, `${label}: menu overlaps its object: ${JSON.stringify(g)}`);
  for (const box of [m, f]) {
    assert.ok(box.left >= g.rail.right + 7.5, `${label}: menu under tool rail`);
    assert.ok(box.top >= g.header.bottom + 7.5, `${label}: menu under header`);
    assert.ok(box.right <= g.width - 7.5, `${label}: menu beyond right edge`);
    assert.ok(box.bottom <= g.height - 7.5, `${label}: menu beyond bottom edge`);
  }
}

test('all object flyouts stay beside their owner at every viewport edge', async () => {
  for (const [x, y] of [[350, 240], [70, 60], [1000, 60], [70, 690], [1000, 690]]) {
    for (const name of ['color', 'text', 'layers', 'arrange', 'tags']) {
      await select({ elements: [{ id: 'object', type: name === 'tags' ? 'note-square' : 'rect', x, y, w: 180, h: 160, text: 'Objekt', fill: '#e5f1e5' }] });
      await open(name);
      const g = await geometry(); assertPlacement(g, `${x}/${y}, ${name}`);
      assert.equal(g.view.x, 0); assert.equal(g.view.y, 0);
    }
  }
});

test('all object menus omit size, style and more while retaining their resize handles', async () => {
  for (const type of ['text', 'rect', 'note', 'note-square', 'frame', 'table']) {
    await select({ elements: [{ id: 'object', type, x: 350, y: 240, w: 300, h: 180, text: 'Objekt', cells: [['A', 'B'], ['C', 'D']] }] });
    assert.equal(await page.locator('[data-flyout="size"]').count(), 0, type);
    assert.equal(await page.locator('[data-flyout="style"]').count(), 0, type);
    assert.equal(await page.locator('[data-flyout="more"]').count(), 0, type);
    assert.equal(await page.locator('[data-flyout="tags"]').isVisible(), ['note', 'note-square'].includes(type), type);
    assert.ok(await page.locator('#selection-ui [data-handle]').count() > 0, type);
  }
  await select();
  await page.evaluate(() => { testAPI.state.contextFlyout = 'style'; testAPI.render(); });
  assert.equal(await page.locator('[data-flyout="style"]').count(), 0);
  assert.equal(await page.locator('#context-flyout').isVisible(), false);
  await page.evaluate(() => { testAPI.state.contextFlyout = 'more'; testAPI.render(); });
  assert.equal(await page.locator('#context-flyout').isVisible(), false);
  await page.locator('[data-element-id="object"]').click({ button: 'right' });
  assert.equal(await page.locator('#context-flyout').isVisible(), false);
  assert.equal(await page.locator('#context-menu').isVisible(), true);
});
test('flyouts prefer all four diagonal corners and avoid neighboring objects', async () => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  const owner = { id: 'owner', type: 'rect', x: 650, y: 550, w: 180, h: 140, fill: '#e5f1e5' };
  const neighbors = [
    { id: 'bottom-right', type: 'rect', x: 840, y: 700, w: 370, h: 320, fill: '#fff0aa' },
    { id: 'top-right', type: 'rect', x: 840, y: 200, w: 370, h: 340, fill: '#dce9fc' },
    { id: 'bottom-left', type: 'rect', x: 220, y: 700, w: 420, h: 320, fill: '#cfebdd' },
    { id: 'top-left', type: 'rect', x: 220, y: 200, w: 420, h: 340, fill: '#f0dff2' }
  ];
  for (let count = 0; count <= neighbors.length; count++) {
    await select({ elements: [owner, ...neighbors.slice(0, count)], selection: ['owner'] });
    const before = await geometry(); await open('color'); const g = await geometry(); assertPlacement(g, `diagonal with ${count} neighbors`);
    const xGap = Math.max(g.menu.left - g.object.right, g.object.left - g.menu.right);
    const yGap = Math.max(g.menu.top - g.object.bottom, g.object.top - g.menu.bottom);
    assert.ok(xGap >= 11.5 && yGap >= 11.5, 'both axes must be offset when a diagonal position is free');
    const blocked = await page.locator('.board-element').evaluateAll(nodes => nodes.filter(n => n.dataset.elementId !== 'owner').map(n => { const r = n.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; }));
    for (const n of blocked) assert.ok(g.menu.right <= n.left - 5.5 || g.menu.left >= n.right + 5.5 || g.menu.bottom <= n.top - 5.5 || g.menu.top >= n.bottom + 5.5, `neighbor covered with ${count} blockers`);
    if (count < 4) {
      assert.equal(g.menu.left > g.object.right, count < 2, 'choose the free horizontal quadrant');
      assert.equal(g.menu.top > g.object.bottom, count === 0 || count === 2, 'choose the free vertical quadrant');
    }
    assert.equal(g.elements, before.elements); assert.deepEqual(g.view, before.view);
  }
});
test('diagonal menus may use empty frame backgrounds without hiding frame titles or borders', async () => {
  await select({ elements: [
    { id: 'parent', type: 'frame', x: 300, y: 200, w: 700, h: 500, text: 'Bereich', fill: '#fff' },
    { id: 'owner', type: 'rect', x: 450, y: 300, w: 160, h: 100, fill: '#e5f1e5' }
  ], selection: ['owner'] });
  await open('color'); const g = await geometry(); assertPlacement(g, 'inside frame');
  assert.ok(g.menu.left >= g.object.right + 11.5 && g.menu.top >= g.object.bottom + 11.5);
  assert.ok(g.menu.right < 997 && g.menu.bottom < 697, 'keep clear of the parent frame outline');
});
test('right and left placement use a small gap; rotation, zoom and multi-selection retain clearance', async () => {
  for (const zoom of [.5, 1, 1.8]) for (const rotation of [0, 35, 90]) {
    await select({ zoom, x: 80, y: 70, rotation }); await open('text');
    const g = await geometry(); assertPlacement(g, `${zoom}, ${rotation}`);
  }
  await select(); await open('color');
  let g = await geometry(); assert.equal(g.side, 'right'); assert.ok(Math.abs(g.menu.left - g.object.right - 12) < .1);
  await select({ elements: [{ id: 'object', type: 'rect', x: 1000, y: 300, w: 180, h: 160, fill: '#fff' }] }); await open('color');
  g = await geometry(); assert.equal(g.side, 'left'); assert.ok(Math.abs(g.object.left - g.menu.right - 12) < .1);
  await select({ elements: [{ id: 'a', type: 'rect', x: 250, y: 200, w: 160, h: 160, fill: '#fff' }, { id: 'b', type: 'ellipse', x: 450, y: 300, w: 180, h: 120, fill: '#fff', rotation: 40 }] });
  await open('arrange'); assertPlacement(await geometry(), 'multiple selection');
});
test('small screens use free space above or below and keep long flyouts scrollable', async () => {
  for (const [width, height] of [[390, 844], [520, 650], [844, 390], [390, 480]]) {
    await page.setViewportSize({ width, height });
    await select({ elements: [{ id: 'table', type: 'table', x: 70, y: 150, w: width - 95, h: 160, cells: [['A', 'B'], ['C', 'D']] }] });
    await open('content'); assertPlacement(await geometry(), `${width}x${height}`);
    const scroll = await page.locator('#context-content').evaluate(e => ({ height: e.clientHeight, total: e.scrollHeight }));
    assert.ok(scroll.height > 0);
    if (scroll.total > scroll.height) {
      await page.locator('#context-content').evaluate(e => e.scrollTop = e.scrollHeight);
      assert.ok(await page.locator('#context-content').evaluate(e => e.scrollTop > 0));
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
});
test('viewport-filling objects keep their toolbar and view fixed while opening usable flyouts', async () => {
  for (const [width, height] of [[1280, 900], [390, 844], [390, 480]]) {
    await page.setViewportSize({ width, height });
    await select({ elements: [{ id: 'large', type: 'rect', x: 0, y: 0, w: 1800, h: 1200, fill: '#fff' }] });
    const before = await geometry(); await open('text'); const after = await geometry();
    assertPlacement(after, `oversized object, ${width}x${height}`, true);
    assert.deepEqual(after.view, before.view); assert.equal(after.elements, before.elements);
    assert.equal(after.menu.left, before.menu.left); assert.equal(after.menu.top, before.menu.top);
    assert.ok(after.flyout.height >= 80);
    assert.ok(after.object.right > after.rail.right + 90 && after.object.bottom > after.header.bottom + 90, 'the owner must remain visible beside its menu');
  }
});

test('opening, switching, changing and closing flyouts never moves the selected object toolbar or the view', async () => {
  for (const [width, height, x, y] of [[1280, 900, 350, 240], [1280, 900, 1000, 690], [1280, 900, 70, 690], [390, 844, 75, 160], [390, 480, 75, 160]]) {
    await page.setViewportSize({ width, height });
    await select({ elements: [{ id: 'object', type: 'note-square', x, y, w: 180, h: 120, text: 'Objekt', fill: '#e5f1e5' }] });
    const before = await geometry();
    for (const name of ['color', 'text', 'layers', 'arrange', 'tags']) {
      await open(name); const after = await geometry(); assertPlacement(after, `${width}x${height}, ${name}`);
      assert.equal(after.menu.left, before.menu.left, `${name}: horizontal toolbar position`);
      assert.equal(after.menu.top, before.menu.top, `${name}: vertical toolbar position`);
      assert.deepEqual(after.view, before.view); assert.equal(after.elements, before.elements);
      if (name === 'color') {
        const anchor = { side: await page.locator('#context-flyout').getAttribute('data-side'), left: after.flyout.left, top: after.flyout.top };
        await page.locator('#context-content .color-swatch').first().click();
        const colored = await geometry();
        assert.equal(colored.menu.left, before.menu.left); assert.equal(colored.menu.top, before.menu.top);
        assert.equal(colored.flyout.left, anchor.left); assert.equal(colored.flyout.top, anchor.top);
        assert.equal(await page.locator('#context-flyout').getAttribute('data-side'), anchor.side);
        // Continue checking geometry after an actual board edit.
        before.elements = colored.elements;
      }
    }
    await page.locator('.context-toolbar [data-flyout][aria-expanded="true"]').click(); const closed = await geometry();
    assert.equal(closed.menu.left, before.menu.left); assert.equal(closed.menu.top, before.menu.top);
    assert.deepEqual(closed.view, before.view);
    await open('color'); const reopened = await geometry();
    assert.equal(reopened.menu.left, before.menu.left); assert.equal(reopened.menu.top, before.menu.top);
  }
});
test('frame titles and group captions remain outside the popup', async () => {
  for (const item of [
    { id: 'frame', type: 'frame', x: 120, y: 150, w: 850, h: 630, text: 'Frame-Titel', fill: 'transparent' },
    { id: 'group', type: 'group', x: 420, y: 200, w: 240, h: 200, baseW: 240, baseH: 200, text: 'Gruppenbeschriftung', fontSize: 24, children: [] }
  ]) {
    await select({ elements: [item] }); await open(item.type === 'group' ? 'layers' : 'text'); assertPlacement(await geometry(), item.type);
  }
});
test('open flyouts follow object changes, pan, zoom and viewport resizing', async () => {
  await select({ elements: [{ id: 'object', type: 'rect', x: 110, y: 200, w: 180, h: 120, fill: '#fff' }], x: 1, y: 1 });
  await open('text');
  for (const update of [{ x: 120 }, { rotation: 40 }, { w: 300, h: 180 }]) {
    await page.evaluate(update => { Object.assign(testAPI.state.board.elements[0], update); testAPI.render(); }, update);
    assertPlacement(await geometry(), 'object changed');
  }
  await page.evaluate(() => { testAPI.state.view.x += 60; testAPI.state.view.zoom = 1.2; testAPI.render(); });
  assertPlacement(await geometry(), 'pan and zoom');
  await page.evaluate(() => { testAPI.state.board.view = { ...testAPI.state.view }; testAPI.setupObservers(); });
  for (const [width, height] of [[390, 844], [390, 480], [1280, 900]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assertPlacement(await geometry(), `resize to ${width}x${height}`);
  }
});

test('multi-selection groups from the toolbar, moves and reorders as one unit, then ungroups', async () => {
  const elements = [
    { id: 'outside', type: 'rect', x: 800, y: 200, w: 80, h: 80, fill: '#fff' },
    { id: 'a', type: 'rect', x: 300, y: 240, w: 96, h: 96, text: 'A', fill: '#fff0aa' },
    { id: 'b', type: 'rect', x: 450, y: 300, w: 120, h: 72, text: 'B', fill: '#dce9fc' }
  ];
  await select({ elements, selection: ['a', 'b'] });
  assert.equal(await page.getByRole('button', { name: 'Gruppieren', exact: true }).isVisible(), true);
  assert.equal(await page.getByRole('button', { name: 'Entgruppieren', exact: true }).isVisible(), false);
  await page.getByRole('button', { name: 'Gruppieren', exact: true }).click();
  const group = await page.evaluate(() => testAPI.state.board.elements.find(e => e.type === 'group'));
  assert.deepEqual(group.children.map(e => e.id), ['a', 'b']);
  assert.deepEqual(await page.locator('.context-toolbar button:visible').evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label'))), ['Entgruppieren', 'Ebenenreihenfolge öffnen']);
  assert.equal(await page.locator('#selection-ui [data-handle]').count(), 0);
  await page.locator(`[data-element-id="${group.id}"]`).dblclick({ position: { x: 40, y: 40 } });
  await page.keyboard.press('Enter'); await page.keyboard.press('Control+b');
  assert.equal(await page.locator('.inline-editor').count(), 0);
  assert.equal(await page.evaluate(() => testAPI.state.board.elements.find(e => e.type === 'group').bold), undefined);
  const canvas = await page.locator('#canvas').boundingBox();
  await page.mouse.move(canvas.x + 340, canvas.y + 280); await page.mouse.down();
  await page.mouse.move(canvas.x + 412, canvas.y + 328, { steps: 6 }); await page.mouse.up();
  const moved = await page.evaluate(() => testAPI.state.board.elements.find(e => e.type === 'group'));
  assert.equal(moved.x - group.x, 84); assert.equal(moved.y - group.y, 48);
  assert.deepEqual(moved.children, group.children);
  await open('layers'); await page.getByRole('button', { name: 'Ganz nach hinten' }).click();
  assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].id), group.id);
  await page.getByRole('button', { name: 'Eine Ebene vor' }).click();
  assert.equal(await page.evaluate(() => testAPI.state.board.elements.at(-1).id), group.id);
  await page.getByRole('button', { name: 'Entgruppieren', exact: true }).click();
  const after = await page.evaluate(() => ({ elements: testAPI.state.board.elements, selection: testAPI.state.selection }));
  assert.deepEqual(after.selection, ['a', 'b']);
  for (const original of elements.slice(1)) {
    const item = after.elements.find(e => e.id === original.id);
    assert.deepEqual([item.x, item.y, item.w, item.h, item.text, item.fill], [original.x + 84, original.y + 48, original.w, original.h, original.text, original.fill]);
  }
  await page.locator('#undo-button').click();
  assert.equal(await page.getByRole('button', { name: 'Entgruppieren', exact: true }).isVisible(), false);
  await page.locator('#redo-button').click();
  assert.equal(await page.evaluate(() => testAPI.state.board.elements.some(e => e.type === 'group')), false);
});

test('group menus clear stale formatting flyouts and respect object and layer locks', async () => {
  const group = { id: 'group', type: 'group', x: 350, y: 240, w: 200, h: 100, baseW: 200, baseH: 100, children: [
    { id: 'a', type: 'rect', x: 0, y: 0, w: 80, h: 80, fill: '#fff' },
    { id: 'b', type: 'rect', x: 120, y: 0, w: 80, h: 80, fill: '#fff' }
  ] };
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await select({ elements: [{ ...group, x: width === 390 ? 90 : 350 }] });
    for (const name of ['color', 'text', 'arrange', 'content', 'tags', 'stroke']) {
      await page.evaluate(name => { testAPI.state.contextFlyout = name; testAPI.render(); }, name);
      assert.equal(await page.locator('#context-flyout').isVisible(), false);
    }
    await open('layers'); assertPlacement(await geometry(), `group ${width}`);
  }
  for (const layerLock of [false, true]) {
    await select({ elements: [{ ...group, locked: !layerLock }] });
    if (layerLock) await page.evaluate(() => { testAPI.state.board.layers[0].locked = true; testAPI.render(); });
    assert.equal(await page.getByRole('button', { name: 'Entgruppieren', exact: true }).isDisabled(), true);
    await open('layers');
    assert.equal(await page.getByRole('button', { name: 'Ganz nach vorn' }).isDisabled(), true);
    await page.keyboard.press('Control+Shift+g');
    assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].type), 'group');
  }
});
