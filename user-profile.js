/* Local identity, optional sticky-note attribution and the user menu. */
function createDenkbrettUserProfile(api) {
  'use strict';
  const { state, $, svg, render, getSetting, setSetting, toast, finishTextEdit } = api;
  state.user = { name: '', showNoteEditors: false, ready: false };
  let trackedBoard = null, baseline = new Map(), nameRequired = false, saving = false;
  const isNote = item => ['note', 'note-square'].includes(item.type);
  const normalizeName = value => typeof value === 'string' ? Array.from(value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/gu, ' ').trim()).slice(0, 64).join('') : '';
  function notes() {
    const result = [];
    const visit = (items, ancestors = []) => {
      for (const item of items || []) {
        if (isNote(item)) {
          const { lastEditedBy, frameId, ...content } = item;
          result.push({ item, signature: JSON.stringify([content, ancestors]) });
        }
        if (item.type === 'group') visit(item.children, [...ancestors, [item.x, item.y, item.w, item.h, item.baseW, item.baseH, item.rotation]]);
      }
    };
    visit(state.board?.elements); return result;
  }
  function resetTracking() {
    trackedBoard = state.board;
    baseline = new Map(notes().map(({ item, signature }) => [item.id, signature]));
  }
  function prepareChanges() { if (trackedBoard !== state.board) resetTracking(); }
  function trackChanges() {
    if (trackedBoard !== state.board) { resetTracking(); return false; }
    let changed = false;
    const current = new Map();
    for (const { item, signature } of notes()) {
      if (state.user.name && baseline.get(item.id) !== signature) { item.lastEditedBy = state.user.name; changed = true; }
      current.set(item.id, signature);
    }
    baseline = current; return changed;
  }
  function drawBadge(parent, item) {
    if (!isNote(item) || !state.user.showNoteEditors || !normalizeName(item.lastEditedBy)) return;
    const w = Math.max(1, Number(item.w) || 1), h = Math.max(1, Number(item.h) || 1);
    const fontSize = Math.min(11, Math.max(7, h * .065), Math.max(4, h - 4));
    const padding = Math.min(8, w * .08, h * .08), available = Math.max(1, w - padding * 2);
    const fullName = normalizeName(item.lastEditedBy), letters = Array.from(fullName);
    const context = document.createElement('canvas').getContext?.('2d');
    if (context) context.font = `${fontSize}px "Segoe UI", Arial, sans-serif`;
    const width = value => context ? context.measureText(value).width : Array.from(value).length * fontSize * 1.1;
    let shown = fullName;
    while (width(shown) > available && letters.length) { letters.pop(); shown = `${letters.join('')}…`; }
    if (width(shown) > available) shown = '';
    const badge = svg('text', { class: 'note-editor', x: w - padding, y: h - padding - (item.tag ? 22 : 0), fill: '#333', 'font-size': fontSize,
      'font-family': 'Segoe UI, Arial, sans-serif', 'font-weight': 400, 'font-style': 'normal', 'text-anchor': 'end', 'pointer-events': 'none' });
    const title = svg('title'); title.textContent = `Zuletzt bearbeitet von ${fullName}`;
    badge.textContent = shown; badge.append(title); parent.append(badge);
  }
  function refreshBadges() {
    if (state.user.showNoteEditors) api.renderCanvasOnly();
  }
  const textHeight = item => isNote(item) ? Math.max(1, item.h - (state.user.showNoteEditors ? Math.min(24, item.h * .2) : 0) - (item.tag ? 24 : 0)) : item.h;
  function updateMenu() {
    $('#user-name').textContent = state.user.name || 'Dein Profil';
    const initials = state.user.name.split(' ').filter(Boolean).slice(0, 2).map(part => Array.from(part)[0]).join('').toLocaleUpperCase('de');
    $('#privacy-button').textContent = initials || 'Du';
    $('#privacy-button').title = state.user.name ? `Nutzermenü – ${state.user.name}` : 'Nutzermenü';
    $('#show-note-editors').checked = state.user.showNoteEditors;
  }
  function closeMenu() { $('#user-menu').hidden = true; $('#privacy-button').setAttribute('aria-expanded', 'false'); }
  function openName(required) {
    closeMenu(); finishTextEdit(true); nameRequired = required;
    $('#profile-title').textContent = required ? 'Willkommen bei Denkbrett' : 'Deinen Namen ändern';
    $('#profile-name').value = state.user.name;
    $('#profile-error').textContent = '';
    $('#profile-cancel').hidden = required;
    $('#profile-submit').textContent = required ? 'Loslegen' : 'Speichern';
    $('#profile-dialog').showModal(); $('#profile-name').focus();
  }
  async function persist(profile) {
    if (state.db) await setSetting('userProfile', { name: profile.name, showNoteEditors: profile.showNoteEditors });
  }
  async function load() {
    try {
      if (state.db) {
        const saved = (await getSetting('userProfile'))?.value;
        state.user.name = normalizeName(saved?.name);
        state.user.showNoteEditors = saved?.showNoteEditors === true;
      }
    } catch { toast('Dein Profil konnte nicht geladen werden.', 'error'); }
    state.user.ready = true; resetTracking(); updateMenu();
    if (!state.user.name) openName(true);
  }
  function setup() {
    $('#privacy-button').addEventListener('click', () => {
      if (!state.user.name) { openName(true); return; }
      finishTextEdit(true); const menu = $('#user-menu'); menu.hidden = !menu.hidden;
      $('#privacy-button').setAttribute('aria-expanded', String(!menu.hidden)); updateMenu();
    });
    $('#close-user-menu').addEventListener('click', closeMenu);
    $('#change-user-name').addEventListener('click', () => openName(false));
    $('#profile-cancel').addEventListener('click', () => $('#profile-dialog').close());
    $('#profile-dialog').addEventListener('cancel', event => { if (nameRequired || saving) event.preventDefault(); });
    $('#profile-form').addEventListener('submit', async event => {
      event.preventDefault(); if (saving) return;
      const name = normalizeName($('#profile-name').value);
      if (!name) { $('#profile-error').textContent = 'Bitte gib deinen Namen ein.'; $('#profile-name').focus(); return; }
      saving = true; $('#profile-submit').disabled = true; $('#profile-cancel').disabled = true;
      try {
        await persist({ ...state.user, name }); state.user.name = name; updateMenu(); $('#profile-dialog').close();
        if (!state.db) toast('Der Name gilt für diese Sitzung. Der lokale Speicher ist nicht verfügbar.', 'error');
      } catch { $('#profile-error').textContent = 'Dein Name konnte nicht gespeichert werden. Bitte versuche es erneut.'; }
      finally { saving = false; $('#profile-submit').disabled = false; $('#profile-cancel').disabled = false; }
    });
    $('#show-note-editors').addEventListener('change', async event => {
      const input = event.currentTarget, enabled = input.checked; input.disabled = true;
      try { await persist({ ...state.user, showNoteEditors: enabled }); state.user.showNoteEditors = enabled; render(); }
      catch { input.checked = state.user.showNoteEditors; toast('Die Einstellung konnte nicht gespeichert werden.', 'error'); }
      finally { input.disabled = false; }
    });
    document.addEventListener('pointerdown', event => {
      if (!$('#user-menu').hidden && !$('#user-menu').contains(event.target) && !$('#privacy-button').contains(event.target)) closeMenu();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !$('#user-menu').hidden) { event.preventDefault(); event.stopPropagation(); closeMenu(); $('#privacy-button').focus(); }
    }, true);
  }
  return { setup, load, resetTracking, prepareChanges, trackChanges, drawBadge, refreshBadges, textHeight, normalizeName };
}
