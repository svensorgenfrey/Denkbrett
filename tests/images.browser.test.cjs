/* Image upload restrictions and the remaining More tools through the real app. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..'), limit = 2 * 1024 * 1024;
const files = new Set(['index.html', 'app.js', 'board-tools.js', 'wireframe-library.js', 'uml-editor.js', 'user-profile.js', 'styles.css', 'canvasboard.css', 'assets/denkbrett-icon.svg']);
let server, browser, origin;
before(async () => {
  server = http.createServer((request, response) => {
    const name = new URL(request.url, 'http://localhost').pathname.slice(1) || 'index.html';
    if (!files.has(name)) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'Content-Type': name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : name.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }); response.end(fs.readFileSync(path.join(root, name)));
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
    await page.locator('#profile-dialog[open]').waitFor(); await page.locator('#profile-name').fill('Bildtest'); await page.locator('#profile-submit').click();
    await page.locator('#profile-dialog').waitFor({ state: 'hidden' });
    await page.locator('#file-input').setInputFiles({ name: 'board.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ name: 'Bildtest', elements: [], view: { x: 30, y: 30, zoom: 1 }, settings: { snap: false, snapVersion: 1 } })) });
    await page.waitForFunction(() => document.querySelector('#board-title').textContent === 'Bildtest');
    await page.getByRole('button', { name: 'Weitere Funktionen', exact: true }).click();
    await clear(page);
    const data = await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 12;
      const c = canvas.getContext('2d'); c.fillStyle = '#42bba0'; c.fillRect(0, 0, 16, 12);
      return { png: canvas.toDataURL('image/png').split(',')[1], jpeg: canvas.toDataURL('image/jpeg').split(',')[1] };
    });
    await run({ page, png: Buffer.from(data.png, 'base64'), jpeg: Buffer.from(data.jpeg, 'base64') });
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}
const clear = page => page.evaluate(() => document.querySelector('#toast-stack').replaceChildren());
async function board(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('folio-whiteboard-local', 1);
    request.onsuccess = () => { const db = request.result, tx = db.transaction('boards'), read = tx.objectStore('boards').getAll(); tx.oncomplete = () => { db.close(); resolve(read.result.find(board => board.name === 'Bildtest')); }; tx.onerror = () => reject(tx.error.message); };
    request.onerror = () => reject(request.error.message);
  }));
}
async function saved(page) { await page.waitForFunction(() => document.querySelector('#save-label').textContent === 'Gespeichert'); }
async function transfer(page, kind, file) {
  await page.evaluate(({kind, file}) => {
    const bytes = Uint8Array.from(atob(file.base64), c => c.charCodeAt(0)), data = new DataTransfer();
    data.items.add(new File([bytes], file.name, {type:file.mimeType}));
    if (kind === 'drop') document.querySelector('#workspace').dispatchEvent(new DragEvent('drop', { bubbles:true, cancelable:true, clientX:480, clientY:320, dataTransfer:data }));
    else document.dispatchEvent(new ClipboardEvent('paste', { bubbles:true, cancelable:true, clipboardData:data }));
  }, {kind, file:{name:file.name,mimeType:file.mimeType,base64:file.buffer.toString('base64')}});
}
for (const mode of ['file', 'http']) {
  test(`${mode}: More offers PNG/JPG upload and wireframes remain exclusively in the toolbar`, async () => fixture(mode, async ({page, png, jpeg}) => {
    const panel = page.locator('#feature-panel');
    assert.equal(await page.locator('#feature-title').textContent(), 'Weitere Funktionen');
    for (const name of ['Weblinks', 'Linkkarte erstellen', 'Mehrere Haftnotizen erstellen', 'Linien & Pfeile', 'Frames & Ebenen']) {
      assert.equal(await panel.getByRole('button', {name,exact:true}).count(), 0);
    }
    assert.equal(await panel.locator('input[type="url"], textarea').count(), 0);
    assert.doesNotMatch(await panel.textContent(), /Weblinks|Mehrere Haftnotizen|Linien.*Pfeile|Frames.*Ebenen/);
    assert.equal(await panel.getByRole('button', {name:'Wireframebibliothek (W)',exact:true}).count(), 0);
    for (const name of ['Dokument', 'Folie', 'Dateien hochladen', 'Dateien & Medien']) assert.equal(await page.getByRole('button', {name,exact:true}).count(), 0);
    assert.equal(await page.locator('[data-panel="media"]').count(), 0);
    await page.getByRole('button', {name:'Wireframebibliothek (W)',exact:true}).click();
    assert.equal(await page.locator('#library-drawer').isVisible(), true); assert.ok(await page.locator('.library-card').count() > 0);
    await page.getByRole('button', {name:'Wireframebibliothek (W)',exact:true}).click();
    await page.getByRole('button', {name:'Weitere Funktionen',exact:true}).click();
    assert.equal(await page.locator('#image-input').getAttribute('accept'), 'image/png,image/jpeg,.png,.jpg,.jpeg');
    const chooser = page.waitForEvent('filechooser'); await page.getByRole('button', {name:'Bilder hochladen',exact:true}).click();
    await (await chooser).setFiles([
      {name:'bild.png',mimeType:'image/png',buffer:png}, {name:'foto.JPG',mimeType:'image/jpeg',buffer:jpeg}, {name:'foto.jpeg',mimeType:'image/jpeg',buffer:jpeg}
    ]);
    await page.waitForFunction(() => document.querySelectorAll('.board-element[data-type="image"]').length === 3); await saved(page);
    const data = await board(page); assert.equal(data.elements.length, 3); assert.ok(data.elements.every(item => item.type === 'image'));
    assert.ok(data.elements[0].src.startsWith('data:image/png;base64,')); assert.ok(data.elements[1].src.startsWith('data:image/jpeg;base64,'));
    await page.locator('#undo-button').click(); assert.equal(await page.locator('.board-element').count(), 0);
    await page.locator('#redo-button').click(); assert.equal(await page.locator('.board-element[data-type="image"]').count(), 3); await saved(page);
    await page.reload(); await page.waitForFunction(() => document.querySelector('#board-title').textContent === 'Bildtest');
    assert.equal(await page.locator('.board-element[data-type="image"]').count(), 3);
  }));
}

test('upload rejects other formats, mismatched contents, damaged images and files over 2 MB; exactly 2 MB is accepted', async () => fixture('http', async ({page, png}) => {
  const invalid = [
    ...['gif','webp','avif','svg','pdf','txt','md','csv'].map(ext => ({name:`nicht-erlaubt.${ext}`,mimeType:ext==='svg'?'image/svg+xml':'application/octet-stream',buffer:png})),
    {name:'falsch.jpg',mimeType:'image/jpeg',buffer:png}, {name:'kaputt.png',mimeType:'image/png',buffer:png.subarray(0,8)},
    {name:'zu-gross.png',mimeType:'image/png',buffer:Buffer.concat([png,Buffer.alloc(limit+1-png.length)])}
  ];
  await page.locator('#image-input').setInputFiles(invalid);
  await page.waitForFunction(() => document.querySelector('#toast-stack').textContent.includes('zu-gross.png: maximal 2 MB'));
  assert.equal(await page.locator('.board-element').count(), 0);
  assert.match(await page.locator('#toast-stack').textContent(), /nur PNG- oder JPG-Bilder/);
  await clear(page);
  await page.locator('#image-input').setInputFiles({name:'genau-2mb.png',mimeType:'image/png',buffer:Buffer.concat([png,Buffer.alloc(limit-png.length)])});
  await page.waitForFunction(() => document.querySelectorAll('.board-element[data-type="image"]').length === 1); await saved(page);
  assert.equal((await board(page)).elements.length, 1);
}));

test('drag/drop and clipboard enforce the same image types and size limit', async () => fixture('http', async ({page, png, jpeg}) => {
  await transfer(page,'drop',{name:'gezogen.png',mimeType:'image/png',buffer:png});
  await page.waitForFunction(() => document.querySelectorAll('.board-element[data-type="image"]').length === 1);
  await transfer(page,'paste',{name:'eingefuegt.jpg',mimeType:'image/jpeg',buffer:jpeg});
  await page.waitForFunction(() => document.querySelectorAll('.board-element[data-type="image"]').length === 2);
  await clear(page);
  await transfer(page,'drop',{name:'verboten.pdf',mimeType:'application/pdf',buffer:png});
  await page.waitForFunction(() => document.querySelector('#toast-stack').textContent.includes('verboten.pdf'));
  await transfer(page,'paste',{name:'gross.png',mimeType:'image/png',buffer:Buffer.concat([png,Buffer.alloc(limit+1-png.length)])});
  await page.waitForFunction(() => document.querySelector('#toast-stack').textContent.includes('gross.png: maximal 2 MB'));
  assert.equal(await page.locator('.board-element[data-type="image"]').count(), 2);
}));

test('previous documents, slides and attachments are not displayed or converted', async () => fixture('http', async ({page}) => {
  const data = await board(page);
  await page.evaluate(data => new Promise((resolve,reject) => {
    const request = indexedDB.open('folio-whiteboard-local',1);
    request.onsuccess = () => {
      const db=request.result, tx=db.transaction('boards','readwrite');
      data.elements=['document','slide','file'].map((type,i)=>({id:`alt-${i}`,type,x:200+i*200,y:200,w:180,h:150,title:'Alter Titel',text:'Alter Inhalt'}));
      tx.objectStore('boards').put(data);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error.message);
    };
  }), data);
  await page.reload();await page.waitForFunction(()=>document.querySelector('#board-title').textContent==='Bildtest');
  assert.equal(await page.locator('.board-element').count(),0);
  assert.deepEqual((await board(page)).elements.map(item=>item.type),['document','slide','file']);

}));
