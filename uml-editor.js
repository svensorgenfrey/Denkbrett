/* Local UML models and SVG editing. No network or runtime dependencies. */
function createDenkbrettUml(api) {
  'use strict';
  const { state, dom, $, $$, id, clone, clamp, svg, element: el, pushHistory, markChanged, render, toast } = api;
  const kinds = {
    class: 'Klasse', interface: 'Schnittstelle', enumeration: 'Enumeration', actor: 'Akteur', usecase: 'Anwendungsfall',
    participant: 'Teilnehmer', action: 'Aktion', decision: 'Entscheidung', initial: 'Start', final: 'Ende', fork: 'Parallelisierung',
    state: 'Zustand', component: 'Komponente', note: 'Notiz'
  };
  const relations = {
    association: 'Assoziation', directed: 'Gerichtete Assoziation', generalization: 'Vererbung (Kind → Eltern)',
    realization: 'Realisierung', aggregation: 'Aggregation (Ganzes → Teil)', composition: 'Komposition (Ganzes → Teil)', dependency: 'Abhängigkeit',
    include: '«include»', extend: '«extend»', sync: 'Synchroner Aufruf', async: 'Asynchrone Nachricht', return: 'Antwort',
    flow: 'Kontrollfluss', transition: 'Übergang'
  };
  const types = {
    class: { name: 'Klassendiagramm', nodes: ['class', 'interface', 'enumeration', 'note'], edges: ['association', 'directed', 'generalization', 'realization', 'aggregation', 'composition', 'dependency'] },
    usecase: { name: 'Anwendungsfalldiagramm', nodes: ['actor', 'usecase', 'note'], edges: ['association', 'include', 'extend', 'generalization'] },
    sequence: { name: 'Sequenzdiagramm', nodes: ['participant', 'actor'], edges: ['sync', 'async', 'return'] },
    activity: { name: 'Aktivitätsdiagramm', nodes: ['initial', 'action', 'decision', 'fork', 'final', 'note'], edges: ['flow'] },
    state: { name: 'Zustandsdiagramm', nodes: ['initial', 'state', 'decision', 'final', 'note'], edges: ['transition'] },
    component: { name: 'Komponentendiagramm', nodes: ['component', 'interface', 'note'], edges: ['dependency', 'realization', 'association'] }
  };
  const dialog = $('#uml-dialog');
  let draft = null, frameId = null, selectedId = null, drag = null, connectFrom = null, connecting = false;
  let view = null;
  let undo = [], redo = [], focusBefore = null, original = '';
  const canvas = () => $('#uml-canvas');
  const selected = () => draft?.nodes.find(n => n.id === selectedId) || draft?.edges.find(e => e.id === selectedId);
  const isOpen = () => !!dialog.open;
  const lines = text => String(text || '').replace(/\r/g, '').split('\n');
  const defaults = kind => {
    if (kind === 'actor') return { w: 112, h: 120 };
    if (kind === 'initial' || kind === 'final') return { w: 32, h: 32 };
    if (kind === 'decision') return { w: 100, h: 80 };
    if (kind === 'fork') return { w: 160, h: 16 };
    if (kind === 'class' || kind === 'interface' || kind === 'enumeration') return { w: 232, h: 168 };
    return { w: 200, h: kind === 'participant' ? 56 : kind === 'usecase' ? 90 : 88 };
  };
  function node(kind, x, y, name = kinds[kind]) { return { id: id(), kind, name, x, y, ...defaults(kind), attributes: '', operations: '' }; }
  function edge(from, to, kind, label = '') { return { id: id(), from: from.id, to: to.id, kind, label, fromMultiplicity: '', toMultiplicity: '', route: 'straight' }; }
  function example(type = 'class') {
    const model = { version: 1, type, name: types[type].name, width: 960, height: 600, nodes: [], edges: [] };
    const add = (...args) => { const n = node(...args); model.nodes.push(n); return n; };
    const link = (...args) => model.edges.push(edge(...args));
    if (type === 'class') {
      const a = add('class', 120, 180, 'Bestellung'), b = add('class', 600, 180, 'Position');
      a.attributes = '+ nummer: String\n- status: Status'; a.operations = '+ abschließen(): void';
      b.attributes = '+ anzahl: int\n+ preis: Decimal'; b.operations = '+ summe(): Decimal';
      link(a, b, 'composition', 'enthält'); model.edges[0].fromMultiplicity = '1'; model.edges[0].toMultiplicity = '1..*';
    } else if (type === 'usecase') {
      const a = add('actor', 100, 210, 'Kunde'), b = add('usecase', 390, 160, 'Bestellung aufgeben'), c = add('usecase', 650, 330, 'Bezahlen');
      link(a, b, 'association'); link(b, c, 'include');
    } else if (type === 'sequence') {
      const a = add('participant', 100, 40, 'Client'), b = add('participant', 400, 40, 'Service'), c = add('participant', 700, 40, 'Datenbank');
      link(a, b, 'sync', 'anfragen()'); link(b, c, 'sync', 'lesen()'); link(c, b, 'return', 'Daten'); link(b, a, 'return', 'Ergebnis');
    } else if (type === 'activity' || type === 'state') {
      const a = add('initial', 80, 260, ''), b = add(type === 'activity' ? 'action' : 'state', 210, 230, type === 'activity' ? 'Anfrage prüfen' : 'In Bearbeitung');
      const c = add(type === 'activity' ? 'decision' : 'state', 520, 230, type === 'activity' ? 'Gültig?' : 'Abgeschlossen'), d = add('final', 830, 260, '');
      const rel = type === 'activity' ? 'flow' : 'transition'; link(a, b, rel); link(b, c, rel); link(c, d, rel, type === 'activity' ? '[ja]' : 'fertig');
    } else {
      const a = add('component', 120, 220, 'Webanwendung'), b = add('component', 600, 220, 'Bestellservice'); link(a, b, 'dependency', 'verwendet');
    }
    return model;
  }
  function validate(model) {
    const fail = () => { throw new Error('Das UML-Diagramm enthält ungültige Daten.'); };
    if (!model || model.version !== 1 || !Object.hasOwn(types, model.type) || typeof model.name !== 'string' || model.name.length > 120) fail();
    if (!Number.isFinite(model.width) || !Number.isFinite(model.height) || model.width < 240 || model.height < 180 || model.width > 12000 || model.height > 12000) fail();
    if (!Array.isArray(model.nodes) || !Array.isArray(model.edges) || model.nodes.length > 150 || model.edges.length > 300) fail();
    if (model.type === 'sequence' && (model.edges.length > 200 || model.height < 168 + model.edges.length * 56)) fail();
    const config = types[model.type], ids = new Set();
    const text = (value, max) => typeof value === 'string' && value.length <= max;
    for (const n of model.nodes) {
      if (!n || !text(n.id, 100) || !/^[\w-]+$/.test(n.id) || ids.has(n.id) || !config.nodes.includes(n.kind) || !text(n.name, 240) || !text(n.attributes, 4000) || !text(n.operations, 4000)) fail();
      if (![n.x, n.y, n.w, n.h].every(Number.isFinite) || n.x < 0 || n.y < 0 || n.w < 16 || n.h < 16 || n.x + n.w > model.width || n.y + n.h > model.height) fail();
      ids.add(n.id);
    }
    const nodeIds = new Set(ids);
    for (const e of model.edges) {
      if (!e || !text(e.id, 100) || !/^[\w-]+$/.test(e.id) || ids.has(e.id) || !nodeIds.has(e.from) || !nodeIds.has(e.to) || !config.edges.includes(e.kind)) fail();
      if (!text(e.label, 500) || !text(e.fromMultiplicity, 40) || !text(e.toMultiplicity, 40) || !['straight', 'elbow'].includes(e.route)) fail();
      ids.add(e.id);
    }
    return model;
  }
  function remember() { undo.push(JSON.stringify(draft)); if (undo.length > 80) undo.shift(); redo = []; }
  function change(fn, full = false) { remember(); fn(); refresh(full); }
  function history(back) {
    const source = back ? undo : redo, target = back ? redo : undo;
    if (!source.length) return;
    target.push(JSON.stringify(draft)); draft = JSON.parse(source.pop()); selectedId = null; connectFrom = null; connecting = false; drag = null; fitView(); refresh(true);
  }
  function fitView() { view = { x: 0, y: 0, w: draft.width, h: draft.height }; }
  function zoom(factor, anchor = { x: view.x + view.w / 2, y: view.y + view.h / 2 }) {
    const width = clamp(view.w * factor, 120, draft.width * 4), ratio = width / view.w;
    view = { x: anchor.x - (anchor.x - view.x) * ratio, y: anchor.y - (anchor.y - view.y) * ratio, w: width, h: view.h * ratio }; refresh();
  }
  function fitModel() {
    for (const n of draft.nodes) {
      draft.width = Math.min(12000, Math.max(draft.width, Math.ceil((n.x + n.w + 48) / 24) * 24));
      draft.height = Math.min(12000, Math.max(draft.height, Math.ceil((n.y + n.h + 48) / 24) * 24));
    }
    if (draft.type === 'sequence') draft.height = Math.min(12000, Math.max(draft.height, 200 + draft.edges.length * 56));
  }
  function status(message) { $('#uml-status').textContent = message || (connecting ? connectFrom ? 'Ziel des Pfeils wählen.' : 'Start des Pfeils wählen.' : `${draft.nodes.length} Elemente · ${draft.edges.length} Verbindungen`); }
  function button(label, fn, parent, className = 'uml-button') {
    const b = el('button', className, label); b.type = 'button'; b.onclick = fn; parent.append(b); return b;
  }
  function field(parent, label, value, update, options = {}) {
    const wrap = el('label', 'uml-field'), caption = el('span', '', label);
    const input = el(options.multiline ? 'textarea' : options.choices ? 'select' : 'input');
    if (options.choices) for (const [value, name] of options.choices) { const opt = el('option', '', name); opt.value = value; input.append(opt); }
    if (!options.multiline && !options.choices) input.type = options.number ? 'number' : 'text';
    if (options.number) { input.min = 16; input.max = 4000; input.step = 8; }
    input.value = value; input.setAttribute('aria-label', label);
    if (options.multiline) { input.rows = 4; input.maxLength = 4000; } else if (!options.choices && !options.number) input.maxLength = 240;
    if (!options.local) input.addEventListener(options.choices || options.number ? 'change' : 'input', () => change(() => update(options.number ? clamp(Number(input.value) || 80, 16, 4000) : input.value)));
    wrap.append(caption, input); parent.append(wrap); return input;
  }
  function palette() {
    const target = $('#uml-palette'); target.replaceChildren();
    for (const kind of types[draft.type].nodes) button(`${kinds[kind]} hinzufügen`, () => addNode(kind), target, 'uml-palette-button');
  }
  function addNode(kind) {
    if (draft.nodes.length >= 150) { status('Maximal 150 Elemente pro Diagramm.'); return; }
    change(() => {
      const index = draft.nodes.length, n = node(kind, 72 + index % 3 * 288, draft.type === 'sequence' ? 40 : 72 + Math.floor(index / 3) * 216);
      let suffix = 2;
      while (draft.nodes.some(item => item.name === n.name)) n.name = `${kinds[kind]} ${suffix++}`;
      if (draft.type === 'sequence') n.x = 72 + index * 264;
      n.x = Math.min(n.x, 12000 - n.w - 48);
      draft.nodes.push(n); selectedId = n.id; fitModel();
      if (n.x < view.x || n.x + n.w > view.x + view.w || n.y < view.y || n.y + n.h > view.y + view.h) { view.x = n.x + n.w / 2 - view.w / 2; view.y = n.y + n.h / 2 - view.h / 2; }
    }, true);
    const name = $('#uml-properties input'); name?.focus(); name?.select?.();
  }
  function addEdge(from, to, kind = types[draft.type].edges[0], label = '') {
    if (draft.edges.length >= (draft.type === 'sequence' ? 200 : 300)) { status('Die maximale Anzahl an Verbindungen ist erreicht.'); return; }
    const a = draft.nodes.find(n => n.id === from), b = draft.nodes.find(n => n.id === to);
    if (!a || !b) return;
    change(() => { const e = edge(a, b, kind, label); draft.edges.push(e); selectedId = e.id; fitModel(); }, true);
  }
  function remove() {
    const item = selected(); if (!item) return;
    change(() => { draft.nodes = draft.nodes.filter(n => n.id !== item.id); draft.edges = draft.edges.filter(e => e.id !== item.id && e.from !== item.id && e.to !== item.id); selectedId = null; connectFrom = null; connecting = false; }, true);
  }
  function properties() {
    const parent = $('#uml-properties'); parent.replaceChildren();
    const item = selected();
    if (!item) { parent.append(el('p', 'uml-help', 'Wähle ein Element oder einen Pfeil, um seine Eigenschaften zu bearbeiten. Elemente lassen sich auf der Zeichenfläche verschieben.')); return; }
    const isNode = draft.nodes.includes(item);
    parent.append(el('h3', '', isNode ? kinds[item.kind] : 'Verbindung'));
    if (isNode) {
      field(parent, 'Name', item.name, value => { item.name = value; connectionForm(); });
      if (['class', 'interface', 'enumeration'].includes(item.kind)) {
        const grow = () => { item.h = Math.min(4000, 12000 - item.y - 48, Math.max(defaults(item.kind).h, 84 + (lines(item.attributes).length + lines(item.operations).length) * 18)); fitModel(); };
        field(parent, item.kind === 'enumeration' ? 'Werte (eine Zeile pro Wert)' : 'Attribute (eine Zeile pro Attribut)', item.attributes, value => { item.attributes = value; grow(); }, { multiline: true });
        if (item.kind !== 'enumeration') field(parent, 'Methoden (eine Zeile pro Methode)', item.operations, value => { item.operations = value; grow(); }, { multiline: true });
      }
      const row = el('div', 'uml-field-row'); parent.append(row);
      field(row, 'Breite', item.w, value => { item.w = Math.min(12000 - item.x - 48, Math.max(32, value)); fitModel(); }, { number: true });
      field(row, 'Höhe', item.h, value => { item.h = Math.min(12000 - item.y - 48, Math.max(24, value)); fitModel(); }, { number: true });
    } else {
      const choices = draft.nodes.map(n => [n.id, n.name || kinds[n.kind]]);
      field(parent, 'Von', item.from, value => item.from = value, { choices });
      field(parent, 'Nach', item.to, value => item.to = value, { choices });
      field(parent, 'Beziehung', item.kind, value => item.kind = value, { choices: types[draft.type].edges.map(k => [k, relations[k]]) });
      field(parent, 'Beschriftung', item.label, value => item.label = value);
      if (draft.type === 'class') {
        field(parent, 'Multiplizität am Start', item.fromMultiplicity, value => item.fromMultiplicity = value.slice(0, 40));
        field(parent, 'Multiplizität am Ziel', item.toMultiplicity, value => item.toMultiplicity = value.slice(0, 40));
      }
      if (draft.type === 'sequence') {
        const row = el('div', 'uml-field-row'); parent.append(row);
        for (const [label, delta] of [['Nachricht nach oben', -1], ['Nachricht nach unten', 1]]) button(label, () => change(() => {
          const index = draft.edges.indexOf(item), target = clamp(index + delta, 0, draft.edges.length - 1);
          draft.edges.splice(index, 1); draft.edges.splice(target, 0, item);
        }), row);
      } else field(parent, 'Linienführung', item.route, value => item.route = value, { choices: [['straight', 'Gerade'], ['elbow', 'Rechtwinklig']] });
    }
    button('Auswahl löschen', remove, parent, 'uml-button uml-danger');
  }
  function connectionForm() {
    const parent = $('#uml-connection'); parent.replaceChildren();
    if (draft.nodes.length < 1) { parent.append(el('p', 'uml-help', 'Füge zuerst ein Element hinzu.')); return; }
    const choices = draft.nodes.map(n => [n.id, n.name || kinds[n.kind]]);
    const from = field(parent, 'Verbindung von', choices[0][0], () => {}, { choices, local: true });
    const to = field(parent, 'Verbindung nach', choices[Math.min(1, choices.length - 1)][0], () => {}, { choices, local: true });
    const kind = field(parent, 'Verbindungstyp', types[draft.type].edges[0], () => {}, { choices: types[draft.type].edges.map(k => [k, relations[k]]), local: true });
    button('Verbindung hinzufügen', () => addEdge(from.value, to.value, kind.value), parent);
  }
  function refresh(full = false) {
    fitModel();
    $('#uml-name').value = draft.name; $('#uml-type').value = draft.type;
    $('#uml-undo').disabled = !undo.length; $('#uml-redo').disabled = !redo.length;
    $('#uml-delete').disabled = !selected(); $('#uml-connect').setAttribute('aria-pressed', String(connecting));
    paint(canvas(), draft, 'uml-editor', selectedId, true);
    canvas().setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
    $('#uml-zoom-value').textContent = `${Math.round(draft.width / view.w * 100)}%`;
    status();
    if (full) { palette(); properties(); connectionForm(); }
  }
  function autoLayout() {
    change(() => {
      let x = 72, y = 72, rowHeight = 0, column = 0;
      for (const n of draft.nodes) {
        if (draft.type !== 'sequence' && (column === 3 || x + n.w + 48 > 12000)) { x = 72; y += rowHeight + 72; rowHeight = 0; column = 0; }
        n.x = Math.min(x, 12000 - n.w - 48); n.y = draft.type === 'sequence' ? 40 : Math.min(y, 12000 - n.h - 48);
        x += n.w + 72; rowHeight = Math.max(rowHeight, n.h); column++;
      }
      draft.width = 960; draft.height = 600; fitModel();
      fitView();
    }, true);
  }
  function open(frame = null) {
    if (api.canEditBoard && !api.canEditBoard()) return;
    if (!state.board) return;
    if (frame && api.isLocked(frame)) { toast('Dieser UML-Frame ist gesperrt.'); return; }
    if (isOpen()) return;
    if (state.editing) api.finishTextEdit(true);
    try { draft = frame?.uml ? clone(validate(frame.uml)) : example(); }
    catch (error) { toast(error.message, 'error'); return; }
    frameId = frame?.id || null; selectedId = null; drag = null; connectFrom = null; connecting = false;
    undo = []; redo = []; original = JSON.stringify(draft); focusBefore = document.activeElement;
    fitView();
    $('#uml-save').textContent = frameId ? 'Änderungen übernehmen' : 'Diagramm erstellen';
    refresh(true); dialog.showModal(); $('#uml-name').focus();
  }
  function draftBoard(board) {
    if (!isOpen() || !draft || JSON.stringify(draft) === original) return null;
    const copy = clone(board);
    let frame = frameId && copy.elements.find(item => item.id === frameId);
    if (!frame) {
      frame = { id: id(), type: 'frame', frameId: null, x: 0, y: 0, w: draft.width, h: draft.height,
        fill: '#fff', stroke: '#c4d2c9', layerId: api.activeLayer() };
      copy.elements.push(frame);
    }
    frame.uml = clone(draft); frame.text = draft.name; frame.h = frame.w * draft.height / draft.width;
    return copy;
  }
  function close() {
    if (!isOpen()) return;
    dialog.close(); draft = null; drag = null; connectFrom = null; connecting = false;
    focusBefore?.focus?.({ preventScroll: true });
  }
  function save() {
    if (api.canEditBoard && !api.canEditBoard()) return;
    try { draft.name = draft.name.trim() || types[draft.type].name; validate(draft); }
    catch (error) { status(error.message); return; }
    let frame = frameId && state.board.elements.find(e => e.id === frameId);
    if (frameId && (!frame || api.isLocked(frame))) { status('Der Frame ist nicht mehr bearbeitbar.'); return; }
    if (frame && JSON.stringify(draft) === original) { close(); return; }
    pushHistory();
    const creating = !frame;
    if (!frame) {
      const center = { x: (dom.workspace.clientWidth / 2 - state.view.x) / state.view.zoom, y: (dom.workspace.clientHeight / 2 - state.view.y) / state.view.zoom };
      frame = { id: id(), type: 'frame', frameId: null, x: Math.round((center.x - draft.width / 2) / 24) * 24, y: Math.round((center.y - draft.height / 2) / 24) * 24,
        w: draft.width, h: draft.height, fill: '#fff', stroke: '#c4d2c9', layerId: api.activeLayer() };
      state.board.elements.push(frame);
    }
    frame.uml = clone(draft); frame.text = draft.name; frame.h = frame.w * draft.height / draft.width; state.selection = [frame.id]; state.contextFlyout = null;
    if (creating) {
      state.view.zoom = Math.min(state.view.zoom, Math.max(.05, Math.min((dom.workspace.clientWidth - 120) / frame.w, (dom.workspace.clientHeight - 150) / frame.h)));
      state.view.x = (dom.workspace.clientWidth - frame.w * state.view.zoom) / 2 - frame.x * state.view.zoom + 24;
      state.view.y = (dom.workspace.clientHeight - frame.h * state.view.zoom) / 2 - frame.y * state.view.zoom + 24;
    }
    close(); render(); markChanged();
  }
  function point(event) {
    const matrix = canvas().getScreenCTM();
    return matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()) : { x: 0, y: 0 };
  }
  function setup() {
    for (const [value, config] of Object.entries(types)) { const option = el('option', '', config.name); option.value = value; $('#uml-type').append(option); }
    $('#uml-name').addEventListener('input', event => { if (draft) change(() => draft.name = event.target.value.slice(0, 120)); });
    $('#uml-type').addEventListener('change', event => {
      const name = draft.name, previousType = draft.type;
      change(() => { draft = example(event.target.value); if (name !== types[previousType].name) draft.name = name; selectedId = null; connectFrom = null; connecting = false; fitView(); }, true);
    });
    $('#uml-save').addEventListener('click', save);
    $('#uml-cancel').addEventListener('click', close); $('#uml-close').addEventListener('click', close);
    $('#uml-undo').addEventListener('click', () => history(true)); $('#uml-redo').addEventListener('click', () => history(false));
    $('#uml-layout').addEventListener('click', autoLayout); $('#uml-delete').addEventListener('click', remove);
    $('#uml-connect').addEventListener('click', () => { connecting = !connecting; connectFrom = null; refresh(); });
    $('#uml-zoom-in').addEventListener('click', () => zoom(1 / 1.2)); $('#uml-zoom-out').addEventListener('click', () => zoom(1.2));
    $('#uml-fit').addEventListener('click', () => { fitView(); refresh(); });
    canvas().addEventListener('wheel', event => { event.preventDefault(); if (draft) zoom(Math.exp(event.deltaY * .0015), point(event)); }, { passive: false });
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('keydown', event => {
      event.stopPropagation();
      const editing = /INPUT|TEXTAREA|SELECT/.test(event.target.tagName), mod = event.ctrlKey || event.metaKey;
      if (mod && event.key === 'Enter') { event.preventDefault(); save(); }
      else if (mod && !editing && event.key.toLowerCase() === 'z') { event.preventDefault(); history(!event.shiftKey); }
      else if (!editing && ['Delete', 'Backspace'].includes(event.key)) { event.preventDefault(); remove(); }
      else if (event.key === 'Escape' && connecting) { event.preventDefault(); connecting = false; connectFrom = null; refresh(); }
    });
    canvas().addEventListener('pointerdown', event => {
      if (![0, 1].includes(event.button) || !draft) return;
      const nodeId = event.button === 1 ? null : event.target.closest('[data-uml-node]')?.dataset.umlNode;
      const edgeId = event.button === 1 ? null : event.target.closest('[data-uml-edge]')?.dataset.umlEdge;
      if (connecting && nodeId) {
        if (!connectFrom) { connectFrom = nodeId; selectedId = nodeId; refresh(); }
        else { const from = connectFrom; connecting = false; connectFrom = null; addEdge(from, nodeId); }
        event.preventDefault(); return;
      }
      selectedId = nodeId || edgeId || null;
      const item = draft.nodes.find(n => n.id === nodeId);
      if (item) { drag = { id: item.id, start: point(event), x: item.x, y: item.y, width: draft.width, height: draft.height, moved: false }; canvas().setPointerCapture(event.pointerId); }
      else if (!edgeId) { drag = { pan: true, start: point(event), matrix: canvas().getScreenCTM().inverse(), view: { ...view }, moved: false }; canvas().setPointerCapture(event.pointerId); }
      refresh(); properties(); event.preventDefault(); canvas().focus();
    });
    canvas().addEventListener('pointermove', event => {
      if (!drag || !draft) return;
      if (drag.pan) {
        const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(drag.matrix);
        view.x = drag.view.x - p.x + drag.start.x; view.y = drag.view.y - p.y + drag.start.y; drag.moved = true; refresh(); return;
      }
      const p = point(event), item = draft.nodes.find(n => n.id === drag.id);
      if (!item || Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < 3 && !drag.moved) return;
      if (!drag.moved) { remember(); drag.moved = true; }
      item.x = clamp(Math.round((drag.x + p.x - drag.start.x) / 8) * 8, 0, 12000 - item.w - 48);
      if (draft.type !== 'sequence') item.y = clamp(Math.round((drag.y + p.y - drag.start.y) / 8) * 8, 0, 12000 - item.h - 48);
      refresh();
    });
    const endDrag = event => {
      if (event.type === 'pointercancel' && drag?.moved) {
        if (drag.pan) view = drag.view;
        else { draft = JSON.parse(undo.pop()); redo = []; }
      }
      drag = null; if (draft) refresh();
    };
    canvas().addEventListener('pointerup', endDrag); canvas().addEventListener('pointercancel', endDrag);
  }

  function text(parent, value, x, y, options = {}) {
    const n = svg('text', { x, y, 'font-family': 'Segoe UI, Arial, sans-serif', 'font-size': options.size || 14, fill: '#2f4039', 'font-weight': options.bold ? 600 : 400,
      'text-anchor': options.center ? 'middle' : 'start', 'pointer-events': 'none', ...options.attrs });
    lines(value).forEach((line, i) => { const span = svg('tspan', { x, y: y + i * (options.lineHeight || 18) }); span.textContent = line; n.append(span); }); parent.append(n); return n;
  }
  function boundary(n, other) {
    const cx = n.x + n.w / 2, cy = n.y + (n.kind === 'actor' ? 48 : n.h / 2);
    const halfW = n.kind === 'actor' ? 26 : n.w / 2, halfH = n.kind === 'actor' ? 46 : n.h / 2;
    const dx = other.x + other.w / 2 - cx, dy = other.y + other.h / 2 - cy;
    if (!dx && !dy) return { x: cx + halfW, y: cy };
    const scale = ['usecase', 'initial', 'final'].includes(n.kind) ? 1 / Math.sqrt((dx / halfW) ** 2 + (dy / halfH) ** 2)
      : n.kind === 'decision' ? 1 / (Math.abs(dx) / halfW + Math.abs(dy) / halfH)
      : Math.min(halfW / Math.max(1e-8, Math.abs(dx)), halfH / Math.max(1e-8, Math.abs(dy)));
    return { x: cx + dx * scale, y: cy + dy * scale };
  }
  function marker(defs, prefix, name, path, fill, closed = false) {
    const n = svg('marker', { id: `${prefix}-${name}`, viewBox: '0 0 16 16', refX: 15, refY: 8, markerWidth: 16, markerHeight: 16, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' });
    n.append(svg('path', { d: path, fill, stroke: '#52685b', 'stroke-width': 1.5, 'stroke-linejoin': 'round', ...(closed ? {} : { 'stroke-linecap': 'round' }) })); defs.append(n);
  }
  function paint(target, model, prefix, selection = null, interactive = false) {
    target.replaceChildren(); target.setAttribute('viewBox', `0 0 ${model.width} ${model.height}`);
    const defs = svg('defs'); target.append(defs);
    marker(defs, prefix, 'open', 'M3 2 15 8 3 14', 'none');
    marker(defs, prefix, 'solid', 'M3 2 15 8 3 14Z', '#52685b', true);
    marker(defs, prefix, 'triangle', 'M2 1 15 8 2 15Z', '#fff', true);
    marker(defs, prefix, 'diamond', 'M1 8 8 2 15 8 8 14Z', '#fff', true);
    marker(defs, prefix, 'composition', 'M1 8 8 2 15 8 8 14Z', '#52685b', true);
    target.append(svg('rect', { width: model.width, height: model.height, fill: '#fff', 'pointer-events': 'all' }));
    if (interactive) {
      const pattern = svg('pattern', { id: `${prefix}-grid`, width: 24, height: 24, patternUnits: 'userSpaceOnUse' });
      pattern.append(svg('circle', { cx: 0, cy: 0, r: .8, fill: '#dce6df' })); defs.append(pattern);
      target.append(svg('rect', { width: model.width, height: model.height, fill: `url(#${prefix}-grid)`, 'pointer-events': 'none' }));
    }
    const sequence = model.type === 'sequence', edgeLayer = svg('g'), nodeLayer = svg('g');
    target.append(edgeLayer, nodeLayer);
    if (sequence) for (const n of model.nodes) edgeLayer.append(svg('line', { x1: n.x + n.w / 2, y1: n.y + n.h, x2: n.x + n.w / 2, y2: model.height - 32, stroke: '#9eaaa3', 'stroke-dasharray': '7 5' }));
    model.edges.forEach((e, index) => {
      const from = model.nodes.find(n => n.id === e.from), to = model.nodes.find(n => n.id === e.to); if (!from || !to) return;
      let a = boundary(from, to), b = boundary(to, from), d, labelX, labelY;
      if (sequence) { const y = 160 + index * 56; a = { x: from.x + from.w / 2, y }; b = { x: to.x + to.w / 2, y }; }
      if (from.id === to.id) {
        if (sequence) { b.y += 28; d = `M${a.x} ${a.y}h64v28H${b.x}`; labelX = a.x + 70; labelY = a.y + 16; }
        else { a = { x: from.x + from.w, y: from.y + from.h * .3 }; b = { x: a.x, y: from.y + from.h * .7 }; d = `M${a.x} ${a.y}h48V${b.y}H${b.x}`; labelX = a.x + 54; labelY = (a.y + b.y) / 2; }
      } else {
        d = e.route === 'elbow' && !sequence ? `M${a.x} ${a.y}H${(a.x + b.x) / 2}V${b.y}H${b.x}` : `M${a.x} ${a.y}L${b.x} ${b.y}`;
        labelX = (a.x + b.x) / 2; labelY = (a.y + b.y) / 2 - 9;
      }
      const g = svg('g', { ...(interactive ? { 'data-uml-edge': e.id, class: 'uml-edge' } : {}), 'pointer-events': interactive ? 'all' : 'none' }); edgeLayer.append(g);
      if (sequence && e.kind === 'sync') g.append(svg('rect', { x: b.x - 5, y: b.y, width: 10, height: 32, fill: '#e8f1eb', stroke: '#92a699' }));
      if (interactive) g.append(svg('path', { d, fill: 'none', stroke: 'transparent', 'stroke-width': 16 }));
      const dashed = ['dependency', 'realization', 'include', 'extend', 'return'].includes(e.kind);
      const end = ['generalization', 'realization'].includes(e.kind) ? 'triangle' : e.kind === 'sync' ? 'solid'
        : ['directed', 'dependency', 'include', 'extend', 'async', 'return', 'flow', 'transition'].includes(e.kind) ? 'open' : null;
      const start = ['aggregation', 'composition'].includes(e.kind) ? e.kind === 'aggregation' ? 'diamond' : 'composition' : null;
      g.append(svg('path', { d, fill: 'none', stroke: e.id === selection ? '#4262ff' : '#52685b', 'stroke-width': e.id === selection ? 2.5 : 1.5,
        ...(dashed ? { 'stroke-dasharray': '7 4' } : {}), ...(end ? { 'marker-end': `url(#${prefix}-${end})` } : {}), ...(start ? { 'marker-start': `url(#${prefix}-${start})` } : {}) }));
      const stereotype = ['include', 'extend'].includes(e.kind) ? `«${e.kind}»` : '';
      const label = [stereotype, e.label].filter(Boolean).join(' ');
      if (label) text(g, label, labelX, labelY, { size: 13, center: from.id !== to.id, attrs: { 'paint-order': 'stroke', stroke: '#fff', 'stroke-width': 5, 'stroke-linejoin': 'round' } });
      if (!sequence) {
        if (e.fromMultiplicity) text(g, e.fromMultiplicity, a.x + (b.x >= a.x ? 18 : -18), a.y - 10, { size: 12, center: true });
        if (e.toMultiplicity) text(g, e.toMultiplicity, b.x + (b.x >= a.x ? -18 : 18), b.y - 10, { size: 12, center: true });
      }
    });
    for (const n of model.nodes) {
      const g = svg('g', { transform: `translate(${n.x} ${n.y})`, ...(interactive ? { 'data-uml-node': n.id, class: 'uml-node' } : {}), 'pointer-events': interactive ? 'all' : 'none' }); nodeLayer.append(g);
      const attrs = { fill: '#fff', stroke: '#8fa599', 'stroke-width': 1.5 };
      const title = svg('title'); title.textContent = n.name || kinds[n.kind]; g.append(title);
      if (n.kind === 'actor') {
        const cx = n.w / 2; g.append(svg('rect', { width: n.w, height: n.h, fill: 'transparent', stroke: 'none' }));
        g.append(svg('circle', { cx, cy: 17, r: 12, ...attrs }), svg('path', { d: `M${cx} 29V65M${cx-26} 43H${cx+26}M${cx} 65l-24 28m24-28 24 28`, fill: 'none', stroke: '#52685b', 'stroke-width': 2 }));
        text(g, n.name, cx, 114, { center: true, size: 13 });
      } else if (n.kind === 'initial' || n.kind === 'final') {
        g.append(svg('ellipse', { cx: n.w / 2, cy: n.h / 2, rx: n.w / 2, ry: n.h / 2, ...attrs, ...(n.kind === 'initial' ? { fill: '#354d40' } : {}) }));
        if (n.kind === 'final') g.append(svg('ellipse', { cx: n.w / 2, cy: n.h / 2, rx: n.w / 2 - 6, ry: n.h / 2 - 6, fill: '#354d40' }));
      } else if (n.kind === 'fork') g.append(svg('rect', { width: n.w, height: n.h, fill: '#354d40' }));
      else if (n.kind === 'decision') { g.append(svg('polygon', { points: `${n.w/2},0 ${n.w},${n.h/2} ${n.w/2},${n.h} 0,${n.h/2}`, ...attrs })); text(g, n.name, n.w / 2, n.h / 2 + 5, { center: true, size: 12 }); }
      else if (n.kind === 'usecase') { g.append(svg('ellipse', { cx: n.w / 2, cy: n.h / 2, rx: n.w / 2, ry: n.h / 2, ...attrs })); text(g, n.name, n.w / 2, n.h / 2 + 5, { center: true }); }
      else if (n.kind === 'note') { g.append(svg('path', { d: `M0 0H${n.w-18}L${n.w} 18V${n.h}H0ZM${n.w-18} 0V18H${n.w}`, ...attrs, fill: '#fffbea' })); text(g, n.name, 12, 24, { size: 13 }); }
      else {
        const classifier = ['class', 'interface', 'enumeration'].includes(n.kind), top = n.kind === 'class' ? 36 : 52;
        g.append(svg('rect', { width: n.w, height: n.h, rx: ['action', 'state'].includes(n.kind) ? 14 : 2, ...attrs }));
        if (classifier) {
          const clipId = `${prefix}-clip-${n.id}`;
          const clip = svg('clipPath', { id: clipId }); clip.append(svg('rect', { x: 1, y: 1, width: n.w - 2, height: n.h - 2 })); defs.append(clip);
          const content = svg('g', { 'clip-path': `url(#${clipId})` }); g.append(content);
          content.append(svg('rect', { x: 1, y: 1, width: n.w - 2, height: top - 1, fill: '#eef7f0' }));
          if (n.kind !== 'class') text(content, n.kind === 'interface' ? '«interface»' : '«enumeration»', n.w / 2, 19, { size: 12, center: true });
          text(content, n.name, n.w / 2, top - 12, { bold: true, center: true });
          const attrHeight = Math.max(36, lines(n.attributes).length * 18 + 14);
          for (const y of [top, top + attrHeight]) content.append(svg('line', { x1: 0, y1: y, x2: n.w, y2: y, stroke: '#a7b9ae' }));
          text(content, n.attributes, 12, top + 23, { size: 13 });
          if (n.kind !== 'enumeration') text(content, n.operations, 12, top + attrHeight + 23, { size: 13 });
        } else {
          text(g, n.name, n.w / 2, n.h / 2 + 5, { center: true, bold: true });
          if (n.kind === 'component') {
            g.append(svg('rect', { x: n.w - 32, y: 10, width: 20, height: 24, ...attrs }), svg('rect', { x: n.w - 37, y: 14, width: 9, height: 6, ...attrs }), svg('rect', { x: n.w - 37, y: 25, width: 9, height: 6, ...attrs }));
          }
        }
      }
      if (n.id === selection) g.append(svg('rect', { x: -4, y: -4, width: n.w + 8, height: n.h + 8, rx: 5, fill: 'none', stroke: '#4262ff', 'stroke-width': 2, 'pointer-events': 'none' }));
    }
  }
  function draw(wrapper, frame) {
    wrapper.append(svg('rect', { width: frame.w, height: frame.h, rx: 3, fill: '#fff', stroke: '#bdcec2', 'stroke-width': 1.5 }));
    text(wrapper, `${frame.uml.name} · UML`, 10, -18, { size: 17, bold: true });
    const content = svg('svg', { x: 0, y: 0, width: frame.w, height: frame.h, preserveAspectRatio: 'xMidYMid meet', 'pointer-events': 'none', 'aria-hidden': 'true' });
    paint(content, frame.uml, `uml-${frame.id}`); wrapper.append(content);
    wrapper.append(svg('rect', { x: 0, y: 0, width: frame.w, height: frame.h, fill: 'transparent', 'pointer-events': 'all', 'data-uml-diagram': frame.id }));
    const title = svg('title'); title.textContent = 'Doppelklick: im UML-Editor bearbeiten'; wrapper.append(title);
  }
  return { setup, open, close, save, draftBoard, isOpen, validate, draw, example, types };
}
