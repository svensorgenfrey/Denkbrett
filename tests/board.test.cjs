/* Dependency-free model tests. Run with node tests/board.test.cjs. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
function fixture({ snap = false } = {}) {
  const nodes = new Map(); let seq = 0;
  class Node {
    constructor(tag = 'div') { this.tagName = tag.toUpperCase(); this.listeners = {};  this.children = []; this.dataset = {}; this.hidden = false; this.value = ''; this.style = { setProperty(key, value) { this[key] = value; }, removeProperty(key) { delete this[key]; } }; this.classList = { add() {}, remove() {}, toggle() {} }; this.clientWidth = 1440; this.clientHeight = 900; this.offsetWidth = 285; this.offsetHeight = 45; }
    append(...items) { this.children.push(...items); this.lastElementChild = this.children.at(-1); }
    replaceChildren(...items) { this.children = items; }
    setAttribute(k,v) { (this.attributeNames ||= new Set()).add(k); this[k] = v; }
    getAttribute(k) { return this[k]; }
    hasAttribute(k) { return this.attributeNames?.has(k) || false; }
    removeAttribute(k) { this.attributeNames?.delete(k); delete this[k]; }
    toggleAttribute(k) { const add = !this.hasAttribute(k); if (add) this.setAttribute(k, ''); else this.removeAttribute(k); return add; }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    contains(node) { return node === this || this.children.some(child => child.contains?.(node)); }
    getBoundingClientRect() { return {left:0, top:0,width:1440,height:900}; }
    querySelector(s) { return get(s); }
    querySelectorAll() { return []; }
    remove() {}
    focus() {}
    insertBefore(child) { this.append(child); }
    setPointerCapture() {}
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; }
  }
  const toolNodes = [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/<button class="tool-button[^>]*>/g)].map(match => {
    const node = new Node('button');
    for (const [, attribute, value] of match[0].matchAll(/([\w-]+)="([^"]*)"/g)) {
      node[attribute] = value;
      if (attribute === 'data-tool') node.dataset.tool = value;
      if (attribute === 'data-panel') node.dataset.panel = value;
    }
    return node;
  });
  const queryAll = selector => selector === '.tool-button[data-tool]' ? toolNodes.filter(n => n.dataset.tool)
    : selector === '[data-panel]' ? toolNodes.filter(n => n.dataset.panel)
    : selector === '.tool-button' ? toolNodes : [];
  const get = s => { if (!nodes.has(s)) nodes.set(s,new Node()); return nodes.get(s); };
  const documentListeners = {};
  const document = { querySelector:get, querySelectorAll:queryAll, createElement:t=>new Node(t), createElementNS:(_,t)=>new Node(t), createTextNode:t=>({textContent:t}), createRange:()=>({selectNodeContents(){},collapse(){}}), addEventListener(type, fn){ (documentListeners[type] ||= []).push(fn); }, body:new Node(), activeElement:new Node() };
  const context = vm.createContext({ document, console, URL, URLSearchParams, Date, Math, Map, Set, Promise, JSON, Number, String, Array, Error, crypto:{randomUUID:()=>`id-${++seq}`}, setTimeout:()=>0, clearTimeout(){}, window:{addEventListener(){},getSelection:()=>({removeAllRanges(){},addRange(){}})}, location:{hash:'',href:'http://localhost:4174/'}, navigator:{} });
  vm.runInContext(fs.readFileSync(path.join(root,'user-profile.js'),'utf8'),context);
  vm.runInContext(fs.readFileSync(path.join(root,'uml-editor.js'),'utf8'),context);
  vm.runInContext(fs.readFileSync(path.join(root,'wireframe-library.js'),'utf8'),context);
  vm.runInContext(fs.readFileSync(path.join(root,'board-tools.js'),'utf8'),context);
  let source = fs.readFileSync(path.join(root,'app.js'),'utf8');
  source = source.replace('  features.setup();\n  init();', '  globalThis.testAPI = { state, features, uml, wireframes, userProfile, markChanged, newBoard, validateBoard, pushHistory, undo, redo, render, groupSelected, ungroupSelected, deleteSelected, loadBoard, beginTextEdit, finishTextEdit, finishTextEditOutside, resizeItem, beginGesture, moveGesture, endGesture, drawSelection, updateGrid };');
  vm.runInContext(source,context);
  const api=context.testAPI;
  api.state.board=api.newBoard('Test'); api.state.board.settings.snap = snap; api.state.boards=[api.state.board];
  get('#minimap').setAttribute('hidden', '');
  return { ...api, toolButton: label => toolNodes.find(node => node['aria-label'] === label), node: get, document, dispatchKey: event => { for (const listener of documentListeners.keydown || []) listener(event); } };
}
test('modified wheel zoom uses fixed percentage-point steps around the cursor', () => {
  for (const [modifier, step] of [['altKey', .05], ['ctrlKey', .1], ['metaKey', .1]]) {
    for (const zoom of [.2, 1, 2]) for (const [deltaMode, delta] of [[0, 100], [1, 3], [2, 1]]) {
      const { state, node } = fixture();
      state.view = { x: 47, y: -31, zoom };
      const point = { x: 320, y: 240 };
      const before = { x: (point.x - state.view.x) / zoom, y: (point.y - state.view.y) / zoom };
      const wheel = node('#canvas').listeners.wheel[0];
      for (const direction of [-1, 1]) {
        let prevented = false;
        wheel({ clientX: point.x, clientY: point.y, deltaX: 0, deltaY: direction * delta, deltaMode, [modifier]: true, preventDefault(){prevented=true;} });
        assert.equal(prevented, true);
        const expected = direction === -1 ? zoom + step : zoom;
        assert.ok(Math.abs(state.view.zoom - expected) < 1e-10, `${modifier} at ${zoom}, mode ${deltaMode}`);
        assert.ok(Math.abs((point.x - state.view.x) / state.view.zoom - before.x) < 1e-10);
        assert.ok(Math.abs((point.y - state.view.y) / state.view.zoom - before.y) < 1e-10);
      }
    }
  }
});
test('modified wheel zoom respects limits, zero vertical movement and Ctrl/Cmd priority', () => {
  for (const modifier of ['altKey', 'ctrlKey', 'metaKey']) {
    const { state, node } = fixture();
    const wheel = deltaY => node('#canvas').listeners.wheel[0]({ clientX: 320, clientY: 240, deltaX: 0, deltaY, deltaMode: 0, [modifier]: true, preventDefault(){} });
    state.view.zoom = .06; wheel(100); assert.equal(state.view.zoom, .05);
    state.view.zoom = 5.99; wheel(-100); assert.equal(state.view.zoom, 6);
    const before = JSON.stringify(state.view); wheel(0); assert.equal(JSON.stringify(state.view), before);
  }
  for (const modifier of ['ctrlKey', 'metaKey']) {
    const { state, node } = fixture();
    node('#canvas').listeners.wheel[0]({ clientX: 320, clientY: 240, deltaX: 0, deltaY: -100, deltaMode: 0, altKey: true, [modifier]: true, preventDefault(){} });
    assert.ok(Math.abs(state.view.zoom - 1.1) < 1e-10);
  }
  const { state, node } = fixture();
  node('#canvas').listeners.wheel[0]({ clientX: 320, clientY: 240, deltaX: 12, deltaY: 20, deltaMode: 0, preventDefault(){} });
  assert.equal(state.view.zoom, 1); assert.equal(state.view.x, -12); assert.equal(state.view.y, -20);
});
test('all example objects survive a JSON import, with remapped connector endpoints',()=>{
  const {state,features,validateBoard}=fixture();features.seed(state.board);
  const original=JSON.parse(JSON.stringify(state.board));const imported=validateBoard(original);
  assert.equal(imported.elements.length,state.board.elements.length);
  const ids=new Set(imported.elements.map(e=>e.id));
  for(const connector of imported.elements.filter(e=>e.type==='connector')){assert.ok(ids.has(connector.fromId));assert.ok(ids.has(connector.toId));}
  for(const child of imported.elements.filter(e=>e.parentId))assert.ok(ids.has(child.parentId));
  assert.equal(imported.layers[0].name,'Inhalte');
});
test('new structured types and embedded images round-trip without losing their content',()=>{
  const {state,validateBoard}=fixture();
  const base={x:0,y:0,w:300,h:200,fill:'#fff',stroke:'#555'};
  const entries=[{type:'table',cells:[['Name','Status'],['Test','Offen']]},{type:'kanban',columns:[{name:'Offen',cards:['Aufgabe']}]},{type:'timeline',periods:6,entries:[{title:'Start',start:0,duration:2}]},{type:'path',baseW:50,baseH:50,points:[[0,0],[50,50]]},{type:'image',src:'data:image/png;base64,AAAA'},{type:'task',status:'Offen'},{type:'diamond'},{type:'cylinder'},{type:'triangle'},{type:'edge',arrow:true}];
  state.board.elements=entries.map((e,i)=>({...base,...e,id:`item-${i}`}));
  const result=validateBoard(JSON.parse(JSON.stringify(state.board)));
  assert.equal(result.elements.length,entries.length);assert.equal(result.elements[0].cells[1][0],'Test');assert.equal(result.elements[4].src,'data:image/png;base64,AAAA');
});
test('frame movement includes all contained objects, including locked objects',()=>{
  const {state,features}=fixture();features.seed(state.board);
  const frame=state.board.elements.find(e=>e.type==='frame'), inside=state.board.elements.filter(e=>e.type==='note-square');
  inside[0].locked=true;const members=features.moveMembers([frame]);
  assert.ok(members.some(e=>e.id===inside[1].id));assert.ok(members.some(e=>e.id===inside[0].id));assert.equal(members.filter(e=>e.type==='frame').length,1);
});
test('duplicating a diagram remaps its connections, parents, and graph identity',()=>{
  const {state,features}=fixture();features.seed(state.board);
  const originals=state.board.elements.filter(e=>e.diagramKind==='flow');state.selection=originals.map(e=>e.id);
  const count=state.board.elements.length;features.duplicate();const copies=state.board.elements.slice(count), ids=new Set(copies.map(e=>e.id));
  assert.equal(copies.filter(e=>e.type==='connector').length,2);
  for(const c of copies.filter(e=>e.type==='connector')){assert.ok(ids.has(c.fromId));assert.ok(ids.has(c.toId));}
  assert.notEqual(copies.find(e=>e.type!=='connector').graphId,originals[0].graphId);
  for(const c of copies.filter(e=>e.parentId))assert.ok(ids.has(c.parentId));
});
test('history restores layer visibility and grid settings together with objects',()=>{
  const {state,pushHistory,undo,redo}=fixture();pushHistory();state.board.settings.grid='none';state.board.layers[0].visible=false;
  undo();assert.equal(state.board.settings.grid,'dots');assert.equal(state.board.layers[0].visible,true);
  redo();assert.equal(state.board.settings.grid,'none');assert.equal(state.board.layers[0].visible,false);
});
test('locking a layer prevents deletion and frame movement',()=>{
  const {state,features,deleteSelected}=fixture();features.seed(state.board);state.board.layers[0].locked=true;state.selection=[state.board.elements[0].id];const count=state.board.elements.length;
  assert.equal(features.locked(state.board.elements[0]),true);deleteSelected();assert.equal(state.board.elements.length,count);
});
test('untrusted image, URL, path, and table payloads are rejected on import',()=>{
  const {state,validateBoard}=fixture();
  const bad=[{type:'embed',url:'javascript:alert(1)'},{type:'image',src:'data:image/svg+xml;base64,AAAA'},{type:'path',points:[[NaN,0]]},{type:'table',cells:[['a'],['b','c']]},{type:'kanban',columns:[{name:'x',cards:[{}]}]}];
  for(const item of bad){state.board.elements=[{id:'bad',x:0,y:0,w:100,h:100,...item}];assert.throws(()=>validateBoard(JSON.parse(JSON.stringify(state.board))));}
});
test('grid snapping is optional and handles negative coordinates',()=>{const {state,features}=fixture();assert.equal(features.snap(-35),-35);state.board.settings.snap=true;assert.equal(features.snap(-35),-24);assert.equal(features.snap(49),48);});
test('multi-selection resize scales sizes and distances around the opposite corner',()=>{
  const {state,features}=fixture();state.board.elements=[{id:'a',type:'rect',x:0,y:0,w:100,h:100},{id:'b',type:'rect',x:120,y:0,w:100,h:100}];state.selection=['a','b'];
  const event={pointerId:1,preventDefault(){},target:{closest:s=>s==='[data-handle]'?{dataset:{handle:'se'}}:null}};
  assert.equal(features.begin(event,{x:220,y:100}),true);
  features.move({clientX:440,clientY:200,preventDefault(){}});
  assert.equal(state.board.elements[0].w,200);assert.equal(state.board.elements[1].x,240);assert.equal(state.board.elements[1].h,200);
  features.end({type:'pointerup'});assert.equal(state.gesture,null);
});
test('copy and paste uses a content snapshot with fresh IDs',()=>{
  const {state,features}=fixture();state.board.elements=[{id:'a',type:'note-square',text:'Original',x:0,y:0,w:100,h:100}];state.selection=['a'];
  const event=key=>({ctrlKey:true,key,preventDefault(){}});features.key(event('c'));state.board.elements[0].text='Changed later';features.key(event('v'));
  assert.equal(state.board.elements[1].text,'Original');assert.notEqual(state.board.elements[1].id,'a');
});
test('ungrouping wireframe children assigns selectable IDs and preserves their layer',()=>{
  const {state,ungroupSelected}=fixture();state.board.elements=[{id:'g',type:'group',layerId:'default',x:100,y:100,w:200,h:100,baseW:200,baseH:100,children:[{type:'rect',x:0,y:0,w:100,h:50},{type:'text',x:10,y:10,w:100,h:30,text:'Hello'}]}];state.selection=['g'];ungroupSelected();
  assert.equal(state.board.elements.length,2);assert.ok(state.board.elements.every(e=>typeof e.id==='string'&&e.layerId==='default'));assert.equal(new Set(state.selection).size,2);
});
function pointer(x, y) {
  return { button: 0, pointerId: 1, clientX: x, clientY: y, preventDefault() {}, target: { closest() { return null; } } };
}
test('automatic text height survives JSON while existing manually sized labels retain their height', () => {
  const { state, validateBoard } = fixture();
  state.board.elements = [
    { id: 'auto-text', type: 'text', x: 0, y: 0, w: 300, h: 999, autoHeight: true, fontSize: 24, text: 'Erste\nZweite\nDritte', fill: '#000000' },
    { id: 'legacy-text', type: 'text', x: 0, y: 300, w: 300, h: 240, fontSize: 24, text: 'Bestehender Text', fill: '#9370db' }
  ];
  const imported = validateBoard(JSON.parse(JSON.stringify(state.board)));
  assert.equal(imported.elements[0].autoHeight, true); assert.equal(imported.elements[0].h, 110);
  assert.equal(imported.elements[1].h, 240); assert.equal(imported.elements[1].autoHeight, undefined);
  assert.equal(imported.elements[1].fill, '#9370db');
  state.board.elements[0].autoHeight = 'yes'; assert.throws(() => validateBoard(state.board), /Textfeldhöhe/);
});
test('canvas tools create objects in the dragged rectangle and open labels for text, sticky notes and shapes', () => {
  for (const tool of ['note', 'note-wide', 'text', 'shape:rect', 'frame', 'structured:table', 'structured:kanban', 'structured:task', 'structured:timeline', 'diagram:mindmap']) {
    const { state, features, undo, redo, finishTextEdit } = fixture();
    state.tool = tool;
    assert.equal(features.begin(pointer(300, 240), { x: 300, y: 240 }), true, tool);
    features.move(pointer(100, 80));
    features.end({ type: 'pointerup' });
    const item = state.board.elements.find(e => e.id === state.selection[0]);
    assert.ok(Math.abs(item.x - (tool === 'note-wide' ? 300 - 160 * 16 / 9 : 100)) < 1e-8, tool); assert.equal(item.y, tool === 'note' ? 40 : 80, tool);
    assert.ok(Math.abs(item.w - (tool === 'note-wide' ? 160 * 16 / 9 : 200)) < 1e-8, tool);
    if (tool === 'structured:table') assert.ok(item.h > 0 && item.h < 160, 'table height follows cell content rather than the dragged rectangle');
    else assert.equal(item.h, tool === 'text' ? 48 : tool === 'note' ? 200 : 160, tool);
    if (['note', 'note-wide', 'text'].includes(tool) || tool.startsWith('shape:')) {
      assert.equal(state.editing.elementId, item.id, tool);
      assert.equal(state.editing.editor.value, '', tool);
      assert.equal(state.editing.editor.selectionStart, 0, tool);
      assert.equal(state.gesture, null, tool);
      finishTextEdit(true);
    } else assert.equal(state.editing, null, tool);
    assert.equal(state.tool, 'select', tool);
    assert.equal(state.undo.length, 1, tool);
    undo(); assert.equal(state.board.elements.length, 0, tool);
    redo(); assert.ok(state.board.elements.length > 0, tool);
  }
});
test('clicks and cancelled drags preserve history and keep the creation tool active', () => {
  for (const tool of ['note', 'note-wide', 'text', 'shape:rect', 'shape:circle', 'shape:polygon']) for (const cancelled of [false, true]) {
    const { state, features } = fixture(); state.tool = tool; state.redo = ['previous-redo'];
    features.begin(pointer(100, 100), { x: 100, y: 100 });
    if (cancelled) features.move(pointer(300, 260));
    features.end({ type: cancelled ? 'pointercancel' : 'pointerup' });
    assert.equal(state.board.elements.length, 0);
    assert.equal(state.undo.length, 0); assert.equal(state.redo[0], 'previous-redo');
    assert.equal(state.tool, tool);
    assert.equal(state.editing, null);
  }
});
test('clicking the canvas outside an inline editor commits its label and closes it', () => {
  const { state, beginTextEdit, finishTextEditOutside, undo } = fixture();
  const item = { id: 'a', type: 'rect', x: 0, y: 0, w: 200, h: 120, text: '' }; state.board.elements = [item];
  beginTextEdit(item); const editor = state.editing.editor;
  editor.value = 'Neue Beschriftung'; editor.listeners.input[0]();
  finishTextEditOutside({ target: editor }); assert.ok(state.editing);
  finishTextEditOutside({ target: {} }); assert.equal(state.editing, null); assert.equal(item.text, 'Neue Beschriftung');
  undo(); assert.equal(state.board.elements[0].text, '');
});
test('structured labels edit inline with Escape restoring nested cell content', () => {
  const { state, features, finishTextEdit, finishTextEditOutside } = fixture();
  const table = { id: 'table', type: 'table', x: 20, y: 30, w: 400, h: 200, cells: [['A', 'B'], ['C', 'D']] };state.board.elements = [table];
  features.edit(table, { x: 320, y: 180 });
  assert.equal(state.editing.initialText, 'D'); assert.equal(state.editing.region.x, 200);
  state.editing.editor.value = 'Geändert'; state.editing.editor.listeners.input[0]();
  finishTextEdit(false); assert.equal(table.cells[1][1], 'D'); assert.equal(state.undo.length, 0);
  features.edit(table, { x: 320, y: 180 }); state.editing.editor.value = 'Gespeichert'; state.editing.editor.listeners.input[0]();
  finishTextEditOutside({ target: {} });assert.equal(table.cells[1][1], 'Gespeichert');
});

test('clicking the sticky-note toolbar button activates drawing and preserves the open wireframe library', () => {
  const { state, toolButton, node } = fixture();
  node('#feature-panel').hidden = false;
  node('#shape-popover').hidden = false;
  node('#library-drawer').hidden = false;
  const button = toolButton('Haftnotizen (N)');
  assert.ok(button);
  for (const listener of button.listeners.click || []) listener({ currentTarget: button });
  button.onclick?.({ currentTarget: button });
  assert.equal(state.tool, 'note');
  assert.equal(node('#feature-panel').hidden, true);
  assert.equal(node('#shape-popover').hidden, true);
  assert.equal(node('#library-drawer').hidden, false);
  assert.equal(state.board.elements.length, 0);
  assert.equal(state.editing, null);
});

test('dragging either vertical middle handle switches between exact sticky-note formats', () => {
  const { resizeItem } = fixture();
  for (const handle of ['e', 'w']) {
    const square = { type: 'note-square', x: 100, y: 200, w: 120, h: 120 };
    const item = { ...square };
    resizeItem(item, square, handle, handle === 'e' ? 48 : -48, 80);
    assert.equal(item.type, 'note'); assert.ok(Math.abs(item.w - 120 * 16 / 9) < 1e-8); assert.equal(item.h, 120); assert.equal(item.y, 200);
    assert.ok(Math.abs(item.x - (handle === 'e' ? 100 : 220 - 120 * 16 / 9)) < 1e-8);
    const wide = { ...item };
    resizeItem(item, wide, handle, handle === 'e' ? -48 : 48, -80);
    assert.equal(item.type, 'note-square'); assert.equal(item.w, 120); assert.equal(item.h, 120); assert.ok(Math.abs(item.x - 100) < 1e-8);
  }
});
test('format switching uses the nearest ratio and remains reversible within a drag', () => {
  const { resizeItem } = fixture();
  const start = { type: 'note-square', x: 0, y: 0, w: 120, h: 120 }, item = { ...start };
  resizeItem(item, start, 'e', 45, 0); assert.equal(item.type, 'note-square');
  resizeItem(item, start, 'e', 48, 0); assert.equal(item.type, 'note');
  resizeItem(item, start, 'e', 0, 0); assert.equal(item.type, 'note-square'); assert.equal(item.w, 120);
});
test('corners and horizontal edge handles preserve note aspect ratios with snapping', () => {
  const { state, resizeItem } = fixture(); state.board.settings.snap = true;
  for (const type of ['note-square', 'note']) for (const handle of ['nw','ne','se','sw','n','s']) {
    const ratio = type === 'note' ? 16 / 9 : 1;
    const start = { type, x: 100, y: 200, w: 120 * ratio, h: 120 }, item = { ...start };
    resizeItem(item, start, handle, -75, 43);
    assert.equal(item.type, type); assert.ok(Math.abs(item.w / item.h - ratio) < 1e-10);
    assert.ok(item.h >= 24); assert.equal(item.h % 24, 0);
    if (handle.includes('w')) assert.ok(Math.abs(item.x + item.w - start.x - start.w) < 1e-8);
    if (handle.includes('n')) assert.ok(Math.abs(item.y + item.h - start.y - start.h) < 1e-8);
  }
});
test('clicking a vertical middle handle creates no connected sticky note', () => {
  const { state, endGesture } = fixture();
  const item = { id: 'note', type: 'note-square', x: 0, y: 0, w: 120, h: 120 }; state.board.elements = [item]; state.selection = [item.id];
  for (const handle of ['e','w']) {
    state.gesture = { type: 'resize', itemId: item.id, handle, moved: false };
    endGesture({ type: 'pointerup' }); assert.equal(state.board.elements.length, 1);
  }
});
test('note formats survive dimension fields, import, and nonuniform multi-selection scaling', () => {
  const { state, features, validateBoard } = fixture();
  const a = { id:'a',type:'note',x:0,y:0,w:120*16/9,h:120 }, b = { id:'b',type:'note-square',x:200,y:0,w:120,h:120 };
  features.setObjectDimension(a,'w',200); assert.equal(a.h,112.5);
  features.setObjectDimension(a,'h',120); assert.ok(Math.abs(a.w-120*16/9)<1e-8);
  state.board.elements=[a,b]; state.selection=['a','b'];
  features.begin({pointerId:1,preventDefault(){},target:{closest:s=>s==='[data-handle]'?{dataset:{handle:'se'}}:null}}, {x:320,y:120});
  features.move(pointer(640,180)); features.end({type:'pointerup'});
  assert.ok(Math.abs(a.w/a.h-16/9)<1e-10); assert.equal(b.w/b.h,1);
  a.w=280; b.w=170;
  const imported=validateBoard(JSON.parse(JSON.stringify(state.board)));
  assert.ok(Math.abs(imported.elements[0].w/imported.elements[0].h-16/9)<1e-10);assert.equal(imported.elements[1].w/imported.elements[1].h,1);
});

test('registered Ctrl+D and Cmd+D shortcuts duplicate and select the current object', () => {
  for (const modifier of ['ctrlKey', 'metaKey']) {
    const { state, dispatchKey, undo, redo, document } = fixture();
    const original = { id: 'original', type: 'note', x: 100, y: 200, w: 160, h: 90, text: 'Meine Idee', fill: '#fff0a6', tag: { id: 'idea-tag', label: 'Idee', color: '#ffffff' } };
    state.board.elements = [original]; state.selection = [original.id];
    let prevented = false;
    dispatchKey({ key: 'D', [modifier]: true, target: document.body, preventDefault(){prevented=true;} });
    assert.equal(prevented, true, modifier);
    assert.equal(state.board.elements.length, 2, modifier);
    const copy = state.board.elements[1];
    assert.notEqual(copy.id, original.id); assert.equal(copy.text, original.text);
    assert.equal(copy.fill, original.fill); assert.equal(copy.w / copy.h, 16 / 9);
    assert.ok(copy.x > original.x && copy.y > original.y);
    assert.equal(state.selection[0], copy.id);
    assert.notEqual(copy.tag, original.tag);
    assert.equal(copy.tag.label, original.tag.label);
    undo(); assert.equal(state.board.elements.length, 1);
    redo(); assert.equal(state.board.elements.length, 2);
  }
});
test('duplicate shortcut leaves text editing and property inputs untouched', () => {
  for (const modifier of ['ctrlKey', 'metaKey']) {
    const { state, dispatchKey, beginTextEdit, finishTextEdit, document } = fixture();
    const item = { id: 'original', type: 'note-square', x: 0, y: 0, w: 100, h: 100, text: 'Idee' };
    state.board.elements = [item]; state.selection = [item.id];
    beginTextEdit(item);
    dispatchKey({ key: 'd', [modifier]: true, target: state.editing.editor, preventDefault(){} });
    assert.equal(state.board.elements.length, 1); assert.ok(state.editing);
    finishTextEdit(true);
    document.activeElement = { tagName: 'INPUT' };
    dispatchKey({ key: 'd', [modifier]: true, target: document.activeElement, preventDefault(){} });
    assert.equal(state.board.elements.length, 1); assert.equal(state.undo.length, 0);
  }
});
function drawArrow(api, from, to, tool = 'arrow') {
  api.state.tool = tool;
  api.features.begin(pointer(from.x, from.y), from);
  api.features.move(pointer(to.x, to.y));
  api.features.end({ type: 'pointerup' });
  return api.state.board.elements.find(e => e.id === api.state.selection[0]);
}
function arrowObjects() {
  return [{ id: 'a', type: 'rect', x: 0, y: 0, w: 100, h: 80 }, { id: 'b', type: 'rect', x: 300, y: 200, w: 140, h: 100 }];
}
test('the actual arrow toolbar button enters drawing directly and closes tool panels', () => {
  const { state, toolButton, node } = fixture(); node('#feature-panel').hidden = false;
  const button = toolButton('Pfeil (L)'); assert.ok(button);
  for (const listener of button.listeners.click || []) listener({ currentTarget: button });
  button.onclick?.({ currentTarget: button });
  assert.equal(state.tool, 'arrow'); assert.equal(node('#feature-panel').hidden, true);
  assert.equal(state.board.elements.length, 0); assert.equal(state.editing, null);
});
test('free horizontal and vertical arrows draw in one undoable gesture without opening an editor', () => {
  for (const to of [{ x: 300, y: 40 }, { x: 10, y: 300 }]) {
    const api = fixture(), from = { x: 10, y: 40 }, item = drawArrow(api, from, to);
    assert.equal(item.type, 'connector'); assert.equal(item.arrow, true);
    assert.equal(item.fromId, null); assert.equal(item.toId, null);
    const points = api.features.endpoints(item);
    assert.equal(points[0].x, from.x); assert.equal(points[0].y, from.y);
    assert.equal(points[1].x, to.x); assert.equal(points[1].y, to.y);
    assert.equal(api.state.selection[0], item.id); assert.equal(api.state.editing, null);
    assert.equal(api.state.undo.length, 1);
    api.undo(); assert.equal(api.state.board.elements.length, 0);
    api.redo(); assert.equal(api.state.board.elements.length, 1);
  }
});
test('dragging over objects binds to their nearest side midpoints and follows moves and resizes', () => {
  const api = fixture(); api.state.board.elements = arrowObjects();
  const item = drawArrow(api, { x: 95, y: 40 }, { x: 305, y: 250 });
  assert.equal(item.fromId, 'a'); assert.equal(item.fromSide, 'right');
  assert.equal(item.toId, 'b'); assert.equal(item.toSide, 'left');
  let points = api.features.endpoints(item);
  assert.equal(points[0].x, 100); assert.equal(points[0].y, 40);
  assert.equal(points[1].x, 300); assert.equal(points[1].y, 250);
  Object.assign(api.state.board.elements[0], { x: 40, y: 70 });
  Object.assign(api.state.board.elements[1], { x: 500, y: 300, w: 200, h: 140 });
  points = api.features.endpoints(item);
  assert.equal(points[0].x, 140); assert.equal(points[0].y, 110);
  assert.equal(points[1].x, 500); assert.equal(points[1].y, 370);
});
test('arrows can have one attached endpoint and one free endpoint', () => {
  const api = fixture(); api.state.board.elements = arrowObjects();
  const item = drawArrow(api, { x: -100, y: -100 }, { x: 305, y: 250 });
  assert.equal(item.fromId, null); assert.equal(item.toId, 'b');
  api.state.board.elements[1].x += 70;
  const points = api.features.endpoints(item);
  assert.equal(points[0].x, -100); assert.equal(points[0].y, -100); assert.equal(points[1].x, 370);
});
test('rotated objects and overlapping objects use visible geometry for attaching arrows', () => {
  const api = fixture(); api.state.board.elements = [{ id: 'rotated', type: 'rect', x: 0, y: 0, w: 100, h: 80, rotation: 90 }];
  const target = api.features.connectionTarget({ x: 50, y: 85 });
  assert.equal(target.id, 'rotated'); assert.equal(target.side, 'right');
  assert.ok(Math.abs(target.point.x - 50) < 1e-8); assert.ok(Math.abs(target.point.y - 90) < 1e-8);
  api.state.board.elements.push({ id: 'front', type: 'rect', x: 0, y: 0, w: 100, h: 100 });
  assert.equal(api.features.connectionTarget({ x: 50, y: 85 }).id, 'front');
  api.state.board.elements[1].hidden = true;
  assert.equal(api.features.connectionTarget({ x: 50, y: 85 }).id, 'rotated');
});
test('endpoint handles can reconnect and detach with cancellation restoring the binding and history', () => {
  const api = fixture(); api.state.board.elements = [...arrowObjects(), { id: 'c', type: 'rect', x: 600, y: 0, w: 100, h: 80 }];
  const item = drawArrow(api, { x: 95, y: 40 }, { x: 305, y: 250 });
  function beginEndpoint() {
    const [from, to] = api.features.endpoints(item), event = pointer(to.x, to.y);
    event.target.closest = selector => selector === '[data-endpoint]' ? { dataset: { endpoint: 'to' } } : null;
    api.features.begin(event, to);
  }
  beginEndpoint(); api.features.move(pointer(605, 40)); api.features.end({ type: 'pointerup' });
  assert.equal(item.toId, 'c'); assert.equal(item.toSide, 'left');
  const depth = api.state.undo.length;
  beginEndpoint(); api.features.move(pointer(500, -100)); api.features.end({ type: 'pointercancel' });
  assert.equal(item.toId, 'c'); assert.equal(api.state.undo.length, depth);
  beginEndpoint(); api.features.move(pointer(500, -100)); api.features.end({ type: 'pointerup' });
  assert.equal(item.toId, null); assert.equal(item.toPoint.x, 500); assert.equal(item.fromId, 'a');
  api.undo(); assert.equal(api.state.board.elements.find(e => e.id === item.id).toId, 'c');
});
test('free, bound, and partially bound arrow endpoints survive JSON import', () => {
  const api = fixture(); api.state.board.elements = arrowObjects();
  drawArrow(api, { x: 95, y: 40 }, { x: 305, y: 250 });
  drawArrow(api, { x: -200, y: -200 }, { x: -100, y: -200 });
  drawArrow(api, { x: -200, y: 250 }, { x: 305, y: 250 });
  const result = api.validateBoard(JSON.parse(JSON.stringify(api.state.board)));
  const arrows = result.elements.filter(e => e.type === 'connector');
  assert.equal(arrows.length, 3);
  const ids = new Set(result.elements.map(e => e.id));
  assert.ok(ids.has(arrows[0].fromId)); assert.ok(ids.has(arrows[0].toId));
  assert.equal(arrows[1].fromId, null); assert.equal(arrows[1].toId, null); assert.equal(arrows[1].fromPoint.x, -200);
  assert.equal(arrows[2].fromId, null); assert.ok(ids.has(arrows[2].toId));
});
test('duplicating an arrow preserves attachments and offsets only free endpoints', () => {
  const api = fixture(); api.state.board.elements = arrowObjects();
  const item = drawArrow(api, { x: -100, y: -100 }, { x: 305, y: 250 });
  api.features.duplicate(); const copy = api.state.board.elements.find(e => e.id === api.state.selection[0]);
  assert.notEqual(copy.id, item.id); assert.equal(copy.toId, 'b'); assert.equal(copy.fromId, null);
  assert.ok(copy.fromPoint.x > item.fromPoint.x); assert.equal(copy.toSide, item.toSide);
  api.state.selection = ['a', 'b', item.id]; api.features.duplicate();
  const copies = api.state.board.elements.slice(-3), arrow = copies.find(e => e.type === 'connector');
  assert.ok(copies.some(e => e.id === arrow.toId)); assert.equal(arrow.fromId, null);
});
test('cancelled arrow creation restores history and a single click never creates an arrow', () => {
  for (const cancel of [true, false]) {
    const api = fixture(); api.state.tool = 'arrow'; api.state.redo = ['redo-marker'];
    api.features.begin(pointer(0, 0), { x: 0, y: 0 });
    if (cancel) api.features.move(pointer(200, 0));
    api.features.end({ type: cancel ? 'pointercancel' : 'pointerup' });
    assert.equal(api.state.board.elements.length, 0); assert.equal(api.state.undo.length, 0);
    assert.equal(api.state.redo[0], 'redo-marker'); assert.equal(api.state.tool, 'arrow');
  }
});

test('arrows attach to the nearest corner handle as well as side midpoints', () => {
  const api = fixture(); api.state.board.elements = arrowObjects();
  const item = drawArrow(api, { x: 97, y: 3 }, { x: 303, y: 203 });
  assert.equal(item.fromId, 'a'); assert.equal(item.fromSide, 'top-right');
  assert.equal(item.toId, 'b'); assert.equal(item.toSide, 'top-left');
  let points = api.features.endpoints(item);
  assert.equal(points[0].x, 100); assert.equal(points[0].y, 0);
  assert.equal(points[1].x, 300); assert.equal(points[1].y, 200);
  Object.assign(api.state.board.elements[0], { x: 40, y: 30, w: 200, h: 160 });
  points = api.features.endpoints(item); assert.equal(points[0].x, 240); assert.equal(points[0].y, 30);
  const imported = api.validateBoard(JSON.parse(JSON.stringify(api.state.board)));
  const importedArrow = imported.elements.find(e => e.id !== 'a' && e.type === 'connector');
  assert.equal(importedArrow.fromSide, 'top-right'); assert.equal(importedArrow.toSide, 'top-left');
});
test('all eight anchor locations stay attached through object rotation', () => {
  const api = fixture();
  const item = { id: 'a', type: 'rect', x: 100, y: 100, w: 200, h: 120, rotation: 30 };
  api.state.board.elements = [item];
  assert.equal(api.features.connectionAnchors.length, 8);
  for (const anchor of api.features.connectionAnchors) {
    const p = api.features.objectAnchor(item, anchor), target = api.features.connectionTarget(p);
    assert.equal(target.side, anchor, anchor); assert.equal(target.id, 'a');
    const arrow = { type: 'connector', fromId: 'a', fromSide: anchor, toPoint: { x: 700, y: 700 } };
    item.x += 20; item.y -= 10;
    const moved = api.features.endpoints(arrow)[0];
    assert.ok(Math.abs(moved.x - p.x - 20) < 1e-8, anchor);
    assert.ok(Math.abs(moved.y - p.y + 10) < 1e-8, anchor);
  }
});
function dragSelectedObject(api, item, dx, dy) {
  const start = item.type === 'connector' ? api.features.endpoints(item)[0] : { x: item.x + 5, y: item.y + 5 };
  const event = pointer(start.x, start.y);
  event.target.closest = selector => selector === '[data-element-id]' ? { dataset: { elementId: item.id } } : null;
  api.beginGesture(event);
  api.moveGesture(pointer(start.x + dx, start.y + dy));
  api.endGesture({ type: 'pointerup' });
}
test('Ctrl+D and Cmd+D select only all copies of a multiple selection and move them together', () => {
  for (const modifier of ['ctrlKey', 'metaKey']) {
    const api = fixture(), originals = [...arrowObjects(), { id: 'outside', type: 'rect', x: 700, y: 0, w: 80, h: 80 }];
    api.state.board.elements = originals; api.state.selection = ['a', 'b'];
    api.features.initializeFrameMembership();
    const originalSnapshot = JSON.stringify(originals);
    api.dispatchKey({ key: 'd', [modifier]: true, target: api.document.body, preventDefault(){} });
    const copies = api.state.board.elements.slice(3);
    assert.equal(copies.length, 2); assert.equal(api.state.selection.length, 2);
    assert.ok(copies.every(item => api.state.selection.includes(item.id)));
    assert.ok(!api.state.selection.some(key => ['a', 'b', 'outside'].includes(key)));
    const before = copies.map(item => ({ x: item.x, y: item.y }));
    dragSelectedObject(api, copies[0], 40, 60);
    copies.forEach((item, index) => { assert.equal(item.x, before[index].x + 40); assert.equal(item.y, before[index].y + 60); });
    assert.equal(JSON.stringify(api.state.board.elements.slice(0, 3)), originalSnapshot);
    assert.equal(api.state.selection.length, 2);
  }
});
test('automatically copied connections stay in the copied selection when dragging a selected arrow', () => {
  const api = fixture(); api.state.board.elements = arrowObjects();
  drawArrow(api, { x: 95, y: 40 }, { x: 305, y: 250 });
  api.state.selection = ['a', 'b']; api.features.duplicate();
  const copies = api.state.board.elements.slice(3), arrow = copies.find(item => item.type === 'connector');
  assert.equal(copies.length, 3); assert.equal(api.state.selection.length, 3);
  assert.ok(copies.every(item => api.state.selection.includes(item.id)));
  assert.ok(copies.some(item => item.id === arrow.fromId)); assert.ok(copies.some(item => item.id === arrow.toId));
  const before = api.features.endpoints(arrow).map(point => ({ ...point }));
  dragSelectedObject(api, arrow, 70, 30);
  assert.equal(api.state.selection.length, 3);
  api.features.endpoints(arrow).forEach((point, index) => { assert.equal(point.x, before[index].x + 70); assert.equal(point.y, before[index].y + 30); });
  assert.equal(api.state.board.elements[0].x, 0); assert.equal(api.state.board.elements[1].x, 300);
});
test('mixed copied selections translate free arrow endpoints along with their selected objects', () => {
  const api = fixture(); api.state.board.elements = arrowObjects();
  const free = drawArrow(api, { x: -300, y: -300 }, { x: -200, y: -300 });
  const partial = drawArrow(api, { x: 95, y: 40 }, { x: 200, y: -200 });
  api.state.selection = ['a', free.id, partial.id]; api.features.duplicate();
  const copies = api.state.board.elements.slice(4), arrows = copies.filter(item => item.type === 'connector');
  assert.equal(copies.length, 3); assert.equal(api.state.selection.length, 3);
  const before = arrows.map(item => api.features.endpoints(item).map(point => ({ ...point })));
  dragSelectedObject(api, arrows[0], 50, 80);
  arrows.forEach((item, i) => api.features.endpoints(item).forEach((point, j) => {
    assert.equal(point.x, before[i][j].x + 50); assert.equal(point.y, before[i][j].y + 80);
  }));
  assert.equal(api.state.selection.length, 3); assert.equal(free.fromPoint.x, -300); assert.equal(partial.toPoint.x, 200);
});
test('repeated duplication replaces the selection with the newest complete set of copies', () => {
  const api = fixture(); api.state.board.elements = arrowObjects(); api.state.selection = ['a', 'b'];
  api.features.duplicate(); const previousSelection = [...api.state.selection];
  api.features.duplicate(); assert.equal(api.state.board.elements.length, 6);
  assert.equal(api.state.selection.length, 2); assert.ok(api.state.selection.every(key => !previousSelection.includes(key)));
  assert.ok(api.state.board.elements.slice(4).every(item => api.state.selection.includes(item.id)));
  api.undo(); assert.equal(api.state.board.elements.length, 4);
  api.redo(); assert.equal(api.state.board.elements.length, 6);
});

function descendants(node) { return [node, ...(node.children || []).flatMap(descendants)]; }
test('multiple selection marks each visible selected object and follows actual arrow routing', () => {
  const api = fixture(), a = { ...arrowObjects()[0], rotation: 30 }, b = arrowObjects()[1];
  const arrow = { id: 'arrow', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: a.id, fromSide: 'right', toId: b.id, toSide: 'left', stroke: '#777' };
  api.state.board.elements = [a, b, arrow, { id: 'hidden', type: 'rect', x: 0, y: 0, w: 10, h: 10, hidden: true }];
  api.state.selection = [a.id, arrow.id, 'hidden'];
  for (const route of ['straight', 'elbow', 'curve']) {
    arrow.route = route;
    const root = api.node(`#selection-${route}`); api.drawSelection(root);
    const markers = descendants(root).filter(node => node['data-selected-element-id']);
    assert.equal(markers.length, 2);
    assert.ok(markers.some(node => node['data-selected-element-id'] === a.id && node.transform.includes('rotate(30 ')));
    assert.ok(!markers.some(node => [b.id, 'hidden'].includes(node['data-selected-element-id'])));
    const line = markers.find(node => node['data-selected-element-id'] === arrow.id);
    assert.equal(line['pointer-events'], 'none'); assert.equal(line['vector-effect'], 'non-scaling-stroke');
    const renderedArrow = api.node(`#arrow-${route}`); api.features.draw(renderedArrow, arrow);
    const visiblePath = renderedArrow.children.find(node => node.stroke === 'transparent');
    assert.equal(line.d, visiblePath.d);
  }
});
test('duplicated objects alone receive individual selection markers and deselection clears them', () => {
  const api = fixture(); api.state.board.elements = arrowObjects(); api.state.selection = ['a', 'b'];
  api.features.duplicate();
  const selectedIds = [...api.state.selection], root = api.node('#selection-after-duplicate'); api.drawSelection(root);
  const markers = descendants(root).filter(node => node['data-selected-element-id']);
  assert.equal(markers.length, 2); assert.ok(markers.every(node => selectedIds.includes(node['data-selected-element-id'])));
  assert.ok(markers.every(node => !['a', 'b'].includes(node['data-selected-element-id'])));
  api.state.selection = []; const cleared = api.node('#selection-cleared'); api.drawSelection(cleared); assert.equal(cleared.children.length, 0);
  api.state.selection = [selectedIds[0]]; const single = api.node('#selection-single'); api.drawSelection(single);
  assert.equal(descendants(single).filter(node => node['data-selected-element-id']).length, 0);
  assert.ok(descendants(single).some(node => node.class === 'selection-outline'));
});
test('new and existing boards enable grid snapping without moving existing contents', () => {
  const api = fixture(); assert.equal(api.newBoard('Neu').settings.snap, true);
  const board = api.newBoard('Alt'); board.settings = { grid: 'dots', snap: false };
  board.elements = [{ id: 'legacy', type: 'rect', x: 13, y: 7, w: 153, h: 100 }];
  api.state.boards.push(board); api.loadBoard(board.id, false);
  assert.equal(board.settings.snap, true); assert.equal(board.settings.snapVersion, 1);
  assert.equal(board.elements[0].x, 13); assert.equal(board.elements[0].y, 7);
  board.settings.snap = false; api.loadBoard(board.id, false); assert.equal(board.settings.snap, false);
  const legacyImport = api.validateBoard({ ...JSON.parse(JSON.stringify(board)), settings: { snap: false } });
  assert.equal(legacyImport.settings.snap, true);
});
test('objects created in either drag direction snap their origin to the visible grid and preserve note formats', () => {
  for (const zoom of [1, .2]) for (const tool of ['note', 'note-wide', 'text', 'shape:rect', 'frame', 'structured:table', 'template:card']) {
    for (const backwards of [false, true]) {
      const api = fixture({ snap: true }); api.state.view.zoom = zoom; api.state.tool = tool;
      const from = backwards ? { x: 311, y: 265 } : { x: 13, y: 19 }, to = backwards ? { x: 13, y: 19 } : { x: 311, y: 265 };
      api.features.begin(pointer(from.x * zoom, from.y * zoom), from);
      api.features.move(pointer(to.x * zoom, to.y * zoom)); api.features.end({ type: 'pointerup' });
      const item = api.state.board.elements.find(e => e.id === api.state.selection[0]), step = api.features.gridSize();
      assert.ok(item, `${tool} at ${zoom}`); assert.equal(Math.abs(item.x % step), 0, tool); assert.equal(Math.abs(item.y % step), 0, tool);
      if (tool === 'note' || tool === 'note-wide') assert.ok(Math.abs(item.w / item.h - (tool === 'note' ? 1 : 16 / 9)) < 1e-8, tool);
    }
  }
});
test('moving one previously unaligned object places its origin on grid coordinates', () => {
  const api = fixture({ snap: true }), item = { id: 'item', type: 'rect', x: 13, y: 7, w: 100, h: 80 };
  api.state.board.elements = [item]; api.state.selection = [item.id];
  dragSelectedObject(api, item, 37, 18); assert.equal(item.x, 48); assert.equal(item.y, 24);
  api.undo(); assert.equal(api.state.board.elements[0].x, 13); assert.equal(api.state.board.elements[0].y, 7);
});
test('moving and duplicating a multiple selection snaps its common origin while preserving relative spacing', () => {
  const api = fixture({ snap: true }), a = { id: 'a', type: 'rect', x: 13, y: 7, w: 100, h: 80 }, b = { id: 'b', type: 'rect', x: 173, y: 44, w: 100, h: 80 };
  api.state.board.elements = [a, b]; api.state.selection = ['a', 'b'];
  dragSelectedObject(api, b, 37, 18);
  assert.equal(a.x, 48); assert.equal(a.y, 24); assert.equal(b.x - a.x, 160); assert.equal(b.y - a.y, 37);
  api.features.duplicate(); const copies = api.state.board.elements.slice(2);
  assert.equal(copies[0].x % 24, 0); assert.equal(copies[0].y % 24, 0);
  assert.equal(copies[1].x - copies[0].x, 160); assert.equal(copies[1].y - copies[0].y, 37);
});
test('frames and their contained contents use one shared snapped translation', () => {
  const api = fixture({ snap: true }), frame = { id: 'frame', type: 'frame', x: 13, y: 7, w: 500, h: 300 };
  const note = { id: 'note', type: 'note-square', x: 23, y: 41, w: 120, h: 120 };
  api.state.board.elements = [frame, note]; selectFrameFamily(api, frame);
  dragSelectedObject(api, frame, 37, 18);
  assert.equal(frame.x, 48); assert.equal(frame.y, 24); assert.equal(note.x - frame.x, 10); assert.equal(note.y - frame.y, 34);
});
test('rendered grid spacing and snapping share the same world coordinates at different zoom levels', () => {
  const api = fixture({ snap: true });
  for (const zoom of [1, 2, .5, .2]) {
    api.state.view = { x: 47, y: -31, zoom }; api.updateGrid();
    const step = api.features.gridSize(), style = api.node('#workspace').style;
    assert.equal(parseFloat(style['--grid-step']), step * zoom);
    assert.equal(parseFloat(style['--grid-half']), step * zoom / 2);
    const worldX = api.features.snap(-139), screenX = api.state.view.x + worldX * zoom;
    // The dot at the tile center is shifted back by half a tile; dot centers therefore equal the world-grid origin.
    const firstDot = parseFloat(style['--canvas-x']);
    assert.ok(Math.abs((screenX - firstDot) / (step * zoom) - Math.round((screenX - firstDot) / (step * zoom))) < 1e-8);
  }
});
test('free arrow endpoints snap to grid while attached endpoints stay exactly on their object handles', () => {
  const api = fixture({ snap: true });
  api.state.board.elements = [{ id: 'a', type: 'rect', x: 13, y: 7, w: 100, h: 80 }];
  const arrow = drawArrow(api, { x: 110, y: 10 }, { x: 311, y: 173 });
  assert.equal(arrow.fromId, 'a'); assert.equal(arrow.fromSide, 'top-right'); assert.equal(arrow.toId, null);
  const [from, to] = api.features.endpoints(arrow);
  assert.equal(from.x, 113); assert.equal(from.y, 7); assert.equal(to.x, 312); assert.equal(to.y, 168);
});
test('keyboard moves use grid steps, and disabling snapping allows fine positioning again', () => {
  const api = fixture({ snap: true }), item = { id: 'a', type: 'rect', x: 24, y: 48, w: 100, h: 80 };
  api.state.board.elements = [item]; api.state.selection = ['a'];
  api.dispatchKey({ key: 'ArrowRight', target: api.document.body, preventDefault(){} }); assert.equal(item.x, 48); assert.equal(item.y, 48);
  api.state.board.settings.snap = false;
  api.dispatchKey({ key: 'ArrowRight', target: api.document.body, preventDefault(){} }); assert.equal(item.x, 49);
});

test('double-click selects a frame on its free surface and edits only clicked object labels or the frame title', () => {
  const api = fixture(), frame = { id: 'f', type: 'frame', x: 0, y: 0, w: 600, h: 400, text: 'Bereich' };
  const note = { id: 'note', type: 'note-square', x: 40, y: 40, w: 120, h: 120, text: 'Idee' };
  api.state.board.elements = [frame, note];
  const dblclick = api.node('#canvas').listeners.dblclick[0];
  dblclick(pointer(500, 300)); assert.equal(api.state.selection[0], frame.id); assert.equal(api.state.editing, null);
  assert.equal(api.features.selectFrameBackground({ x: 60, y: 60 }), false);
  const objectEvent = pointer(60, 60); objectEvent.target.closest = selector => selector === '[data-element-id]' ? { dataset: { elementId: note.id } } : null;
  dblclick(objectEvent); assert.equal(api.state.selection[0], note.id); assert.equal(api.state.editing.elementId, note.id);
  api.finishTextEdit(true);
  const titleEvent = pointer(40, -20); titleEvent.target.closest = selector => selector === '[data-element-id]' ? { dataset: { elementId: frame.id } } : selector === '[data-frame-title]' ? {} : null;
  dblclick(titleEvent); assert.equal(api.state.editing.elementId, frame.id); assert.equal(api.state.editing.region.y, -43);
});
test('dragging a frame selected with its contents moves locked, hidden, and free-arrow members together', () => {
  const api = fixture({ snap: true }), frame = { id: 'f', type: 'frame', x: 13, y: 7, w: 600, h: 400 };
  const locked = { id: 'locked', type: 'rect', x: 53, y: 47, w: 100, h: 80, locked: true };
  const hidden = { id: 'hidden', type: 'rect', x: 173, y: 47, w: 100, h: 80, hidden: true };
  const arrow = { id: 'arrow', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromPoint: { x: 100, y: 200 }, toPoint: { x: 300, y: 220 }, arrow: true };
  const outside = { id: 'outside', type: 'rect', x: 700, y: 20, w: 100, h: 80 };
  api.state.board.elements = [frame, locked, hidden, arrow, outside];
  assert.equal(api.features.selectFrameBackground({ x: 500, y: 300 }), true);
  selectFrameFamily(api, frame);
  api.beginGesture(pointer(500, 300)); api.moveGesture(pointer(537, 318)); api.endGesture({ type: 'pointerup' });
  assert.equal(frame.x, 48); assert.equal(frame.y, 24);
  assert.equal(locked.x, 88); assert.equal(locked.y, 64); assert.equal(locked.locked, true);
  assert.equal(hidden.x, 208); assert.equal(hidden.y, 64); assert.equal(hidden.hidden, true);
  assert.equal(arrow.fromPoint.x, 135); assert.equal(arrow.fromPoint.y, 217);
  assert.equal(arrow.toPoint.x, 335); assert.equal(arrow.toPoint.y, 237); assert.equal(outside.x, 700);
  api.undo(); assert.equal(api.state.board.elements.find(e => e.id === arrow.id).fromPoint.x, 100);
});
test('duplicating a frame copies its nested frames, hidden contents, free arrows, and internal object connections exactly once', () => {
  const api = fixture();
  const frame = { id: 'f', type: 'frame', x: 0, y: 0, w: 700, h: 500 }, inner = { id: 'inner', type: 'frame', x: 100, y: 80, w: 400, h: 300 };
  const a = { id: 'a', type: 'rect', x: 130, y: 120, w: 100, h: 80, locked: true }, b = { id: 'b', type: 'rect', x: 300, y: 120, w: 100, h: 80, hidden: true };
  const free = { id: 'free', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromPoint: { x: 140, y: 280 }, toPoint: { x: 300, y: 280 } };
  const bound = { id: 'bound', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: 'a', fromSide: 'right', toId: 'b', toSide: 'left' };
  const outside = { id: 'outside', type: 'rect', x: 800, y: 120, w: 100, h: 80 }, external = { ...bound, id: 'external', toId: outside.id };
  api.state.board.elements = [frame, inner, a, b, free, bound, outside, external]; api.state.selection = [frame.id];
  api.features.initializeFrameMembership(); selectFrameFamily(api, frame);
  const originals = JSON.stringify(api.state.board.elements); api.features.duplicate();
  const copies = api.state.board.elements.slice(8); assert.equal(copies.length, 6);
  assert.equal(api.state.selection.length, 6); assert.ok(copies.every(item => api.state.selection.includes(item.id)));
  assert.equal(copies.filter(e => e.type === 'frame').length, 2);
  const copyA = copies.find(e => e.type === 'rect' && !e.hidden), copyB = copies.find(e => e.hidden);
  const copyBound = copies.find(e => e.type === 'connector' && e.fromId), copyFree = copies.find(e => e.type === 'connector' && !e.fromId);
  assert.equal(copyBound.fromId, copyA.id); assert.equal(copyBound.toId, copyB.id);
  assert.equal(copyFree.fromPoint.x - free.fromPoint.x, copyA.x - a.x);
  assert.equal(JSON.stringify(api.state.board.elements.slice(0, 8)), originals);
});
test('free frame surfaces select the innermost visible frame and exclude actual object and line hits', () => {
  const api = fixture(), outer = { id: 'outer', type: 'frame', x: 0, y: 0, w: 700, h: 500 }, inner = { id: 'inner', type: 'frame', x: 300, y: 100, w: 300, h: 300 };
  const note = { id: 'note', type: 'rect', x: 350, y: 150, w: 100, h: 80 }, path = { id: 'path', type: 'path', x: 40, y: 40, w: 100, h: 100, baseW: 100, baseH: 100, points: [[0, 0], [100, 100]] };
  api.state.board.elements = [outer, inner, note, path];
  assert.equal(api.features.frameAtPoint({ x: 320, y: 120 }).id, inner.id);
  assert.equal(api.features.frameAtPoint({ x: 360, y: 170 }), null);
  assert.equal(api.features.frameAtPoint({ x: 80, y: 80 }), null);
  assert.equal(api.features.frameAtPoint({ x: 80, y: 120 }).id, outer.id);
  inner.hidden = true; assert.equal(api.features.frameAtPoint({ x: 320, y: 120 }).id, outer.id);
});
test('frame containment uses rotated object corners and excludes partially overlapping objects', () => {
  const api = fixture(), frame = { id: 'f', type: 'frame', x: 100, y: 100, w: 200, h: 200, rotation: 45 };
  const inside = { id: 'inside', type: 'rect', x: 180, y: 180, w: 40, h: 40 }, overlap = { id: 'overlap', type: 'rect', x: 100, y: 100, w: 40, h: 40 };
  assert.equal(api.features.frameContains(frame, inside), true); assert.equal(api.features.frameContains(frame, overlap), false);
});

test('a selection rectangle inside a frame selects its objects without selecting the whole frame', () => {
  const api = fixture(), frame = { id: 'frame', type: 'frame', x: 0, y: 0, w: 600, h: 400 };
  const note = { id: 'note', type: 'rect', x: 60, y: 60, w: 100, h: 80 };
  api.state.board.elements = [frame, note];
  api.state.gesture = { type: 'marquee', startWorld: { x: 40, y: 40 }, current: { x: 180, y: 160 }, moved: true };
  api.endGesture({ type: 'pointerup' });
  assert.equal(api.state.selection.length, 1); assert.equal(api.state.selection[0], note.id);
});
function selectFrameFamily(api, frame) {
  api.state.selection = api.features.selectionIds([frame.id], true);
}
function overlappingFrameFixture() {
  const api = fixture(), frame = { id: 'frame', frameId: null, type: 'frame', x: 0, y: 0, w: 600, h: 400 };
  const a = { id: 'a', frameId: frame.id, type: 'rect', x: 100, y: 100, w: 100, h: 80 };
  const b = { id: 'b', frameId: frame.id, type: 'rect', x: 280, y: 100, w: 100, h: 80 };
  const arrow = { id: 'link', frameId: frame.id, type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: a.id, fromSide: 'right', toId: b.id, toSide: 'left' };
  api.state.board.elements = [frame, a, b, arrow]; selectFrameFamily(api, frame);
  return api;
}
test('overlapping frame duplicates move only their own copies and never capture original objects', () => {
  const api = overlappingFrameFixture(), original = JSON.stringify(api.state.board.elements);
  api.features.duplicate(); const copies = api.state.board.elements.slice(4), ids = new Set(api.state.selection);
  assert.equal(ids.size, 4);
  assert.ok(api.features.movementMembers(copies).every(item => ids.has(item.id)));
  dragSelectedObject(api, copies.find(e => e.type === 'frame'), 100, 60);
  assert.equal(JSON.stringify(api.state.board.elements.slice(0, 4)), original);
  assert.ok(api.state.selection.every(key => ids.has(key))); assert.equal(api.state.selection.length, 4);
});
test('moving the original frame does not capture an overlapping frame copy or its contents', () => {
  const api = overlappingFrameFixture(); api.features.duplicate();
  const copies = JSON.stringify(api.state.board.elements.slice(4)), frame = api.state.board.elements[0];
  api.state.selection = [frame.id]; dragSelectedObject(api, frame, 80, 40);
  assert.equal(JSON.stringify(api.state.board.elements.slice(4)), copies);
});
test('repeated duplication of an overlapping frame copies its own members exactly once each time', () => {
  const api = overlappingFrameFixture(); api.features.duplicate();
  api.features.duplicate(); assert.equal(api.state.board.elements.length, 12); assert.equal(api.state.selection.length, 4);
  const newest = api.state.board.elements.slice(-4), frame = newest.find(e => e.type === 'frame');
  assert.ok(newest.filter(e => e.type !== 'frame').every(e => e.frameId === frame.id));
});

test('selecting only the copied frame keeps membership isolated through keyboard movement, undo, and redo', () => {
  const api = overlappingFrameFixture(), original = JSON.stringify(api.state.board.elements);
  api.dispatchKey({ key: 'd', ctrlKey: true, target: api.document.body, preventDefault(){} });
  const copies = api.state.board.elements.slice(4), frame = copies.find(item => item.type === 'frame');
  api.state.selection = [frame.id];
  api.features.key({ key: 'ArrowRight', preventDefault(){} });
  assert.equal(JSON.stringify(api.state.board.elements.slice(0, 4)), original);
  assert.equal(frame.x, 29); assert.equal(copies.find(item => item.type === 'rect').x, 128);
  api.undo(); api.redo();
  const members = api.features.movementMembers(api.state.board.elements.filter(item => item.id === frame.id));
  assert.equal(members.length, 4); assert.ok(members.every(item => item.id !== 'a' && item.id !== 'b'));
  api.undo(); api.undo(); assert.equal(api.state.board.elements.length, 4);
});
test('copy and paste remaps overlapping frame membership and selects only the pasted contents', () => {
  const api = overlappingFrameFixture(), original = JSON.stringify(api.state.board.elements);
  const key = value => ({ key: value, ctrlKey: true, preventDefault(){} });
  api.features.key(key('c')); api.features.key(key('v'));
  const frame = api.state.board.elements.slice(4).find(item => item.type === 'frame');
  api.state.selection = [frame.id]; dragSelectedObject(api, frame, 100, 100);
  assert.equal(JSON.stringify(api.state.board.elements.slice(0, 4)), original);
  assert.equal(api.features.movementMembers([frame]).length, 4);
});
test('saving, reloading, and JSON import preserve separate ownership of overlapping frames', () => {
  const api = overlappingFrameFixture(); api.features.duplicate();
  const saved = JSON.parse(JSON.stringify(api.state.board));
  api.state.boards = [saved]; api.loadBoard(saved.id);
  const copy = saved.elements[4], original = JSON.stringify(saved.elements.slice(0, 4));
  api.state.selection = [copy.id]; dragSelectedObject(api, copy, 50, 20);
  assert.equal(JSON.stringify(saved.elements.slice(0, 4)), original);
  const imported = api.validateBoard(JSON.parse(JSON.stringify(saved)));
  api.state.board = imported; const importedCopy = imported.elements[4];
  const ids = new Set(api.features.movementMembers([importedCopy]).map(item => item.id));
  assert.equal(ids.size, 4); assert.ok(imported.elements.slice(0, 4).every(item => !ids.has(item.id)));
  assert.ok(imported.elements.slice(5).every(item => item.frameId === importedCopy.id));
});
test('legacy boards infer the smallest containing frame once and preserve ownership after overlap', () => {
  const api = fixture(), outer = { id: 'outer', type: 'frame', x: 0, y: 0, w: 600, h: 400 };
  const inner = { id: 'inner', type: 'frame', x: 50, y: 50, w: 300, h: 250 };
  const note = { id: 'note', type: 'rect', x: 100, y: 100, w: 100, h: 80 };
  api.state.board.elements = [outer, inner, note]; api.loadBoard(api.state.board.id);
  assert.equal(note.frameId, inner.id); assert.equal(inner.frameId, outer.id);
  selectFrameFamily(api, outer); api.features.duplicate();
  assert.equal(api.features.movementMembers([outer]).length, 3);
  assert.equal(api.features.movementMembers([api.state.board.elements[3]]).length, 3);
});
test('creating a surrounding frame adopts existing objects and dragging an object out or back in updates its membership', () => {
  const api = fixture(), note = { id: 'note', frameId: null, type: 'rect', x: 100, y: 100, w: 100, h: 80 };
  api.state.board.elements = [note]; api.state.tool = 'frame';
  api.features.begin(pointer(0, 0), { x: 0, y: 0 }); api.features.move(pointer(600, 400)); api.features.end({ type: 'pointerup' });
  const frame = api.state.board.elements.find(item => item.type === 'frame');
  assert.equal(note.frameId, frame.id);
  api.state.selection = [note.id]; dragSelectedObject(api, note, 800, 0);
  assert.equal(note.frameId, null); assert.equal(api.features.movementMembers([frame]).length, 1);
  dragSelectedObject(api, note, -800, 0);
  assert.equal(note.frameId, frame.id); assert.equal(api.features.movementMembers([frame]).length, 2);
});
test('objects drawn in a frame become its members without changing overlapping originals', () => {
  const api = overlappingFrameFixture(); api.features.duplicate();
  const copy = api.state.board.elements[4], original = JSON.stringify(api.state.board.elements.slice(0, 4));
  api.state.tool = 'note'; api.features.begin(pointer(460, 250), { x: 460, y: 250 });
  api.features.move(pointer(540, 330)); api.features.end({ type: 'pointerup' });
  const note = api.state.board.elements.at(-1);
  assert.equal(note.frameId, copy.id); assert.equal(JSON.stringify(api.state.board.elements.slice(0, 4)), original);
  assert.equal(api.features.movementMembers([copy]).length + api.features.movementMembers([api.state.board.elements[0]]).length, 9);
});

function frameFamilyFixture() {
  const api = overlappingFrameFixture(), items = api.state.board.elements;
  items.find(item => item.id === 'a').locked = true;
  items.find(item => item.id === 'b').hidden = true;
  items.push({ id: 'inner', frameId: 'frame', type: 'frame', x: 400, y: 50, w: 150, h: 150 },
    { id: 'inner-note', frameId: 'inner', type: 'rect', x: 420, y: 70, w: 50, h: 40 },
    { id: 'free', frameId: 'frame', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromPoint: { x: 100, y: 250 }, toPoint: { x: 300, y: 250 } },
    { id: 'outside', frameId: null, type: 'rect', x: 800, y: 100, w: 100, h: 80 },
    { id: 'external', frameId: null, type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: 'a', fromSide: 'right', toId: 'outside', toSide: 'left' });
  selectFrameFamily(api, items[0]);
  return api;
}
test('direct frame selection selects only the frame while an enclosing rectangle selects its complete family', () => {
  const api = frameFamilyFixture(); api.state.selection = [];
  api.node('#canvas').listeners.dblclick[0](pointer(500, 350));
  assert.deepEqual(Array.from(api.state.selection), ['frame']);
  api.state.gesture = { type: 'marquee', startWorld: { x: -10, y: -10 }, current: { x: 620, y: 420 }, moved: true };
  api.endGesture({ type: 'pointerup' });
  assert.deepEqual(new Set(api.state.selection), new Set(['frame', 'a', 'b', 'link', 'inner', 'inner-note', 'free']));
  const root = api.node('#frame-family-selection'); api.drawSelection(root);
  const markers = descendants(root).filter(node => node['data-selected-element-id']).map(node => node['data-selected-element-id']);
  assert.deepEqual(new Set(markers), new Set(['frame', 'a', 'inner', 'inner-note', 'free']));
});
test('frame border clicks and Shift toggles select only the frame; a selection rectangle includes the family', () => {
  const api = overlappingFrameFixture(), frame = api.state.board.elements[0]; api.state.selection = [];
  const click = pointer(0, 0); click.target.closest = selector => selector === '[data-element-id]' ? { dataset: { elementId: frame.id } } : null;
  api.beginGesture(click); api.endGesture({ type: 'pointerup' });
  assert.equal(api.state.selection.length, 1);
  api.beginGesture({ ...click, shiftKey: true }); api.endGesture({ type: 'pointerup' });
  assert.equal(api.state.selection.length, 0);
  api.state.gesture = { type: 'marquee', startWorld: { x: -10, y: -10 }, current: { x: 620, y: 420 }, moved: true };
  api.endGesture({ type: 'pointerup' }); assert.equal(api.state.selection.length, 4);
});
test('Delete and Backspace remove a frame, its nested and locked or hidden contents, and incident connections in one undo step', () => {
  for (const key of ['Delete', 'Backspace']) {
    const api = frameFamilyFixture(), snapshot = JSON.stringify(api.state.board.elements);
    selectFrameFamily(api, api.state.board.elements[0]);
    let prevented = false;
    api.dispatchKey({ key, target: api.document.body, preventDefault(){ prevented = true; } });
    assert.equal(prevented, true); assert.equal(api.state.board.elements.length, 1);
    assert.equal(api.state.board.elements[0].id, 'outside'); assert.equal(api.state.selection.length, 0);
    assert.equal(api.state.undo.length, 1);
    api.undo(); assert.equal(JSON.stringify(api.state.board.elements), snapshot);
    api.redo(); assert.equal(api.state.board.elements.length, 1);
  }
});
test('selecting and deleting either overlapping frame never selects or deletes the other family', () => {
  for (const removeCopy of [false, true]) {
    const api = overlappingFrameFixture(); api.features.duplicate();
    const copies = api.state.board.elements.slice(4), frame = removeCopy ? copies[0] : api.state.board.elements[0];
    const survivors = JSON.stringify(removeCopy ? api.state.board.elements.slice(0, 4) : copies);
    selectFrameFamily(api, frame); api.render();
    assert.equal(api.state.selection.length, 4);
    assert.ok(api.state.selection.every(key => removeCopy ? copies.some(item => item.id === key) : !copies.some(item => item.id === key)));
    api.dispatchKey({ key: 'Delete', target: api.document.body, preventDefault(){} });
    assert.equal(JSON.stringify(api.state.board.elements), survivors);
  }
});
test('Delete and Backspace while editing a frame title or a property do not remove the frame family', () => {
  const api = overlappingFrameFixture(), frame = api.state.board.elements[0];
  api.beginTextEdit(frame, { region: { x: 0, y: -43, w: frame.w, h: 35 } });
  for (const key of ['Delete', 'Backspace']) api.dispatchKey({ key, target: api.state.editing.editor, preventDefault(){} });
  assert.equal(api.state.board.elements.length, 4);
  api.finishTextEdit(true); api.document.activeElement.tagName = 'INPUT';
  api.dispatchKey({ key: 'Delete', target: api.document.activeElement, preventDefault(){} });
  assert.equal(api.state.board.elements.length, 4);
});
test('a locked selected frame protects its entire family from cascade deletion', () => {
  const api = overlappingFrameFixture(); api.state.board.elements[0].locked = true;
  api.render(); assert.equal(api.state.selection.length, 4);
  api.dispatchKey({ key: 'Backspace', target: api.document.body, preventDefault(){} });
  assert.equal(api.state.board.elements.length, 4); assert.equal(api.state.undo.length, 0);
});
test('all UML models round-trip inside their own frames and duplicate as independent atomic diagrams', () => {
  for (const type of ['class', 'usecase', 'sequence', 'activity', 'state', 'component']) {
    const api = fixture(), model = api.uml.example(type);
    api.state.board.elements = [{ id: 'uml-frame', type: 'frame', frameId: null, x: 0, y: 0, w: model.width, h: model.height, text: model.name, uml: model }];
    const imported = api.validateBoard(JSON.parse(JSON.stringify(api.state.board)));
    assert.equal(imported.elements.length, 1); assert.equal(imported.elements[0].uml.type, type);
    assert.equal(JSON.stringify(imported.elements[0].uml), JSON.stringify(model)); assert.notEqual(imported.elements[0].id, 'uml-frame');
    api.state.selection = ['uml-frame']; api.features.duplicate();
    assert.equal(api.state.board.elements.length, 2);
    const copy = api.state.board.elements[1]; copy.uml.nodes[0].name = 'Kopie';
    assert.notEqual(api.state.board.elements[0].uml.nodes[0].name, 'Kopie');
    assert.ok(Math.abs(api.features.fixedAspect(copy) - model.width / model.height) < 1e-10);
  }
});
test('UML imports reject invalid versions, types, identifiers, coordinates and dangling relationships', () => {
  const api = fixture();
  for (const corrupt of [
    m => m.version = 2, m => m.type = '__proto__', m => m.nodes[0].kind = 'html', m => m.nodes[0].id = 'bad) url(https://example.com)',
    m => m.nodes[0].x = -1, m => m.nodes[0].w = 0, m => m.nodes[0].y = Infinity, m => m.nodes[0].x = 12001,
    m => m.nodes[1].id = m.nodes[0].id, m => m.edges[0].to = 'missing', m => m.edges[0].kind = 'javascript',
    m => m.edges[0].label = 'x'.repeat(501), m => m.nodes[0].attributes = 'x'.repeat(4001)
  ]) {
    const model = api.uml.example(); corrupt(model);
    assert.throws(() => api.validateBoard({ elements: [{ id: 'uml', type: 'frame', x: 0, y: 0, w: 960, h: 600, uml: model }] }), /UML/);
  }
  assert.throws(() => api.validateBoard({ elements: [{ id: 'uml', type: 'rect', x: 0, y: 0, w: 960, h: 600, uml: api.uml.example() }] }), /Frame/);
});
test('ordinary objects never become internal contents of a managed UML frame', () => {
  const api = fixture();
  const uml = { id: 'uml', type: 'frame', x: 0, y: 0, w: 960, h: 600, uml: api.uml.example() };
  const object = { id: 'ordinary', type: 'rect', x: 100, y: 100, w: 80, h: 80 };
  api.state.board.elements = [uml, object]; api.features.initializeFrameMembership();
  assert.equal(object.frameId, null); assert.equal(api.features.selectionIds(['uml'], true).length, 1);
  api.features.refreshFrameMembership([uml], true); assert.equal(object.frameId, null);
});
test('the wireframe catalog contains the essential app components, all render and survive JSON import', () => {
  const api = fixture(), ids = new Set(api.wireframes.catalog.map(entry => entry.id));
  assert.ok(ids.size >= 40); assert.equal(ids.size, api.wireframes.catalog.length);
  for (const kind of ['app-screen', 'button', 'text-input', 'text-area', 'select', 'checkbox', 'radio', 'switch', 'slider', 'app-bar', 'bottom-nav', 'tabs', 'card', 'list', 'table', 'image', 'dialog', 'bottom-sheet', 'alert', 'progress']) assert.ok(ids.has(kind), kind);
  for (const entry of api.wireframes.catalog) {
    const item = api.wireframes.create(entry.id); api.wireframes.validate(item);
    api.state.board.elements = [item]; api.render();
    const imported = api.validateBoard(JSON.parse(JSON.stringify(api.state.board))).elements[0];
    assert.equal(imported.wireframeKind, entry.id); assert.equal(imported.type, item.type);
    for (const key of ['text', 'title', 'label', 'buttonText', 'cancelText', 'fill', 'textColor', 'accent', 'checked', 'value']) assert.equal(imported[key], item[key], `${entry.id} ${key}`);
    assert.equal(JSON.stringify(imported.items), JSON.stringify(item.items)); assert.equal(JSON.stringify(imported.cells), JSON.stringify(item.cells));
  }
});
test('wireframes support click placement, drag sizing and cancellation without extra history', () => {
  for (const kind of ['button', 'text-input', 'app-screen', 'avatar']) for (const drag of [false, true]) {
    const api = fixture({ snap: true }), config = api.wireframes.catalog.find(e => e.id === kind);
    api.state.tool = `wireframe:${kind}`;
    api.features.begin(pointer(300, 240), { x: 300, y: 240 });
    if (drag) api.features.move(pointer(100, 80));
    api.features.end({ type: 'pointerup' });
    const item = api.state.board.elements[0]; assert.equal(item.wireframeKind, kind); assert.equal(api.state.selection[0], item.id);
    assert.ok(item.w >= 24 && item.h >= 24);
    if (!drag) { assert.equal(item.w, config.w); assert.equal(item.h, config.h); }
    if (kind === 'avatar') assert.equal(item.w, item.h);
    assert.equal(!!api.state.editing, item.type !== 'frame');
    if (api.state.editing) api.finishTextEdit(true);
    assert.equal(api.state.undo.length, 1); api.undo(); assert.equal(api.state.board.elements.length, 0); api.redo(); assert.equal(api.state.board.elements.length, 1);
  }
  const api = fixture(); api.state.tool = 'wireframe:button';
  api.features.begin(pointer(300, 240), { x: 300, y: 240 }); api.features.end({ type: 'pointercancel' });
  assert.equal(api.state.board.elements.length, 0); assert.equal(api.state.editing, null); assert.equal(api.state.undo.length, 0);
});
test('wireframe labels edit their real text paths and retain readable action colors', () => {
  for (const [kind, point, path] of [
    ['text-input', { x: 20, y: 10 }, ['label']], ['text-input', { x: 20, y: 60 }, ['text']],
    ['card', { x: 20, y: 112 }, ['title']], ['bottom-nav', { x: 180, y: 50 }, ['items', 1]],
    ['table', { x: 200, y: 100 }, ['cells', 1, 1]], ['dialog', { x: 240, y: 210 }, ['buttonText']]
  ]) {
    const api = fixture(), item = api.wireframes.create(kind); api.state.board.elements = [item];
    api.features.edit(item, point); assert.equal(JSON.stringify(api.state.editing.path), JSON.stringify(path), kind);
    api.state.editing.editor.value = 'Geändert'; api.state.editing.editor.listeners.input[0]();
    if (kind === 'dialog') { assert.equal(api.state.editing.container.style.color, '#ffffff'); assert.equal(api.state.editing.container.style.background, item.accent); }
    api.finishTextEdit(true); assert.equal(path.reduce((value, key) => value[key], item), 'Geändert');
  }
});
test('wireframe imports reject unknown components and malformed labels, lists, tables and control states', () => {
  const api = fixture();
  for (const corrupt of [
    item => item.wireframeKind = 'unknown', item => item.wireframeVersion = 2, item => item.type = 'rect',
    item => item.checked = 'yes', item => item.value = Infinity, item => item.activeIndex = .5,
    item => item.accent = 'url(https://example.com)', item => item.text = 'x'.repeat(4001),
    item => item.items = ['x'.repeat(301)], item => item.cells = [['A'], ['B', 'C']]
  ]) {
    const item = api.wireframes.create('button'); corrupt(item);
    assert.throws(() => api.validateBoard({ elements: [item] }), /Wireframe/);
  }
});

test('sticky-note attribution follows edits, preserves other notes and ignores view or profile changes', () => {
  const api = fixture(), { state, userProfile, pushHistory, markChanged } = api;
  state.user.name = 'Anna'; userProfile.resetTracking(); pushHistory();
  const a = { id: 'a', type: 'note-square', x: 0, y: 0, w: 160, h: 160, text: 'Erste Idee' };
  const b = { id: 'b', type: 'note', x: 240, y: 0, w: 320, h: 180, text: 'Zweite Idee' };
  state.board.elements.push(a, b); markChanged(); assert.equal(a.lastEditedBy, 'Anna'); assert.equal(b.lastEditedBy, 'Anna');
  state.user.name = 'Ben'; state.user.showNoteEditors = true; state.view.zoom = 2; markChanged();
  assert.equal(a.lastEditedBy, 'Anna'); assert.equal(b.lastEditedBy, 'Anna');
  pushHistory(); a.fill = '#fff2b7'; markChanged(); assert.equal(a.lastEditedBy, 'Ben'); assert.equal(b.lastEditedBy, 'Anna');
  api.undo(); assert.equal(state.board.elements[0].lastEditedBy, 'Anna');
  api.redo(); assert.equal(state.board.elements[0].lastEditedBy, 'Ben'); assert.equal(state.board.elements[1].lastEditedBy, 'Anna');
});

test('cancelled or unchanged inline note editing restores its previous editor and history', () => {
  for (const restoreText of [false, true]) {
    const api = fixture(), { state, userProfile } = api;
    const note = { id: 'a', type: 'note-square', x: 0, y: 0, w: 160, h: 160, text: 'Idee', lastEditedBy: 'Anna' };
    state.board.elements = [note]; state.user.name = 'Ben'; userProfile.resetTracking();
    api.beginTextEdit(note); const editor = state.editing.editor; editor.value = 'Änderung'; editor.listeners.input[0]();
    assert.equal(note.lastEditedBy, 'Ben');
    if (restoreText) { editor.value = 'Idee'; editor.listeners.input[0](); }
    api.finishTextEdit(restoreText); assert.equal(note.text, 'Idee'); assert.equal(note.lastEditedBy, 'Anna'); assert.equal(state.undo.length, 0);
  }
});

test('cancelling the first label edit keeps the creator name on the new blank sticky note', () => {
  const api = fixture(), { state, features } = api; state.user.name = 'Anna'; state.tool = 'note';
  features.begin(pointer(300, 240), { x: 300, y: 240 }); features.move(pointer(492, 432)); features.end({ type: 'pointerup' });
  const item = state.board.elements[0]; assert.equal(item.lastEditedBy, 'Anna'); assert.equal(state.editing.initialLastEditedBy, 'Anna');
  state.editing.editor.value = 'Verwerfen'; state.editing.editor.listeners.input[0](); api.finishTextEdit(false);
  assert.equal(item.text, ''); assert.equal(item.lastEditedBy, 'Anna'); assert.equal(state.undo.length, 1);
});

test('legacy notes keep unknown editors while new copies and group movements record the current name', () => {
  const api = fixture(), { state, userProfile } = api;
  const note = { id: 'old', type: 'note-square', x: 0, y: 0, w: 160, h: 160, text: 'Alt' };
  state.user.name = 'Ben'; state.board.elements = [note]; userProfile.resetTracking(); api.markChanged(); assert.equal(note.lastEditedBy, undefined);
  api.pushHistory(); state.board.elements.push({ ...note, id: 'copy', x: 180 }); api.markChanged(); assert.equal(state.board.elements[1].lastEditedBy, 'Ben');
  const group = { id: 'group', type: 'group', x: 0, y: 0, w: 160, h: 160, baseW: 160, baseH: 160, children: [note] };
  state.board.elements = [group]; userProfile.resetTracking(); api.pushHistory(); group.x = 24; api.markChanged(); assert.equal(note.lastEditedBy, 'Ben');
  note.frameId = 'layout'; state.user.name = 'Cara'; api.markChanged(); assert.equal(note.lastEditedBy, 'Ben');
});

test('note author metadata survives JSON import and rejects invalid names', () => {
  const api = fixture(); const note = { id: 'a', type: 'note-square', x: 0, y: 0, w: 160, h: 160, text: 'Idee', lastEditedBy: 'Anna' };
  const board = api.newBoard('Test'); board.elements = [note];
  assert.equal(api.validateBoard(JSON.parse(JSON.stringify(board))).elements[0].lastEditedBy, 'Anna');
  for (const value of [42, {}, 'x'.repeat(65)]) {
    const input = JSON.parse(JSON.stringify(board)); input.elements[0].lastEditedBy = value;
    assert.throws(() => api.validateBoard(input), /Bearbeitername/);
  }
  assert.equal(api.userProfile.normalizeName('  Anna\n Muster  '), 'Anna Muster');
});

test('grouping preserves object geometry and layers, moves atomically, and ungroups in place', () => {
  const api = fixture(), { state } = api;
  state.board.layers.push({ id: 'notes', name: 'Notizen', visible: true, locked: false });
  const originals = [
    { id: 'a', type: 'rect', layerId: 'notes', x: 120, y: 180, w: 120, h: 72, rotation: 30, fill: '#fff0aa', text: 'A' },
    { id: 'b', type: 'rect', layerId: 'notes', x: 320, y: 240, w: 96, h: 96, fill: '#dce9fc', text: 'B' }
  ];
  state.board.elements = structuredClone(originals); state.selection = ['a', 'b'];
  api.groupSelected();
  const group = state.board.elements[0];
  assert.equal(group.type, 'group'); assert.equal(group.layerId, 'notes');
  assert.deepEqual(Array.from(state.selection), [group.id]);
  const childSnapshot = JSON.stringify(group.children);
  dragSelectedObject(api, group, 80, -40);
  assert.equal(JSON.stringify(group.children), childSnapshot);
  api.ungroupSelected();
  assert.deepEqual(Array.from(state.selection), ['a', 'b']);
  for (const original of originals) {
    const child = state.board.elements.find(e => e.id === original.id);
    for (const key of ['w', 'h', 'fill', 'text', 'layerId']) assert.equal(child[key], original[key]);
    assert.equal(child.rotation, original.rotation || 0);
    assert.ok(Math.abs(child.x - original.x - 80) < 1e-8); assert.ok(Math.abs(child.y - original.y + 40) < 1e-8);
  }
  api.undo(); assert.equal(state.board.elements[0].type, 'group');
  api.redo(); assert.equal(state.board.elements.length, 2);
});

test('groups omit resize and rotation handles and ignore formatting and text edits including in mixed selections', () => {
  const api = fixture(), { state, features } = api;
  state.board.elements = arrowObjects(); state.selection = ['a', 'b']; api.groupSelected();
  const group = state.board.elements[0], snapshot = JSON.stringify(group);
  const root = api.node('#group-selection'); api.drawSelection(root);
  assert.equal(descendants(root).filter(node => node['data-handle']).length, 0);
  api.beginTextEdit(group); assert.equal(state.editing, null);
  assert.equal(features.edit(group), true);
  api.resizeItem(group, structuredClone(group), 'se', 100, 100);
  for (const key of ['b', 'i', 'u']) features.key({ key, ctrlKey: true, preventDefault() {} });
  for (const handle of ['se', 'rotate']) {
    const event = pointer(0, 0);
    event.target.closest = selector => selector === '[data-handle]' ? { dataset: { handle } } : null;
    assert.equal(features.begin(event, { x: 0, y: 0 }), true); assert.equal(state.gesture, null);
  }
  state.board.elements.push({ id: 'outside', type: 'rect', x: 700, y: 0, w: 100, h: 100 }); state.selection.push('outside');
  const mixed = api.node('#mixed-group-selection'); api.drawSelection(mixed);
  assert.equal(descendants(mixed).filter(node => node['data-handle']).length, 0);
  assert.equal(JSON.stringify(group), snapshot);
});

test('grouping and ungrouping respect object locks, layer locks, and require a complete selection', () => {
  for (const layerLock of [false, true]) {
    const api = fixture(), { state } = api;
    state.board.elements = arrowObjects(); state.selection = ['a', 'b'];
    if (layerLock) state.board.layers[0].locked = true; else state.board.elements[1].locked = true;
    api.groupSelected(); assert.equal(state.board.elements.length, 2); assert.equal(state.undo.length, 0);
    state.board.layers[0].locked = false; state.board.elements[1].locked = false; api.groupSelected();
    const group = state.board.elements[0];
    if (layerLock) state.board.layers[0].locked = true; else group.locked = true;
    const depth = state.undo.length;
    api.ungroupSelected(); assert.equal(state.board.elements[0], group); assert.equal(state.undo.length, depth);
  }
});

function connectedGroupFixture() {
  const api = fixture();
  api.state.board.elements = [
    ...arrowObjects().map(item => ({ ...item, x: item.x + 120, y: item.y + 120 })),
    { id: 'outside', type: 'rect', x: 800, y: 120, w: 100, h: 80 },
    { id: 'internal', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: 'a', fromSide: 'right', toId: 'b', toSide: 'left', route: 'curve' },
    { id: 'external', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: 'b', fromSide: 'right', toId: 'outside', toSide: 'left' },
    { id: 'free', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromPoint: { x: 160, y: 240 }, toPoint: { x: 250, y: 240 } }
  ];
  api.state.selection = ['a', 'b', 'free'];
  return api;
}
test('grouped internal, external and free arrows survive movement and ungrouping without losing bindings', () => {
  const api = connectedGroupFixture(), { state, features } = api;
  const original = Object.fromEntries(state.board.elements.filter(e => e.type === 'connector').map(e => [e.id, JSON.stringify(features.endpoints(e))]));
  api.groupSelected(); const group = state.board.elements.find(e => e.type === 'group');
  assert.deepEqual(Array.from(group.children, e => e.id), ['a', 'b', 'internal', 'free']);
  const external = state.board.elements.find(e => e.id === 'external');
  assert.equal(JSON.stringify(features.endpoints(external)), original.external);
  dragSelectedObject(api, group, 80, 40);
  const externalMoved = features.endpoints(external);
  const oldExternal = JSON.parse(original.external);
  assert.equal(externalMoved[0].x, oldExternal[0].x + 80); assert.equal(externalMoved[0].y, oldExternal[0].y + 40);
  assert.equal(externalMoved[1].x, oldExternal[1].x); assert.equal(externalMoved[1].y, oldExternal[1].y);
  api.ungroupSelected();
  for (const key of ['internal', 'free']) {
    const points = features.endpoints(state.board.elements.find(e => e.id === key)), old = JSON.parse(original[key]);
    for (let i = 0; i < 2; i++) { assert.equal(points[i].x, old[i].x + 80); assert.equal(points[i].y, old[i].y + 40); }
  }
  assert.equal(state.board.elements.length, 6);
});

test('nested groups copy and JSON round-trip with independent IDs and correct connection targets', () => {
  const api = connectedGroupFixture(), { state, features } = api;
  api.groupSelected(); const inner = state.board.elements.find(e => e.type === 'group');
  state.selection = [inner.id, 'outside']; api.groupSelected();
  const group = state.board.elements[0]; features.duplicate();
  const copy = state.board.elements.at(-1), originalIds = new Set();
  function walk(items, visit) { for (const item of items) { visit(item); if (item.children) walk(item.children, visit); } }
  walk([group], item => originalIds.add(item.id));
  walk([copy], item => {
    assert.ok(!originalIds.has(item.id));
    if (item.type === 'connector') for (const key of ['fromId', 'toId']) if (item[key]) assert.ok(!originalIds.has(item[key]));
  });
  const imported = api.validateBoard(JSON.parse(JSON.stringify(state.board)));
  state.board = imported;
  assert.equal(imported.elements.length, 2);
  assert.ok(imported.elements.every(item => item.fill === 'transparent'));
  walk(imported.elements, item => { if (item.type === 'connector') assert.ok(features.endpoints(item), item.id); });
  const restored = imported.elements[1]; state.selection = [restored.id]; api.ungroupSelected();
  const nested = state.board.elements.find(e => e.type === 'group' && e.id !== imported.elements[0].id);
  state.selection = [nested.id]; api.ungroupSelected();
  const ids = []; walk(state.board.elements, item => ids.push(item.id)); assert.equal(new Set(ids).size, ids.length);
});

test('deleting a group removes connections incident to nested members and undo restores everything', () => {
  const api = connectedGroupFixture(), { state } = api;
  api.groupSelected(); const before = JSON.stringify(state.board.elements);
  api.deleteSelected();
  assert.deepEqual(Array.from(state.board.elements, e => e.id), ['outside']);
  api.undo(); assert.equal(JSON.stringify(state.board.elements), before);
});

test('grouping a frame preserves its nested family and frame ownership when ungrouped', () => {
  const api = fixture(), { state } = api;
  state.board.elements = [
    { id: 'frame', type: 'frame', x: 100, y: 100, w: 400, h: 300, text: 'Bereich' },
    { id: 'inside', type: 'rect', x: 200, y: 200, w: 80, h: 80, frameId: 'frame' },
    { id: 'outside', type: 'rect', x: 600, y: 200, w: 80, h: 80, frameId: null }
  ]; state.selection = ['frame', 'outside']; api.groupSelected();
  const group = state.board.elements[0]; assert.equal(group.children.length, 3);
  dragSelectedObject(api, group, 80, 40); api.ungroupSelected();
  const inside = state.board.elements.find(e => e.id === 'inside');
  assert.equal(inside.frameId, 'frame'); assert.equal(inside.x, 280); assert.equal(inside.y, 240);
});

test('legacy group copies assign unique child IDs and groups stay within the JSON nesting limit', () => {
  const api = fixture(), { state, features } = api;
  state.board.elements = [{ id: 'legacy', type: 'group', layerId: 'default', x: 100, y: 100, w: 200, h: 100, baseW: 200, baseH: 100,
    children: [{ type: 'rect', x: 0, y: 0, w: 80, h: 80 }, { type: 'rect', x: 120, y: 0, w: 80, h: 80 }] }];
  state.selection = ['legacy']; features.duplicate();
  const copy = state.board.elements[1];
  assert.ok(copy.children.every(child => child.id)); assert.notEqual(copy.children[0].id, copy.children[1].id);
  state.selection = [copy.id]; api.ungroupSelected();
  for (let i = 0; i < 6; i++) {
    state.board.elements.push({ id: `next-${i}`, type: 'rect', x: 800, y: 100, w: 100, h: 100 });
    state.selection = state.board.elements.filter(e => e.id !== 'legacy').map(e => e.id); api.groupSelected();
  }
  api.validateBoard(JSON.parse(JSON.stringify(state.board)));
  const count = state.board.elements.length, depth = state.undo.length;
  state.board.elements.push({ id: 'too-deep', type: 'rect', x: 1000, y: 100, w: 100, h: 100 });
  state.selection = state.board.elements.filter(e => e.id !== 'legacy').map(e => e.id); api.groupSelected();
  assert.equal(state.board.elements.length, count + 1); assert.equal(state.undo.length, depth);
});

test('board background settings normalize legacy line grids to dots while preserving hidden grids and snapping', () => {
  const { features } = fixture();
  for (const grid of ['dots', 'lines', 'other', undefined]) assert.equal(features.gridSettings({ grid }).grid, 'dots');
  assert.equal(features.gridSettings({ grid: 'none' }).grid, 'none');
  assert.equal(features.gridSettings({ grid: 'none', snap: false, snapVersion: 1 }).snap, false);
});

test('Alt creates exact 16:9 frames in all drag directions with and without snapping', () => {
  for (const snap of [false, true]) for (const [dx, dy] of [[300, 90], [90, 200], [-300, 90], [300, -90], [-90, -200]]) {
    const { state, features, undo, redo } = fixture({ snap }); state.tool = 'frame';
    const start = { x: 480, y: 360 };
    features.begin({ ...pointer(start.x, start.y), altKey: true }, start);
    features.move({ ...pointer(start.x + dx, start.y + dy), altKey: true, shiftKey: true });
    const frame = state.board.elements[0];
    assert.ok(Math.abs(frame.w / frame.h - 16 / 9) < 1e-10);
    assert.ok(Math.abs((dx < 0 ? frame.x + frame.w : frame.x) - start.x) < 1e-8);
    assert.ok(Math.abs((dy < 0 ? frame.y + frame.h : frame.y) - start.y) < 1e-8);
    features.end({ type: 'pointerup', altKey: true });
    assert.ok(Math.abs(frame.w / frame.h - 16 / 9) < 1e-10); assert.equal(state.undo.length, 1);
    undo(); assert.equal(state.board.elements.length, 0);
    redo(); assert.ok(Math.abs(state.board.elements[0].w / state.board.elements[0].h - 16 / 9) < 1e-10);
  }
});

test('Alt resizing holds 16:9 at every frame handle while preserving its opposite anchor', () => {
  for (const snap of [false, true]) for (const handle of ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']) for (const delta of [[96, 72], [-900, -900]]) {
    const { resizeItem } = fixture({ snap });
    const start = { id: 'frame', type: 'frame', x: 240, y: 240, w: 480, h: 288 }, frame = { ...start };
    resizeItem(frame, start, handle, ...delta, true);
    const anchorX = handle.includes('w') ? 1 : handle.includes('e') ? 0 : .5;
    const anchorY = handle.includes('n') ? 1 : handle.includes('s') ? 0 : .5;
    assert.ok(Math.abs(frame.w / frame.h - 16 / 9) < 1e-10, handle);
    assert.ok(Math.abs(frame.x + anchorX * frame.w - start.x - anchorX * start.w) < 1e-8, handle);
    assert.ok(Math.abs(frame.y + anchorY * frame.h - start.y - anchorY * start.h) < 1e-8, handle);
    assert.ok(frame.w >= 24 && frame.h >= 24);
  }
});

test('Alt frame constraints are temporary and do not change other shape resize behavior', () => {
  const { state, features, resizeItem } = fixture(); state.tool = 'frame';
  features.begin(pointer(100, 100), { x: 100, y: 100 });
  features.move({ ...pointer(400, 200), altKey: true });
  assert.ok(Math.abs(state.board.elements[0].w / state.board.elements[0].h - 16 / 9) < 1e-10);
  features.move(pointer(400, 200)); assert.equal(state.board.elements[0].w, 300); assert.equal(state.board.elements[0].h, 100);
  features.end({ type: 'pointerup' });
  const start = { type: 'frame', x: 0, y: 0, w: 480, h: 288 }, frame = { ...start };
  resizeItem(frame, start, 'se', 120, 40, true); assert.ok(Math.abs(frame.w / frame.h - 16 / 9) < 1e-10);
  resizeItem(frame, start, 'se', 120, 40, false); assert.equal(frame.w, 600); assert.equal(frame.h, 328);
  const rect = { ...start, type: 'rect' }; resizeItem(rect, { ...rect }, 'se', 120, 40, true);
  assert.equal(rect.w, 600); assert.equal(rect.h, 328);
});

test('removed documents, slides, attachments and weblinks are hidden and rejected on JSON import', () => {
  const api = fixture();
  for (const type of ['document', 'slide', 'file', 'embed']) {
    const item = { id: type, type, x: 0, y: 0, w: 200, h: 150, title: 'Alt', text: 'Inhalt' };
    assert.equal(api.features.visible(item), false);
    assert.throws(() => api.validateBoard({ elements: [item] }), /Unbekannter Objekttyp/);
    api.state.tool = `structured:${type}`;
    assert.equal(api.features.begin(pointer(100, 100), { x: 100, y: 100 }), false);
    assert.equal(api.state.board.elements.length, 0); assert.equal(api.state.undo.length, 0);
  }
});

test('JSON image imports enforce PNG/JPG and the same 2 MB limit', () => {
  const { validateBoard } = fixture(), bytes = fs.readFileSync(path.join(root, 'tests/fixtures/sample.png')), limit = 2 * 1024 * 1024;
  const input = src => ({ elements: [{ id:'image',type:'image',x:0,y:0,w:40,h:30,src }] });
  for (const format of ['gif','webp','avif','svg+xml']) assert.throws(() => validateBoard(input(`data:image/${format};base64,AAAA`)), /ungültiges Bild/);
  const source = size => `data:image/png;base64,${Buffer.concat([bytes,Buffer.alloc(size-bytes.length)]).toString('base64')}`;
  assert.equal(validateBoard(input(source(limit))).elements[0].type, 'image');
  assert.throws(() => validateBoard(input(source(limit+1))), /ungültiges Bild/);
});
