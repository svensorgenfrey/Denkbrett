/* Optional Drive collaboration. Local boards never contact PHP or load Google scripts. */
function createDenkbrettDrive(api) {
  'use strict';
  const { state, dom, $, $$, clone, id, render, setTool, finishTextEdit, loadBoard, saveBoardDirect,
    validateBoard, portableBoard, setSaveStatus, toast, downloadJson, closeBoards, closePanels } = api;
  const appUrl = new URL('./', document.baseURI);
  const endpoint = new URL('drive-api.php', appUrl);
  const now = () => performance.now();
  const tab = id(); // Deliberately not sessionStorage: duplicated tabs must get independent identities.
  let config = null, account = null, csrf = '', lease = null, snapshot = null;
  let timer = null, uploadTimer = null, expiryTimer = null, inflight = null, switching = false, busy = false;
  let baseline = '', ready = false, recovering = false, pickerLoader = null, loading = 0;
  let loadingBoard = false, loadError = '', waitingForProfile = false;
  const dialog = $('#share-dialog');
  function showShareDialog() {
    const profile = $('#profile-dialog');
    if (profile.open) {
      if (!waitingForProfile) {
        waitingForProfile = true;
        profile.addEventListener('close', () => { waitingForProfile = false; updateDialog(); if (!dialog.open) dialog.showModal(); }, { once: true });
      }
      return;
    }
    if (!dialog.open) dialog.showModal();
  }
  const driveMenu = $('#drive-status');
  function closeDriveMenu() { driveMenu.open = false; }
  function positionDriveMenu() {
    if (!driveMenu.open || driveMenu.hidden) return;
    const panel = $('#drive-menu-panel');
    panel.style.transform = '';
    const bounds = panel.getBoundingClientRect();
    const scale = bounds.width / panel.offsetWidth || 1;
    const shift = bounds.left < 10 ? 10 - bounds.left : bounds.right > innerWidth - 10 ? innerWidth - 10 - bounds.right : 0;
    if (shift) panel.style.transform = `translateX(${shift / scale}px)`;
  }
  const isEditing = () => !!lease;
  const leaseValid = board => !!lease && !lease.stopping && board?.drive?.loaded !== false && board?.drive?.fileId === lease.fileId && now() < lease.deadline;
  const canEdit = board => leaseValid(board) && !lease.finishing;
  const fileId = () => state.board?.drive?.fileId;
  const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,200}$/.test(value);
  function prepareSharedBoard(remoteId) {
    if (!validId(remoteId)) throw new Error('Ungültiger Denkbrett-Link.');
    let board = state.boards.find(item => item.drive?.fileId === remoteId);
    if (!board) {
      board = { ...api.newBoard('Geteiltes Board – Zugriff ausstehend'), id: `drive-${remoteId}`,
        drive: { fileId: remoteId, boardId: null, coordinator: appUrl.href, version: null, loaded: false, pendingDraft: false } };
      state.boards.push(board);
    }
    snapshot = null; baseline = ''; loadError = ''; loadingBoard = true;
    switching = true;
    try { loadBoard(board.id, false); } finally { switching = false; }
    closePanels(); setTool('select'); renderStatus();
    return board;
  }
  function prepareRequestedBoard() {
    const remoteId = new URLSearchParams(location.hash.slice(1)).get('drive');
    if (remoteId && validId(remoteId)) prepareSharedBoard(remoteId);
  }
  function failedLoad(error) {
    loadingBoard = false; loadError = error.message; snapshot = null;
    message(error.message); renderStatus();
  }
  const cloudBoard = board => {
    const result = portableBoard(board);
    result.id = board.drive?.boardId || board.id;
    result.view = { x: 0, y: 0, zoom: 1 };
    return result;
  };
  const signature = board => {
    const result = cloudBoard(board); delete result.updatedAt;
    return JSON.stringify(result);
  };
  function message(value) { $('#drive-message').textContent = value; }
  function errorMessage(error) { message(error.message); toast(error.message, 'error'); }
  function link(board = state.board) { return `${appUrl.href}#drive=${encodeURIComponent(board.drive.fileId)}`; }

  async function request(action, body, query = {}) {
    const url = new URL(endpoint); url.searchParams.set('action', action);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    let response;
    try {
      response = await fetch(url, { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-Denkbrett-CSRF': csrf },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    } catch { throw new Error('Verbindung unterbrochen. Änderungen bleiben lokal gesichert.'); }
    let data;
    try { data = await response.json(); } catch { throw new Error('Der PHP-Dienst ist nicht erreichbar oder noch nicht eingerichtet.'); }
    if (!response.ok) {
      const error = new Error(data.error || 'Google Drive ist momentan nicht erreichbar.');
      error.status = response.status; error.reason = data.reason;
      if (response.status === 401) account = null;
      throw error;
    }
    return data;
  }
  async function connectState() {
    config = await request('config');
    if (!config.configured) throw new Error('Google Drive ist noch nicht eingerichtet. Bitte die Serverkonfiguration vervollständigen.');
    if (new URL(config.publicUrl).href !== appUrl.href) throw new Error('Diese Adresse stimmt nicht mit der eingerichteten Denkbrett-Adresse überein. Bitte die konfigurierte Adresse verwenden.');
    const session = await request('session');
    account = session.user; csrf = session.csrf;
    config.pickerApiKey = session.pickerApiKey; config.projectNumber = session.projectNumber;
    if (session.message) message(session.message);
    return !!account;
  }
  async function connected() {
    if (!config || !account) await connectState();
    if (!account) throw new Error('Bitte zuerst mit Google verbinden.');
  }
  function login() {
    const url = new URL(endpoint); url.searchParams.set('action', 'login');
    const requested = new URLSearchParams(location.hash.slice(1)).get('drive');
    const target = validId(requested) ? requested : fileId();
    url.searchParams.set('return', validId(target) ? `#drive=${target}` : '#share=1');
    location.assign(url.href);
  }
  function updateDialog() {
    const shared = !!fileId();
    $('#drive-account').textContent = account ? `Verbunden als ${account.name} (${account.email})` : 'Google Drive ist nicht verbunden.';
    $('#drive-login').hidden = !!account;
    $('#drive-open').hidden = !account;
    $('#drive-open').textContent = shared && (state.board.drive.loaded === false || loadError) ? 'Geteiltes Board in Drive auswählen' : 'Board aus Drive öffnen';
    $('#drive-logout').hidden = !account;
    $('#drive-publish').hidden = !account || shared;
    $('#drive-publish').disabled = busy;
    $('#drive-login').disabled = !config?.configured;
    $('#drive-open').disabled = busy;
    $('#drive-sharing').hidden = !shared;
    if (shared) {
      $('#drive-link').value = link();
      $('#drive-manage').href = `https://drive.google.com/file/d/${encodeURIComponent(fileId())}/view`;
      $('#drive-invite-form').hidden = !account || !snapshot?.canShare;
    }
  }
  async function openDialog() {
    closeDriveMenu();
    finishTextEdit(true); message(loadError); updateDialog(); showShareDialog();
    try { await connectState(); } catch (error) { message(error.message); }
    updateDialog();
  }
  function controls() {
    const readonly = !!fileId() && !canEdit(state.board);
    document.body.classList.toggle('drive-readonly', readonly);
    for (const button of $$('.tool-rail button, #board-options, #undo-button, #redo-button, #empty-note-button')) {
      if (button.matches('[data-tool="select"], [data-tool="hand"]')) continue;
      if (readonly) { button.dataset.driveDisabled = 'true'; button.disabled = true; }
      else if (button.dataset.driveDisabled) {
        delete button.dataset.driveDisabled;
        button.disabled = button.id === 'undo-button' ? !state.undo.length : button.id === 'redo-button' ? !state.redo.length : false;
      }
    }
    if (readonly) { dom.contextMenu.hidden = true; dom.shapePopover.hidden = true; }
  }
  function renderStatus() {
    controls();
    const shared = !!fileId(); $('#drive-status').hidden = !shared;
    $('#board-scope').textContent = shared ? 'Geteilt · Google Drive' : 'Persönlicher Arbeitsbereich';
    if (!shared) { closeDriveMenu(); updateDialog(); return; }
    const editing = canEdit(state.board);
    let text = loadError ? `Google Drive · Zugriff ausstehend: ${loadError}` : !account ? 'Google Drive · Anmeldung erforderlich' : loadingBoard ? 'Google Drive · Board wird geladen' : snapshot?.blocked ? 'Google Drive · Unbestätigter Upload – Betrieb kontaktieren'
      : editing ? 'Google Drive · Du bearbeitest exklusiv' : snapshot?.lease ? `Google Drive · ${snapshot.lease.name} bearbeitet das Board` : 'Google Drive · Nur ansehen';
    if (lease?.dirty) text += ' · Änderungen lokal gesichert';
    $('#drive-status-text').textContent = text;
    $('#drive-menu-toggle').title = text;
    driveMenu.dataset.editing = String(editing);
    $('#drive-edit').hidden = !!lease || !!snapshot?.blocked;
    $('#drive-edit').disabled = busy || loadingBoard || !!loadError || !account || !snapshot?.canEdit;
    $('#drive-finish').hidden = !lease;
    $('#drive-finish').disabled = busy;
    $('#drive-refresh').disabled = !!lease || busy;
    setSaveStatus(loadError ? 'error' : lease?.dirty || loadingBoard ? 'saving' : 'saved', loadError ? 'Cloud-Stand nicht geladen' : loadingBoard ? 'Cloud-Stand wird geladen …' : lease?.dirty ? 'Cloud-Übertragung ausstehend' : account && snapshot ? 'Cloud-Stand geladen' : 'Lokale Ansicht');
    updateDialog();
    positionDriveMenu();
  }
  async function preserveDraft(board = state.board, editorDraft = null) {
    if (!board?.drive?.pendingDraft) return;
    const draft = portableBoard(editorDraft || board); draft.id = id(); draft.name = `${board.name} (lokaler Entwurf)`;
    draft.createdAt = new Date().toISOString(); draft.updatedAt = draft.createdAt;
    state.boards.push(draft);
    try { await saveBoardDirect(draft, true); }
    catch {
      state.boards = state.boards.filter(item => item !== draft);
      downloadJson({ format: 'folio-whiteboard', version: 1, boards: [draft] }, 'denkbrett-entwurf.json');
      toast('Lokaler Speicher nicht verfügbar. Der Entwurf wurde als Download gesichert.', 'error');
    }
    board.drive.pendingDraft = false;
    await saveBoardDirect(board);
    toast('Deine Änderungen sind als eigener lokaler Entwurf gesichert.');
  }
  function freeze() {
    finishTextEdit(true);
    state.gesture = null; state.selection = [];
    if ($('#uml-dialog').open) $('#uml-cancel').click();
    if ($('#content-dialog').open) $('#content-dialog').close('cancel');
    closePanels(); setTool('select');
  }
  function stopTimers() {
    clearInterval(timer); clearTimeout(uploadTimer); clearTimeout(expiryTimer);
    timer = uploadTimer = expiryTimer = null;
  }
  async function lost(error) {
    if (recovering || !lease) return;
    recovering = true;
    const editorDraft = api.captureEditorDraft();
    if (editorDraft) state.board.drive.pendingDraft = true;
    freeze(); lease.stopping = true; stopTimers();
    await preserveDraft(state.board, editorDraft);
    lease = null; render(); renderStatus(); recovering = false;
    errorMessage(error);
    if (account) { try { await refresh(); } catch {} }
  }
  function extend(startedAt) {
    if (!lease) return;
    // Use request start and duration, never the client's wall-clock agreement with Google's server.
    lease.deadline = startedAt + 115000;
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(() => lost(new Error('Die Bearbeitungssperre konnte nicht rechtzeitig verlängert werden.')), Math.max(0, lease.deadline - now()));
  }
  function install(data, target = null) {
    const normalized = validateBoard(clone(data.board), { preserveIds: true });
    const existing = target || state.boards.find(board => board.drive?.fileId === data.fileId);
    const localId = existing?.id || `drive-${data.fileId}`;
    const view = existing?.view || { ...state.view };
    const board = { ...normalized, id: localId, view, drive: { fileId: data.fileId, boardId: normalized.id, coordinator: appUrl.href, version: data.version, loaded: true, pendingDraft: false } };
    if (existing) Object.assign(existing, board);
    else state.boards.push(board);
    const result = existing || board;
    if (result === state.board) api.resetTracking();
    snapshot = data; baseline = signature(result); loadingBoard = false; loadError = '';
    return result;
  }
  async function openFile(remoteId) {
    if (!validId(remoteId)) throw new Error('Ungültiger Denkbrett-Link.');
    if (lease) await leave();
    const generation = ++loading;
    const existing = state.boards.find(board => board.drive?.fileId === remoteId);
    const firstLoad = !existing || existing.drive.loaded === false;
    prepareSharedBoard(remoteId);
    try {
      await connected();
      if (generation !== loading) return;
      const data = await request('open', undefined, { fileId: remoteId });
      if (generation !== loading) return;
      if (existing?.drive.pendingDraft) await preserveDraft(existing);
      const board = install({ ...data, fileId: remoteId });
      await saveBoardDirect(board);
      switching = true; loadBoard(board.id); switching = false;
      if (firstLoad) api.fitContent();
      history.replaceState(null, '', `${appUrl.pathname}#drive=${remoteId}`);
      closeBoards(); render(); renderStatus();
    } catch (error) {
      if (generation === loading && fileId() === remoteId) { failedLoad(error); updateDialog(); showShareDialog(); }
      throw error;
    }
  }
  async function refresh() {
    if (!fileId() || lease) return;
    const remoteId = fileId(), localId = state.board.id, generation = ++loading;
    loadingBoard = true; loadError = ''; renderStatus();
    try {
      await connected();
      if (generation !== loading || state.board.id !== localId) return;
      const data = await request('open', undefined, { fileId: remoteId });
      if (generation !== loading || state.board.id !== localId || lease) return;
      if (state.board.drive.pendingDraft) await preserveDraft();
      const firstLoad = state.board.drive.loaded === false;
      install({ ...data, fileId: remoteId }, state.board);
      state.undo = []; state.redo = []; state.selection = [];
      if (firstLoad) api.fitContent();
      await saveBoardDirect(state.board); render(); renderStatus();
    } catch (error) {
      if (generation === loading && state.board.id === localId && !lease) failedLoad(error);
      throw error;
    }
  }
  async function start() {
    if (busy || lease || loadingBoard || loadError || state.board?.drive?.loaded === false || !fileId()) return;
    busy = true; renderStatus();
    try {
      await connected();
      const remoteId = fileId(), localId = state.board.id;
      const startedAt = now();
      const data = await request('acquire', { fileId: remoteId, tab });
      if (state.board.id !== localId) {
        await request('release', { fileId: remoteId, tab, token: data.lease.token }); return;
      }
      if (state.board.drive.pendingDraft) await preserveDraft();
      install({ ...data, fileId: remoteId }, state.board);
      lease = { fileId: remoteId, token: data.lease.token, version: data.version, dirty: false, deadline: 0, stopping: false };
      snapshot.lease = null;
      extend(startedAt);
      state.undo = []; state.redo = []; closePanels(); render();
      timer = setInterval(heartbeat, 25000);
    } catch (error) { errorMessage(error); }
    finally { busy = false; renderStatus(); }
  }
  async function heartbeat() {
    if (!lease || lease.stopping || inflight) return;
    const current = lease, startedAt = now();
    try {
      const data = await request('heartbeat', { fileId: current.fileId, tab, token: current.token });
      if (lease === current) extend(startedAt);
    } catch (error) { if (lease === current) await lost(error); }
  }
  function changed() {
    if (!fileId() || !canEdit(state.board)) return;
    if (signature(state.board) === baseline) return;
    lease.dirty = true; state.board.drive.pendingDraft = true;
    clearTimeout(uploadTimer);
    uploadTimer = setTimeout(() => flush().catch(error => { if (!recovering) message(error.message); }), 1200);
  }
  async function flush() {
    if (inflight) { await inflight; if (lease?.dirty && !lease.stopping) return flush(); return; }
    if (!lease?.dirty) return;
    if (!leaseValid(state.board)) { const error = new Error('Die Bearbeitungssperre ist abgelaufen.'); await lost(error); throw error; }
    const current = lease, board = state.board, sentSignature = signature(board), startedAt = now();
    const body = { fileId: current.fileId, tab, token: current.token, version: current.version, board: cloudBoard(board) };
    inflight = (async () => {
      const data = await request('save', body);
      if (lease !== current) return;
      current.version = data.version; board.drive.version = data.version;
      baseline = sentSignature;
      current.dirty = signature(board) !== sentSignature;
      board.drive.pendingDraft = current.dirty;
      extend(startedAt);
      await saveBoardDirect(board); renderStatus();
    })();
    let failure = null;
    try { await inflight; } catch (error) { failure = error; }
    finally { inflight = null; }
    if (failure) { if (lease === current) await lost(failure); throw failure; }
  }
  async function leave() {
    if (!lease) return;
    if (busy) throw new Error('Bitte den laufenden Vorgang abwarten.');
    busy = true; renderStatus();
    try {
      freeze();
      // Stop new edits before awaiting the last upload; heartbeat may still extend while it finishes.
      lease.finishing = true; renderStatus();
      await flush();
      if (!lease) return;
      lease.stopping = true;
      const current = lease;
      await request('release', { fileId: current.fileId, tab, token: current.token });
      lease = null; stopTimers(); snapshot.lease = null;
      render();
    } catch (error) { if (lease) await lost(error); throw error; }
    finally { busy = false; renderStatus(); }
  }
  async function picker(folder = false) {
    await connected();
    if (!pickerLoader) pickerLoader = new Promise((resolve, reject) => {
      const script = document.createElement('script'); script.src = 'https://apis.google.com/js/api.js';
      script.onload = () => gapi.load('picker', { callback: resolve, onerror: () => reject(new Error('Google-Dateiauswahl konnte nicht geladen werden.')) });
      script.onerror = () => reject(new Error('Google-Dateiauswahl konnte nicht geladen werden.'));
      document.head.append(script);
    }).catch(error => { pickerLoader = null; throw error; });
    await pickerLoader;
    const token = await request('picker-token');
    // Native modal dialogs put their backdrop above the Google iframe. Reopen after selection.
    const reopen = dialog.open; if (reopen) dialog.close();
    return new Promise(resolve => {
      const view = new google.picker.DocsView(folder ? google.picker.ViewId.FOLDERS : google.picker.ViewId.DOCS);
      if (folder) view.setIncludeFolders(true).setSelectFolderEnabled(true);
      else view.setMimeTypes('application/json');
      const builder = new google.picker.PickerBuilder().setAppId(config.projectNumber).setDeveloperKey(config.pickerApiKey)
        .setOAuthToken(token.accessToken).setOrigin(appUrl.origin).addView(view).setTitle(folder ? 'Zielordner für das Board auswählen' : 'Geteiltes Denkbrett auswählen')
        .setCallback(data => {
          if (data.action !== google.picker.Action.PICKED && data.action !== google.picker.Action.CANCEL) return;
          instance.dispose(); if (reopen) dialog.showModal();
          resolve(data.action === google.picker.Action.PICKED ? data.docs[0].id : null);
        });
      const instance = builder.build(); instance.setVisible(true);
    });
  }
  async function publish() {
    if (busy || fileId()) return;
    finishTextEdit(true);
    const board = state.board;
    busy = true; updateDialog();
    try {
      const folderId = await picker(true); if (!folderId) return;
      if (state.board !== board || board.drive) throw new Error('Das Board wurde gewechselt. Bitte das Teilen erneut starten.');
      const assignIds = items => { for (const item of items) { item.id ||= id(); if (item.type === 'group') assignIds(item.children || []); } };
      assignIds(board.elements);
      const sentSignature = signature(board);
      const data = await request('create', { board: cloudBoard(board), folderId });
      const target = install(data, signature(board) === sentSignature ? board : null);
      await saveBoardDirect(target);
      switching = true; loadBoard(target.id); switching = false;
      history.replaceState(null, '', `${appUrl.pathname}#drive=${data.fileId}`);
      message('Board bereitgestellt. Du kannst jetzt Personen einladen und die Bearbeitung starten.');
      closePanels(); render(); renderStatus();
    } catch (error) { errorMessage(error); }
    finally { busy = false; renderStatus(); }
  }
  async function boardChanged() {
    if (!ready || switching) return;
    ++loading;
    stopTimers(); snapshot = null; baseline = ''; loadingBoard = false; loadError = '';
    renderStatus();
    if (!fileId()) { if (location.hash.startsWith('#drive=')) history.replaceState(null, '', `${appUrl.pathname}#board=${state.board.id}`); return; }
    closePanels(); setTool('select');
    try { await refresh(); } catch (error) { message(error.message); renderStatus(); }
  }
  async function init() {
    ready = true;
    const params = new URLSearchParams(location.hash.slice(1)), remote = params.get('drive');
    if (remote) prepareRequestedBoard();
    if (remote || fileId() || params.get('share') === '1') {
      try {
        await connectState();
        if (remote && account) await openFile(remote);
        else if (fileId() && account) await refresh();
        if (!account || params.get('share') === '1') { updateDialog(); showShareDialog(); }
      } catch (error) { if (fileId()) failedLoad(error); else message(error.message); updateDialog(); showShareDialog(); }
    }
    renderStatus();
  }
  $('#share-button').addEventListener('click', openDialog);
  $('#share-close').addEventListener('click', () => dialog.close());
  $('#drive-login').addEventListener('click', login);
  $('#drive-publish').addEventListener('click', publish);
  $('#drive-open').addEventListener('click', async () => {
    const expected = fileId() && (state.board.drive.loaded === false || loadError) ? fileId() : null;
    try {
      const selected = await picker();
      if (selected && expected && selected !== expected) throw new Error('Das ist eine andere Drive-Datei. Bitte die Datei zum geteilten Denkbrett-Link auswählen.');
      if (selected) { await openFile(selected); dialog.close(); }
    } catch (error) { errorMessage(error); }
  });
  driveMenu.addEventListener('toggle', () => {
    if (!driveMenu.open) return;
    $('#user-menu').hidden = true; $('#privacy-button').setAttribute('aria-expanded', 'false');
    positionDriveMenu();
  });
  document.addEventListener('click', event => { if (!driveMenu.contains(event.target)) closeDriveMenu(); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && driveMenu.open) { closeDriveMenu(); $('#drive-menu-toggle').focus(); event.preventDefault(); }
  });
  window.addEventListener('resize', positionDriveMenu);
  $('#drive-edit').addEventListener('click', () => { closeDriveMenu(); start(); });
  $('#drive-finish').addEventListener('click', () => { closeDriveMenu(); leave().catch(errorMessage); });
  $('#drive-refresh').addEventListener('click', () => { closeDriveMenu(); refresh().catch(errorMessage); });
  $('#drive-logout').addEventListener('click', async () => {
    try { if (lease) await leave(); await request('logout', {}); account = null; message('Google wurde getrennt.'); renderStatus(); }
    catch (error) { errorMessage(error); }
  });
  $('#drive-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('#drive-link').value); message('Denkbrett-Link kopiert.'); }
    catch { $('#drive-link').select(); message('Bitte den markierten Link kopieren.'); }
  });
  $('#drive-invite-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button'); button.disabled = true;
    try {
      await request('invite', { fileId: fileId(), email: $('#drive-email').value.trim(), role: $('#drive-role').value });
      message('Einladung gesendet. Die E-Mail enthält den Denkbrett-Link.'); $('#drive-email').value = '';
    } catch (error) { errorMessage(error); }
    finally { button.disabled = false; }
  });
  window.addEventListener('online', () => { if (fileId() && !lease) refresh().catch(error => message(error.message)); });
  window.addEventListener('offline', () => { if (lease) lost(new Error('Du bist offline. Die Bearbeitung wurde beendet; Änderungen bleiben als lokaler Entwurf erhalten.')); });
  window.addEventListener('beforeunload', event => { if (lease?.dirty || lease && api.captureEditorDraft()) { event.preventDefault(); event.returnValue = ''; } });
  window.addEventListener('hashchange', () => {
    const remote = new URLSearchParams(location.hash.slice(1)).get('drive');
    if (remote && remote !== fileId()) openFile(remote).catch(errorMessage);
  });
  return { init, prepareRequestedBoard, canEdit, isEditing, changed, flush, leave, boardChanged, renderStatus };
}
