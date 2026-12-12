/* App wireframe components. Their editable labels share the SVG layout. */
function createDenkbrettWireframes(api) {
  'use strict';
  const { state, svg, addText, clone, id, beginTextEdit, $, $$ } = api;
  const blue = '#4262ff', ink = '#344054', muted = '#7c8798', border = '#bac4d1';
  const entry = (id, name, category, w, h, desc, defaults = {}) => ({ id, name, category, w, h, desc, defaults });
  const catalog = [
    entry('app-screen', 'App-Screen', 'Geräte & Layout', 360, 720, 'Smartphone als Frame für deine App', { frame: true, text: 'App-Screen' }),
    entry('tablet-screen', 'Tablet', 'Geräte & Layout', 768, 1024, 'Tablet als Frame', { frame: true, text: 'Tablet' }),
    entry('browser-window', 'Browserfenster', 'Geräte & Layout', 960, 640, 'Desktop-Ansicht als Frame', { frame: true, text: 'Web-App' }),
    entry('container', 'Bereich', 'Geräte & Layout', 400, 280, 'Gruppierender Layout-Frame', { frame: true, text: 'Bereich' }),
    entry('heading', 'Überschrift', 'Text & Aktionen', 280, 56, 'Titel und Abschnittsüberschriften', { text: 'Überschrift', fontSize: 24, bold: true, fill: 'transparent' }),
    entry('text', 'Text', 'Text & Aktionen', 240, 40, 'Einzeilige Beschriftung', { text: 'Beschriftung', fill: 'transparent' }),
    entry('paragraph', 'Absatz', 'Text & Aktionen', 280, 112, 'Mehrzeiliger Beschreibungstext', { text: 'Beschreibe hier deinen Inhalt.\nEine kurze Erklärung hilft beim Verständnis.', fill: 'transparent', fontSize: 14 }),
    entry('button', 'Button', 'Text & Aktionen', 160, 48, 'Primäre Schaltfläche', { text: 'Button', fill: blue, stroke: blue, textColor: '#ffffff', alignX: 'center', bold: true }),
    entry('button-outline', 'Button mit Rand', 'Text & Aktionen', 160, 48, 'Sekundäre Schaltfläche', { text: 'Button', textColor: blue, stroke: blue, alignX: 'center', bold: true }),
    entry('icon-button', 'Icon-Button', 'Text & Aktionen', 48, 48, 'Quadratische Aktion mit Symbol', { text: '+', fontSize: 26, alignX: 'center', aspect: 1 }),
    entry('fab', 'Aktionsbutton', 'Text & Aktionen', 56, 56, 'Runder Floating Action Button', { text: '+', fill: blue, stroke: blue, textColor: '#ffffff', fontSize: 28, alignX: 'center', aspect: 1 }),
    entry('link', 'Link', 'Text & Aktionen', 176, 40, 'Beschrifteter Textlink', { text: 'Mehr erfahren', textColor: blue, fill: 'transparent', underline: true }),
    entry('text-input', 'Textfeld', 'Eingaben', 280, 88, 'Label und einzeiliger Eingabewert', { label: 'Beschriftung', text: 'Text eingeben …' }),
    entry('text-area', 'Mehrzeiliges Textfeld', 'Eingaben', 280, 152, 'Label und mehrzeilige Eingabe', { label: 'Nachricht', text: 'Deine Nachricht …', alignY: 'top' }),
    entry('search', 'Suchfeld', 'Eingaben', 280, 48, 'Suche mit Lupensymbol', { text: 'Suchen …' }),
    entry('select', 'Dropdown', 'Eingaben', 280, 88, 'Beschriftetes Auswahlfeld', { label: 'Auswahl', text: 'Option wählen' }),
    entry('date-input', 'Datumsfeld', 'Eingaben', 280, 88, 'Datumsauswahl mit Kalendersymbol', { label: 'Datum', text: 'Termin wählen' }),
    entry('checkbox', 'Checkbox', 'Eingaben', 240, 40, 'Kontrollkästchen mit Beschriftung', { text: 'Option auswählen', checked: false, fill: 'transparent' }),
    entry('radio', 'Radiobutton', 'Eingaben', 240, 40, 'Einzelauswahl mit Beschriftung', { text: 'Option auswählen', checked: false, fill: 'transparent' }),
    entry('switch', 'Schalter', 'Eingaben', 280, 44, 'Ein-/Aus-Schalter mit Beschriftung', { text: 'Benachrichtigungen', checked: true, fill: 'transparent' }),
    entry('slider', 'Schieberegler', 'Eingaben', 280, 72, 'Wert und beschriftete Skala', { text: 'Lautstärke', value: 50, fill: 'transparent' }),
    entry('stepper', 'Zähler', 'Eingaben', 176, 48, 'Menge mit Minus- und Plus-Schaltfläche', { text: '1', alignX: 'center' }),
    entry('keyboard', 'Bildschirmtastatur', 'Eingaben', 360, 224, 'Mobile Tastatur als Platzhalter', { text: 'Leerzeichen', fill: '#e9edf2', autoEdit: false }),
    entry('app-bar', 'App-Leiste', 'Navigation', 360, 64, 'Seitentitel, Zurück und Menü', { text: 'Seitentitel', bold: true }),
    entry('bottom-nav', 'Untere Navigation', 'Navigation', 360, 72, 'Mobile Navigation mit Symbolen und Labels', { items: ['Start', 'Suche', 'Profil'], activeIndex: 0 }),
    entry('tabs', 'Tabs', 'Navigation', 360, 52, 'Registerkarten mit aktiver Markierung', { items: ['Übersicht', 'Details', 'Aktivität'], activeIndex: 0 }),
    entry('segmented', 'Segmentauswahl', 'Navigation', 320, 44, 'Umschalter zwischen Ansichten', { items: ['Tag', 'Woche', 'Monat'], activeIndex: 0, fill: '#eef1f5' }),
    entry('side-nav', 'Seitennavigation', 'Navigation', 240, 280, 'Menüliste für Tablet und Desktop', { items: ['Übersicht', 'Projekte', 'Einstellungen'], activeIndex: 0 }),
    entry('breadcrumb', 'Brotkrumennavigation', 'Navigation', 360, 40, 'Pfad innerhalb der App', { items: ['Start', 'Bereich', 'Seite'], fill: 'transparent' }),
    entry('pagination', 'Seitennummerierung', 'Navigation', 240, 44, 'Seitenwechsel in Listen', { items: ['1', '2', '3', '4'], activeIndex: 0 }),
    entry('card', 'Karte', 'Inhalte & Medien', 320, 248, 'Bildplatzhalter, Titel, Text und Aktion', { title: 'Kartentitel', text: 'Beschreibe den Inhalt deiner Karte.', buttonText: 'Mehr erfahren' }),
    entry('list-item', 'Listeneintrag', 'Inhalte & Medien', 320, 80, 'Avatar, Titel, Beschreibung und Pfeil', { title: 'Listeneintrag', text: 'Zusätzliche Informationen' }),
    entry('list', 'Liste', 'Inhalte & Medien', 320, 224, 'Liste mit einzeln beschriftbaren Zeilen', { text: 'Liste', items: ['Erster Eintrag', 'Zweiter Eintrag', 'Dritter Eintrag'] }),
    entry('table', 'Tabelle', 'Inhalte & Medien', 360, 208, 'Editierbare Spalten und Tabellenzellen', { cells: [['Name', 'Status', 'Termin'], ['Eintrag 1', 'Offen', 'Heute'], ['Eintrag 2', 'Erledigt', 'Morgen']], fontSize: 13 }),
    entry('avatar', 'Avatar', 'Inhalte & Medien', 64, 64, 'Profilbild mit Initialen', { text: 'AB', alignX: 'center', fill: '#e8edff', textColor: blue, aspect: 1 }),
    entry('image', 'Bildplatzhalter', 'Inhalte & Medien', 280, 168, 'Bildfläche mit Beschriftung', { text: 'Bild', alignX: 'center', fill: '#eef1f5' }),
    entry('video', 'Videoplatzhalter', 'Inhalte & Medien', 280, 168, 'Video mit Wiedergabesymbol', { text: 'Video', alignX: 'center', fill: '#eef1f5' }),
    entry('divider', 'Trennlinie', 'Inhalte & Medien', 280, 24, 'Horizontale Linie zwischen Bereichen', { text: '', fill: 'transparent', autoEdit: false }),
    entry('badge', 'Badge', 'Inhalte & Medien', 96, 32, 'Status oder kleine Markierung', { text: 'Neu', alignX: 'center', fill: '#e8edff', textColor: blue, fontSize: 13 }),
    entry('chip', 'Filter-Chip', 'Inhalte & Medien', 144, 40, 'Filterauswahl mit Entfernen-Symbol', { text: 'Filter', fill: '#eef1f5' }),
    entry('dialog', 'Dialog', 'Feedback & Dialoge', 360, 248, 'Titel, Nachricht und zwei Aktionen', { title: 'Dialogtitel', text: 'Möchtest du die Änderung übernehmen?', buttonText: 'Bestätigen', cancelText: 'Abbrechen' }),
    entry('bottom-sheet', 'Bottom Sheet', 'Feedback & Dialoge', 360, 288, 'Mobiler Dialog am unteren Bildschirmrand', { title: 'Überschrift', text: 'Weitere Informationen und Aktionen.', buttonText: 'Weiter' }),
    entry('alert', 'Hinweis', 'Feedback & Dialoge', 320, 104, 'Titel und erklärende Nachricht', { title: 'Hinweis', text: 'Eine wichtige Information.', fill: '#edf4ff' }),
    entry('toast', 'Snackbar', 'Feedback & Dialoge', 320, 56, 'Kurze Rückmeldung', { text: 'Änderungen gespeichert', fill: '#344054', textColor: '#ffffff', stroke: '#344054' }),
    entry('progress', 'Fortschrittsbalken', 'Feedback & Dialoge', 280, 64, 'Beschrifteter Fortschritt in Prozent', { text: 'Fortschritt', value: 60, fill: 'transparent' }),
    entry('rating', 'Bewertung', 'Feedback & Dialoge', 240, 72, 'Beschriftete Sternebewertung', { text: 'Bewertung', value: 3, fill: 'transparent' }),
    entry('loading', 'Ladeanzeige', 'Feedback & Dialoge', 64, 64, 'Kreisförmiger Ladeindikator', { text: '', fill: 'transparent', aspect: 1, autoEdit: false })
  ];
  const byId = new Map(catalog.map(item => [item.id, item]));
  const owns = item => !!item?.wireframeKind && byId.has(item.wireframeKind);
  function create(kind) {
    const config = byId.get(kind); if (!config) return null;
    const { frame, aspect, autoEdit, ...defaults } = config.defaults;
    return { id: id(), type: frame ? 'frame' : 'wireframe', wireframeVersion: 1, wireframeKind: kind, x: 0, y: 0, w: config.w, h: config.h,
      fill: '#ffffff', stroke: border, strokeWidth: 1.5, textColor: ink, accent: blue, fontSize: 16, alignX: 'left', alignY: 'middle',
      text: '', title: '', label: '', buttonText: '', cancelText: '', items: [], cells: [], activeIndex: 0, checked: false, value: 50, ...clone(defaults) };
  }
  function validate(item) {
    const config = byId.get(item.wireframeKind);
    if (!config || item.wireframeVersion !== 1 || item.type !== (config.defaults.frame ? 'frame' : 'wireframe') || item.uml) throw new Error('Ungültiger Wireframe-Baustein.');
    for (const key of ['text', 'title', 'label', 'buttonText', 'cancelText']) if (typeof item[key] !== 'string' || item[key].length > 4000) throw new Error('Ungültige Wireframe-Beschriftung.');
    if (!Array.isArray(item.items) || item.items.length > 12 || item.items.some(s => typeof s !== 'string' || s.length > 300)) throw new Error('Ungültige Wireframe-Liste.');
    if (!Array.isArray(item.cells) || item.cells.length > 30 || item.cells.some(row => !Array.isArray(row) || !row.length || row.length > 12 || row.length !== item.cells[0].length || row.some(s => typeof s !== 'string' || s.length > 400))) throw new Error('Ungültige Wireframe-Tabelle.');
    if (item.wireframeKind === 'table' && !item.cells.length) throw new Error('Die Wireframe-Tabelle benötigt mindestens eine Zelle.');
    if (typeof item.checked !== 'boolean' || !Number.isFinite(item.value) || item.value < 0 || item.value > 100 || !Number.isInteger(item.activeIndex) || item.activeIndex < 0 || item.activeIndex > Math.max(0, item.items.length - 1)) throw new Error('Ungültiger Wireframe-Zustand.');
    if (typeof item.accent !== 'string' || !/^#[\da-f]{3,8}$/i.test(item.accent)) throw new Error('Ungültige Wireframe-Farbe.');
  }
  function build(item, parent = null) {
    const w = Math.max(24, item.w), h = Math.max(24, item.h), k = item.wireframeKind;
    const fill = item.fill || '#ffffff', stroke = item.stroke || border, accent = item.accent || blue, color = item.textColor || ink;
    const labels = [], sw = Number(item.strokeWidth) || 1.5;
    const append = (tag, attrs) => { if (parent) parent.append(svg(tag, attrs)); };
    const rect = (x, y, width, height, paint = fill, radius = 6, outline = stroke) => append('rect', { x, y, width: Math.max(0, width), height: Math.max(0, height), rx: radius, fill: paint, stroke: outline, 'stroke-width': sw });
    const line = (x1, y1, x2, y2, paint = stroke, width = sw) => append('line', { x1, y1, x2, y2, stroke: paint, 'stroke-width': width, 'stroke-linecap': 'round' });
    const circle = (cx, cy, r, paint = fill, outline = stroke) => append('circle', { cx, cy, r: Math.max(0, r), fill: paint, stroke: outline, 'stroke-width': sw });
    const path = (d, paint = 'none', outline = stroke, width = sw) => append('path', { d, fill: paint, stroke: outline, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    const label = (path, x, y, width, height, options = {}) => {
      const value = path.reduce((value, key) => value?.[key], item);
      labels.push({ path, value: String(value ?? ''), x, y, w: Math.max(1, width), h: Math.max(1, height), fontSize: item.fontSize || 16,
        alignX: item.alignX || 'left', alignY: item.alignY || 'middle', color, bold: !!item.bold, ...options });
    };
    const staticText = (value, x, y, size = 12, paint = muted, centered = false) => {
      if (!parent) return;
      const n = svg('text', { x, y, 'font-family': 'Segoe UI, Arial, sans-serif', 'font-size': size, fill: paint, 'text-anchor': centered === 'right' ? 'end' : centered ? 'middle' : 'start', 'pointer-events': 'none' }); n.textContent = value; parent.append(n);
    };
    const chevron = (x, y) => path(`M${x-4} ${y-2}l4 4 4-4`, 'none', muted);
    const imageIcon = (x, y, size) => { rect(x, y, size, size * .72, 'none', 3, muted); circle(x + size * .72, y + size * .2, size * .07, muted, 'none'); path(`M${x+4} ${y+size*.6}l${size*.3}-${size*.27} ${size*.2} ${size*.16} ${size*.14}-${size*.12} ${size*.2} ${size*.23}`, 'none', muted); };
    if (['checkbox', 'radio', 'switch', 'slider', 'progress', 'rating', 'divider', 'loading'].includes(k) && fill !== 'transparent' && fill !== 'none') rect(0, 0, w, h, fill, 4, 'none');
    if (item.type === 'frame') {
      const device = k === 'app-screen' || k === 'tablet-screen', top = k === 'browser-window' ? 42 : device ? 34 : 0;
      rect(0, 0, w, h, fill, device ? 24 : k === 'browser-window' ? 9 : 6);
      if (parent) parent.lastElementChild.setAttribute('pointer-events', 'stroke');
      if (top) {
        if (k === 'browser-window') {
          rect(1, 1, w - 2, top, '#f2f4f7', 8, 'none'); for (let i = 0; i < 3; i++) circle(18 + i * 17, 21, 4, ['#f2b4ad', '#f0d091', '#aed1b9'][i], 'none');
          rect(88, 10, w - 112, 22, '#ffffff', 4, '#e0e5ec');
        } else {
          staticText('9:41', 18, 23, 12, color); rect(w - 43, 14, 21, 10, 'none', 2, color); rect(w - 40, 17, 15, 4, color, 0, 'none');
          rect(w / 2 - 36, h - 14, 72, 4, color, 2, 'none');
        }
        line(1, top, w - 1, top, '#e6eaf0');
      }
      label(['text'], 0, -43, w, 36, { fontSize: 17, bold: true, alignX: 'left', alignY: 'top' });
      if (parent) parent.append(svg('rect', { x: 0, y: -43, width: Math.min(w, Math.max(120, item.text.length * 10)), height: 36, fill: 'transparent', 'data-frame-title': item.id }));
    } else if (['heading', 'text', 'paragraph', 'link'].includes(k)) {
      if (fill !== 'transparent' && fill !== 'none') rect(0, 0, w, h, fill, 0, 'none');
      label(['text'], 0, 0, w, h, { underline: k === 'link' || !!item.underline });
    } else if (['button', 'button-outline', 'icon-button', 'fab', 'avatar', 'badge', 'chip'].includes(k)) {
      if (k === 'fab' || k === 'avatar') circle(w / 2, h / 2, Math.min(w, h) / 2 - 1);
      else rect(0, 0, w, h, fill, ['badge', 'chip'].includes(k) ? h / 2 : 7);
      label(['text'], 0, 0, w - (k === 'chip' ? 24 : 0), h);
      if (k === 'chip') { line(w - 23, h / 2 - 4, w - 15, h / 2 + 4, muted); line(w - 23, h / 2 + 4, w - 15, h / 2 - 4, muted); }
    } else if (['text-input', 'text-area', 'select', 'date-input', 'search'].includes(k)) {
      const top = k === 'search' ? 0 : Math.min(30, h * .35), icon = ['select', 'date-input'].includes(k) ? 32 : 0;
      if (top) label(['label'], -10, -5, w + 10, top + 5, { fontSize: Math.min(13, item.fontSize || 16), bold: true, alignY: 'middle', alignX: 'left', color: muted });
      rect(0, top, w, h - top, fill, 6);
      label(['text'], k === 'search' ? 30 : 0, top, w - icon - (k === 'search' ? 30 : 0), h - top);
      if (k === 'search') { circle(19, h / 2 - 2, 6, 'none', muted); line(23, h / 2 + 3, 29, h / 2 + 9, muted); }
      if (k === 'select') chevron(w - 20, top + (h - top) / 2);
      if (k === 'date-input') { rect(w - 30, top + (h - top) / 2 - 8, 17, 16, 'none', 2, muted); line(w - 30, top + (h - top) / 2 - 3, w - 13, top + (h - top) / 2 - 3, muted); }
    } else if (['checkbox', 'radio', 'switch'].includes(k)) {
      const size = Math.min(22, h - 8), cy = h / 2;
      if (k === 'switch') {
        label(['text'], -10, 0, w - 48, h); rect(w - 44, cy - 12, 42, 24, item.checked ? accent : '#d6dce5', 12, 'none'); circle(w - (item.checked ? 14 : 32), cy, 9, '#fff', 'none');
      } else {
        if (k === 'radio') { circle(size / 2 + 2, cy, size / 2, '#fff'); if (item.checked) circle(size / 2 + 2, cy, size / 4, accent, 'none'); }
        else { rect(2, cy - size / 2, size, size, item.checked ? accent : '#fff', 3, item.checked ? accent : stroke); if (item.checked) path(`M6 ${cy}l4 4 9-9`, 'none', '#fff', 2); }
        label(['text'], size + 8, 0, w - size - 8, h);
      }
    } else if (k === 'slider' || k === 'progress' || k === 'rating') {
      label(['text'], -10, -2, w * .72, 34, { fontSize: Math.min(14, item.fontSize || 16) });
      if (k === 'rating') {
        const star = (x, y, r) => Array.from({ length: 10 }, (_, i) => { const angle = -Math.PI / 2 + i * Math.PI / 5, radius = i % 2 ? r * .43 : r; return `${x + Math.cos(angle) * radius},${y + Math.sin(angle) * radius}`; }).join(' ');
        for (let i = 0; i < 5; i++) append('polygon', { points: star(16 + i * (w - 32) / 4, h - 20, 12), fill: i < Math.round(item.value) ? accent : '#e5e9f0', stroke: 'none' });
      } else {
        const y = h - 20; rect(0, y, w, 6, '#e4e9f0', 3, 'none'); rect(0, y, w * item.value / 100, 6, accent, 3, 'none');
        if (k === 'slider') circle(6 + (w - 12) * item.value / 100, y + 3, 9, '#fff', accent);
        staticText(`${Math.round(item.value)}%`, w - 1, 22, 12, muted, 'right');
      }
    } else if (k === 'stepper') {
      rect(0, 0, w, h); line(w * .3, 0, w * .3, h); line(w * .7, 0, w * .7, h);
      staticText('−', w * .15, h / 2 + 6, 22, color, true); staticText('+', w * .85, h / 2 + 6, 22, color, true); label(['text'], w * .3, 0, w * .4, h);
    } else if (k === 'keyboard') {
      rect(0, 0, w, h, fill, 8, 'none'); const rows = ['QWERTZUIOP', 'ASDFGHJKL', 'YXCVBNM'];
      rows.forEach((row, r) => { const keyW = (w - 24) / 10, offset = (10 - row.length) * keyW / 2; [...row].forEach((letter, c) => { const x = 12 + offset + c * keyW, y = 12 + r * (h - 60) / 3; rect(x, y, keyW - 4, (h - 60) / 3 - 7, '#fff', 4, '#d9dfe8'); staticText(letter, x + (keyW - 4) / 2, y + (h - 60) / 6 + 4, Math.min(13, keyW * .42), color, true); }); });
      rect(w * .18, h - 48, w * .64, 36, '#fff', 5, 'none'); label(['text'], w * .18, h - 48, w * .64, 36, { alignX: 'center', fontSize: 12 });
    } else if (k === 'app-bar') {
      rect(0, 0, w, h, fill, 0); path(`M24 ${h/2-7}l-7 7 7 7`, 'none', color, 2); label(['text'], 36, 0, w - 76, h);
      for (let i = 0; i < 3; i++) circle(w - 22, h / 2 - 6 + i * 6, 1.5, color, 'none');
    } else if (['bottom-nav', 'tabs', 'segmented', 'side-nav', 'breadcrumb', 'pagination'].includes(k)) {
      if (k !== 'breadcrumb') rect(0, 0, w, h, fill, k === 'segmented' ? 8 : 0);
      const values = item.items.length ? item.items : ['Option'], vertical = k === 'side-nav';
      values.forEach((value, i) => {
        const cellW = vertical ? w : w / values.length, cellH = vertical ? h / values.length : h, x = vertical ? 0 : i * cellW, y = vertical ? i * cellH : 0;
        const active = i === item.activeIndex;
        if (active && ['segmented', 'side-nav', 'pagination'].includes(k)) rect(x + 4, y + 4, cellW - 8, cellH - 8, '#e8edff', 6, 'none');
        if (k === 'tabs' && active) rect(x + 8, h - 4, cellW - 16, 3, accent, 1, 'none');
        if (k === 'bottom-nav') {
          const cx = x + cellW / 2;
          if (i % 3 === 0) path(`M${cx-8} 27V17l8-6 8 6v10h-6v-8h-4v8Z`, 'none', active ? accent : muted);
          else if (i % 3 === 1) { circle(cx - 2, 18, 6, 'none', active ? accent : muted); line(cx + 2, 23, cx + 7, 28, active ? accent : muted); }
          else { circle(cx, 16, 4, 'none', active ? accent : muted); path(`M${cx-8} 29q0-12 16 0`, 'none', active ? accent : muted); }
          label(['items', i], x, 32, cellW, h - 32, { alignX: 'center', color: active ? accent : muted, fontSize: Math.min(12, item.fontSize || 16) });
        } else label(['items', i], x, y, cellW - (k === 'breadcrumb' && i < values.length - 1 ? 14 : 0), cellH, { alignX: vertical ? 'left' : 'center', color: active ? accent : color, fontSize: Math.min(14, item.fontSize || 16) });
        if (k === 'breadcrumb' && i < values.length - 1) staticText('›', x + cellW - 10, h / 2 + 5, 18, muted, true);
      });
    } else if (k === 'card') {
      rect(0, 0, w, h); const imageH = Math.min(96, h * .38); rect(1, 1, w - 2, imageH, '#edf0f5', 5, 'none'); imageIcon(w / 2 - 20, imageH / 2 - 14, 40);
      label(['title'], 6, imageH + 4, w - 12, 36, { bold: true }); label(['text'], 6, imageH + 42, w - 12, Math.max(28, h - imageH - 94), { fontSize: Math.min(14, item.fontSize || 16), alignY: 'top' });
      label(['buttonText'], 6, h - 44, w - 12, 36, { color: accent, fontSize: Math.min(14, item.fontSize || 16), bold: true });
    } else if (k === 'list-item') {
      rect(0, 0, w, h, fill, 0); circle(30, h / 2, Math.min(20, h / 2 - 5), '#e8edf5', 'none');
      label(['title'], 54, Math.max(0, h / 2 - 32), w - 80, 32, { bold: true }); label(['text'], 54, h / 2 - 2, w - 80, 32, { fontSize: Math.min(13, item.fontSize || 16), color: muted });
      path(`M${w-20} ${h/2-5}l5 5-5 5`, 'none', muted);
    } else if (k === 'list') {
      rect(0, 0, w, h); const head = Math.min(44, h / 4); label(['text'], 0, 0, w, head, { bold: true });
      item.items.forEach((value, i) => { const rowH = (h - head) / Math.max(1, item.items.length), y = head + i * rowH; line(0, y, w, y, '#e5e9f0'); label(['items', i], 8, y, w - 30, rowH); path(`M${w-20} ${y+rowH/2-4}l4 4-4 4`, 'none', muted); });
    } else if (k === 'table') {
      const rows = item.cells.length, cols = item.cells[0]?.length || 1; rect(0, 0, w, h, fill, 0);
      item.cells.forEach((row, r) => row.forEach((value, c) => { const x = c * w / cols, y = r * h / rows; rect(x, y, w / cols, h / rows, r === 0 ? '#edf1ff' : fill, 0, '#dce2eb'); label(['cells', r, c], x, y, w / cols, h / rows, { fontSize: Math.min(13, item.fontSize || 16), bold: r === 0 }); }));
    } else if (k === 'image' || k === 'video') {
      rect(0, 0, w, h, fill, 5);
      if (k === 'image') imageIcon(w / 2 - 24, h / 2 - 28, 48);
      else { circle(w / 2, h / 2 - 12, 23, '#ffffff', border); path(`M${w/2-6} ${h/2-24}l19 12-19 12Z`, muted, 'none'); }
      label(['text'], 0, h - 42, w, 36, { alignX: 'center', fontSize: Math.min(14, item.fontSize || 16) });
    } else if (k === 'divider') {
      line(0, h / 2, w, h / 2); if (item.text) { rect(w * .25, 0, w * .5, h, '#fff', 0, 'none'); label(['text'], w * .25, 0, w * .5, h, { alignX: 'center', fontSize: 12 }); }
    } else if (k === 'dialog' || k === 'bottom-sheet') {
      rect(0, 0, w, h, fill, k === 'dialog' ? 12 : 20);
      if (k === 'bottom-sheet') rect(w / 2 - 20, 10, 40, 4, '#c7ced9', 2, 'none');
      const top = k === 'bottom-sheet' ? 26 : 12;
      label(['title'], 10, top, w - 20, 44, { bold: true, fontSize: Math.max(18, item.fontSize || 16) });
      label(['text'], 10, top + 46, w - 20, Math.max(35, h - top - 118), { alignY: 'top', fontSize: Math.min(14, item.fontSize || 16) });
      const bw = k === 'dialog' ? (w - 44) / 2 : w - 32;
      if (k === 'dialog') { rect(16, h - 60, bw, 42, '#fff', 6, stroke); label(['cancelText'], 16, h - 60, bw, 42, { alignX: 'center', fontSize: 14 }); }
      const bx = k === 'dialog' ? w - bw - 16 : 16;
      rect(bx, h - 60, bw, 42, accent, 6, accent); label(['buttonText'], bx, h - 60, bw, 42, { alignX: 'center', color: '#ffffff', background: accent, fontSize: 14, bold: true });
    } else if (k === 'alert') {
      rect(0, 0, w, h, fill, 8); circle(22, 26, 9, 'none', accent); staticText('i', 22, 31, 14, accent, true);
      label(['title'], 34, 3, w - 42, 38, { bold: true }); label(['text'], 34, 39, w - 42, h - 43, { alignY: 'top', fontSize: Math.min(14, item.fontSize || 16) });
    } else if (k === 'toast') { rect(0, 0, w, h, fill, 7); label(['text'], 6, 0, w - 12, h, { fontSize: Math.min(14, item.fontSize || 16) }); }
    else if (k === 'loading') { const r = Math.min(w, h) / 2 - 7; circle(w / 2, h / 2, r, 'none', '#e4e9f0'); path(`M${w/2} ${h/2-r}a${r} ${r} 0 0 1 ${r} ${r}`, 'none', accent, 4); }
    return labels;
  }
  function draw(parent, item, preview = false) {
    if (item.type !== 'frame') {
      const clipId = `wireframe-clip-${item.id}`, defs = svg('defs'), clip = svg('clipPath', { id: clipId });
      clip.append(svg('rect', { x: -2, y: -2, width: item.w + 4, height: item.h + 4 })); defs.append(clip); parent.append(defs);
      const content = svg('g', { 'clip-path': `url(#${clipId})` }); parent.append(content); parent = content;
    }
    const labels = build(item, parent);
    for (const region of labels) {
      const group = svg('g', { transform: `translate(${region.x} ${region.y})`, 'data-wireframe-label': JSON.stringify(region.path), 'pointer-events': 'none' });
      if (!preview && state.editing?.elementId === item.id && JSON.stringify(state.editing.path) === JSON.stringify(region.path)) group.setAttribute('visibility', 'hidden');
      addText(group, { text: region.value, fontSize: region.fontSize, fill: region.color, bold: region.bold, italic: item.italic, underline: region.underline || item.underline, alignX: region.alignX, alignY: region.alignY }, region.w, region.h, 'object-label');
      parent.append(group);
    }
  }
  function edit(item, point = null, selectAll = false) {
    const labels = build(item);
    const hit = point && labels.find(r => point.x >= r.x && point.x <= r.x + r.w && point.y >= r.y && point.y <= r.y + r.h);
    const primary = item.type === 'frame' ? ['text'] : ['card', 'list-item', 'dialog', 'bottom-sheet', 'alert'].includes(item.wireframeKind) ? ['title']
      : item.items.length ? ['items', 0] : item.wireframeKind === 'table' ? ['cells', 0, 0] : ['text'];
    const region = hit || labels.find(r => JSON.stringify(r.path) === JSON.stringify(primary)) || labels[0];
    if (!region) return true;
    beginTextEdit(item, { path: region.path, region, fontSize: region.fontSize, alignX: region.alignX, alignY: region.alignY,
      color: region.color, bold: region.bold, underline: region.underline, maxLength: region.path[0] === 'items' ? 300 : region.path[0] === 'cells' ? 400 : 4000,
      background: region.background || (['transparent', 'none'].includes(item.fill) ? '#ffffff' : item.fill), selectAll });
    return true;
  }
  function hideEditingLabel(item, path) {
    const wrapper = $$('.board-element', api.dom.canvas).find(n => n.dataset.elementId === item.id);
    for (const group of wrapper?.querySelectorAll('[data-wireframe-label]') || []) group.setAttribute('visibility', group.dataset.wireframeLabel === JSON.stringify(path) ? 'hidden' : 'visible');
  }
  function properties(item, parent, commit) {
    const label = text => parent.append(api.element('label', 'field-label', text));
    const input = (title, value, update, type = 'text') => {
      label(title); const n = api.element(type === 'textarea' ? 'textarea' : 'input', type === 'textarea' ? 'field-textarea' : 'field-input');
      if (type !== 'textarea') n.type = type; n.value = value; n.setAttribute('aria-label', title); n.maxLength = type === 'textarea' ? 4000 : 4000;
      n.addEventListener('change', () => commit(() => update(n.value))); parent.append(n); return n;
    };
    const regions = build(item), fields = new Map(regions.map(r => [r.path[0], r]));
    for (const [key, title] of [['text', 'Beschriftung'], ['label', 'Feldlabel'], ['title', 'Titel'], ['buttonText', 'Aktion'], ['cancelText', 'Abbrechen-Aktion']]) if (fields.has(key)) input(title, item[key], value => item[key] = value, key === 'text' && ['paragraph', 'text-area'].includes(item.wireframeKind) ? 'textarea' : 'text');
    if (item.items.length) input('Einträge (eine Zeile pro Eintrag)', item.items.join('\n'), value => { item.items = value.split('\n').slice(0, 12).map(s => s.slice(0, 300)); item.activeIndex = Math.min(item.activeIndex, item.items.length - 1); }, 'textarea');
    if (item.wireframeKind === 'table') {
      const resize = (rows, cols) => item.cells = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => item.cells[r]?.[c] || ''));
      const rows = input('Tabellenzeilen', item.cells.length, value => resize(Math.max(1, Math.min(30, Number(value) || 1)), item.cells[0].length), 'number'); rows.min = 1; rows.max = 30;
      const cols = input('Tabellenspalten', item.cells[0].length, value => resize(item.cells.length, Math.max(1, Math.min(12, Number(value) || 1))), 'number'); cols.min = 1; cols.max = 12;
    }
    if (['checkbox', 'radio', 'switch'].includes(item.wireframeKind)) {
      const wrap = api.element('label', 'blank-check'), check = api.element('input'); check.type = 'checkbox'; check.checked = item.checked; check.setAttribute('aria-label', 'Aktiviert'); check.addEventListener('change', () => commit(() => item.checked = check.checked)); wrap.append(check, api.element('span', '', 'Aktiviert')); parent.append(wrap);
    }
    if (['slider', 'progress', 'rating'].includes(item.wireframeKind)) {
      const max = item.wireframeKind === 'rating' ? 5 : 100;
      const n = input('Wert', item.value, value => item.value = Math.max(0, Math.min(max, Number(value) || 0)), 'number'); n.min = 0; n.max = max;
    }
    if (item.items.length && item.wireframeKind !== 'list' && item.wireframeKind !== 'breadcrumb') {
      const n = input('Aktiver Eintrag', item.activeIndex + 1, value => item.activeIndex = Math.max(0, Math.min(item.items.length - 1, Math.floor(Number(value) || 1) - 1)), 'number'); n.min = 1; n.max = item.items.length;
    }
    label('Akzentfarbe');
    const palette = api.createColorPalette([item.accent], value => commit(() => item.accent = value));
    palette.setAttribute('role', 'group'); palette.setAttribute('aria-label', 'Akzentfarbe'); parent.append(palette);
  }
  return { catalog, create, owns, validate, draw, edit, hideEditingLabel, properties,
    aspect: item => byId.get(item.wireframeKind)?.defaults.aspect || null,
    autoEdit: item => item.type !== 'frame' && byId.get(item.wireframeKind)?.defaults.autoEdit !== false };
}
