/* Browser regressions. Requires Playwright; optionally set CHROMIUM_PATH. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
let browser, page;

before(async () => {
  browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: ['--no-sandbox']
  });
  page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
    .replace(/<link\b[^>]*>/g, '');
  await page.setContent(html);
  for (const name of ['styles.css', 'canvasboard.css']) await page.addStyleTag({ content: fs.readFileSync(path.join(root, name), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'user-profile.js'), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'uml-editor.js'), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'wireframe-library.js'), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'board-tools.js'), 'utf8') });
  const source = fs.readFileSync(path.join(root, 'app.js'), 'utf8').replace('  features.setup();\n  init();',
    '  globalThis.testAPI = { state, newBoard, beginTextEdit, finishTextEdit, render, features, undo, redo, setTool };');
  await page.addScriptTag({ content: source });
});
after(async () => { await browser?.close(); });

async function edit(options = {}) {
  await page.evaluate(options => {
    const api = window.testAPI;
    if (api.state.editing) api.finishTextEdit(false);
    api.state.board = api.newBoard('Test');
    api.state.boards = [api.state.board];
    api.state.undo = []; api.state.redo = [];
    const { zoom = 1, ...attributes } = options;
    api.state.view = { x: 0, y: 0, zoom };
    const item = { id: 'label', type: 'rect', x: 250, y: 220, w: 360, h: 240, text: '', fontSize: 20, fill: '#e5f1e5', ...attributes };
    api.state.board.elements = [item];
    api.beginTextEdit(item);
  }, options);
}
async function metrics() {
  return page.evaluate(() => {
    const { editor, container } = window.testAPI.state.editing;
    const style = getComputedStyle(editor);
    const r = editor.getBoundingClientRect(), box = container.getBoundingClientRect();
    const mirror = document.createElement('div'), baseline = document.createElement('span');
    mirror.style.cssText = `position:fixed;left:-1000px;top:0;font:${style.font};line-height:${style.lineHeight}`;
    baseline.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
    mirror.append('M', baseline); document.body.append(mirror);
    const baselineOffset = baseline.getBoundingClientRect().y - mirror.getBoundingClientRect().y;
    mirror.remove();
    return { x: r.x, y: r.y, w: r.width, h: r.height, box: { x: box.x, y: box.y, w: box.width, h: box.height },
      baseline: r.y + baselineOffset,
      lineHeight: parseFloat(style.lineHeight), font: style.fontFamily, fontSize: parseFloat(style.fontSize),
      align: style.textAlign, value: editor.value, selection: editor.selectionStart, scrollHeight: editor.scrollHeight, clientHeight: editor.clientHeight };
  });
}
function close(actual, expected, message, tolerance = 1) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}`);
}

test('empty labels and trailing newlines retain all horizontal and vertical alignments', async () => {
  for (const zoom of [.5, 1, 2]) for (const alignX of ['left', 'center', 'right']) for (const alignY of ['top', 'middle', 'bottom']) {
    for (const text of ['', '\n', 'Text\n', 'Text\n\n']) {
      await edit({ alignX, alignY, text, zoom });
      const m = await metrics(), label = `${alignX}/${alignY}, ${zoom}, ${JSON.stringify(text)}`;
      assert.equal(m.align, alignX, label);
      assert.equal(m.value, text, label);
      assert.equal(m.selection, text.length, label);
      close(m.h, text.split('\n').length * m.lineHeight, label);
      close(m.x, m.box.x + 10 * zoom, label);
      close(m.w, m.box.w - 20 * zoom, label);
      const lines = text.split('\n').length;
      const expectedBaseline = alignY === 'top' ? m.box.y + (20 + 7) * zoom
        : alignY === 'bottom' ? m.box.y + m.box.h - (lines - 1) * m.lineHeight - 6 * zoom
        : m.box.y + (m.box.h - (lines - 1) * m.lineHeight) / 2 + 20 * .34 * zoom;
      close(m.baseline, expectedBaseline, `${label} baseline`);
    }
  }
});
test('Enter and Shift+Enter grow the text block immediately and preserve exactly one newline', async () => {
  for (const alignY of ['top', 'middle', 'bottom']) {
    await edit({ alignX: 'center', alignY });
    const empty = await metrics();
    await page.keyboard.type('Erste Zeile');
    const typed = await metrics();
    close(typed.y, empty.y, 'empty and populated first line');
    for (const key of ['Enter', 'Shift+Enter']) await page.keyboard.press(key);
    const blank = await metrics();
    assert.equal(blank.value, 'Erste Zeile\n\n');
    close(blank.h, typed.h + 2 * typed.lineHeight, 'two blank lines');
    await page.keyboard.type('Ende');
    const populated = await metrics();
    close(populated.y, blank.y, 'typing on the blank line must not move its baseline');
    assert.equal(populated.selection, populated.value.length);
    await page.keyboard.press('Control+Enter');
    const saved = await page.evaluate(() => ({ editing: !!testAPI.state.editing, text: testAPI.state.board.elements[0].text }));
    assert.equal(saved.editing, false);
    assert.equal(saved.text, 'Erste Zeile\n\nEnde');
  }
});
test('editor baselines and fonts match the saved SVG label, including blank lines', async () => {
  for (const zoom of [.5, 1, 2]) for (const alignY of ['top', 'middle', 'bottom']) for (const fontSize of [undefined, 14, 32, 56]) {
    await edit({ text: 'A\n\nB\n', h: 400, fontSize, zoom, alignY, alignX: 'right', bold: true, italic: true, underline: true });
    const m = await metrics();
    const svg = await page.evaluate(() => {
      const text = document.querySelector('.object-label');
      const spans = [...text.querySelectorAll('tspan')];
      const point = new DOMPoint(Number(spans[0].getAttribute('x')), Number(spans[0].getAttribute('y'))).matrixTransform(text.getScreenCTM());
      return { x: point.x, y: point.y, font: getComputedStyle(text).fontFamily,
        fontSize: Number(text.getAttribute('font-size')) * testAPI.state.view.zoom,
        baselines: spans.map(span => Number(span.getAttribute('y'))) };
    });
    assert.equal(m.font, svg.font);
    close(m.fontSize, svg.fontSize, 'font size', .001);
    close(m.baseline, svg.y, `${alignY}, ${fontSize}, ${zoom}: editor/SVG baseline ${JSON.stringify(m)}`);
    close(m.x + m.w, svg.x, 'right-aligned text boundary');
    for (let i = 1; i < svg.baselines.length; i++) close((svg.baselines[i] - svg.baselines[i - 1]) * zoom, m.lineHeight, 'blank SVG lines retain their height', .001);
  }
});
test('trailing blank lines survive commit, reopening, cancellation and app undo/redo', async () => {
  await edit({ alignX: 'right', alignY: 'bottom' });
  await page.keyboard.type('Test');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+Enter');
  assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].text), 'Test\n\n');
  await page.evaluate(() => testAPI.beginTextEdit(testAPI.state.board.elements[0]));
  const reopened = await metrics();
  assert.equal(reopened.value, 'Test\n\n');
  close(reopened.h, 3 * reopened.lineHeight, 'reopened trailing lines');
  await page.keyboard.type('Verwerfen');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].text), 'Test\n\n');
  await page.evaluate(() => testAPI.undo());
  assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].text), '');
  await page.evaluate(() => testAPI.redo());
  assert.equal(await page.evaluate(() => testAPI.state.board.elements[0].text), 'Test\n\n');
});
test('wrapped and overflowing labels keep their cursor line reachable', async () => {
  for (const alignY of ['top', 'middle', 'bottom']) {
    await edit({ alignY, w: 150, h: 80 });
    await page.getByRole('textbox').fill('Eine sehr lange Beschriftung mit mehreren umgebrochenen Zeilen und einem Ende\n');
    const m = await metrics();
    assert.ok(m.h > m.box.h);
    assert.ok(m.y >= m.box.y - 1, 'overflow must not hide the first line above the scroll area');
    assert.ok(m.clientHeight >= m.scrollHeight - 1, 'textarea must expose its final caret line');
  }
});
const labelTools = ['text', 'note', 'note-wide', 'shape:rect', 'shape:square', 'shape:ellipse', 'shape:circle', 'shape:diamond', 'shape:triangle', 'shape:cylinder', 'shape:polygon'];
async function createByDragging(tool) {
  await page.evaluate(() => {
    const api = window.testAPI;
    if (api.state.editing) api.finishTextEdit(false);
    api.state.board = api.newBoard('Test'); api.state.boards = [api.state.board];
    api.state.undo = []; api.state.redo = [];
    api.state.view = { x: 0, y: 0, zoom: 1 };
    api.setTool('select'); api.render();
  });
  if (tool === 'text' || tool === 'note') {
    await page.getByRole('button', { name: tool === 'text' ? 'Text (T)' : 'Haftnotizen (N)', exact: true }).click();
  } else if (tool.startsWith('shape:')) {
    await page.getByRole('button', { name: 'Formen (S)', exact: true }).click();
    await page.locator(`#shape-popover [data-shape="${tool.slice(6)}"]`).click();
  } else await page.evaluate(tool => testAPI.setTool(tool), tool);
  await page.mouse.move(250, 220); await page.mouse.down();
  await page.mouse.move(500, 400, { steps: 6 }); await page.mouse.up();
}
test('drawing text, sticky notes and every shape focuses their empty label for immediate typing', async () => {
  for (const tool of labelTools) {
    await createByDragging(tool);
    const initial = await page.evaluate(() => ({
      focused: document.activeElement === testAPI.state.editing?.editor,
      text: testAPI.state.editing?.editor.value, cursor: testAPI.state.editing?.editor.selectionStart,
      count: testAPI.state.board.elements.length, undo: testAPI.state.undo.length,
      tool: testAPI.state.tool, gesture: testAPI.state.gesture
    }));
    assert.equal(initial.focused, true, tool); assert.equal(initial.text, '', tool); assert.equal(initial.cursor, 0, tool);
    assert.equal(initial.count, 1, tool); assert.equal(initial.undo, 1, tool);
    assert.equal(initial.tool, 'select', tool); assert.equal(initial.gesture, null, tool);
    await page.keyboard.type('Sofort beschriften'); await page.keyboard.press('Enter'); await page.keyboard.type('Zweite Zeile');
    await page.mouse.click(900, 650);
    const saved = await page.evaluate(() => ({ editing: !!testAPI.state.editing, text: testAPI.state.board.elements[0].text }));
    assert.equal(saved.editing, false, tool); assert.equal(saved.text, 'Sofort beschriften\nZweite Zeile', tool);
  }
});
test('Escape closes automatic labeling and creation still supports undo and redo', async () => {
  for (const tool of labelTools) {
    await createByDragging(tool);
    await page.keyboard.type('Verwerfen'); await page.keyboard.press('Escape');
    const cancelled = await page.evaluate(() => ({ editing: !!testAPI.state.editing, count: testAPI.state.board.elements.length, text: testAPI.state.board.elements[0].text, undo: testAPI.state.undo.length }));
    assert.equal(cancelled.editing, false, tool); assert.equal(cancelled.count, 1, tool);
    assert.equal(cancelled.text, '', tool); assert.equal(cancelled.undo, 1, tool);
    await page.locator('#undo-button').click();
    assert.equal(await page.evaluate(() => testAPI.state.board.elements.length), 0, tool);
    await page.locator('#redo-button').click();
    assert.equal(await page.evaluate(() => testAPI.state.board.elements.length), 1, tool);
    assert.equal(await page.evaluate(() => testAPI.state.editing), null, tool);
  }
});
test('drawing a text field shows its actual border in either direction and removes the preview on completion or cancellation', async () => {
  for (const zoom of [.5, 1, 2]) for (const reverse of [false, true]) {
    await page.evaluate(zoom => {
      const api = window.testAPI;
      if (api.state.editing) api.finishTextEdit(false);
      api.state.board = api.newBoard('Test'); api.state.boards = [api.state.board]; api.state.selection = [];
      api.state.undo = []; api.state.redo = []; api.state.view = { x: 0, y: 0, zoom };
      api.setTool('text'); api.render();
    }, zoom);
    const from = reverse ? { x: 400, y: 380 } : { x: 200, y: 240 };
    const to = reverse ? { x: 200, y: 240 } : { x: 400, y: 380 };
    await page.mouse.move(from.x * zoom, from.y * zoom); await page.mouse.down();
    await page.mouse.move(to.x * zoom, to.y * zoom, { steps: 4 });
    const preview = await page.locator('.text-creation-outline').evaluate(node => {
      const r = node.getBoundingClientRect(), style = getComputedStyle(node), item = testAPI.state.board.elements[0];
      return { x: r.x, y: r.y, w: r.width, h: r.height, stroke: style.stroke, vectorEffect: style.vectorEffect,
        item: { x: item.x, y: item.y, w: item.w, h: item.h }, editing: !!testAPI.state.editing };
    });
    assert.equal(preview.editing, false); assert.notEqual(preview.stroke, 'none'); assert.equal(preview.vectorEffect, 'non-scaling-stroke');
    close(preview.x, preview.item.x * zoom, 'preview x'); close(preview.y, preview.item.y * zoom, 'preview y');
    close(preview.w, preview.item.w * zoom, 'preview width'); close(preview.h, preview.item.h * zoom, 'preview height');
    if (reverse) await page.keyboard.press('Escape');
    await page.mouse.up(); assert.equal(await page.locator('.text-creation-outline').count(), 0);
    const after = await page.evaluate(() => ({ editing: !!testAPI.state.editing, elements: testAPI.state.board.elements, undo: testAPI.state.undo.length }));
    assert.equal(after.editing, !reverse); assert.equal(after.elements.length, reverse ? 0 : 1);
    if (reverse) assert.equal(after.undo, 0);
    else assert.equal(after.elements[0].stroke, 'none');
  }
});

test('new text fields start on one line, grow and shrink live, and restore their size on Escape and undo', async () => {
  await createByDragging('text');
  const item = () => page.evaluate(() => structuredClone(testAPI.state.board.elements[0]));
  assert.equal((await item()).autoHeight, true); assert.equal((await item()).h, 48);
  assert.equal(await page.locator('[data-handle="n"], [data-handle="s"]').count(), 0);
  const width = (await item()).w;
  await page.locator('.inline-editor-input').fill('Erste\nZweite\nDritte');
  assert.equal((await item()).h, 110); assert.equal((await item()).w, width);
  close((await metrics()).box.h, 110, 'editor grows with the object');
  await page.locator('.inline-editor-input').fill('Kurz'); assert.equal((await item()).h, 48);
  await page.locator('.inline-editor-input').fill('W'.repeat(50));
  const wrappedHeight = (await item()).h; assert.ok(wrappedHeight > 48);
  const wrapped = await metrics(); close(wrapped.h / wrapped.lineHeight, 5, 'natural word wrapping grows the editor', .01);
  await page.evaluate(() => { testAPI.features.setObjectDimension(testAPI.state.board.elements[0], 'w', 125); testAPI.render(); });
  assert.ok((await item()).h > wrappedHeight);
  await page.evaluate(width => { testAPI.features.setObjectDimension(testAPI.state.board.elements[0], 'w', width); testAPI.render(); }, width);
  await page.keyboard.press('Escape'); assert.equal((await item()).text, ''); assert.equal((await item()).h, 48);
  assert.equal(await page.evaluate(() => testAPI.state.undo.length), 1);
  await page.evaluate(() => testAPI.beginTextEdit(testAPI.state.board.elements[0]));
  await page.locator('.inline-editor-input').fill('Erste\nZweite\nDritte'); await page.keyboard.press('Control+Enter');
  assert.equal((await item()).h, 110);
  await page.evaluate(() => testAPI.undo()); assert.equal((await item()).h, 48);
  await page.evaluate(() => testAPI.redo()); assert.equal((await item()).h, 110);
  await page.evaluate(() => { testAPI.features.setObjectDimension(testAPI.state.board.elements[0], 'h', 999); testAPI.render(); });
  assert.equal((await item()).h, 110);
});

test('narrow glyphs keep the full editor line width after commit instead of gaining an extra right margin', async () => {
  for (const zoom of [.5, 1, 1.8]) for (const style of [{ bold: false, italic: false }, { bold: true, italic: true }]) {
    const text = await page.evaluate(style => {
      const context = document.createElement('canvas').getContext('2d');
      context.font = `${style.italic ? 'italic ' : ''}${style.bold ? 600 : 400} 24px "Segoe UI", Arial, sans-serif`;
      let text = 'iii'; while (context.measureText(text + ' iii').width < 278) text += ' iii'; return text;
    }, style);
    await edit({ type: 'text', autoHeight: true, w: 300, fontSize: 24, alignX: 'left', alignY: 'top', text, zoom, ...style });
    const m = await metrics(); close(m.h, m.lineHeight, 'text uses one native editor line');
    await page.keyboard.press('Control+Enter');
    const saved = await page.locator('.board-element .object-label').evaluate(node => ({ lines: node.querySelectorAll('tspan').length,
      text: node.textContent, width: node.querySelector('tspan').getComputedTextLength(), x: Number(node.getAttribute('x')) }));
    assert.equal(saved.lines, 1); assert.equal(saved.text, text); assert.equal(saved.x, 10);
    assert.ok(saved.width > 250 && saved.width <= 280, `line should use the existing width, got ${saved.width}`);
  }
});

test('measured display wrapping matches native editor line counts across glyphs, styles and zoom', async () => {
  for (const zoom of [.65, 1, 1.5]) for (const style of [{ bold: false, italic: false }, { bold: true, italic: true }]) {
    for (const text of ['Diese Wörter sollen bis zum verfügbaren rechten Rand laufen und danach passend umbrechen.', 'W'.repeat(65), 'iii '.repeat(30).trim(), 'Erste Zeile\n\nLetzte Zeile\n']) {
      await edit({ type: 'text', autoHeight: true, w: 300, fontSize: 20, alignX: 'left', alignY: 'top', text, zoom, ...style });
      const m = await metrics(), nativeLines = Math.round(m.h / m.lineHeight);
      await page.keyboard.press('Control+Enter');
      const saved = await page.locator('.board-element .object-label tspan').evaluateAll(nodes => nodes.map(n => ({ text: n.textContent, width: n.getComputedTextLength() })));
      assert.equal(saved.length, nativeLines, `${zoom}, ${JSON.stringify(style)}, ${text}`);
      assert.ok(saved.every(line => line.width <= 280.1));
    }
  }
});
