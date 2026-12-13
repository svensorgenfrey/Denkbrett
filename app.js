(() => {
  'use strict';

  const DB_NAME = 'folio-whiteboard-local';
  const DB_VERSION = 1;
  const EXPORT_FORMAT = 'folio-whiteboard';
  const EXPORT_VERSION = 1;
  const GRID_SIZE = 24;
  const MIN_ZOOM = 0.05;
  const MAX_ZOOM = 6;
  const COLORS = [
    ['Gelb', ['#fff2b7', '#ffd96a', '#edb944']], ['Orange', ['#ffe2cb', '#ffb47c', '#ed8650']],
    ['Rot', ['#ffdada', '#f79595', '#dc6464']], ['Grün', ['#daf1df', '#99ddb0', '#54b77c']],
    ['Blaugrün', ['#d3f1ed', '#7bcfc3', '#2c9f90']], ['Blau', ['#dceaff', '#91baf5', '#5a8de1']],
    ['Lila', ['#e0d4ff', '#9370db', '#6d43b3']], ['Grau', ['#f0f1f2', '#cdd1d5', '#969da4']]
  ].flatMap(([family, values]) => values.map((value, index) => ({ family, name: ['Leicht', 'Mittel', 'Stark'][index], value })))
    .concat([{ name: 'Weiß', value: '#ffffff' }, { name: 'Schwarz', value: '#000000' }]);

  const state = {
    db: null,
    boards: [],
    board: null,
    selection: [],
    editing: null,
    tool: 'select',
    view: { x: 0, y: 0, zoom: 1 },
    gesture: null,
    spaceDown: false,
    saveTimer: null,
    saveChain: Promise.resolve(),
    undo: [],
    redo: [],
    historyLimit: 45,
    libraryCategory: 'Alle',
    libraryQuery: '',
    resizeObserver: null,
    contextFlyout: null,
    contextFlyoutAnchor: null,
    contextSelectionKey: ''
  };
  let pngExportPending = false;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const dom = {
    workspace: $('#workspace'), canvas: $('#canvas'), canvasEmpty: $('#canvas-empty'), marquee: $('#marquee'),
    contextMenu: $('#context-menu'), contextContent: $('#context-content'),
    contextFlyout: $('#context-flyout'), contextFlyoutTitle: $('#context-flyout-title'),
    contextColorChip: $('#context-color-chip'),
    boardTitle: $('#board-title'), saveState: $('#save-state'), saveLabel: $('#save-label'),
    boardModal: $('#modal-backdrop'), boardList: $('#board-list'), boardCount: $('#board-count'),
    library: $('#library-drawer'), libraryCategories: $('#library-categories'), libraryList: $('#library-list'),
    shapePopover: $('#shape-popover'), zoomValue: $('#zoom-value'), toastStack: $('#toast-stack')
  };

  function id() {
    return globalThis.crypto?.randomUUID?.() || `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function svg(tag, attrs = {}) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  }
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const templates = [
    { id: 'browser', name: 'Browserfenster', category: 'Grundlayout', desc: 'Desktop-Webseite', width: 560, height: 360, children: [
      box(0, 0, 560, 360, '#ffffff', '#aab1b8', 12), box(0, 0, 560, 34, '#f2f4f6', '#aab1b8', 12), box(0, 27, 560, 7, '#f2f4f6', '#f2f4f6'),
      dot(18, 13, 7, '#f18b85'), dot(39, 13, 7, '#eec766'), dot(60, 13, 7, '#7ac39b'),
      box(105, 8, 340, 18, '#ffffff', '#e2e5e8', 6), text(220, 21, 100, 12, 'example.com', 9, '#92999f'),
      text(23, 75, 245, 26, 'Seitentitel', 22, '#464e55', true), text(23, 102, 450, 20, 'Eine kurze Beschreibung oder ein einleitender Satz.', 11, '#8b9298'),
      box(23, 132, 514, 1, '#e7e9eb', '#e7e9eb'), box(23, 153, 153, 150, '#f4f5f7', '#e8eaec', 5),
      text(195, 171, 300, 24, 'Hauptinhalt', 15, '#505960', true), text(195, 199, 300, 16, 'Text, Bild oder weitere UI-Elemente', 10, '#92999f'),
      box(195, 229, 275, 8, '#eceef0', '#eceef0', 4), box(195, 246, 230, 8, '#eceef0', '#eceef0', 4), button(195, 273, 118, 27, 'Mehr erfahren', '#637ee7')
    ] },
    { id: 'mobile-screen', name: 'Smartphone', category: 'Grundlayout', desc: 'Mobiler App-Bildschirm', width: 220, height: 390, children: [
      round(8, 0, 204, 390, '#252a30', '#252a30', 24), round(17, 10, 186, 370, '#ffffff', '#ffffff', 19), box(87, 15, 46, 5, '#252a30', '#252a30', 4),
      text(32, 56, 155, 22, 'Guten Morgen', 16, '#454d54', true), text(32, 76, 145, 17, 'Was möchtest du tun?', 9, '#92999f'),
      round(30, 104, 160, 70, '#f1f3ff', '#e5e9fa', 9), text(43, 129, 130, 20, 'Dein Überblick', 12, '#5b70ca', true), text(43, 149, 130, 14, 'Alles auf einen Blick', 8, '#8995c7'),
      text(31, 200, 145, 16, 'Schnellzugriff', 11, '#50585f', true), round(30, 223, 74, 61, '#fff3d5', '#f5e5ba', 7), round(116, 223, 74, 61, '#e5f3eb', '#d2e9dc', 7),
      text(43, 260, 52, 13, 'Entdecken', 8, '#82734c', true), text(129, 260, 52, 13, 'Favoriten', 8, '#607e6b', true),
      box(18, 340, 184, 1, '#eaeced', '#eaeced'), text(36, 362, 42, 13, 'Home', 8, '#647ada', true), text(92, 362, 44, 13, 'Suche', 8, '#9ba1a6'), text(149, 362, 42, 13, 'Profil', 8, '#9ba1a6')
    ] },
    { id: 'card', name: 'Inhaltskarte', category: 'Inhalt', desc: 'Karte mit Bild & Text', width: 250, height: 178, children: [
      round(0, 0, 250, 178, '#ffffff', '#d9dde1', 8), round(10, 10, 230, 68, '#e8edf7', '#e8edf7', 5), text(13, 104, 222, 21, 'Kartentitel', 14, '#4b535a', true), text(13, 125, 222, 29, 'Ein kurzer Beschreibungstext für diesen Inhalt.', 9, '#899198'), text(13, 159, 222, 14, 'Details ansehen  →', 9, '#5e77d8', true)
    ] },
    { id: 'top-nav', name: 'Navigationsleiste', category: 'Navigation', desc: 'Logo und Links', width: 540, height: 62, children: [
      box(0, 0, 540, 62, '#ffffff', '#e1e4e7'), round(17, 16, 30, 30, '#637ee7', '#637ee7', 7), text(23, 36, 19, 20, '✳', 12, '#ffffff', true), text(59, 37, 130, 19, 'Marke', 14, '#444d55', true), text(272, 36, 55, 17, 'Produkt', 9, '#7e868d'), text(340, 36, 55, 17, 'Über uns', 9, '#7e868d'), text(409, 36, 46, 17, 'Preise', 9, '#7e868d'), button(461, 14, 64, 33, 'Anmelden', '#637ee7')
    ] },
    { id: 'tabs', name: 'Tab-Leiste', category: 'Navigation', desc: 'Drei navigierbare Tabs', width: 390, height: 53, children: [
      box(0, 0, 390, 53, '#ffffff', '#e8eaec'), text(20, 31, 86, 16, 'Übersicht', 10, '#5c75d6', true), text(130, 31, 70, 16, 'Aktivität', 10, '#91989e'), text(235, 31, 76, 16, 'Einstellungen', 10, '#91989e'), box(18, 48, 83, 2, '#5e79e2', '#5e79e2')
    ] },
    { id: 'form-field', name: 'Formularfeld', category: 'Eingabe', desc: 'Label und Eingabefeld', width: 300, height: 91, children: [
      text(0, 17, 300, 16, 'E-Mail-Adresse', 10, '#515960', true), round(0, 28, 300, 43, '#ffffff', '#d6dade', 6), text(13, 55, 270, 17, 'name@beispiel.de', 10, '#a2a8ad')
    ] },
    { id: 'search-field', name: 'Suchfeld', category: 'Eingabe', desc: 'Eingabe mit Suchsymbol', width: 300, height: 48, children: [
      round(0, 0, 300, 45, '#ffffff', '#d9dde1', 8), dot(19, 21, 6, 'transparent', '#8c959c'), line(23, 25, 29, 31, '#8c959c', 1.5), text(43, 27, 230, 17, 'Suchen …', 10, '#a0a7ad')
    ] },
    { id: 'checkbox', name: 'Checkboxen', category: 'Eingabe', desc: 'Optionen und Auswahl', width: 300, height: 90, children: [
      round(0, 7, 16, 16, '#657ee4', '#657ee4', 4), text(4, 19, 10, 12, '✓', 9, '#ffffff', true), text(27, 20, 265, 16, 'Option ausgewählt', 10, '#555d64'), round(0, 42, 16, 16, '#ffffff', '#cdd2d7', 4), text(27, 55, 265, 16, 'Weitere Option', 10, '#747d84')
    ] },
    { id: 'toggle', name: 'Toggle', category: 'Eingabe', desc: 'Ein- und Ausschalter', width: 190, height: 40, children: [
      text(0, 24, 124, 17, 'Benachrichtigungen', 10, '#5b636a'), round(137, 7, 47, 25, '#6d86e8', '#6d86e8', 13), dot(171, 19, 8, '#ffffff')
    ] },
    { id: 'button-primary', name: 'Primärbutton', category: 'Aktionen', desc: 'Hervorgehobene Aktion', width: 155, height: 48, children: [button(0, 0, 155, 45, 'Weiter', '#617be4')] },
    { id: 'button-secondary', name: 'Sekundärbutton', category: 'Aktionen', desc: 'Zurückhaltende Aktion', width: 155, height: 48, children: [button(0, 0, 155, 45, 'Abbrechen', '#ffffff', '#d8dce0', '#586169')] },
    { id: 'modal', name: 'Dialogfenster', category: 'Aktionen', desc: 'Titel, Text und Aktionen', width: 370, height: 230, children: [
      round(0, 0, 370, 230, '#ffffff', '#dce0e3', 12), text(22, 38, 310, 23, 'Änderungen speichern?', 16, '#454d54', true), text(22, 68, 325, 44, 'Deine Anpassungen sind noch nicht gespeichert. Möchtest du fortfahren?', 10, '#828a91'), box(22, 178, 326, 1, '#eceef0', '#eceef0'), button(172, 192, 78, 25, 'Abbrechen', '#ffffff', '#e1e4e7', '#697279'), button(258, 192, 90, 25, 'Speichern', '#637ee7')
    ] },
    { id: 'image', name: 'Bildplatzhalter', category: 'Inhalt', desc: 'Fläche für ein Bild', width: 240, height: 155, children: [
      round(0, 0, 240, 155, '#eef1f4', '#d9dee3', 7), line(64, 118, 111, 65, '#b8c0c8', 2), line(111, 65, 159, 118, '#b8c0c8', 2), line(64, 118, 178, 118, '#b8c0c8', 2), dot(164, 44, 11, '#d4dbe1'), text(18, 143, 204, 14, 'Bildbeschreibung', 8, '#939ba2')
    ] },
    { id: 'avatar-list', name: 'Profilzeile', category: 'Inhalt', desc: 'Avatar mit Name und Rolle', width: 285, height: 62, children: [
      dot(25, 26, 20, '#dbe5ff'), text(17, 30, 16, 14, 'M', 11, '#6379c7', true), text(58, 25, 200, 17, 'Mara Beispiel', 11, '#525a61', true), text(58, 43, 200, 14, 'Produktdesign', 8, '#9ba2a7')
    ] },
    { id: 'table', name: 'Datentabelle', category: 'Daten & Status', desc: 'Kompakte Tabelle', width: 440, height: 206, children: [
      box(0, 0, 440, 206, '#ffffff', '#dfe3e6', 6), box(0, 0, 440, 36, '#f6f7f8', '#f6f7f8', 6), box(0, 30, 440, 6, '#f6f7f8', '#f6f7f8'),
      text(15, 23, 125, 16, 'Name', 9, '#717a81', true), text(175, 23, 100, 16, 'Status', 9, '#717a81', true), text(307, 23, 110, 16, 'Datum', 9, '#717a81', true),
      box(0, 69, 440, 1, '#eceef0', '#eceef0'), box(0, 102, 440, 1, '#eceef0', '#eceef0'), box(0, 135, 440, 1, '#eceef0', '#eceef0'), box(0, 168, 440, 1, '#eceef0', '#eceef0'),
      text(15, 57, 135, 16, 'Projektübersicht', 9, '#525b62'), text(175, 57, 102, 16, 'In Arbeit', 9, '#5c9d76'), text(307, 57, 110, 16, '14. Nov. 2026', 9, '#858d93'),
      text(15, 90, 135, 16, 'Nutzeranalyse', 9, '#525b62'), text(175, 90, 102, 16, 'Geplant', 9, '#9b8a5f'), text(307, 90, 110, 16, '12. Nov. 2026', 9, '#858d93'),
      text(15, 123, 135, 16, 'Wireframe', 9, '#525b62'), text(175, 123, 102, 16, 'Fertig', 9, '#5c9d76'), text(307, 123, 110, 16, '08. Nov. 2026', 9, '#858d93'),
      text(15, 156, 135, 16, 'Übergabe', 9, '#525b62'), text(175, 156, 102, 16, 'Offen', 9, '#9b8a5f'), text(307, 156, 110, 16, '05. Nov. 2026', 9, '#858d93')
    ] },
    { id: 'toast', name: 'Statusmeldung', category: 'Daten & Status', desc: 'Erfolgs- oder Hinweismeldung', width: 320, height: 67, children: [
      round(0, 0, 320, 62, '#ffffff', '#e0e4e6', 8), dot(23, 22, 8, '#78bd94'), text(43, 25, 253, 16, 'Änderungen gespeichert', 10, '#525b62', true), text(43, 44, 253, 15, 'Dein Board ist auf dem neuesten Stand.', 8, '#969da2')
    ] },
    { id: 'mobile-nav', name: 'Mobile Navigation', category: 'Mobile', desc: 'Navigation am unteren Rand', width: 280, height: 62, children: [
      box(0, 0, 280, 62, '#ffffff', '#e3e6e8'), dot(42, 20, 8, '#687fdf'), dot(140, 20, 8, '#b8bec4'), dot(238, 20, 8, '#b8bec4'), text(20, 43, 45, 14, 'Start', 8, '#5e75d1', true), text(120, 43, 42, 14, 'Suche', 8, '#90979d'), text(219, 43, 44, 14, 'Profil', 8, '#90979d')
    ] }
  ];

  function box(x, y, w, h, fill = '#fff', stroke = 'none', radius = 0) { return { type: radius ? 'roundRect' : 'rect', x, y, w, h, fill, stroke, radius }; }
  function round(x, y, w, h, fill = '#fff', stroke = 'none', radius = 7) { return { type: 'roundRect', x, y, w, h, fill, stroke, radius }; }
  function dot(cx, cy, r, fill = '#fff', stroke = 'none') { return { type: 'ellipse', x: cx - r, y: cy - r, w: r * 2, h: r * 2, fill, stroke }; }
  function text(x, y, w, h, value, fontSize = 10, fill = '#515960', bold = false) { return { type: 'text', x, y: y - h / 2 - fontSize * .34, w, h, text: value, fontSize, fill, bold, alignX: 'left', alignY: 'middle' }; }
  function button(x, y, w, h, label, fill = '#617be4', stroke = fill, color = '#fff') {
    return { type: 'button', x, y, w, h, fill, stroke, text: label, color, fontSize: 9 };
  }
  function line(x1, y1, x2, y2, stroke = '#aeb6bd', strokeWidth = 1.5) {
    const x = Math.min(x1, x2), y = Math.min(y1, y2);
    return { type: 'line', x, y, x1: x1 - x, y1: y1 - y, x2: x2 - x, y2: y2 - y, w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), stroke, strokeWidth };
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('Dieser Browser unterstützt IndexedDB nicht.')); return; }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains('boards')) database.createObjectStore('boards', { keyPath: 'id' });
        if (!database.objectStoreNames.contains('settings')) database.createObjectStore('settings', { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Datenbank konnte nicht geöffnet werden.'));
    });
  }
  function dbRequest(storeName, mode, operation) {
    return new Promise((resolve, reject) => {
      const tx = state.db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      let request;
      try { request = operation(store); } catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || new Error('Datenbankzugriff abgebrochen.'));
      request.onerror = () => reject(request.error || tx.error || new Error('Datenbankzugriff fehlgeschlagen.'));
    });
  }
  async function getSetting(key) { return dbRequest('settings', 'readonly', store => store.get(key)); }
  async function setSetting(key, value) { return dbRequest('settings', 'readwrite', store => store.put({ key, value })); }

  function newBoard(name) {
    const now = new Date().toISOString();
    return { id: id(), name, createdAt: now, updatedAt: now, schemaVersion: 1, view: { x: 0, y: 0, zoom: 1 }, elements: [], tagDefinitions: [], layers: [{ id: 'default', name: 'Inhalte', visible: true, locked: false }], settings: { grid: 'dots', snap: true, snapVersion: 1 } };
  }
  async function init() {
    try {
      state.db = await openDatabase();
      state.boards = await dbRequest('boards', 'readonly', store => store.getAll());
      // Retain existing local copies and IDs; discard obsolete synchronization metadata.
      for (const board of state.boards) {
        if (!Object.hasOwn(board, 'drive')) continue;
        delete board.drive;
        await dbRequest('boards', 'readwrite', store => store.put(board));
      }
      if (!state.boards.length) {
        const first = newBoard('Beispielboard');
        features.seed(first);
        state.boards = [first];
        await dbRequest('boards', 'readwrite', store => store.put(first));
      }
      state.boards.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
      const previous = await getSetting('lastBoardId');
      const linkedBoardId = new URLSearchParams(location.hash.slice(1)).get('board');
      const selected = state.boards.find(board => board.id === linkedBoardId) || state.boards.find(board => board.id === previous?.value) || state.boards[0];
      loadBoard(selected.id, false);
      if (selected.demoFit) { delete selected.demoFit; fitContent(); }
      features.focusLink();
    } catch (error) {
      setSaveStatus('error', 'Speicher nicht verfügbar');
      toast(error.message || 'IndexedDB ist nicht verfügbar.', 'error');
      const fallback = newBoard('Temporäres Board');
      state.boards = [fallback];
      loadBoard(fallback.id, false);
    }
    await userProfile.load();
    await autoExport.load();
    setupLibrary();
    setupObservers();
    render();
  }

  function loadBoard(boardId, persistSetting = true) {
    if (state.editing && state.board?.id !== boardId) finishTextEdit(true);
    if (state.board && state.board.id !== boardId && state.db) {
      clearTimeout(state.saveTimer);
      queueSaveSnapshot(clone(state.board));
    }
    state.board = state.boards.find(board => board.id === boardId) || state.boards[0];
    if (!state.board) return;
    state.board.layers ||= [{ id: 'default', name: 'Inhalte', visible: true, locked: false }];
    state.board.settings = features.gridSettings(state.board.settings);
    features.normalizeBoardTags(state.board);
    state.board.elements.forEach(features.normalizeNoteFormats);
    features.fitContentHeights(state.board.elements);
    features.initializeFrameMembership();
    userProfile.resetTracking();
    state.selection = [];
    state.editing = null;
    state.undo = [];
    state.redo = [];
    state.view = { x: Number(state.board.view?.x) || 0, y: Number(state.board.view?.y) || 0, zoom: clamp(Number(state.board.view?.zoom) || 1, MIN_ZOOM, MAX_ZOOM) };
    if (!state.view.x && !state.view.y) resetViewOrigin();
    dom.boardTitle.textContent = state.board.name;
    setSaveStatus('saved', 'Gespeichert');
    updateHistoryButtons();
    render();
    if (persistSetting && state.db) setSetting('lastBoardId', state.board.id).catch(() => {});
  }
  function resetViewOrigin() {
    state.view.x = dom.workspace.clientWidth / 2;
    state.view.y = dom.workspace.clientHeight / 2;
  }
  function setSaveStatus(status, label) {
    dom.saveState.classList.toggle('saving', status === 'saving');
    dom.saveState.classList.toggle('error', status === 'error');
    dom.saveLabel.textContent = label;
    dom.saveState.title = label;
  }
  function markChanged() {
    if (!state.board) return;
    if (userProfile.trackChanges()) userProfile.refreshBadges();
    state.board.updatedAt = new Date().toISOString();
    state.board.view = { ...state.view };
    setSaveStatus('saving', 'Speichert …');
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(saveNow, 350);
    autoExport.changed();
  }
  function queueSaveSnapshot(snapshot) {
    if (!state.db) return Promise.resolve();
    state.saveChain = state.saveChain.then(() => dbRequest('boards', 'readwrite', store => store.put(snapshot))).then(() => {
      const local = state.boards.find(board => board.id === snapshot.id);
      if (local && local !== state.board && local.updatedAt === snapshot.updatedAt) Object.assign(local, snapshot);
      if (state.board?.id === snapshot.id && state.board.updatedAt === snapshot.updatedAt) {
        setSaveStatus('saved', 'Gespeichert');
      }
    }).catch(error => {
      if (state.board?.id === snapshot.id) setSaveStatus('error', 'Speicherfehler');
      toast(`Speichern fehlgeschlagen: ${error.message || 'Unbekannter Fehler'}`, 'error');
    });
    return state.saveChain;
  }
  function saveNow() {
    if (!state.board || !state.db) { setSaveStatus('error', 'Nicht gespeichert'); return Promise.resolve(); }
    return queueSaveSnapshot(clone(state.board));
  }
  function pushHistory() {
    if (!state.board) return;
    userProfile.prepareChanges();
    state.undo.push(JSON.stringify({ elements: state.board.elements, layers: state.board.layers, settings: state.board.settings, tagDefinitions: state.board.tagDefinitions || [] }));
    if (state.undo.length > state.historyLimit) state.undo.shift();
    state.redo = [];
    updateHistoryButtons();
  }
  function updateHistoryButtons() {
    $('#undo-button').disabled = !state.undo.length;
    $('#redo-button').disabled = !state.redo.length;
  }
  function undo() {
    if (!state.undo.length) return;
    state.redo.push(JSON.stringify({ elements: state.board.elements, layers: state.board.layers, settings: state.board.settings, tagDefinitions: state.board.tagDefinitions || [] }));
    Object.assign(state.board, JSON.parse(state.undo.pop()));
    userProfile.resetTracking();
    state.selection = state.selection.filter(selected => state.board.elements.some(item => item.id === selected));
    updateHistoryButtons(); render(); markChanged();
  }
  function redo() {
    if (!state.redo.length) return;
    state.undo.push(JSON.stringify({ elements: state.board.elements, layers: state.board.layers, settings: state.board.settings, tagDefinitions: state.board.tagDefinitions || [] }));
    Object.assign(state.board, JSON.parse(state.redo.pop()));
    userProfile.resetTracking();
    updateHistoryButtons(); render(); markChanged();
  }

  function updateGrid() {
    const scaled = features.gridSize() * state.view.zoom;
    dom.workspace.dataset.grid = state.board?.settings?.grid || 'dots';
    dom.workspace.style.setProperty('--grid-step', `${scaled}px`);
    dom.workspace.style.setProperty('--grid-half', `${scaled / 2}px`);
    dom.workspace.style.setProperty('--canvas-x', `${((state.view.x % scaled) + scaled) % scaled}px`);
    dom.workspace.style.setProperty('--canvas-y', `${((state.view.y % scaled) + scaled) % scaled}px`);
    dom.zoomValue.textContent = `${Math.round(state.view.zoom * 100)}%`;
  }
  function render() {
    if (!state.board) return;
    features.normalizeBoardTags(state.board);
    features.fitContentHeights(state.board.elements);
    state.selection = features.selectionIds(state.selection);
    dom.canvas.replaceChildren();
    const world = svg('g', { id: 'world', transform: `translate(${state.view.x} ${state.view.y}) scale(${state.view.zoom})` });
    for (const item of [...state.board.elements.filter(e => e.type === 'frame'), ...state.board.elements.filter(e => e.type !== 'frame')]) drawElement(world, item);
    appendSelectionLayer(world);
    dom.canvas.append(world);
    updateGrid();
    features.render();
    dom.boardTitle.textContent = state.board.name;
    dom.canvasEmpty.hidden = state.board.elements.length > 0;
    renderSelectionMenu();
    if (state.editing) {
      const wrapper = $$('.board-element', dom.canvas).find(node => node.dataset.elementId === state.editing.elementId);
      wrapper?.classList.add(state.editing.region ? 'partial-text-editing' : 'text-editing');
      positionTextEditor();
    }
  }
  function safeFill(value, fallback = '#cdd1d5') {
    return typeof value === 'string' && (/^#[\da-f]{3,8}$/i.test(value) || value === 'none' || value === 'transparent') ? value : fallback;
  }
  function connectorAnchor(item, side) {
    if (side === 'top') return { x: item.x + item.w / 2, y: item.y };
    if (side === 'right') return { x: item.x + item.w, y: item.y + item.h / 2 };
    if (side === 'bottom') return { x: item.x + item.w / 2, y: item.y + item.h };
    return { x: item.x, y: item.y + item.h / 2 };
  }
  function drawElement(parent, item, nested = false) {
    if (!features.supported(item)) return;
    if (!nested && !features.visible(item)) return;
    if (nested && item.hidden) return;
    const wrapperAttrs = nested ? {} : item.type === 'connector'
      ? { class: 'board-element board-connector', 'data-element-id': item.id }
      : { class: 'board-element', 'data-element-id': item.id };
    const wrapper = svg('g', wrapperAttrs);
    wrapper.setAttribute('transform', item.type === 'connector' ? '' : `translate(${item.x || 0} ${item.y || 0}) rotate(${Number(item.rotation) || 0} ${(item.w || 0) / 2} ${(item.h || 0) / 2})`);
    wrapper.dataset.type = item.type;
    wrapper.dataset.locked = String(features.locked(item));
    parent.append(wrapper);
    if (!nested && item.type === 'wireframe') wrapper.append(svg('rect', { width: Math.max(24, item.w), height: Math.max(24, item.h), fill: 'transparent' }));
    if (!nested && item.type === 'text') {
      const creating = state.gesture?.type === 'create' && state.gesture.tool === 'text' && state.gesture.itemId === item.id;
      wrapper.append(svg('rect', { width: item.w, height: item.h, fill: 'transparent', ...(creating ? { class: 'text-creation-outline' } : {}) }));
    }
    if (features.draw(wrapper, item, nested)) return wrapper;
    if (item.type === 'connector') {
      const source = state.board.elements.find(entry => entry.id === item.fromId);
      const target = state.board.elements.find(entry => entry.id === item.toId);
      if (!source || !target) return wrapper;
      const start = connectorAnchor(source, item.fromSide);
      const end = connectorAnchor(target, item.toSide);
      const markerId = `arrowhead-${item.id}`;
      const defs = svg('defs');
      const marker = svg('marker', { id: markerId, viewBox: '0 0 10 10', refX: 10, refY: 5, markerWidth: 8, markerHeight: 8, markerUnits: 'userSpaceOnUse', orient: 'auto' });
      marker.append(svg('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: safeFill(item.stroke, '#64748b') }));
      defs.append(marker);
      wrapper.append(defs, svg('line', {
        x1: start.x, y1: start.y, x2: end.x, y2: end.y,
        stroke: safeFill(item.stroke, '#64748b'), 'stroke-width': 2, 'stroke-linecap': 'round',
        'marker-end': `url(#${markerId})`, 'vector-effect': 'non-scaling-stroke'
      }));
      return wrapper;
    }
    if (item.type === 'group') {
      const baseW = Math.max(1, Number(item.baseW) || Number(item.w) || 1);
      const baseH = Math.max(1, Number(item.baseH) || Number(item.h) || 1);
      const content = svg('g', { transform: `scale(${(Number(item.w) || baseW) / baseW} ${(Number(item.h) || baseH) / baseH})` });
      wrapper.append(content);
      if (item.fill && item.fill !== 'transparent' && item.fill !== 'none') content.append(svg('rect', { x: 0, y: 0, width: baseW, height: baseH, fill: safeFill(item.fill), stroke: 'none' }));
      for (const child of item.children || []) drawElement(content, child, true);
      if (item.text) {
        const fontSize = Math.max(9, Number(item.fontSize) || 11);
        const captionHeight = Math.max(22, fontSize * 1.6 + 8);
        const caption = svg('g', { transform: `translate(0 ${-captionHeight - 6})` });
        caption.append(svg('rect', { x: 0, y: 0, width: baseW, height: captionHeight, rx: 4, fill: '#fff', stroke: '#dfe3e6', 'stroke-width': 1 }));
        addText(caption, { type: 'text', text: item.text, fontSize, fill: item.textColor || '#434b52', alignX: item.alignX || 'center', alignY: 'middle', bold: item.bold }, baseW, captionHeight, 'object-label');
        content.append(caption);
      }
      return wrapper;
    }
    if (item.type === 'line') {
      wrapper.append(svg('line', { x1: item.x1, y1: item.y1, x2: item.x2, y2: item.y2, stroke: safeFill(item.stroke, '#aeb6bd'), 'stroke-width': item.strokeWidth || 1.5, 'stroke-linecap': 'round' }));
      return wrapper;
    }
    const w = Math.max(1, Number(item.w) || 1), h = Math.max(1, Number(item.h) || 1);
    const fill = safeFill(item.fill);
    const stroke = safeFill(item.stroke, 'none');
    if (item.type === 'circle' || item.type === 'ellipse') {
      wrapper.append(svg('ellipse', { cx: w / 2, cy: h / 2, rx: w / 2, ry: h / 2, fill, stroke, 'stroke-width': item.strokeWidth || 1.5 }));
    } else if (item.type === 'polygon') {
      const sides = clamp(Math.round(Number(item.sides) || 6), 3, 12);
      const pts = Array.from({ length: sides }, (_, i) => {
        const angle = -Math.PI / 2 + i * Math.PI * 2 / sides;
        return `${w / 2 + Math.cos(angle) * w * .48},${h / 2 + Math.sin(angle) * h * .48}`;
      }).join(' ');
      wrapper.append(svg('polygon', { points: pts, fill, stroke, 'stroke-width': item.strokeWidth || 1.5, 'stroke-linejoin': 'round' }));
    } else if (item.type === 'button') {
      wrapper.append(svg('rect', { x: 0, y: 0, width: w, height: h, rx: Math.min(7, h / 3), fill, stroke: safeFill(item.stroke, fill), 'stroke-width': 1 }));
      if (item.text) addText(wrapper, { ...item, fill: item.color || '#fff', alignX: 'center', alignY: 'middle', fontSize: item.fontSize || 10, bold: true }, w, h, nested ? 'wireframe-label' : 'object-label');
    } else if (item.type === 'text') {
      addText(wrapper, { ...item, fill: safeFill(item.fill, '#505960') }, w, h, nested ? 'wireframe-label' : 'object-label');
    } else {
      const radius = item.type === 'note' || item.type === 'note-square' ? 4 : item.type === 'roundRect' ? (Number(item.radius) || 7) : 0;
      wrapper.append(svg('rect', { x: 0, y: 0, width: w, height: h, rx: radius, fill, stroke, 'stroke-width': item.strokeWidth || 1.5 }));
      if (item.text) addText(wrapper, { ...item, fill: item.textColor || '#434b52' }, w, h, nested ? 'wireframe-label' : 'object-label');
    }
    userProfile.drawBadge(wrapper, item);
    features.decorate(wrapper, item);
    return wrapper;
  }
  function addText(parent, item, w, h, className = 'object-label') {
    const { fontSize, lineHeight, lines } = features.textLayout(item, w);
    const visibleLines = lines.slice(0, Math.max(1, Math.floor((h - 8) / lineHeight)));
    const alignX = item.alignX || 'left';
    const x = alignX === 'left' ? 10 : alignX === 'right' ? w - 10 : w / 2;
    const anchor = alignX === 'left' ? 'start' : alignX === 'right' ? 'end' : 'middle';
    const alignY = item.alignY || 'middle';
    let firstBaseline = alignY === 'top' ? fontSize + 7 : alignY === 'bottom' ? h - (visibleLines.length - 1) * lineHeight - 6 : (h - (visibleLines.length - 1) * lineHeight) / 2 + fontSize * .34;
    const node = svg('text', { class: className, x, y: firstBaseline, 'text-anchor': anchor, 'font-family': 'Segoe UI, Arial, sans-serif', 'font-size': fontSize, fill: safeFill(item.fill, '#4e565d'), 'font-weight': item.bold ? 600 : 400, 'font-style': item.italic ? 'italic' : 'normal', 'text-decoration': item.underline ? 'underline' : 'none', 'xml:space': 'preserve' });
    visibleLines.forEach((lineText, index) => {
      const span = svg('tspan', { x, y: firstBaseline + index * lineHeight });
      span.textContent = lineText;
      node.append(span);
    });
    parent.append(node);
  }
  function selectionBounds() {
    const selected = state.board.elements.filter(item => state.selection.includes(item.id) && features.visible(item)).map(item => features.bounds(item));
    if (!selected.length) return null;
    const minX = Math.min(...selected.map(item => item.x));
    const minY = Math.min(...selected.map(item => item.y));
    const maxX = Math.max(...selected.map(item => item.x + item.w));
    const maxY = Math.max(...selected.map(item => item.y + item.h));
    return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
  }
  function drawSelection(world) {
    const bounds = selectionBounds();
    if (!bounds) return;
    if (state.selection.length > 1) {
      for (const item of state.board.elements) if (state.selection.includes(item.id) && features.visible(item)) features.memberSelection(world, item);
    }
    if (state.selection.length === 1 && features.connectorSelection(world, state.board.elements.find(item => item.id === state.selection[0]))) return;
    world.append(svg('rect', { class: state.selection.length > 1 ? 'selection-outline multi-selection-outline' : 'selection-outline', x: bounds.x - 2, y: bounds.y - 2, width: bounds.w + 4, height: bounds.h + 4, rx: 1 }));
    if (state.board.elements.some(item => state.selection.includes(item.id) && item.type === 'group')) return;
    if (state.selection.length !== 1) {
      const r = 5 / state.view.zoom;
      for (const [name, x, y] of [['nw', bounds.x, bounds.y], ['ne', bounds.x + bounds.w, bounds.y], ['se', bounds.x + bounds.w, bounds.y + bounds.h], ['sw', bounds.x, bounds.y + bounds.h]]) world.append(svg('rect', { class: 'selection-handle', 'data-handle': name, x: x-r, y: y-r, width: r*2, height: r*2 }));
      return;
    }
    const selectedItem = state.board.elements.find(item => item.id === state.selection[0]);
    if (features.locked(selectedItem)) return;
    features.tableSelection(world, selectedItem);
    const rotateY = bounds.y - 27 / state.view.zoom;
    world.append(svg('line', { x1: bounds.x + bounds.w / 2, y1: bounds.y, x2: bounds.x + bounds.w / 2, y2: rotateY, stroke: '#4262ff', 'stroke-width': 1 / state.view.zoom }));
    world.append(svg('circle', { 'data-handle': 'rotate', cx: bounds.x + bounds.w / 2, cy: rotateY, r: 5 / state.view.zoom, fill: '#fff', stroke: '#4262ff', 'stroke-width': 1 / state.view.zoom, cursor: 'grab' }));
    const sticky = selectedItem && ['note-square', 'note'].includes(selectedItem.type);
    const r = 5 / state.view.zoom;
    const points = {
      nw: [bounds.x, bounds.y], n: [bounds.x + bounds.w / 2, bounds.y], ne: [bounds.x + bounds.w, bounds.y],
      e: [bounds.x + bounds.w, bounds.y + bounds.h / 2], se: [bounds.x + bounds.w, bounds.y + bounds.h],
      s: [bounds.x + bounds.w / 2, bounds.y + bounds.h], sw: [bounds.x, bounds.y + bounds.h], w: [bounds.x, bounds.y + bounds.h / 2]
    };
    for (const [name, [x, y]] of Object.entries(points)) {
      if ((selectedItem.type === 'table' || selectedItem.type === 'text' && selectedItem.autoHeight) && !['e', 'w'].includes(name)) continue;
      const handle = svg('rect', { class: 'selection-handle', 'data-handle': name, x: x - r, y: y - r, width: r * 2, height: r * 2, rx: 1 });
      if (sticky && ['e', 'w'].includes(name)) {
        const title = svg('title');
        title.textContent = 'Format wechseln: 1:1 ↔ 16:9 · nach außen oder innen ziehen';
        handle.setAttribute('aria-label', `Notizformat wechseln (${name === 'e' ? 'rechts' : 'links'})`);
        handle.append(title);
        world.append(handle);
      } else if (sticky && ['n', 's'].includes(name)) {
        const title = svg('title');
        const horizontal = name === 'e' || name === 'w';
        const dragHint = horizontal && selectedItem.type === 'note-square' ? 'Querformat ändern' : 'Größe ändern';
        title.textContent = `Klicken: verknüpften Klebezettel erstellen · Ziehen: ${dragHint}`;
        handle.append(title);
        const plus = 2.2 / state.view.zoom;
        world.append(handle, svg('path', { class: 'connection-handle-plus', d: `M ${x - plus} ${y} H ${x + plus} M ${x} ${y - plus} V ${y + plus}` }));
      } else world.append(handle);
    }
  }
  function appendSelectionLayer(world) {
    for (const node of $$('.board-element', world)) {
      const selected = state.selection.includes(node.dataset.elementId);
      node.dataset.selected = String(selected);
      node.classList.toggle('is-selected', selected);
    }
    const layer = svg('g', { id: 'selection-ui' });
    drawSelection(layer);
    world.append(layer);
  }
  function renderSelectionOnly() {
    state.selection = features.selectionIds(state.selection);
    const world = $('#world', dom.canvas);
    if (!world) { render(); return; }
    $('#selection-ui', world)?.remove();
    appendSelectionLayer(world);
  }

  function screenPoint(event) {
    const rect = dom.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  function worldPoint(screen) { return { x: (screen.x - state.view.x) / state.view.zoom, y: (screen.y - state.view.y) / state.view.zoom }; }
  function beginGesture(event) {
    if (event.button === 2) return;
    const screen = screenPoint(event);
    const world = worldPoint(screen);
    if (features.touchDown(event)) return;
    if (event.button !== 1 && !state.spaceDown && state.tool !== 'hand' && features.begin(event, world)) return;
    const handleNode = event.target.closest?.('[data-handle]');
    const elementNode = event.target.closest?.('[data-element-id]');
    const selectedFrame = !elementNode && !event.shiftKey && state.tool === 'select' ? features.selectedFrameAtPoint(world) : null;
    if (event.button === 1 || state.spaceDown || state.tool === 'hand') {
      state.gesture = { type: 'pan', pointer: screen, view: { ...state.view }, moved: false };
    } else if (handleNode && state.selection.length === 1) {
      const target = state.board.elements.find(item => item.id === state.selection[0]);
      if (!target || target.type === 'group' || features.locked(target)) return;
      state.gesture = { type: 'resize', pointer: world, handle: handleNode.dataset.handle, itemId: target.id, initial: { x: target.x, y: target.y, w: target.w, h: target.h, type: target.type, baseW: target.baseW, baseH: target.baseH, children: target.children, uml: target.uml }, moved: false, history: false };
    } else if (elementNode || selectedFrame) {
      const clickedId = elementNode?.dataset.elementId || selectedFrame.id;
      if (event.shiftKey) {
        const toggled = new Set(features.selectionIds([clickedId]));
        state.selection = state.selection.includes(clickedId) ? state.selection.filter(key => !toggled.has(key)) : [...state.selection, clickedId];
      } else if (!state.selection.includes(clickedId)) {
        state.selection = [clickedId];
      }
      state.selection = features.selectionIds(state.selection);
      const roots = features.selectionRoots(state.board.elements.filter(item => state.selection.includes(item.id)));
      const selected = features.selectedMembers(roots.filter(item => !features.locked(item)));
      const initial = selected.map(features.movementSnapshot);
      state.gesture = { type: 'move', pointer: world, initial, origin: features.movementOrigin(initial), clickedFrame: !event.shiftKey && state.board.elements.find(item => item.id === clickedId)?.type === 'frame' ? clickedId : null, moved: false, history: false };
      renderSelectionOnly();
      renderSelectionMenu();
    } else {
      state.gesture = { type: 'marquee', pointer: screen, current: screen, startWorld: world, moved: false };
      if (!event.shiftKey) state.selection = [];
      dom.marquee.hidden = true;
      renderSelectionOnly();
      renderSelectionMenu();
    }
    event.preventDefault();
  }
  function captureGesture(event, gesture) {
    if (!gesture.captured) {
      dom.canvas.setPointerCapture?.(event.pointerId);
      gesture.captured = true;
    }
  }
  function moveGesture(event) {
    if (features.touchMove(event)) return;
    if (features.move(event)) return;
    const gesture = state.gesture;
    if (!gesture) return;
    const screen = screenPoint(event);
    if (gesture.type === 'pan') {
      const dx = screen.x - gesture.pointer.x, dy = screen.y - gesture.pointer.y;
      if (Math.abs(dx) + Math.abs(dy) > 1) { gesture.moved = true; captureGesture(event, gesture); }
      state.view.x = gesture.view.x + dx;
      state.view.y = gesture.view.y + dy;
      dom.canvas.classList.add('is-panning');
      render();
    } else if (gesture.type === 'move') {
      const currentWorld = worldPoint(screen);
      const dx = currentWorld.x - gesture.pointer.x, dy = currentWorld.y - gesture.pointer.y;
      if (!gesture.moved && Math.abs(dx) + Math.abs(dy) > 1.5) {
        gesture.moved = true;
        captureGesture(event, gesture);
        if (!gesture.history) { pushHistory(); gesture.history = true; }
      }
      if (gesture.moved) {
        const delta = features.snappedTranslation(gesture.origin, dx, dy);
        for (const start of gesture.initial) {
          const target = state.board.elements.find(item => item.id === start.id);
          if (target) features.translateItem(target, start, delta.dx, delta.dy);
        }
        render();
      }
    } else if (gesture.type === 'resize') {
      const currentWorld = worldPoint(screen);
      const dx = currentWorld.x - gesture.pointer.x, dy = currentWorld.y - gesture.pointer.y;
      if (!gesture.moved && Math.abs(dx) + Math.abs(dy) > 1.5) {
        gesture.moved = true;
        captureGesture(event, gesture);
        if (!gesture.history) { pushHistory(); gesture.history = true; }
      }
      if (gesture.moved) {
        const item = state.board.elements.find(entry => entry.id === gesture.itemId);
        if (item) resizeItem(item, gesture.initial, gesture.handle, dx, dy, event.altKey);
        render();
      }
    } else if (gesture.type === 'marquee') {
      gesture.current = screen;
      const dx = screen.x - gesture.pointer.x, dy = screen.y - gesture.pointer.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) { gesture.moved = true; captureGesture(event, gesture); }
      if (gesture.moved) {
        dom.marquee.hidden = false;
        dom.marquee.style.left = `${Math.min(gesture.pointer.x, screen.x)}px`;
        dom.marquee.style.top = `${Math.min(gesture.pointer.y, screen.y)}px`;
        dom.marquee.style.width = `${Math.abs(dx)}px`;
        dom.marquee.style.height = `${Math.abs(dy)}px`;
      }
    }
    event.preventDefault();
  }
  function resizeItem(item, start, handle, dx, dy, altKey = false) {
    if (item.type === 'group') return;
    let x = start.x, y = start.y, w = start.w, h = start.h;
    if (handle.includes('e')) w = Math.max(24, start.w + dx);
    if (handle.includes('s')) h = Math.max(24, start.h + dy);
    if (handle.includes('w')) { w = Math.max(24, start.w - dx); x = start.x + start.w - w; }
    if (handle.includes('n')) { h = Math.max(24, start.h - dy); y = start.y + start.h - h; }
    const ratio = altKey && start.type === 'frame' ? 16 / 9 : features.fixedAspect(start);
    if (ratio) {
      const formatHandle = ['note-square', 'note'].includes(start.type) && (handle === 'e' || handle === 'w');
      if (formatHandle) {
        // Choose the closest permitted width while holding the height and opposite edge fixed.
        const wideRatio = features.fixedAspect({ type: 'note' });
        const nextRatio = w / start.h >= (1 + wideRatio) / 2 ? wideRatio : 1;
        item.type = nextRatio === 1 ? 'note-square' : 'note';
        item.equalSides = nextRatio === 1;
        item.w = start.h * nextRatio;
        item.h = start.h;
        item.x = handle === 'w' ? start.x + start.w - item.w : start.x;
        item.y = start.y;
        return;
      }
      const horizontal = handle.includes('e') || handle.includes('w');
      const vertical = handle.includes('n') || handle.includes('s');
      let height = horizontal && vertical ? (w * ratio + h) / (ratio * ratio + 1) : horizontal ? w / ratio : h;
      height = Math.max(24, features.snap(height));
      item.h = height;
      item.w = height * ratio;
      item.x = handle.includes('w') ? start.x + start.w - item.w : horizontal ? start.x : start.x + (start.w - item.w) / 2;
      item.y = handle.includes('n') ? start.y + start.h - item.h : vertical ? start.y : start.y + (start.h - item.h) / 2;
      return;
    }
    item.x = features.snap(x); item.y = features.snap(y); item.w = Math.max(24, features.snap(w)); item.h = Math.max(24, features.snap(h));
  }
  function createConnectedSticky(sourceId, side) {
    const source = state.board.elements.find(item => item.id === sourceId);
    if (!source || !['note-square', 'note'].includes(source.type)) return false;
    const spacing = 56;
    const copy = { ...clone(source), id: id(), text: '' };
    const opposite = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' }[side];
    if (side === 'top') { copy.x = source.x; copy.y = source.y - source.h - spacing; }
    else if (side === 'right') { copy.x = source.x + source.w + spacing; copy.y = source.y; }
    else if (side === 'bottom') { copy.x = source.x; copy.y = source.y + source.h + spacing; }
    else { copy.x = source.x - source.w - spacing; copy.y = source.y; }
    features.snapPlacement([copy]);
    const connector = {
      id: id(), type: 'connector', x: 0, y: 0, w: 1, h: 1,
      fromId: source.id, toId: copy.id, fromSide: side, toSide: opposite,
      stroke: '#64748b', strokeWidth: 2
    };
    pushHistory();
    const sourceIndex = state.board.elements.findIndex(item => item.id === source.id);
    state.board.elements.splice(sourceIndex + 1, 0, connector, copy);
    copy.frameId = undefined;
    features.refreshFrameMembership([copy, connector]);
    state.selection = [copy.id];
    return true;
  }
  function endGesture(event) {
    features.touchEnd(event);
    if (features.end(event)) return;
    const gesture = state.gesture;
    if (!gesture) return;
    if (gesture.type === 'marquee') {
      dom.marquee.hidden = true;
      if (gesture.moved) {
        const endWorld = worldPoint(gesture.current);
        const box = { x: Math.min(gesture.startWorld.x, endWorld.x), y: Math.min(gesture.startWorld.y, endWorld.y), w: Math.abs(endWorld.x - gesture.startWorld.x), h: Math.abs(endWorld.y - gesture.startWorld.y) };
        const hits = state.board.elements.filter(item => {
          if (item.type === 'connector' || !features.visible(item) || features.locked(item)) return false;
          const bounds = features.bounds(item);
          if (item.type === 'frame') return bounds.x >= box.x && bounds.y >= box.y && bounds.x + bounds.w <= box.x + box.w && bounds.y + bounds.h <= box.y + box.h;
          return bounds.x <= box.x + box.w && bounds.x + bounds.w >= box.x && bounds.y <= box.y + box.h && bounds.y + bounds.h >= box.y;
        }).map(item => item.id);
        const enclosed = features.selectionIds(hits, true);
        state.selection = event.shiftKey ? [...new Set([...state.selection, ...enclosed])] : enclosed;
      } else if (!event.shiftKey) {
        const frame = features.frameAtPoint(gesture.startWorld);
        if (frame) state.selection = [frame.id];
      }
    }
    if (gesture.type === 'move' && !gesture.moved && gesture.clickedFrame) state.selection = [gesture.clickedFrame];
    let createdConnection = false;
    if (event.type === 'pointerup' && gesture.type === 'resize' && !gesture.moved && ['top', 'bottom', 'n', 's'].includes(gesture.handle)) {
      createdConnection = createConnectedSticky(gesture.itemId, ({ n: 'top', e: 'right', s: 'bottom', w: 'left' })[gesture.handle] || gesture.handle);
    }
    if (gesture.moved && ['move', 'resize'].includes(gesture.type)) {
      const ids = new Set(gesture.type === 'move' ? gesture.initial.map(item => item.id) : [gesture.itemId]);
      features.refreshFrameMembership(state.board.elements.filter(item => ids.has(item.id)));
    }
    if (gesture.type === 'move' && gesture.moved || gesture.type === 'resize' && gesture.moved || gesture.type === 'pan' && gesture.moved) markChanged();
    state.view = { ...state.view };
    state.gesture = null;
    dom.canvas.classList.remove('is-panning');
    if (createdConnection) { render(); markChanged(); }
    else { renderSelectionOnly(); renderSelectionMenu(); }
    updateHistoryButtons();
  }
  function zoomAt(screen, factor) {
    const before = worldPoint(screen);
    state.view.zoom = clamp(state.view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    state.view.x = screen.x - before.x * state.view.zoom;
    state.view.y = screen.y - before.y * state.view.zoom;
    render();
    markChanged();
  }
  function zoomCenter(factor) {
    zoomAt({ x: dom.workspace.clientWidth / 2, y: dom.workspace.clientHeight / 2 }, factor);
  }
  function fitContent() {
    const items = state.board?.elements.filter(item => features.visible(item) && (item.type !== 'connector' || features.endpoints(item))).map(item => features.bounds(item)) || [];
    if (!items.length) { state.view.zoom = 1; resetViewOrigin(); render(); markChanged(); return; }
    const bounds = { x: Math.min(...items.map(item => item.x)), y: Math.min(...items.map(item => item.y)), maxX: Math.max(...items.map(item => item.x + item.w)), maxY: Math.max(...items.map(item => item.y + item.h)) };
    const contentW = Math.max(1, bounds.maxX - bounds.x), contentH = Math.max(1, bounds.maxY - bounds.y);
    const width = dom.workspace.clientWidth - 220, height = dom.workspace.clientHeight - 260;
    state.view.zoom = clamp(Math.min(width / contentW, height / contentH, 1.5), MIN_ZOOM, MAX_ZOOM);
    state.view.x = (dom.workspace.clientWidth - contentW * state.view.zoom) / 2 - bounds.x * state.view.zoom;
    state.view.y = (dom.workspace.clientHeight - contentH * state.view.zoom) / 2 - bounds.y * state.view.zoom + 15;
    render(); markChanged();
  }

  function addShape(type, noteKind) {
    const center = worldPoint({ x: dom.workspace.clientWidth / 2, y: dom.workspace.clientHeight / 2 });
    let item;
    if (type === 'note' || noteKind) {
      const wide = noteKind === 'landscape';
      const w = wide ? 300 : 188, h = wide ? w / features.fixedAspect({ type: 'note' }) : w;
      item = { id: id(), type: wide ? 'note' : 'note-square', x: center.x - w / 2, y: center.y - h / 2, w, h, fill: '#ffd96a', stroke: 'none', text: '', fontSize: 16, alignX: 'center', alignY: 'middle' };
    } else {
      const dims = type === 'circle' ? [138, 138] : type === 'square' ? [148, 148] : type === 'ellipse' ? [188, 116] : type === 'polygon' ? [150, 140] : [190, 126];
      item = { id: id(), type, x: center.x - dims[0] / 2, y: center.y - dims[1] / 2, w: dims[0], h: dims[1], fill: '#cdd1d5', stroke: '#858d94', text: '', fontSize: 16, alignX: 'center', alignY: 'middle', sides: 6 };
    }
    pushHistory();
    features.snapPlacement([item]);
    item.layerId ||= features.activeLayer();
    state.board.elements.push(item);
    features.refreshFrameMembership([item]);
    state.selection = [item.id];
    setTool('select');
    render(); markChanged();
  }
  function addTemplate(template, dropPoint = null) {
    if (!dropPoint) { setTool(`template:${template.id}`); dom.library.hidden = true; return; }
    const center = dropPoint || worldPoint({ x: dom.workspace.clientWidth / 2, y: dom.workspace.clientHeight / 2 });
    const availableWidth = Math.max(120, dom.workspace.clientWidth - 56);
    const availableHeight = Math.max(100, dom.workspace.clientHeight - 100);
    const scale = Math.min(1, 420 / template.width, 320 / template.height, availableWidth / template.width, availableHeight / template.height);
    const item = {
      id: id(), type: 'group', x: center.x - (template.width * scale) / 2, y: center.y - (template.height * scale) / 2,
      w: template.width * scale, h: template.height * scale, baseW: template.width, baseH: template.height,
      text: '', fontSize: 11, children: clone(template.children), libraryId: template.id
    };
    pushHistory();
    features.snapPlacement([item]);
    item.layerId ||= features.activeLayer();
    state.board.elements.push(item);
    features.refreshFrameMembership([item]);
    state.selection = [item.id];
    dom.library.hidden = true;
    setTool('select');
    render(); markChanged();
    toast(`${template.name} eingefügt.`, 'success');
  }
  function placeWireframe(kind, point) {
    const item = wireframes.create(kind); if (!item) return;
    if (state.editing) finishTextEdit(true);
    pushHistory(); item.x = point.x; item.y = point.y; item.layerId = features.activeLayer();
    features.snapPlacement([item]); state.board.elements.push(item); features.refreshFrameMembership([item], item.type === 'frame');
    state.selection = [item.id]; setTool('select'); render(); markChanged();
    if (wireframes.autoEdit(item)) wireframes.edit(item, null, true);
  }

  function setTool(tool) {
    if (state.editing) finishTextEdit(true);
    state.tool = tool;
    dom.canvas.dataset.tool = tool;
    features?.toolChanged(tool);
    $$('.tool-button[data-tool]').forEach(button => button.classList.toggle('active', button.dataset.tool === tool || button.dataset.tool === 'note' && tool === 'note-wide' || button.dataset.tool === 'arrow' && ['line', 'connector'].includes(tool)));
    dom.canvas.classList.toggle('is-hand', tool === 'hand');
  }
  function setSelection(ids) {
    state.selection = features.selectionIds(ids);
    render();
  }
  function updateSelected(updater, history = true) {
    const selected = state.board.elements.filter(item => state.selection.includes(item.id) && !features.locked(item));
    if (!selected.length) return;
    if (history) pushHistory();
    for (const item of selected) updater(item);
    features.refreshFrameMembership(selected);
    render(); markChanged();
  }
  function reorder(direction) {
    const items = state.board.elements, chosen = new Set(items.filter(item => state.selection.includes(item.id) && !features.locked(item)).map(item => item.id));
    if (!chosen.size) return;
    pushHistory();
    if (direction === 'front') {
      state.board.elements = [...items.filter(item => !chosen.has(item.id)), ...items.filter(item => chosen.has(item.id))];
    } else if (direction === 'back') {
      state.board.elements = [...items.filter(item => chosen.has(item.id)), ...items.filter(item => !chosen.has(item.id))];
    } else if (direction === 'forward') {
      for (let i = items.length - 2; i >= 0; i--) if (chosen.has(items[i].id) && !chosen.has(items[i + 1].id)) [items[i], items[i + 1]] = [items[i + 1], items[i]];
    } else {
      for (let i = 1; i < items.length; i++) if (chosen.has(items[i].id) && !chosen.has(items[i - 1].id)) [items[i], items[i - 1]] = [items[i - 1], items[i]];
    }
    render(); markChanged();
  }
  function duplicateSelected() { features.duplicate(); }
  function deleteSelected() {
    if (!state.selection.length) return;
    const roots = features.selectionRoots(state.board.elements.filter(item => state.selection.includes(item.id)));
    const members = features.selectedMembers(roots.filter(item => !features.locked(item)));
    if (!members.length) return;
    pushHistory();
    const ids = new Set(members.map(item => item.id));
    function includeChildren(items) {
      for (const item of items) if (item.type === 'group') {
        for (const child of item.children || []) ids.add(child.id);
        includeChildren(item.children || []);
      }
    }
    includeChildren(members);
    const byId = new Map(state.board.elements.map(item => [item.id, item]));
    for (const item of state.board.elements) if (!ids.has(item.id)) {
      let owner = byId.get(item.frameId);
      while (owner && ids.has(owner.id)) owner = byId.get(owner.frameId);
      if (ids.has(item.frameId)) item.frameId = owner?.id || null;
    }
    state.board.elements = state.board.elements.filter(item => !ids.has(item.id) && !(item.type === 'connector' && (ids.has(item.fromId) || ids.has(item.toId))));
    state.selection = [];
    render(); markChanged();
  }
  function groupSelected() {
    const selected = state.board.elements.filter(item => state.selection.includes(item.id));
    if (selected.length < 2) return;
    const members = features.movementMembers(selected);
    const memberIds = new Set();
    function collectIds(items) {
      for (const item of items) { memberIds.add(item.id); if (item.type === 'group') collectIds(item.children || []); }
    }
    collectIds(members);
    const children = state.board.elements.filter(item => members.includes(item) || item.type === 'connector' && memberIds.has(item.fromId) && memberIds.has(item.toId));
    if (children.some(item => features.locked(item))) return;
    const depth = item => item.type === 'group' ? Math.max(0, ...(item.children || []).map(child => 1 + depth(child))) : 0;
    if (children.length > 2000 || children.some(item => depth(item) >= 6)) {
      toast('Diese Auswahl überschreitet die maximale Gruppengröße oder Verschachtelung.', 'error');
      return;
    }
    pushHistory();
    const boxes = children.map(item => features.bounds(item));
    const x = Math.min(...boxes.map(item => item.x)), y = Math.min(...boxes.map(item => item.y));
    const right = Math.max(...boxes.map(item => item.x + item.w)), bottom = Math.max(...boxes.map(item => item.y + item.h));
    const w = Math.max(1, right - x), h = Math.max(1, bottom - y);
    const group = { id: id(), type: 'group', layerId: children[0].layerId || 'default', x, y, w, h, baseW: w, baseH: h, text: '', fontSize: 11,
      children: children.map(item => {
        const copy = { ...clone(item), x: item.x - x, y: item.y - y };
        if (copy.type === 'connector') for (const end of ['from', 'to']) if (copy[`${end}Point`]) {
          copy[`${end}Point`].x -= x; copy[`${end}Point`].y -= y;
        }
        return copy;
      }) };
    const picked = new Set(children.map(item => item.id));
    const first = state.board.elements.findIndex(item => picked.has(item.id));
    state.board.elements = state.board.elements.filter(item => !picked.has(item.id));
    state.board.elements.splice(first, 0, group);
    features.refreshFrameMembership([group]);
    state.selection = [group.id];
    render(); markChanged();
  }
  function ungroupSelected() {
    if (state.selection.length !== 1) return;
    const group = state.board.elements.find(item => item.id === state.selection[0] && item.type === 'group');
    if (!group || features.locked(group)) return;
    pushHistory();
    const sx = group.w / (group.baseW || group.w), sy = group.h / (group.baseH || group.h);
    const memberIds = new Set((group.children || []).map(child => child.id));
    const children = (group.children || []).map(child => {
      const copy = clone(child);
      copy.id ||= id();
      copy.layerId = group.layerId || 'default';
      copy.frameId = memberIds.has(child.frameId) ? child.frameId : group.frameId;
      const center = features.groupPoint(group, { x: child.x + child.w / 2, y: child.y + child.h / 2 });
      copy.w *= sx; copy.h *= sy;
      copy.x = center.x - copy.w / 2; copy.y = center.y - copy.h / 2;
      copy.rotation = (child.rotation || 0) + (group.rotation || 0);
      if (copy.type === 'connector') for (const end of ['from', 'to']) if (copy[`${end}Point`]) copy[`${end}Point`] = features.groupPoint(group, copy[`${end}Point`]);
      return copy;
    });
    for (const item of state.board.elements) if (item.type === 'connector' && (item.fromId === group.id || item.toId === group.id)) {
      const points = features.endpoints(item);
      for (const [index, end] of ['from', 'to'].entries()) if (item[`${end}Id`] === group.id) {
        item[`${end}Id`] = null;
        if (points) item[`${end}Point`] = points[index];
      }
    }
    const index = state.board.elements.findIndex(item => item.id === group.id);
    state.board.elements.splice(index, 1, ...children);
    features.refreshFrameMembership(children);
    state.selection = children.map(item => item.id);
    render(); markChanged();
  }

  function renderSelectionMenu() {
    const selected = state.board.elements.filter(item => state.selection.includes(item.id));
    const selectionKey = selected.map(item => item.id).join('|');
    if (selectionKey !== state.contextSelectionKey) {
      state.contextSelectionKey = selectionKey;
      state.contextFlyout = null;
    }
    if (selected.length) {
      dom.contextMenu.hidden = false;
      renderContextMenu(selected);
      positionContextMenu();
      return;
    }
    dom.contextMenu.hidden = true;
    dom.contextFlyout.hidden = true;
  }

  function renderContextMenu(selected) {
    const textSelection = selected.every(item => item.type === 'text');
    const noteSelection = selected.every(item => ['note', 'note-square'].includes(item.type));
    const arrowSelection = selected.every(item => ['connector', 'edge', 'line'].includes(item.type));
    const arrowFlyouts = ['stroke', 'color', 'layers'];
    const grouped = selected.some(item => item.type === 'group');
    const singleGroup = selected.length === 1 && grouped;
    const groupButton = $('[data-group-selection]', dom.contextMenu);
    groupButton.hidden = selected.length < 2;
    groupButton.disabled = features.movementMembers(selected).some(item => features.locked(item));
    const ungroupButton = $('[data-ungroup-selection]', dom.contextMenu);
    ungroupButton.hidden = !singleGroup;
    ungroupButton.disabled = singleGroup && features.locked(selected[0]);
    const managed = selected.some(item => item.uml);
    const umlButton = $('[data-edit-uml]', dom.contextMenu);
    umlButton.hidden = selected.length !== 1 || !selected[0].uml;
    umlButton.disabled = selected.length === 1 && features.locked(selected[0]);
    const exportButton = $('[data-export-frame]', dom.contextMenu);
    exportButton.hidden = selected.length !== 1 || selected[0].type !== 'frame';
    exportButton.disabled = pngExportPending;
    $$('[data-export-board]').forEach(button => button.disabled = pngExportPending);
    if (['size', 'style', 'more'].includes(state.contextFlyout)) state.contextFlyout = null;
    if (state.contextFlyout === 'tags' && !noteSelection) state.contextFlyout = null;
    if (arrowSelection && !arrowFlyouts.includes(state.contextFlyout) || !arrowSelection && state.contextFlyout === 'stroke') state.contextFlyout = null;
    if (managed && !['layers', 'arrange'].includes(state.contextFlyout)) state.contextFlyout = null;
    if (grouped && state.contextFlyout !== 'layers') state.contextFlyout = null;
    $$('[data-flyout]', dom.contextMenu).forEach(button => {
      const active = button.dataset.flyout === state.contextFlyout;
      button.setAttribute('aria-expanded', String(active));
      if (button.dataset.flyout === 'color') {
        const title = arrowSelection ? 'Linienfarbe auswählen' : textSelection ? 'Textfarbe auswählen' : selected.every(item => item.type === 'table') ? 'Spaltentitel-Hintergrund' : 'Flächenfarbe';
        button.title = title; button.setAttribute('aria-label', title);
      }
      if (grouped) button.hidden = button.dataset.flyout !== 'layers';
      else if (arrowSelection) button.hidden = !arrowFlyouts.includes(button.dataset.flyout);
      else if (button.dataset.flyout === 'stroke') button.hidden = true;
      else if (button.dataset.flyout === 'tags') button.hidden = !noteSelection;
      else if (button.dataset.flyout === 'content') button.hidden = selected.length !== 1 || !wireframes.owns(selected[0]) && !['table','kanban','task','timeline'].includes(selected[0].type);
      else button.hidden = managed && !['layers', 'arrange'].includes(button.dataset.flyout);
    });
    const paint = item => item.type === 'table' ? features.tableHeaderFill(item) : ['connector', 'edge', 'line'].includes(item.type) ? item.stroke || '#64748b' : item.fill || '#ffffff';
    const firstFill = paint(selected[0]);
    dom.contextColorChip.style.background = firstFill;
    dom.contextColorChip.classList.toggle('mixed', !selected.every(item => paint(item) === firstFill));
    dom.contextFlyout.hidden = !state.contextFlyout;
    dom.contextContent.replaceChildren();
    if (!state.contextFlyout) return;
    if (features.context(selected)) return;

    const titles = { stroke: 'Strichbreite', color: 'Flächenfarbe', text: 'Textformatierung', layers: 'Ebenenreihenfolge' };
    dom.contextFlyoutTitle.textContent = titles[state.contextFlyout] || '';
    if (state.contextFlyout === 'color' && textSelection) dom.contextFlyoutTitle.textContent = 'Textfarbe auswählen';
    if (state.contextFlyout === 'color' && arrowSelection) dom.contextFlyoutTitle.textContent = 'Linienfarbe auswählen';
    if (state.contextFlyout === 'color' && selected.every(item => item.type === 'table')) dom.contextFlyoutTitle.textContent = 'Spaltentitel-Hintergrund';
    const content = dom.contextContent;

    if (state.contextFlyout === 'stroke') {
      const strokeSection = section('Strichbreite', 'px');
      const label = element('label', 'field-label', 'Strichbreite'); label.htmlFor = 'arrow-stroke-width';
      const input = element('input', 'field-input'); input.id = 'arrow-stroke-width'; input.type = 'number';
      input.min = '.5'; input.max = '30'; input.step = '.5'; input.value = selected[0].strokeWidth || 2;
      input.disabled = selected.every(item => features.locked(item));
      input.addEventListener('change', () => {
        const value = Number(input.value);
        updateSelected(item => { item.strokeWidth = clamp(Number.isFinite(value) ? value : 2, .5, 30); });
      });
      strokeSection.append(label, input); content.append(strokeSection); return;
    }

    if (state.contextFlyout === 'color') {
      const fillSection = section('Farbe wählen', `${COLORS.length} Farben`);
      fillSection.append(createColorPalette(selected.map(paint), value => updateSelected(item => {
        if (item.type === 'table') item.headerFill = value; else if (['connector','edge','line'].includes(item.type)) item.stroke = value; else item.fill = value;
      })));
      content.append(fillSection);
      return;
    }

    if (state.contextFlyout === 'text') {
      const textSection = element('div');
      const options = element('div', 'text-options');
      const sizeWrap = element('div'); sizeWrap.append(element('label', 'field-label', 'Textgröße'));
      const size = element('input', 'field-input'); size.type = 'number'; size.min = '8'; size.max = '48'; size.value = selected[0].fontSize || 16;
      size.addEventListener('change', () => { const value = clamp(Number(size.value) || 16, 8, 48); updateSelected(item => { item.fontSize = value; }); });
      sizeWrap.append(size);
      const hWrap = element('div'); hWrap.append(element('label', 'field-label', 'Horizontal'));
      const hButtons = element('div', 'align-buttons');
      for (const [value, glyph, title] of [['left', '≡', 'Links'], ['center', '☰', 'Mittig'], ['right', '≡', 'Rechts']]) {
        const buttonNode = element('button', selected.every(item => (item.alignX || 'center') === value) ? 'active' : '', glyph);
        buttonNode.type = 'button'; buttonNode.title = title; buttonNode.setAttribute('aria-label', title);
        if (value === 'right') buttonNode.style.transform = 'scaleX(-1)';
        buttonNode.addEventListener('click', () => updateSelected(item => { item.alignX = value; }));
        hButtons.append(buttonNode);
      }
      hWrap.append(hButtons); options.append(sizeWrap, hWrap); textSection.append(options);
      const verticalLabel = element('label', 'field-label', 'Vertikale Ausrichtung');
      const vertical = element('select', 'field-select');
      for (const [value, label] of [['top', 'Oben'], ['middle', 'Mittig'], ['bottom', 'Unten']]) { const option = element('option', '', label); option.value = value; vertical.append(option); }
      vertical.value = selected[0].alignY || 'middle'; vertical.addEventListener('change', () => updateSelected(item => { item.alignY = vertical.value; }));
      textSection.append(verticalLabel, vertical); content.append(textSection);
      return;
    }

    if (state.contextFlyout === 'layers') {
      const layerSection = section('Anordnung');
      const layerGrid = element('div', 'layer-grid');
      for (const [direction, label, glyph] of [['back', 'Ganz nach hinten', '⇤'], ['backward', 'Eine Ebene zurück', '↓'], ['forward', 'Eine Ebene vor', '↑'], ['front', 'Ganz nach vorn', '⇥']]) {
        const buttonNode = element('button', 'layer-button'); buttonNode.type = 'button';
        buttonNode.disabled = selected.every(item => features.locked(item));
        buttonNode.append(element('span', '', glyph), document.createTextNode(label));
        buttonNode.addEventListener('click', () => reorder(direction)); layerGrid.append(buttonNode);
      }
      layerSection.append(layerGrid); content.append(layerSection);
      return;
    }

  }

  function contextMenuPlacement(size, slots, object, obstacles) {
    const gap = 12, clearance = 6, candidates = [], positions = new Set();
    const nearby = obstacles.slice().sort((a, b) => {
      const distance = r => Math.hypot(Math.max(object.left - r.right, r.left - object.right, 0), Math.max(object.top - r.bottom, r.top - object.bottom, 0));
      return distance(a) - distance(b);
    }).slice(0, 24);
    for (const slot of slots) {
      if (slot.right - slot.left < size.width - .05 || slot.bottom - slot.top < size.height - .05) continue;
      const add = (x, y) => {
        x = clamp(x, slot.left, Math.max(slot.left, slot.right - size.width));
        y = clamp(y, slot.top, Math.max(slot.top, slot.bottom - size.height));
        const key = `${x.toFixed(3)}:${y.toFixed(3)}`;
        if (positions.has(key)) return;
        positions.add(key);
        const right = x + size.width, bottom = y + size.height;
        const dx = Math.max(object.left - right, x - object.right, 0), dy = Math.max(object.top - bottom, y - object.bottom, 0);
        let overlap = 0;
        for (const r of obstacles) {
          const area = Math.max(0, Math.min(right, r.right + clearance) - Math.max(x, r.left - clearance))
            * Math.max(0, Math.min(bottom, r.bottom + clearance) - Math.max(y, r.top - clearance));
          if (area) overlap += area + size.width * size.height * .3 * Math.min(1, area / Math.max(1, (r.right - r.left) * (r.bottom - r.top)));
        }
        candidates.push({ x, y, side: slot.side, slot, overlap, diagonal: dx >= gap - .1 && dy >= gap - .1, distance: Math.hypot(dx, dy) });
      };
      const right = object.right + gap, left = object.left - gap - size.width;
      const below = object.bottom + gap, above = object.top - gap - size.height;
      if (slot.side === 'right' || slot.side === 'left') {
        const x = slot.side === 'right' ? slot.left : slot.right - size.width;
        for (const y of [below, above, object.top + 24, (object.top + object.bottom - size.height) / 2]) add(x, y);
        for (const r of nearby) {
          add(x, r.bottom + clearance); add(x, r.top - size.height - clearance);
          const shiftedX = slot.side === 'right' ? r.right + clearance : r.left - size.width - clearance;
          add(shiftedX, below); add(shiftedX, above);
        }
      } else {
        const y = slot.side === 'below' ? slot.top : slot.bottom - size.height;
        for (const x of [right, left, object.left + 24, (object.left + object.right - size.width) / 2]) add(x, y);
        for (const r of nearby) {
          add(r.right + clearance, y); add(r.left - size.width - clearance, y);
          const shiftedY = slot.side === 'below' ? r.bottom + clearance : r.top - size.height - clearance;
          add(right, shiftedY); add(left, shiftedY);
        }
      }
    }
    candidates.sort((a, b) => a.overlap - b.overlap || Number(b.diagonal) - Number(a.diagonal) || a.distance - b.distance);
    return candidates[0] || null;
  }
  function positionContextFlyout(viewport, object, obstacles) {
    if (dom.contextFlyout.hidden) return;
    const gap = 6, workspace = dom.workspace.getBoundingClientRect(), rect = dom.contextMenu.getBoundingClientRect();
    const toolbar = { left: rect.left - workspace.left, top: rect.top - workspace.top, right: rect.right - workspace.left, bottom: rect.bottom - workspace.top };
    const width = Math.min(285, viewport.right - viewport.left), viewportHeight = Math.max(1, viewport.bottom - viewport.top);
    dom.contextFlyout.style.width = `${width}px`;
    dom.contextFlyout.style.maxHeight = `${viewportHeight}px`;
    const naturalHeight = dom.contextFlyout.getBoundingClientRect().height, minHeight = Math.min(80, naturalHeight);
    const key = JSON.stringify([state.board.id, state.contextSelectionKey, toolbar, viewport]);
    const candidates = [];
    const add = (side, align) => {
      let x, y, height;
      if (side === 'below' || side === 'above') {
        const available = side === 'below' ? viewport.bottom - toolbar.bottom - gap : toolbar.top - gap - viewport.top;
        if (available < minHeight) return;
        height = Math.min(naturalHeight, available);
        x = clamp(align === 'start' ? toolbar.left : toolbar.right - width, viewport.left, viewport.right - width);
        y = side === 'below' ? toolbar.bottom + gap : toolbar.top - gap - height;
      } else {
        x = side === 'right' ? toolbar.right + gap : toolbar.left - gap - width;
        if (x < viewport.left || x + width > viewport.right) return;
        height = Math.min(naturalHeight, viewportHeight);
        y = clamp(align === 'start' ? toolbar.top : toolbar.bottom - height, viewport.top, viewport.bottom - height);
      }
      let overlap = 0;
      for (const obstacle of [object, ...obstacles]) {
        overlap += Math.max(0, Math.min(x + width, obstacle.right + 4) - Math.max(x, obstacle.left - 4))
          * Math.max(0, Math.min(y + height, obstacle.bottom + 4) - Math.max(y, obstacle.top - 4));
      }
      candidates.push({ x, y, height, side, align, overlap, order: candidates.length });
    };
    for (const side of ['below', 'above', 'right', 'left']) for (const align of ['start', 'end']) add(side, align);
    const previous = state.contextFlyoutAnchor;
    // Keep the same attachment edge when switching panels or changing a value.
    const retained = previous?.key === key ? candidates.find(candidate => candidate.side === previous.side && candidate.align === previous.align) : null;
    const placement = retained || candidates.sort((a, b) => a.overlap - b.overlap || b.height - a.height || a.order - b.order)[0]
      || { x: clamp(toolbar.left, viewport.left, viewport.right - width), y: clamp(toolbar.bottom + gap, viewport.top, viewport.bottom - naturalHeight), height: naturalHeight, side: 'overlay', align: 'start' };
    dom.contextFlyout.style.left = `${placement.x - toolbar.left}px`;
    dom.contextFlyout.style.top = `${placement.y - toolbar.top}px`;
    dom.contextFlyout.style.maxHeight = `${placement.height}px`;
    dom.contextFlyout.dataset.side = placement.side;
    state.contextFlyoutAnchor = { key, side: placement.side, align: placement.align };
  }
  function positionContextMenu() {
    const bounds = selectionBounds();
    if (!bounds || dom.contextMenu.hidden) return;
    const gap = 12, margin = 8;
    const workspace = dom.workspace.getBoundingClientRect();
    const rail = $('.tool-rail').getBoundingClientRect();
    const header = $('.topbar').getBoundingClientRect();
    const libraryRight = dom.library.hidden ? rail.right : dom.library.getBoundingClientRect().right;
    const viewport = {
      left: Math.min(Math.max(rail.right, libraryRight) - workspace.left + margin, dom.workspace.clientWidth - margin),
      top: Math.min(header.bottom - workspace.top + margin, dom.workspace.clientHeight - margin),
      right: dom.workspace.clientWidth - margin, bottom: dom.workspace.clientHeight - margin
    };
    const object = {
      left: state.view.x + bounds.x * state.view.zoom,
      top: state.view.y + bounds.y * state.view.zoom,
      right: state.view.x + (bounds.x + bounds.w) * state.view.zoom,
      bottom: state.view.y + (bounds.y + bounds.h) * state.view.zoom
    };
    const obstacles = [], selectedIds = new Set(state.selection), items = new Map(state.board.elements.map(item => [item.id, item]));
    // SVG bounds include group captions, curved arrows and neighboring objects.
    for (const node of $$('.board-element', dom.canvas)) {
      const rect = node.getBoundingClientRect();
      const box = { left: rect.left - workspace.left, top: rect.top - workspace.top, right: rect.right - workspace.left, bottom: rect.bottom - workspace.top };
      if (selectedIds.has(node.dataset.elementId)) {
        object.left = Math.min(object.left, box.left); object.top = Math.min(object.top, box.top);
        object.right = Math.max(object.right, box.right); object.bottom = Math.max(object.bottom, box.bottom);
      } else if (box.right >= viewport.left && box.left <= viewport.right && box.bottom >= viewport.top && box.top <= viewport.bottom) {
        const item = items.get(node.dataset.elementId);
        if (item?.type === 'frame' && !item.uml) {
          // A normal frame's empty background is free space; protect its title
          // and outline while treating UML frames as complete diagram content.
          const titleBottom = Math.min(box.bottom, state.view.y + item.y * state.view.zoom);
          obstacles.push({ ...box, bottom: Math.max(box.top + 3, titleBottom) }, { ...box, top: box.bottom - 3 },
            { ...box, right: box.left + 3 }, { ...box, left: box.right - 3 });
        } else obstacles.push(box);
      }
    }
    // Include frame titles, which are drawn above the frame itself.
    for (const item of state.board.elements) if (state.selection.includes(item.id) && item.type === 'frame' && features.visible(item)) {
      object.top = Math.min(object.top, state.view.y + (item.y - 43) * state.view.zoom);
    }
    const measure = slot => {
      dom.contextMenu.style.maxWidth = `${Math.max(1, slot.right - slot.left)}px`;
      const rect = dom.contextMenu.getBoundingClientRect();
      return { width: rect.width || 285, height: rect.height || 44 };
    };
    dom.contextMenu.style.visibility = '';
    const natural = measure(viewport);
    const slots = [
      { ...viewport, side: 'right', left: Math.max(viewport.left, object.right + gap) },
      { ...viewport, side: 'left', right: Math.min(viewport.right, object.left - gap) },
      { ...viewport, side: 'below', top: Math.max(viewport.top, object.bottom + gap) },
      { ...viewport, side: 'above', bottom: Math.min(viewport.bottom, object.top - gap) }
    ];
    let placement = contextMenuPlacement(natural, slots, object, obstacles);
    let slot = placement?.slot;
    if (!placement || placement.overlap > 0) {
      const minWidth = Math.min(220, viewport.right - viewport.left);
      const candidates = slots.filter(s => s.right - s.left >= minWidth && s.bottom - s.top >= 44)
        .sort((a, b) => Math.min(natural.width, b.right - b.left) * Math.min(natural.height, b.bottom - b.top)
          - Math.min(natural.width, a.right - a.left) * Math.min(natural.height, a.bottom - a.top));
      for (const s of candidates) {
        const size = measure(s);
        if (size.width > s.right - s.left + .05 || size.height > s.bottom - s.top + .05) continue;
        const alternative = contextMenuPlacement(size, [s], object, obstacles);
        if (alternative && (!placement || alternative.overlap < placement.overlap)) { placement = alternative; slot = s; }
      }
    }
    const size = measure(slot || viewport);
    const side = slot?.side || 'above';
    const x = placement?.x ?? (side === 'right' ? slot.left : side === 'left' ? slot.right - size.width
      : clamp((object.left + object.right - size.width) / 2, viewport.left, Math.max(viewport.left, viewport.right - size.width)));
    const y = placement?.y ?? (side === 'below' ? slot.top : side === 'above' ? (slot?.bottom ?? viewport.top + size.height) - size.height
      : clamp(object.top, viewport.top, Math.max(viewport.top, viewport.bottom - size.height)));
    dom.contextMenu.style.left = `${x}px`;
    dom.contextMenu.style.top = `${y}px`;
    dom.contextMenu.dataset.side = side;
    dom.contextMenu.dataset.diagonal = String(placement?.diagonal || false);
    positionContextFlyout(viewport, object, obstacles);
  }
  function renderCanvasOnly() {
    dom.canvasEmpty.hidden = state.board.elements.length > 0;
    features.normalizeBoardTags(state.board);
    features.fitContentHeights(state.board.elements);
    const world = $('#world', dom.canvas);
    if (!world) { render(); return; }
    world.replaceChildren();
    for (const item of [...state.board.elements.filter(e => e.type === 'frame'), ...state.board.elements.filter(e => e.type !== 'frame')]) drawElement(world, item);
    appendSelectionLayer(world);
    if (state.editing) {
      const wrapper = $$('.board-element', dom.canvas).find(node => node.dataset.elementId === state.editing.elementId);
      wrapper?.classList.add(state.editing.region ? 'partial-text-editing' : 'text-editing');
      positionTextEditor();
    }
  }
  function labelValue(item, path) {
    return String(path.reduce((value, key) => value?.[key], item) ?? '');
  }
  function setLabelValue(item, path, value) {
    const parent = path.slice(0, -1).reduce((entry, key) => entry?.[key], item);
    if (parent) parent[path[path.length - 1]] = value;
  }
  function positionTextEditor() {
    const editing = state.editing;
    if (!editing) return;
    const item = state.board.elements.find(entry => entry.id === editing.elementId);
    if (!item) return;
    if (item.type === 'table' && editing.path[0] === 'cells') {
      editing.region = features.tableCellRegion(item, editing.path[1], editing.path[2]);
      editing.fontSize = features.tableLayout(item).fontSize;
    }
    const zoom = state.view.zoom;
    const isGroup = item.type === 'group';
    const fontSize = clamp(editing.fontSize || Number(item.fontSize) || (isGroup ? 11 : item.type === 'button' ? 10 : 14), 7, 56);
    const bandHeight = Math.max(22, fontSize * 1.6 + 8);
    const region = editing.region || { x: 0, y: isGroup ? -bandHeight - 6 : 0, w: item.w, h: isGroup ? bandHeight : item.h };
    const editor = editing.container;
    editor.style.left = `${state.view.x + (item.x + region.x) * zoom}px`;
    editor.style.top = `${state.view.y + (item.y + region.y) * zoom}px`;
    editor.style.width = `${Math.max(1, region.w * zoom)}px`;
    editor.style.height = `${Math.max(1, region.h * zoom)}px`;
    editor.style.padding = `0 ${10 * zoom}px`;
    editor.style.fontSize = `${fontSize * zoom}px`;
    editor.style.lineHeight = `${fontSize * zoom * 1.3}px`;
    editor.style.color = editing.color || (item.type === 'text' ? item.fill : item.type === 'button' ? item.color || '#fff' : item.textColor || '#434b52');
    editor.style.fontWeight = (editing.bold ?? (item.bold || item.type === 'button')) ? '600' : '400';
    editor.style.fontStyle = item.italic ? 'italic' : 'normal';
    editor.style.textDecoration = (editing.underline ?? item.underline) ? 'underline' : 'none';
    editor.style.background = editing.background || '';
    editor.style.transformOrigin = `${(item.w / 2 - region.x) * zoom}px ${(item.h / 2 - region.y) * zoom}px`;
    editor.style.transform = `rotate(${item.rotation || 0}deg)`;
    editor.style.textAlign = editing.alignX || (item.type === 'button' ? 'center' : item.alignX) || (isGroup ? 'center' : 'left');
    const alignY = editing.alignY || (isGroup || item.type === 'button' ? 'middle' : item.alignY);
    editor.style.justifyContent = alignY === 'top' ? 'flex-start' : alignY === 'bottom' ? 'safe flex-end' : 'safe center';
    // Align the native line-box baseline with the SVG label, rather than its box edge.
    const lineHeight = fontSize * zoom * 1.3;
    const context = document.createElement('canvas').getContext?.('2d');
    let baseline = fontSize * zoom * .99;
    if (context) {
      context.font = `${editor.style.fontStyle} ${editor.style.fontWeight} ${editor.style.fontSize} "Segoe UI", Arial, sans-serif`;
      const metrics = context.measureText('M');
      if (Number.isFinite(metrics.fontBoundingBoxAscent) && Number.isFinite(metrics.fontBoundingBoxDescent)) {
        baseline = (lineHeight + metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2;
      }
    }
    const targetBaseline = alignY === 'top' ? (fontSize + 7) * zoom
      : alignY === 'bottom' ? lineHeight - 6 * zoom : lineHeight / 2 + fontSize * .34 * zoom;
    editing.editor.style.transform = `translateY(${targetBaseline - baseline}px)`;
    editor.classList.toggle('group-label-editor', isGroup || !!editing.region);
    if (wireframes.owns(item)) wireframes.hideEditingLabel(item, editing.path);
    sizeTextEditor();
  }
  function sizeTextEditor() {
    const editor = state.editing?.editor;
    if (!editor) return;
    // Measure the native line boxes, including an empty first or final line.
    editor.style.height = '0px';
    const lineHeight = parseFloat(state.editing.container.style.lineHeight);
    const lines = Math.max(1, Math.round(editor.scrollHeight / lineHeight));
    editor.style.height = `${lines * lineHeight}px`;
  }
  function readEditorText(editor) {
    return editor.value.replace(/\r/g, '');
  }
  function beginTextEdit(item, options = {}) {
    if (item.type === 'group') return;
    if (item.uml) { uml.open(item); return; }
    if (features.locked(item)) return;
    if (state.editing) finishTextEdit(true);
    userProfile.trackChanges();
    state.selection = [item.id];
    render();
    state.contextFlyout = null;
    renderSelectionMenu();
    const container = element('div', 'inline-editor');
    const editor = element('textarea', 'inline-editor-input');
    editor.setAttribute('aria-label', options.label || 'Beschriftung bearbeiten');
    editor.setAttribute('aria-multiline', 'true');
    editor.setAttribute('wrap', 'soft');
    editor.spellcheck = true;
    if (options.maxLength) editor.maxLength = options.maxLength;
    const path = options.path || ['text'];
    const initialText = labelValue(item, path);
    editor.value = initialText;
    const editing = {
      elementId: item.id, editor, container, initialText, path,
      initialLastEditedBy: item.lastEditedBy,
      region: options.region, fontSize: options.fontSize, alignX: options.alignX, alignY: options.alignY,
      color: options.color, bold: options.bold, underline: options.underline, background: options.background,
      undoDepth: state.undo.length, redoBefore: [...state.redo], historySaved: false
    };
    state.editing = editing;
    const wrapper = $$('.board-element', dom.canvas).find(node => node.dataset.elementId === item.id);
    wrapper?.classList.add(editing.region ? 'partial-text-editing' : 'text-editing');
    container.append(editor);
    dom.workspace.append(container);
    positionTextEditor();
    container.addEventListener('pointerdown', event => {
      if (event.target === container) { event.preventDefault(); editor.focus({ preventScroll: true }); }
    });
    editor.addEventListener('input', () => {
      sizeTextEditor();
      const current = state.board.elements.find(entry => entry.id === editing.elementId);
      if (!current) return;
      const value = readEditorText(editor);
      if (!editing.historySaved && value !== editing.initialText) {
        pushHistory();
        editing.historySaved = true;
      }
      setLabelValue(current, editing.path, value);
      if (current.type === 'table' || current.type === 'text' && current.autoHeight) { renderCanvasOnly(); renderSelectionMenu(); }
      markChanged();
    });
    editor.addEventListener('blur', () => {
      setTimeout(() => { if (state.editing === editing) finishTextEdit(true); }, 0);
    });
    editor.focus({ preventScroll: true });
    editor.setSelectionRange(options.selectAll ? 0 : initialText.length, initialText.length);
  }
  function finishTextEdit(commit) {
    const editing = state.editing;
    if (!editing) return;
    const item = state.board.elements.find(entry => entry.id === editing.elementId);
    const text = commit ? readEditorText(editing.editor) : editing.initialText;
    const hadPersistedChanges = !!item && labelValue(item, editing.path) !== editing.initialText;
    const changed = text !== editing.initialText;
    if (item) setLabelValue(item, editing.path, text);
    if (editing.historySaved && !changed) {
      state.undo.length = editing.undoDepth;
      state.redo = editing.redoBefore;
      if (item) {
        if (editing.initialLastEditedBy === undefined) delete item.lastEditedBy;
        else item.lastEditedBy = editing.initialLastEditedBy;
      }
      userProfile.resetTracking();
    }
    state.editing = null;
    editing.container.remove();
    renderCanvasOnly();
    updateHistoryButtons();
    if (changed || (!commit && hadPersistedChanges)) markChanged();
  }
  function finishTextEditOutside(event) {
    if (state.editing && !state.editing.container.contains(event.target)) finishTextEdit(true);
  }
  function section(title, note = '') {
    const node = element('div', 'property-section');
    const header = element('div', 'section-title'); header.append(document.createTextNode(title)); if (note) header.append(element('span', '', note));
    node.append(header); return node;
  }
  function createColorPalette(selected, change, disabled = false) {
    const palette = element('div', 'color-palette'), grid = element('div', 'color-grid');
    for (const title of ['', 'Leicht', 'Mittel', 'Stark']) grid.append(element('span', 'color-scale-label', title));
    const swatch = color => {
      const node = element('button', `color-swatch${selected.length && selected.every(value => value === color.value) ? ' selected' : ''}`);
      node.type = 'button'; node.disabled = disabled; node.style.backgroundColor = color.value; node.dataset.color = color.value;
      node.title = color.family ? `${color.family}: ${color.name}` : color.name;
      node.setAttribute('aria-label', color.family ? `${color.family} ${color.name}` : color.name);
      node.addEventListener('click', () => change(color.value)); return node;
    };
    COLORS.filter(color => color.family).forEach((color, index) => {
      if (index % 3 === 0) grid.append(element('span', 'color-family-label', color.family));
      grid.append(swatch(color));
    });
    const neutrals = element('div', 'color-neutrals');
    COLORS.filter(color => !color.family).forEach(color => {
      const node = swatch(color); node.textContent = color.name; node.style.color = color.value === '#ffffff' ? '#000000' : '#ffffff'; neutrals.append(node);
    });
    palette.append(grid, neutrals); return palette;
  }
  function setupLibrary() {
    const categories = ['Alle', ...new Set(wireframes.catalog.map(item => item.category))];
    dom.libraryCategories.replaceChildren();
    categories.forEach(category => {
      const buttonNode = element('button', `category-pill${state.libraryCategory === category ? ' active' : ''}`, category);
      buttonNode.type = 'button'; buttonNode.addEventListener('click', () => { state.libraryCategory = category; setupLibrary(); });
      dom.libraryCategories.append(buttonNode);
    });
    renderLibraryList();
    $('#library-search').oninput = event => { state.libraryQuery = event.target.value.trim().toLowerCase(); renderLibraryList(); };
  }
  function renderLibraryList() {
    dom.libraryList.replaceChildren();
    const filtered = wireframes.catalog.filter(item => (state.libraryCategory === 'Alle' || item.category === state.libraryCategory) && `${item.name} ${item.desc} ${item.category}`.toLowerCase().includes(state.libraryQuery));
    $('#library-count').textContent = `${filtered.length} Bausteine`;
    if (!filtered.length) { dom.libraryList.append(element('div', 'library-empty', 'Keine passenden Bausteine gefunden.')); return; }
    let category = '';
    for (const item of filtered) {
      if (state.libraryCategory === 'Alle' && item.category !== category) {
        category = item.category;
        dom.libraryList.append(element('div', 'library-category-label', category));
      }
      const buttonNode = element('button', 'library-card'); buttonNode.type = 'button';
      buttonNode.setAttribute('aria-label', item.name); buttonNode.dataset.wireframeKind = item.id;
      buttonNode.classList.toggle('active', state.tool === `wireframe:${item.id}`);
      const preview = element('span', 'library-preview');
      const previewSvg = svg('svg', { viewBox: `-3 -3 ${item.w + 6} ${item.h + 6}`, 'aria-hidden': 'true' });
      wireframes.draw(previewSvg, wireframes.create(item.id), true); preview.append(previewSvg);
      const copy = element('span'); copy.append(element('strong', '', item.name), element('small', '', item.desc));
      buttonNode.draggable = true;
      buttonNode.addEventListener('dragstart', event => { event.dataTransfer?.setData('application/x-denkbrett-wireframe', item.id); if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy'; });
      buttonNode.append(preview, copy); buttonNode.addEventListener('click', () => {
        setTool(`wireframe:${item.id}`);
        $('#library-button').setAttribute('aria-expanded', String(!dom.library.hidden)); $('#library-button').classList.toggle('active', !dom.library.hidden);
      }); dom.libraryList.append(buttonNode);
    }
  }
  function openBoards() { dom.boardModal.hidden = false; $$('[data-board-menu]').forEach(trigger => trigger.setAttribute('aria-expanded', 'true')); renderBoardList(); }
  function closeBoards() { dom.boardModal.hidden = true; $$('[data-board-menu]').forEach(trigger => trigger.setAttribute('aria-expanded', 'false')); }
  function renderBoardList() {
    dom.boardCount.textContent = `${state.boards.length} ${state.boards.length === 1 ? 'Board' : 'Boards'}`;
    dom.boardList.replaceChildren();
    const boards = [...state.boards].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
    for (const board of boards) {
      const card = element('div', `board-card${board.id === state.board?.id ? ' current' : ''}`);
      const art = element('div', 'board-card-art');
      const copy = element('div', 'board-card-copy'); copy.append(element('strong', '', board.name), element('small', '', `Lokal · Bearbeitet ${formatDate(board.updatedAt)}`));
      const actions = element('div', 'board-card-actions');
      if (board.id === state.board?.id) actions.append(element('span', 'board-current-label', 'Offen'));
      const rename = element('button', '', '✎'); rename.type = 'button'; rename.title = 'Umbenennen'; rename.addEventListener('click', event => { event.stopPropagation(); renameBoard(board); });
      const duplicate = element('button', '', '⧉'); duplicate.type = 'button'; duplicate.title = 'Duplizieren'; duplicate.addEventListener('click', event => { event.stopPropagation(); duplicateBoard(board); });
      const remove = element('button', '', '×'); remove.type = 'button'; remove.title = 'Löschen'; remove.addEventListener('click', event => { event.stopPropagation(); deleteBoard(board); });
      actions.append(rename, duplicate, remove); card.append(art, copy, actions);
      card.addEventListener('click', () => { if (board.id !== state.board.id) loadBoard(board.id); closeBoards(); });
      dom.boardList.append(card);
    }
  }
  function formatDate(value) {
    const date = new Date(value || Date.now());
    if (Number.isNaN(date.getTime())) return 'gerade eben';
    const now = new Date();
    if (date.toDateString() === now.toDateString()) return `heute, ${new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' }).format(date)}`;
    return new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: 'short', year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined }).format(date);
  }
  function placeExample() {
    if (!state.board || state.board.elements.length) return;
    pushHistory();
    features.seed(state.board);
    delete state.board.demoFit;
    let layer = state.board.layers.find(item => item.id === 'default');
    if (!layer) { layer = { id: 'default', name: 'Inhalte' }; state.board.layers.push(layer); }
    layer.visible = true; layer.locked = false;
    features.initializeFrameMembership();
    state.selection = [];
    setTool('select'); fitContent(); dom.canvas.focus();
  }
  async function createBoard() {
    const enteredName = window.prompt('Name des neuen Boards:', '');
    if (enteredName === null) return;
    const name = enteredName.trim().slice(0, 80);
    if (!name) { toast('Der Boardname darf nicht leer sein.', 'error'); return; }
    const board = newBoard(name);
    const size = dom.workspace.getBoundingClientRect(); board.view = { x: size.width / 2, y: size.height / 2, zoom: 1 };
    state.boards.push(board);
    autoExport.changed();
    if (state.db) await dbRequest('boards', 'readwrite', store => store.put(board));
    loadBoard(board.id);
    closeBoards();
    toast('Neues Board erstellt.', 'success');
  }
  function renameBoard(board) {
    const name = window.prompt('Neuer Boardname:', board.name);
    if (name === null) return;
    const trimmed = name.trim().slice(0, 80);
    if (!trimmed) { toast('Der Boardname darf nicht leer sein.', 'error'); return; }
    board.name = trimmed; board.updatedAt = new Date().toISOString();
    if (state.board.id === board.id) dom.boardTitle.textContent = trimmed;
    saveBoardDirect(board);
    renderBoardList();
  }
  async function duplicateBoard(board) {
    const copy = clone(board); copy.id = id(); copy.name = `${board.name} (Kopie)`; copy.createdAt = new Date().toISOString(); copy.updatedAt = copy.createdAt;
    state.boards.push(copy);
    await saveBoardDirect(copy); loadBoard(copy.id); closeBoards();
    toast('Board dupliziert.', 'success');
  }
  async function deleteBoard(board) {
    if (!window.confirm(`„${board.name}“ wirklich löschen? Das kann nicht rückgängig gemacht werden.`)) return;
    state.boards = state.boards.filter(item => item.id !== board.id);
    if (state.db) await dbRequest('boards', 'readwrite', store => store.delete(board.id));
    if (!state.boards.length) {
      const replacement = newBoard('Mein erstes Board'); state.boards.push(replacement);
      if (state.db) await dbRequest('boards', 'readwrite', store => store.put(replacement));
    }
    if (state.board.id === board.id) loadBoard(state.boards[0].id);
    autoExport.changed();
    renderBoardList(); toast('Board gelöscht.', 'success');
  }
  async function saveBoardDirect(board) {
    autoExport.changed();
    if (!state.db) return;
    try { await dbRequest('boards', 'readwrite', store => store.put(clone(board))); }
    catch (error) { toast(`Board konnte nicht gespeichert werden: ${error.message}`, 'error'); }
  }

  function downloadJson(payload, filename) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = element('a'); link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function filenamePart(value) { return String(value).trim().toLowerCase().replace(/[^a-z0-9äöüß]+/gi, '-').replace(/^-|-$/g, '') || 'board'; }
  function pngSource(items, frame = null) {
    const root = svg('svg', { width: 1, height: 1, 'font-family': getComputedStyle(dom.canvas).fontFamily });
    const world = svg('g'); root.append(world);
    if (frame) world.setAttribute('transform', `translate(${frame.w / 2} ${frame.h / 2}) rotate(${-(Number(frame.rotation) || 0)}) translate(${-frame.x - frame.w / 2} ${-frame.y - frame.h / 2})`);
    const rendered = new Map($$('.board-element', dom.canvas).map(node => [node.dataset.elementId, node]));
    // Use the board renderer and its stacking order, without grid, selection or UI.
    for (const item of [...items.filter(item => item.type === 'frame'), ...items.filter(item => item.type !== 'frame')]) {
      const wrapper = drawElement(world, item), source = rendered.get(item.id);
      if (!wrapper || !source) continue;
      wrapper.style.filter = getComputedStyle(source).filter;
      const labels = $$('.connection-label', wrapper);
      $$('.connection-label', source).forEach((label, index) => {
        if (!labels[index]) return;
        const style = getComputedStyle(label);
        for (const property of ['paint-order', 'stroke', 'stroke-width', 'stroke-linejoin']) labels[index].style.setProperty(property, style.getPropertyValue(property));
      });
    }
    let x = 0, y = 0, w = Number(frame?.w), h = Number(frame?.h);
    if (!frame) {
      // Measure actual SVG content, including frame titles, captions and rotations.
      // Attachment is needed for reliable text metrics; the board stays untouched.
      root.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none';
      document.body.append(root);
      let box;
      try { box = world.getBBox(); } finally { root.remove(); root.removeAttribute('style'); }
      if (world.childElementCount) {
        let stroke = 0;
        const visit = entries => { for (const item of entries) { stroke = Math.max(stroke, Number(item.strokeWidth) || 0); if (item.children) visit(item.children); } };
        visit(items);
        const padding = Math.max(24, stroke * 4);
        x = Math.floor(box.x - padding); y = Math.floor(box.y - padding);
        w = Math.ceil(box.x + box.width + padding) - x; h = Math.ceil(box.y + box.height + padding) - y;
      } else { w = 800; h = 600; }
      root.insertBefore(svg('rect', { x, y, width: w, height: h, fill: '#ffffff' }), world);
    }
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) throw new Error('Der Exportbereich hat keine gültige Größe.');
    // Keep large exports within browser canvas limits without changing the crop.
    const scale = Math.min(1, 8192 / w, 8192 / h, Math.sqrt(16777216 / (w * h)));
    const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
    root.setAttribute('width', width); root.setAttribute('height', height); root.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
    return { source: new XMLSerializer().serializeToString(root), width, height };
  }
  function framePngSource(frame) { return pngSource(features.movementMembers([frame]), frame); }
  function boardPngSource() { return pngSource(state.board.elements.filter(features.visible)); }
  async function pngBlob(snapshot) {
    const url = URL.createObjectURL(new Blob([snapshot.source], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error('Der Inhalt konnte nicht als Bild gerendert werden.'));
        image.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = snapshot.width; canvas.height = snapshot.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('PNG-Export wird von diesem Browser nicht unterstützt.');
      context.drawImage(image, 0, 0);
      return await new Promise((resolve, reject) => canvas.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error('Die PNG-Datei konnte nicht erstellt werden.'));
      }, 'image/png'));
    } finally { URL.revokeObjectURL(url); }
  }
  async function exportPng({ filename, label, pickerId, source }) {
    if (pngExportPending) return;
    pngExportPending = true;
    const buttons = () => $$('[data-export-frame], [data-export-board]');
    buttons().forEach(button => button.disabled = true);
    let writable;
    try {
      if (state.editing) finishTextEdit(true);
      // Open the native picker during the click's user activation, before rendering.
      // The browser controls its window title; the API exposes a file-type label.
      const handle = typeof window.showSaveFilePicker === 'function' ? await window.showSaveFilePicker({
        id: pickerId, suggestedName: filename, startIn: 'pictures', excludeAcceptAllOption: true,
        types: [{ description: label, accept: { 'image/png': ['.png'] } }]
      }) : null;
      const blob = await pngBlob(source());
      if (handle) {
        writable = await handle.createWritable(); await writable.write(blob); await writable.close(); writable = null;
      } else {
        // Browsers without a native save picker use their standard download flow.
        const url = URL.createObjectURL(blob), link = element('a');
        link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (error) {
      if (writable) { try { await writable.abort(); } catch {} }
      if (error.name !== 'AbortError') toast(`PNG-Export fehlgeschlagen: ${error.message || 'Unbekannter Fehler'}`, 'error');
    } finally {
      pngExportPending = false; buttons().forEach(button => button.disabled = false); renderSelectionMenu();
    }
  }
  function exportFramePng(frame) {
    if (frame?.type !== 'frame') return;
    return exportPng({ filename: `${filenamePart(frame.text || 'Frame')}.png`, label: 'Frame als PNG speichern', pickerId: 'denkbrett-frame-png', source: () => framePngSource(frame) });
  }
  function exportBoardPng() {
    if (!state.board) return;
    return exportPng({ filename: `${filenamePart(state.board.name)}.png`, label: 'Board als PNG speichern', pickerId: 'denkbrett-board-png', source: boardPngSource });
  }
  function portableBoard(board) { const result = clone(board); delete result.drive; return result; }
  function createAutomaticJsonExport() {
    const supported = typeof window.showDirectoryPicker === 'function' && window.isSecureContext;
    let directory = null, enabled = false, allowed = false, ready = false, configuring = false;
    let pending = false, writing = false, timer = null, dayTimer = null, generation = 0;
    let lastDay = '', lastSaved = '', problem = '';
    const datePart = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

    function update() {
      const available = supported && !!state.db && ready;
      $('#auto-export-toggle').hidden = !supported;
      $('#auto-export-unavailable').hidden = supported;
      $('#auto-export-description').hidden = !supported;
      $('#auto-export-directory').hidden = !supported;
      $('#auto-export-manual').hidden = supported;
      $('#auto-export-manual').disabled = !ready || !state.boards.length;
      if (!configuring) $('#auto-export-enabled').checked = enabled;
      $('#auto-export-enabled').disabled = !available || configuring;
      $('#auto-export-directory').disabled = !available || configuring;
      $('#auto-export-directory').textContent = directory ? 'Verzeichnis ändern …' : 'Verzeichnis wählen …';
      $('#auto-export-folder').hidden = !directory;
      $('#auto-export-folder').textContent = directory ? `Zielordner: ${directory.name}` : '';
      $('#auto-export-resume').hidden = !enabled || allowed || !available;
      $('#auto-export-resume').disabled = configuring;
      $('#auto-export-resume').textContent = problem ? 'Erneut versuchen' : 'Ordnerzugriff erlauben';
      let status = 'Automatischer Export ist ausgeschaltet.';
      if (!supported) status = window.isSecureContext
        ? 'Dieser Browser unterstützt keine automatische Sicherung in einen gewählten Ordner. In Firefox kannst du alle Boards hier manuell als JSON herunterladen. Automatischer Ordnerzugriff ist z. B. in Chrome oder Edge möglich.'
        : 'Diese Verbindung erlaubt keinen automatischen Ordnerzugriff. Öffne Denkbrett als lokale Datei oder über HTTPS/localhost in einem Browser mit Ordnerzugriff (z. B. Chrome oder Edge). Hier kannst du alle Boards manuell herunterladen.';
      else if (!state.db && ready) status = 'Der lokale Speicher ist nicht verfügbar. Die automatische Sicherung kann nicht eingerichtet werden.';
      else if (enabled) {
        if (problem) status = `Sicherung pausiert: ${problem}`;
        else if (!allowed) status = 'Bitte erlaube den Ordnerzugriff, um die Sicherung fortzusetzen.';
        else if (writing || pending) status = 'JSON-Sicherung wird gespeichert …';
        else if (lastSaved) status = `Zuletzt gesichert: ${lastSaved}`;
        else status = 'Automatische Sicherung ist eingeschaltet.';
      }
      $('#auto-export-status').textContent = status;
      $('#auto-export-status').dataset.error = String(enabled && (!allowed || !!problem));
    }
    function scheduleDay() {
      clearTimeout(dayTimer);
      if (!enabled) return;
      const now = new Date(), midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      dayTimer = setTimeout(() => { changed(); scheduleDay(); }, Math.max(1000, midnight - now));
    }
    function changed() {
      if (!ready || !enabled) return;
      pending = true;
      clearTimeout(timer);
      timer = setTimeout(flush, 350);
      update();
    }
    async function flush() {
      if (writing || !pending || !enabled || !allowed || !directory) return;
      writing = true; pending = false;
      const target = directory, current = generation, now = new Date();
      let stream;
      update();
      try {
        if (await target.queryPermission({ mode: 'readwrite' }) !== 'granted') {
          if (current === generation) {
            allowed = false; pending = true;
            toast('Automatische JSON-Sicherung pausiert. Bitte erlaube den Ordnerzugriff im Nutzermenü.', 'error');
          }
          return;
        }
        if (current !== generation) return;
        // Snapshot all boards before asynchronous file operations. A later change
        // schedules another write; files are never written concurrently.
        const content = JSON.stringify(jsonExport(state.boards, now), null, 2);
        const filename = `denkbrett-boards-${datePart(now)}.json`;
        const file = await target.getFileHandle(filename, { create: true });
        if (current !== generation) return;
        stream = await file.createWritable();
        await stream.write(content);
        await stream.close(); stream = null;
        if (current === generation) {
          lastDay = datePart(now);
          lastSaved = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'medium' }).format(now);
          problem = '';
        }
      } catch (error) {
        if (stream) { try { await stream.abort(); } catch { /* The stream may already be closed. */ } }
        if (current === generation) {
          allowed = false; pending = true;
          problem = error.message || 'Die Datei konnte nicht geschrieben werden.';
          toast(`Automatischer JSON-Export fehlgeschlagen: ${problem}`, 'error');
        }
      } finally {
        writing = false; update();
        if (pending && enabled && allowed) { clearTimeout(timer); timer = setTimeout(flush, 0); }
      }
    }
    async function configure(action) {
      if (configuring) return;
      configuring = true; update();
      try {
        // Open permission dialogs directly in the click handler's activation.
        const nextDirectory = action === 'choose' || (action === 'enable' && !directory)
          ? await window.showDirectoryPicker({ id: 'denkbrett-json-backup', mode: 'readwrite', ...(directory ? { startIn: directory } : {}) })
          : directory;
        const nextEnabled = action !== 'disable';
        const nextAllowed = nextEnabled ? await nextDirectory.requestPermission({ mode: 'readwrite' }) === 'granted' : false;
        await setSetting('automaticJsonExport', { directory: nextDirectory, enabled: nextEnabled });
        generation++;
        directory = nextDirectory; enabled = nextEnabled; allowed = nextAllowed;
        problem = ''; lastSaved = ''; lastDay = ''; pending = false;
        clearTimeout(timer); scheduleDay();
        if (enabled) changed();
      } catch (error) {
        if (error.name !== 'AbortError') toast(`Automatischen Export einrichten fehlgeschlagen: ${error.message || 'Unbekannter Fehler'}`, 'error');
      } finally { configuring = false; update(); }
    }
    async function load() {
      try {
        if (supported && state.db) {
          const saved = (await getSetting('automaticJsonExport'))?.value;
          directory = saved?.directory || null;
          enabled = saved?.enabled === true && !!directory;
          if (enabled) allowed = await directory.queryPermission({ mode: 'readwrite' }) === 'granted';
        }
      } catch (error) {
        allowed = false;
        problem = error.message || 'Die Einstellung konnte nicht geladen werden.';
        toast('Die automatische JSON-Sicherung konnte nicht wiederhergestellt werden.', 'error');
      }
      ready = true; update(); scheduleDay();
      if (enabled) changed();
    }
    function checkDay() {
      if (enabled && lastDay !== datePart(new Date())) changed();
      scheduleDay();
    }
    function setup() {
      $('#auto-export-directory').addEventListener('click', () => configure('choose'));
      $('#auto-export-enabled').addEventListener('change', event => configure(event.currentTarget.checked ? 'enable' : 'disable'));
      $('#auto-export-resume').addEventListener('click', () => configure('enable'));
      $('#auto-export-manual').addEventListener('click', exportAll);
      window.addEventListener('focus', checkDay);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkDay(); else flush(); });
      window.addEventListener('pagehide', flush);
    }
    return { setup, load, changed };
  }
  function jsonExport(boards, now = new Date()) {
    return { format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAt: now.toISOString(), boards: boards.map(portableBoard) };
  }
  function exportBoard(board = state.board) {
    const payload = jsonExport([board]);
    downloadJson(payload, `${filenamePart(board.name)}.folio.json`);
    toast('Board exportiert.', 'success');
  }
  function exportAll() {
    const payload = jsonExport(state.boards);
    downloadJson(payload, 'folio-boards-backup.json');
    toast(`${state.boards.length} Boards exportiert.`, 'success');
  }
  function validateBoard(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Die Datei enthält kein gültiges Board.');
    if (!Array.isArray(input.elements)) throw new Error('Im Board fehlen die Objekte.');
    if (input.elements.length > 20000) throw new Error('Das Board enthält mehr als 20.000 Objekte.');
    const allowed = new Set(['note-square', 'note', 'rect', 'square', 'circle', 'ellipse', 'polygon', 'group', 'connector', 'frame', 'path', 'edge', 'image', 'table', 'kanban', 'task', 'timeline', 'diamond', 'triangle', 'cylinder', 'wireframe']);
    const importedIds = new Map();
    const checkElement = (item, depth = 0) => {
      if (!item || typeof item !== 'object' || depth > 6) throw new Error('Das Board enthält eine ungültige Objektstruktur.');
      if (!allowed.has(item.type) && !['text', 'button', 'roundRect', 'line'].includes(item.type)) throw new Error(`Unbekannter Objekttyp: ${String(item.type)}`);
      for (const key of ['x', 'y']) if (!Number.isFinite(Number(item[key]))) throw new Error('Ein Objekt enthält ungültige Koordinaten.');
      if (item.type !== 'line') {
        for (const key of ['w', 'h']) if (!Number.isFinite(Number(item[key]))) throw new Error('Ein Objekt enthält ungültige Koordinaten.');
      } else if (!Number.isFinite(Number(item.x2)) || !Number.isFinite(Number(item.y2))) {
        throw new Error('Eine Linie enthält ungültige Koordinaten.');
      }
      features.validate(item);
      if (item.lastEditedBy !== undefined) {
        if (typeof item.lastEditedBy !== 'string' || Array.from(item.lastEditedBy).length > 64) throw new Error('Ungültiger Bearbeitername.');
        item.lastEditedBy = userProfile.normalizeName(item.lastEditedBy);
      }
      const previousId = item.id;
      item.id = id();
      if (typeof previousId === 'string') importedIds.set(previousId, item.id);
      item.x = Number(item.x); item.y = Number(item.y); item.w = Math.max(1, Number(item.w) || (item.type === 'line' ? Math.abs(Number(item.x2) - Number(item.x1)) : 1)); item.h = Math.max(1, Number(item.h) || (item.type === 'line' ? Math.abs(Number(item.y2) - Number(item.y1)) : 1));
      item.fill = safeFill(item.fill, item.type === 'group' ? 'transparent' : '#cdd1d5'); item.stroke = safeFill(item.stroke, 'none');
      item.textColor = safeFill(item.textColor, '#434b52');
      item.text = typeof item.text === 'string' ? item.text.slice(0, 5000) : '';
      item.fontSize = clamp(Number(item.fontSize) || 14, 7, 56);
      if (item.type === 'group') {
        if (!Array.isArray(item.children) || item.children.length > 2000) throw new Error('Eine Gruppe enthält ungültige Bestandteile.');
        item.baseW = Math.max(1, Number(item.baseW) || item.w); item.baseH = Math.max(1, Number(item.baseH) || item.h);
        item.children.forEach(child => checkElement(child, depth + 1));
      }
    };
    input.elements.forEach(item => checkElement(item));
    features.validateBoardTags(input);
    input.elements.forEach(features.normalizeNoteFormats);
    const allElements = [];
    function collectElements(items) {
      for (const item of items) { allElements.push(item); if (item.type === 'group') collectElements(item.children); }
    }
    collectElements(input.elements);
    allElements.forEach(item => {
      if (item.parentId) item.parentId = importedIds.get(item.parentId);
      if (item.frameId !== undefined) item.frameId = importedIds.get(item.frameId) || null;
    });
    const objectIds = new Set(allElements.filter(item => item.type !== 'connector').map(item => item.id));
    function remapConnections(items) { return items.filter(item => {
      if (item.type === 'group') item.children = remapConnections(item.children);
      if (item.type !== 'connector') return true;
      const sides = new Set(features.connectionAnchors);
      const remap = (key, side, point) => {
        if (item[key]) {
          item[key] = importedIds.get(item[key]);
          return objectIds.has(item[key]) && sides.has(item[side]);
        }
        item[key] = null;
        return !!item[point] && Number.isFinite(item[point].x) && Number.isFinite(item[point].y);
      };
      const fromValid = remap('fromId', 'fromSide', 'fromPoint');
      const toValid = remap('toId', 'toSide', 'toPoint');
      return fromValid && toValid;
    }); }
    input.elements = remapConnections(input.elements);
    features.initializeFrameMembership(input.elements);
    const now = new Date().toISOString();
    return { id: id(), name: String(input.name || 'Importiertes Board').trim().slice(0, 80) || 'Importiertes Board', createdAt: now, updatedAt: now, schemaVersion: 1, view: { x: Number(input.view?.x) || 0, y: Number(input.view?.y) || 0, zoom: clamp(Number(input.view?.zoom) || 1, MIN_ZOOM, MAX_ZOOM) }, elements: input.elements, tagDefinitions: input.tagDefinitions, layers: features.validateLayers(input.layers), settings: features.gridSettings(input.settings) };
  }
  async function importFile(file) {
    try {
      if (file.size > 50 * 1024 * 1024) throw new Error('Die Datei ist größer als 50 MB.');
      const parsed = JSON.parse(await file.text());
      let candidates;
      if (Array.isArray(parsed)) candidates = parsed;
      else if (Array.isArray(parsed.boards)) candidates = parsed.boards;
      else if (parsed.board && typeof parsed.board === 'object') candidates = [parsed.board];
      else candidates = [parsed];
      if (!candidates.length || candidates.length > 100) throw new Error('Die Datei muss zwischen einem und 100 Boards enthalten.');
      const imports = candidates.map(validateBoard);
      for (const board of imports) {
        if (state.db) await dbRequest('boards', 'readwrite', store => store.put(board));
        state.boards.push(board);
      }
      state.boards.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
      autoExport.changed();
      loadBoard(imports[0].id); closeBoards();
      toast(`${imports.length} ${imports.length === 1 ? 'Board' : 'Boards'} importiert.`, 'success');
    } catch (error) {
      toast(`Import nicht möglich: ${error.message || 'Ungültige Datei.'}`, 'error');
    } finally { $('#file-input').value = ''; }
  }

  function toast(message, kind = '') {
    const note = element('div', `toast ${kind}`, message);
    dom.toastStack.append(note);
    setTimeout(() => note.remove(), 3600);
  }
  function setupObservers() {
    if ('ResizeObserver' in window) {
      state.resizeObserver = new ResizeObserver(() => {
        if (!state.board) return;
        if (!state.board.view || (!state.board.view.x && !state.board.view.y)) resetViewOrigin();
        render();
      });
      state.resizeObserver.observe(dom.workspace);
    }
  }

  dom.canvas.addEventListener('pointerdown', beginGesture);
  dom.canvas.addEventListener('pointermove', moveGesture);
  dom.canvas.addEventListener('pointerup', endGesture);
  dom.canvas.addEventListener('pointercancel', endGesture);
  dom.canvas.addEventListener('wheel', event => {
    event.preventDefault();
    const point = screenPoint(event);
    if (event.altKey || event.ctrlKey || event.metaKey) {
      if (!event.deltaY) return;
      const step = event.ctrlKey || event.metaKey ? .1 : .05;
      const zoom = clamp(Math.round((state.view.zoom - Math.sign(event.deltaY) * step) * 1e10) / 1e10, MIN_ZOOM, MAX_ZOOM);
      zoomAt(point, zoom / state.view.zoom);
    }
    else if (event.deltaMode !== 0 || Math.abs(event.deltaY) >= 50 && !event.deltaX && Number.isInteger(event.deltaY)) zoomAt(point, Math.exp(-event.deltaY * .002));
    else { state.view.x -= event.deltaX; state.view.y -= event.deltaY; render(); markChanged(); }
  }, { passive: false });
  dom.workspace.addEventListener('dragover', event => {
    if (event.dataTransfer?.types.some(type => ['application/x-folio-template', 'application/x-denkbrett-wireframe'].includes(type))) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }
  });
  dom.workspace.addEventListener('drop', event => {
    const wireframeKind = event.dataTransfer?.getData('application/x-denkbrett-wireframe');
    if (wireframeKind) { event.preventDefault(); const rect = dom.workspace.getBoundingClientRect(); placeWireframe(wireframeKind, worldPoint({ x: event.clientX - rect.left, y: event.clientY - rect.top })); return; }
    const templateId = event.dataTransfer?.getData('application/x-folio-template');
    const template = templates.find(item => item.id === templateId);
    if (!template) return;
    event.preventDefault();
    const bounds = dom.workspace.getBoundingClientRect();
    const position = worldPoint({ x: event.clientX - bounds.left, y: event.clientY - bounds.top });
    addTemplate(template, position);
  });
  dom.canvas.addEventListener('dblclick', event => {
    const point = worldPoint(screenPoint(event));
    const itemNode = event.target.closest?.('[data-element-id]');
    if (!itemNode) {
      if (features.selectFrameBackground(point)) event.preventDefault();
      return;
    }
    const item = state.board.elements.find(entry => entry.id === itemNode.dataset.elementId);
    if (item?.uml) { event.preventDefault(); uml.open(item); return; }
    if (item?.type === 'frame' && !event.target.closest?.('[data-frame-title]')) {
      event.preventDefault();
      setSelection([item.id]);
      return;
    }
    if (item && !features.locked(item)) {
      event.preventDefault();
      if (!features.edit(item, point)) beginTextEdit(item);
    }
  });
  document.addEventListener('keydown', event => {
    if ($('#profile-dialog').open) return;
    if (uml.isOpen()) return;
    if (state.editing && (event.target === state.editing.editor || state.editing.editor.contains(event.target))) {
      if (event.key === 'Escape') { event.preventDefault(); finishTextEdit(false); }
      else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); finishTextEdit(true); }
      return;
    }
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || document.activeElement.isContentEditable || $('#content-dialog').open) return;
    if (features.key(event)) return;
    if (event.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { state.spaceDown = true; dom.canvas.classList.add('is-hand'); event.preventDefault(); }
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); return; }
    if (mod && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); return; }
    if (mod && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicateSelected(); return; }
    if (mod && event.key.toLowerCase() === 's') { event.preventDefault(); clearTimeout(state.saveTimer); saveNow(); toast('Board gespeichert.', 'success'); return; }
    if (event.key === 'Escape') {
      dom.library.hidden = true; features.closePanel(); setTool('select'); closeBoards(); dom.shapePopover.hidden = true;
      if (state.contextFlyout) { state.contextFlyout = null; renderSelectionMenu(); return; }
      state.selection = []; render(); return;
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { event.preventDefault(); deleteSelected(); }
    if (event.key === 'v' && !mod && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) setTool('select');
    if (event.key === 'n' && !mod && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) setTool('note');
  });
  document.addEventListener('keyup', event => {
    if (event.code === 'Space') { state.spaceDown = false; dom.canvas.classList.toggle('is-hand', state.tool === 'hand'); }
  });
  window.addEventListener('blur', () => { state.spaceDown = false; dom.canvas.classList.toggle('is-hand', state.tool === 'hand'); });
  document.addEventListener('click', event => {
    if (!dom.shapePopover.hidden && !event.target.closest('#shape-popover') && !event.target.closest('#shapes-button')) dom.shapePopover.hidden = true;
  });
  document.addEventListener('pointerdown', finishTextEditOutside, true);

  $$('[data-board-menu]').forEach(trigger => trigger.addEventListener('click', event => { event.preventDefault(); openBoards(); }));
  $('#board-trigger').addEventListener('keydown', event => { if (event.code === 'Space') event.stopPropagation(); });
  $('#new-board-button').addEventListener('click', createBoard);
  $('#modal-new-board').addEventListener('click', createBoard);
  $('#close-modal').addEventListener('click', closeBoards);
  dom.boardModal.addEventListener('click', event => { if (event.target === dom.boardModal) closeBoards(); });
  $('#undo-button').addEventListener('click', undo);
  $('#redo-button').addEventListener('click', redo);
  $('#export-button').addEventListener('click', () => exportBoard());
  $('#export-all-button').addEventListener('click', exportAll);
  $('#import-button').addEventListener('click', () => $('#file-input').click());
  $('#file-input').addEventListener('change', event => { const file = event.target.files?.[0]; if (file) importFile(file); });
  $('#fit-button').addEventListener('click', fitContent);
  $('#zoom-in').addEventListener('click', () => zoomCenter(1.15));
  $('#zoom-out').addEventListener('click', () => zoomCenter(1 / 1.15));
  $('#zoom-value').addEventListener('click', () => { state.view.zoom = 1; resetViewOrigin(); render(); markChanged(); });
  $('#empty-note-button').addEventListener('click', () => setTool('note'));
  $('#empty-example-button').addEventListener('click', placeExample);
  $('#close-library').addEventListener('click', () => { dom.library.hidden = true; $('#library-button').setAttribute('aria-expanded', 'false'); $('#library-button').classList.remove('active'); renderSelectionMenu(); });
  $('#shapes-button').addEventListener('click', event => { dom.shapePopover.hidden = !dom.shapePopover.hidden; const rect = event.currentTarget.getBoundingClientRect(); dom.shapePopover.style.top = `${rect.top}px`; });
  $('#shape-popover').addEventListener('click', event => {
    const action = event.target.closest('button'); if (!action) return;
    if (action.dataset.action === 'add-note') setTool(action.dataset.note === 'landscape' ? 'note-wide' : 'note');
    else if (action.dataset.shape) setTool(`shape:${action.dataset.shape}`);
    dom.shapePopover.hidden = true;
  });
  $$('.tool-button[data-action="add-note"]').forEach(buttonNode => buttonNode.addEventListener('click', () => setTool(buttonNode.dataset.note === 'landscape' ? 'note-wide' : 'note')));
  $$('.tool-button[data-tool]').forEach(buttonNode => buttonNode.addEventListener('click', () => setTool(buttonNode.dataset.tool)));
  dom.contextMenu.addEventListener('click', event => {
    if (event.target.closest?.('[data-export-frame]')) {
      const frame = state.selection.length === 1 && state.board.elements.find(item => item.id === state.selection[0] && item.type === 'frame');
      if (frame) exportFramePng(frame);
      return;
    }
    if (event.target.closest?.('[data-group-selection]')) { groupSelected(); return; }
    if (event.target.closest?.('[data-ungroup-selection]')) { ungroupSelected(); return; }
    if (event.target.closest?.('[data-edit-uml]')) { const item = state.board.elements.find(item => state.selection.includes(item.id) && item.uml); if (item) uml.open(item); return; }
    const button = event.target.closest?.('[data-flyout]');
    if (!button || button.disabled) return;
    state.contextFlyout = state.contextFlyout === button.dataset.flyout ? null : button.dataset.flyout;
    renderSelectionMenu();
  });
  $('#export-button').addEventListener('contextmenu', event => { event.preventDefault(); exportAll(); });

  const userProfile = createDenkbrettUserProfile({ state, dom, $, $$, svg, render, renderCanvasOnly, getSetting, setSetting, toast, finishTextEdit });
  userProfile.setup();
  const autoExport = createAutomaticJsonExport();
  autoExport.setup();
  const uml = createDenkbrettUml({ state, dom, $, $$, id, clone, clamp, svg, element, pushHistory, markChanged, render, finishTextEdit, toast,
    activeLayer: () => features.activeLayer(), isLocked: item => features.locked(item) });
  const wireframes = createDenkbrettWireframes({ state, dom, $, $$, svg, addText, clone, id, beginTextEdit, element, createColorPalette });
  const features = createCanvasBoardTools({ colors: COLORS, createColorPalette, state, dom, uml, wireframes, setupLibrary, gridUnit: GRID_SIZE, $, $$, id, clone, clamp, svg, element, drawElement, addText, pushHistory, markChanged, render, renderSelectionMenu, setTool, setSelection, updateSelected, worldPoint, screenPoint, zoomAt, fitContent, beginTextEdit, finishTextEdit, duplicateSelected, deleteSelected, groupSelected, ungroupSelected, reorder, toast, templates, addTemplate, openBoards, createBoard, loadBoard, renameBoard, exportBoard, exportBoardPng, saveNow, updateHistoryButtons });
  uml.setup();
  features.setup();
  init();
})();
