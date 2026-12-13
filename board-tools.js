/* Denkbrett tools. Browser-native SVG rendering; no runtime dependencies. */
function createCanvasBoardTools(api) {
  'use strict';
  const { state, dom, gridUnit, $, $$, id, clone, clamp, svg, element: el, addText, pushHistory, markChanged, render, renderSelectionMenu, setTool, setSelection, updateSelected, worldPoint, screenPoint, fitContent, beginTextEdit, finishTextEdit, deleteSelected, groupSelected, ungroupSelected, reorder, toast, templates, addTemplate, openBoards, createBoard, renameBoard } = api;
  const palette = api.colors.map(color => color.value);
  const isStickyNote = item => ['note', 'note-square'].includes(item.type);
  const tagLabel = value => typeof value === 'string' ? Array.from(value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/gu, ' ').trim()).slice(0, 40).join('') : '';
  const validTagColor = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
  const validTagId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
  function tagRecord(value) {
    const label = tagLabel(value?.label);
    if (!label || !validTagId(value?.id) || !validTagColor(value?.color)) return null;
    return { id: value.id, label, color: value.color.toLowerCase() };
  }
  function walkTagElements(items, visit) {
    for (const item of items || []) { visit(item); if (item.type === 'group') walkTagElements(item.children, visit); }
  }
  function normalizeBoardTags(board) {
    const definitions = [], byId = new Map();
    const add = value => {
      const tag = tagRecord(value); if (!tag) return null;
      if (byId.has(tag.id)) return byId.get(tag.id);
      definitions.push(tag); byId.set(tag.id, tag); return tag;
    };
    for (const value of board.tagDefinitions || []) add(value);
    walkTagElements(board.elements, item => {
      const chosen = isStickyNote(item) ? add(item.tag) : null;
      delete item.tags;
      if (chosen) item.tag = clone(chosen);
      else delete item.tag;
    });
    board.tagDefinitions = definitions;
  }
  function validateBoardTags(board) {
    if (board.tagDefinitions !== undefined && !Array.isArray(board.tagDefinitions)) throw new Error('Ungültiger Tag-Satz.');
    const ids = new Set();
    for (const tag of board.tagDefinitions || []) {
      if (!tag || typeof tag !== 'object' || !validTagId(tag.id) || !tagLabel(tag.label) || !validTagColor(tag.color) || ids.has(tag.id)) throw new Error('Ungültiger Tag im Tag-Satz.');
      ids.add(tag.id);
    }
    normalizeBoardTags(board);
  }
  function tagTextColor(color) {
    const rgb = [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16) / 255)
      .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
    return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722 > .179 ? '#000000' : '#ffffff';
  }
  let panel = '', noteColor = palette[0], drawColor = '#35364d', drawWidth = 3, currentLayer = 'default', connectFrom = null, clipboard = [], minimapBounds = null, presentation = -1, presentationView = null, pinch = null;
  const touches = new Map();
  let pendingEmbedUrl = '';
  const structuredKinds = ['table', 'kanban', 'task', 'timeline', 'document', 'slide'];
  const content = () => $('#feature-content');
  const center = () => worldPoint({ x: dom.workspace.clientWidth / 2, y: dom.workspace.clientHeight / 2 });
  const chosen = () => state.board.elements.filter(e => state.selection.includes(e.id));
  const layerOf = item => state.board?.layers?.find(l => l.id === (item?.layerId || 'default'));
  const editable = () => !!state.board;
  const locked = item => !editable() || !!(item?.locked || layerOf(item)?.locked);
  const visible = item => item && !item.hidden && layerOf(item)?.visible !== false;
  const activeLayer = () => state.board?.layers?.some(l => l.id === currentLayer && l.visible && !l.locked) ? currentLayer : (state.board?.layers?.find(l => l.visible && !l.locked)?.id || 'default');
  const gridSize = () => gridUnit * (state.view.zoom < .3 ? 4 : 1);
  const snap = n => state.board?.settings?.snap ? Math.round(n / gridSize()) * gridSize() : n;
  function gridSettings(input) {
    const settings = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    return { ...settings, grid: settings.grid === 'none' ? 'none' : 'dots',
      snap: settings.snapVersion === 1 ? settings.snap !== false : true, snapVersion: 1 };
  }
  function movementOrigin(initial) {
    const points = initial.flatMap(item => Number.isFinite(item.x) && Number.isFinite(item.y) ? [{ x: item.x, y: item.y }]
      : ['from', 'to'].filter(end => !item[`${end}Id`] && item[`${end}Point`]).map(end => item[`${end}Point`]));
    return points.length ? { x: Math.min(...points.map(p => p.x)), y: Math.min(...points.map(p => p.y)) } : null;
  }
  function snappedTranslation(origin, dx, dy) {
    return origin ? { dx: snap(origin.x + dx) - origin.x, dy: snap(origin.y + dy) - origin.y } : { dx, dy };
  }
  function snapPlacement(items) {
    const initial = items.map(movementSnapshot), origin = movementOrigin(initial);
    const { dx, dy } = snappedTranslation(origin, 0, 0);
    items.forEach((item, index) => translateItem(item, initial[index], dx, dy));
  }
  function button(label, fn, className = 'wide-button', parent = content()) { const b = el('button', className, label); b.type = 'button'; b.onclick = fn; parent.append(b); return b; }
  function label(text, parent = content()) { parent.append(el('label', 'panel-label', text)); }
  function field(value, type = 'text', parent = content()) { const input = el('input', 'feature-field'); input.type = type; input.value = value; input.id = `field-${id()}`; const previous = parent.lastElementChild; if (previous?.tagName === 'LABEL') previous.htmlFor = input.id; parent.append(input); return input; }
  function intro(text) { content().append(el('p', 'panel-intro', text)); }
  function card(labelText, glyph, fn, parent) { const b = button('', fn, 'panel-card', parent); b.append(el('span', 'glyph', glyph), el('span', '', labelText)); return b; }
  function grid() { const n = el('div', 'panel-grid'); content().append(n); return n; }
  function commit(fn) { if (!state.board || !editable()) return; pushHistory(); fn(); render(); markChanged(); }
  function insert(items, select = true) {
    const entries = Array.isArray(items) ? items : [items];
    snapPlacement(entries);
    commit(() => { entries.forEach(e => { e.id ||= id(); e.layerId ||= activeLayer(); state.board.elements.push(e); }); refreshFrameMembership(entries, true); if (select) state.selection = entries.filter(e => e.type !== 'connector').map(e => e.id); });
    return entries;
  }
  function shape(type, x, y, w = 190, h = 120, text = '', fill = '#ffffff') {
    return { id: id(), type, x, y, w, h, text, fill, stroke: '#77758e', strokeWidth: 1.5, fontSize: 18, textColor: '#343347', alignX: 'center', alignY: 'middle' };
  }
  function note(text, x, y, fill = noteColor, size = 160) { return { ...shape('note-square', x, y, size, size, text, fill), stroke: 'none', fontSize: 19 }; }
  function fixedAspect(item) {
    if (api.wireframes.owns(item)) return api.wireframes.aspect(item);
    if (item.uml) return item.uml.width / item.uml.height;
    if (item.type === 'note-square') return 1;
    if (item.type === 'note') return 16 / 9;
    if (item.type === 'group' && (item.children || []).some(child => fixedAspect(child))) return (item.baseW || item.w) / (item.baseH || item.h);
    return null;
  }
  function normalizeNoteFormats(item) {
    (item.children || []).forEach(normalizeNoteFormats);
    const ratio = fixedAspect(item);
    if (ratio) { item.h = Math.max(24, Number(item.h) || 24); item.w = item.h * ratio; }
  }
  function setObjectDimension(item, key, value) {
    if (key === 'h' && (item.type === 'table' || item.type === 'text' && item.autoHeight)) {
      item.h = item.type === 'table' ? tableLayout(item).height : textLayout(item).height; return;
    }
    const ratio = fixedAspect(item);
    item[key] = ratio ? Math.max(key === 'w' ? 24 * ratio : 24, value) : value;
    if (ratio) {
      if (key === 'w') item.h = item.w / ratio;
      else item.w = item.h * ratio;
    }
  }
  function tableWidths(item) {
    const count = item.cells?.[0]?.length || 1;
    const weights = Array.isArray(item.columnWidths) && item.columnWidths.length === count
      && item.columnWidths.every(value => Number.isFinite(value) && value > 0) ? item.columnWidths : Array(count).fill(1);
    const total = weights.reduce((sum, value) => sum + value, 0);
    return weights.map(value => item.w * value / total);
  }
  function tableHeaderFill(item) {
    return typeof item.headerFill === 'string' && /^(#[\da-f]{3,8}|none|transparent)$/i.test(item.headerFill) ? item.headerFill : '#eeecf9';
  }
  const tableLayouts = new WeakMap();
  let textMeasureContext;
  function wrapTextLines(text, width, fontSize, bold, italic) {
    if (textMeasureContext === undefined) textMeasureContext = document.createElement('canvas').getContext?.('2d') || null;
    if (textMeasureContext) textMeasureContext.font = `${italic ? 'italic ' : ''}${bold ? 600 : 400} ${fontSize}px "Segoe UI", Arial, sans-serif`;
    const measure = value => textMeasureContext ? textMeasureContext.measureText(value).width : Array.from(value).length * fontSize * .57;
    const lines = [];
    for (const paragraph of String(text).replace(/\r/g, '').split('\n')) {
      let line = '';
      for (const token of paragraph.split(/(\s+)/).filter(Boolean)) {
        if (measure(line + token) <= width) { line += token; continue; }
        if (line && !/^\s+$/.test(token)) { lines.push(line.trimEnd()); line = ''; }
        if (/^\s+$/.test(token)) { if (line) { lines.push(line.trimEnd()); line = ''; } continue; }
        for (const character of token) {
          if (line && measure(line + character) > width) { lines.push(line); line = ''; }
          line += character;
        }
      }
      lines.push(line);
    }
    return lines;
  }
  function textLayout(item, width = item.w) {
    const fontSize = clamp(Number(item.fontSize) || 14, 7, 56), lineHeight = fontSize * 1.3;
    const lines = wrapTextLines(item.text || '', Math.max(1, width - 20), fontSize, item.bold, item.italic);
    return { fontSize, lineHeight, lines, height: Math.ceil(lines.length * lineHeight + 16) };
  }
  function tableLayout(item) {
    const fontSize = clamp(Number(item.fontSize) || 15, 7, 56), lineHeight = fontSize * 1.3;
    const key = JSON.stringify([item.w, item.columnWidths, item.cells, fontSize, !!item.bold, !!item.italic]);
    const cached = tableLayouts.get(item);
    if (cached?.key === key) return cached.layout;
    const widths = tableWidths(item);
    let height = 0;
    const rows = item.cells.map((row, r) => {
      const lines = row.map((text, col) => wrapTextLines(text, Math.max(1, widths[col] - 20), fontSize, r === 0 || item.bold, item.italic));
      const rowHeight = Math.ceil(Math.max(1, ...lines.map(cell => cell.length)) * lineHeight + 16);
      const result = { y: height, height: rowHeight, lines }; height += rowHeight; return result;
    });
    const layout = { widths, rows, height, fontSize, lineHeight };
    tableLayouts.set(item, { key, layout }); return layout;
  }
  function fitContentHeights(items) {
    for (const item of items) {
      if (item.type === 'table') item.h = tableLayout(item).height;
      if (item.type === 'text' && item.autoHeight) item.h = textLayout(item).height;
      if (item.type === 'group') fitContentHeights(item.children || []);
    }
  }
  function tableCellRegion(item, row, col) {
    const layout = tableLayout(item);
    return { x: layout.widths.slice(0, col).reduce((sum, width) => sum + width, 0), y: layout.rows[row].y,
      w: layout.widths[col], h: layout.rows[row].height };
  }
  function tableSelection(world, item) {
    if (item?.type !== 'table' || locked(item)) return;
    const widths = tableWidths(item), hitWidth = 12 / state.view.zoom;
    const group = svg('g', { transform: `translate(${item.x} ${item.y}) rotate(${item.rotation || 0} ${item.w / 2} ${item.h / 2})` });
    let x = 0;
    widths.slice(0, -1).forEach((width, column) => {
      x += width;
      group.append(svg('line', { x1: x, y1: 0, x2: x, y2: item.h, stroke: '#4262ff', 'stroke-width': 1 / state.view.zoom, opacity: .5, 'pointer-events': 'none' }));
      const handle = svg('rect', { x: x - hitWidth / 2, y: 0, width: hitWidth, height: item.h, fill: 'transparent',
        cursor: 'col-resize', 'data-table-column': column, 'data-table-id': item.id, 'aria-label': `Spaltengrenze ${column + 1} verschieben` });
      const title = svg('title'); title.textContent = 'Ziehen, um die benachbarten Spaltenbreiten zu ändern'; handle.append(title); group.append(handle);
    });
    world.append(group);
  }
  function frame(text, x, y, w = 700, h = 460) { return { ...shape('frame',x,y,w,h,text,'#ffffff'), stroke:'#e1e2eb', fontSize:18 }; }
  function link(from, to, text = '', side = 'right', targetSide = 'left') { return { id:id(), type:'connector', x:0,y:0,w:1,h:1,fromId:from.id,toId:to.id,fromSide:side,toSide:targetSide,stroke:'#9290aa',strokeWidth:2,text,fontSize:13,route:'elbow',arrow:true }; }
  const connectorSides = ['top', 'top-right', 'right', 'bottom-right', 'bottom', 'bottom-left', 'left', 'top-left'];
  function objectAnchor(item, side) {
    const positions = { top: [.5, 0], 'top-right': [1, 0], right: [1, .5], 'bottom-right': [1, 1],
      bottom: [.5, 1], 'bottom-left': [0, 1], left: [0, .5], 'top-left': [0, 0] };
    const coordinates = positions[side] || positions.left;
    const p = { x: item.w * coordinates[0], y: item.h * coordinates[1] };
    const angle = (item.rotation || 0) * Math.PI / 180, dx = p.x - item.w / 2, dy = p.y - item.h / 2;
    return { x: item.x + item.w / 2 + dx * Math.cos(angle) - dy * Math.sin(angle), y: item.y + item.h / 2 + dx * Math.sin(angle) + dy * Math.cos(angle) };
  }
  function endpoints(item, includeHidden = false, elements = state.board.elements) {
    // Connections can address members of a group. Resolve their anchors in world
    // space, then return them in the connection's own parent coordinate system.
    function locate(key, items = elements, parents = []) {
      for (const object of items) {
        if (!includeHidden && (parents.length ? object.hidden : !visible(object))) continue;
        if (object.id === key) return { object, parents };
        if (object.type === 'group') {
          const found = locate(key, object.children || [], [...parents, object]);
          if (found) return found;
        }
      }
      return null;
    }
    const parents = locate(item.id)?.parents || [];
    const resolveAnchor = (found, side) => {
      let point = objectAnchor(found.object, side);
      for (const group of found.parents.slice().reverse()) point = groupPoint(group, point);
      for (const group of parents) point = groupPoint(group, point, true);
      return point;
    };
    const resolve = (key, side, point) => {
      if (item[key]) {
        const found = locate(item[key]);
        return found ? resolveAnchor(found, item[side]) : null;
      }
      return item[point] || null;
    };
    const from = resolve('fromId', 'fromSide', 'fromPoint'), to = resolve('toId', 'toSide', 'toPoint');
    return from && to ? [from, to] : null;
  }
  function groupPoint(group, point, inverse = false) {
    const sx = group.w / (group.baseW || group.w), sy = group.h / (group.baseH || group.h);
    const angle = (group.rotation || 0) * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
    if (inverse) {
      const dx = point.x - group.x - group.w / 2, dy = point.y - group.y - group.h / 2;
      return { x: (group.w / 2 + dx * c + dy * s) / sx, y: (group.h / 2 - dx * s + dy * c) / sy };
    }
    const dx = point.x * sx - group.w / 2, dy = point.y * sy - group.h / 2;
    return { x: group.x + group.w / 2 + dx * c - dy * s, y: group.y + group.h / 2 + dx * s + dy * c };
  }
  function connectionTarget(point, excludedId) {
    const objects = state.board.elements.filter(item => item.id !== excludedId && visible(item)
      && !['connector', 'edge', 'line', 'path', 'frame'].includes(item.type));
    const closestAnchor = item => connectorSides.map(side => ({ id: item.id, side, point: objectAnchor(item, side) }))
      .sort((a, b) => Math.hypot(a.point.x - point.x, a.point.y - point.y) - Math.hypot(b.point.x - point.x, b.point.y - point.y))[0];
    for (const item of objects.slice().reverse()) {
      const p = localPoint(item, point);
      let inside = p.x >= 0 && p.x <= item.w && p.y >= 0 && p.y <= item.h;
      if (inside && ['ellipse', 'circle'].includes(item.type)) inside = ((p.x - item.w / 2) / (item.w / 2)) ** 2 + ((p.y - item.h / 2) / (item.h / 2)) ** 2 <= 1;
      if (inside && item.type === 'diamond') inside = Math.abs(p.x - item.w / 2) / (item.w / 2) + Math.abs(p.y - item.h / 2) / (item.h / 2) <= 1;
      if (inside) return closestAnchor(item);
    }
    let nearest = null, distance = 12 / state.view.zoom;
    for (const item of objects.slice().reverse()) {
      const candidate = closestAnchor(item), d = Math.hypot(candidate.point.x - point.x, candidate.point.y - point.y);
      if (d < distance) { nearest = candidate; distance = d; }
    }
    return nearest;
  }
  function attachEndpoint(item, end, point, target) {
    const prefix = end === 'from' ? 'from' : 'to';
    item[`${prefix}Id`] = target?.id || null;
    item[`${prefix}Side`] = target?.side || null;
    item[`${prefix}Point`] = target ? { ...target.point } : { x: snap(point.x), y: snap(point.y) };
  }
  function connectorPath(item) {
    const points = endpoints(item);
    if (!points) return null;
    const [a, b] = points;
    if (item.route === 'elbow') return ['left', 'right'].includes(item.fromSide)
      ? `M${a.x} ${a.y}H${(a.x + b.x) / 2}V${b.y}H${b.x}`
      : `M${a.x} ${a.y}V${(a.y + b.y) / 2}H${b.x}V${b.y}`;
    if (item.route === 'curve') return `M${a.x} ${a.y}C${a.x + (b.x - a.x) / 2} ${a.y},${a.x + (b.x - a.x) / 2} ${b.y},${b.x} ${b.y}`;
    return `M${a.x} ${a.y}L${b.x} ${b.y}`;
  }
  function memberSelection(world, item) {
    const attrs = { class: 'selection-member-outline', 'data-selected-element-id': item.id,
      fill: 'none', stroke: '#4262ff', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none' };
    if (item.type === 'connector') {
      const d = connectorPath(item);
      if (d) world.append(svg('path', { ...attrs, class: 'selection-member-outline selection-member-connector', d, 'stroke-width': Math.max(2.5, (item.strokeWidth || 2) * state.view.zoom + 1.5), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      return;
    }
    const transform = `translate(${item.x} ${item.y}) rotate(${Number(item.rotation) || 0} ${item.w / 2} ${item.h / 2})`;
    if (item.type === 'edge') {
      const a = item.reverseX ? item.w : 0, b = item.reverseY ? item.h : 0;
      world.append(svg('line', { ...attrs, class: 'selection-member-outline selection-member-connector', x1: a, y1: b, x2: item.w - a, y2: item.h - b, transform, 'stroke-width': 2.5 }));
    } else world.append(svg('rect', { ...attrs, width: item.w, height: item.h, rx: 1, transform }));
  }
  function connectorSelection(world, item) {
    if (item.type !== 'connector') return false;
    const points = endpoints(item);
    if (!points || locked(item)) return true;
    points.forEach((point, index) => {
      const node = svg('circle', { class: 'connector-end-handle', 'data-endpoint': index ? 'to' : 'from', cx: point.x, cy: point.y,
        r: 5 / state.view.zoom, fill: '#fff', stroke: '#4262ff', 'stroke-width': 1.5 / state.view.zoom,
        'aria-label': index ? 'Pfeilende verschieben' : 'Pfeilanfang verschieben' });
      world.append(node);
    });
    return true;
  }
  function renderConnectionHints() {
    const gesture = state.gesture;
    if (!gesture || !['create', 'connector-end'].includes(gesture.type)) return;
    const item = state.board.elements.find(e => e.id === gesture.itemId);
    if (item?.type !== 'connector') return;
    const world = $('#world', dom.canvas);
    if (!world) return;
    const layer = svg('g', { 'pointer-events': 'none' });
    for (const key of new Set([item.fromId, item.toId].filter(Boolean))) {
      const target = state.board.elements.find(e => e.id === key);
      if (!target) continue;
      connectorSides.forEach(side => {
        const point = objectAnchor(target, side), active = item.fromId === key && item.fromSide === side || item.toId === key && item.toSide === side;
        layer.append(svg('circle', { cx: point.x, cy: point.y, r: (active ? 5 : 3.5) / state.view.zoom,
          fill: active ? '#4262ff' : '#fff', stroke: '#4262ff', 'stroke-width': 1 / state.view.zoom }));
      });
    }
    world.append(layer);
  }
  function bounds(item) {
    if(item.type==='connector') { const pts=endpoints(item); if(!pts)return {x:0,y:0,w:1,h:1};return {x:Math.min(pts[0].x,pts[1].x),y:Math.min(pts[0].y,pts[1].y),w:Math.max(1,Math.abs(pts[0].x-pts[1].x)),h:Math.max(1,Math.abs(pts[0].y-pts[1].y))}; }
    const angle=(item.rotation||0)*Math.PI/180,w=Math.abs(item.w*Math.cos(angle))+Math.abs(item.h*Math.sin(angle)),h=Math.abs(item.w*Math.sin(angle))+Math.abs(item.h*Math.cos(angle));return {x:item.x+(item.w-w)/2,y:item.y+(item.h-h)/2,w,h};
  }
  function objectContainsPoint(item, point) {
    if (item.type === 'connector') {
      const points = endpoints(item);
      if (!points) return false;
      const [a, b] = points;
      let segments = [a, b];
      if (item.route === 'elbow') segments = ['left', 'right'].includes(item.fromSide)
        ? [a, { x: (a.x + b.x) / 2, y: a.y }, { x: (a.x + b.x) / 2, y: b.y }, b]
        : [a, { x: a.x, y: (a.y + b.y) / 2 }, { x: b.x, y: (a.y + b.y) / 2 }, b];
      if (item.route === 'curve') segments = Array.from({ length: 25 }, (_, i) => {
        const t = i / 24, u = 1 - t, middleX = (a.x + b.x) / 2;
        return { x: u ** 3 * a.x + 3 * u ** 2 * t * middleX + 3 * u * t ** 2 * middleX + t ** 3 * b.x,
          y: u ** 3 * a.y + 3 * u ** 2 * t * a.y + 3 * u * t ** 2 * b.y + t ** 3 * b.y };
      });
      return nearSegments(point, segments, (item.strokeWidth || 2) / 2 + 3 / state.view.zoom);
    }
    const p = localPoint(item, point);
    if (item.type === 'path') return nearSegments(p, (item.points || []).map(([x, y]) => ({ x: x * item.w / (item.baseW || item.w), y: y * item.h / (item.baseH || item.h) })), (item.strokeWidth || 3) / 2 + 3 / state.view.zoom);
    if (item.type === 'edge') return nearSegments(p, [{ x: item.reverseX ? item.w : 0, y: item.reverseY ? item.h : 0 }, { x: item.reverseX ? 0 : item.w, y: item.reverseY ? 0 : item.h }], (item.strokeWidth || 2) / 2 + 3 / state.view.zoom);
    if (item.type === 'line') return nearSegments(p, [{ x: item.x1, y: item.y1 }, { x: item.x2, y: item.y2 }], (item.strokeWidth || 2) / 2 + 3 / state.view.zoom);
    if (p.x < 0 || p.x > item.w || p.y < 0 || p.y > item.h) return false;
    if (['ellipse', 'circle'].includes(item.type)) return ((p.x - item.w / 2) / (item.w / 2)) ** 2 + ((p.y - item.h / 2) / (item.h / 2)) ** 2 <= 1;
    if (item.type === 'diamond') return Math.abs(p.x - item.w / 2) / (item.w / 2) + Math.abs(p.y - item.h / 2) / (item.h / 2) <= 1;
    if (item.type === 'triangle') return p.y >= Math.abs(p.x - item.w / 2) * item.h / (item.w / 2);
    return true;
  }
  function nearSegments(point, points, tolerance) {
    return points.some((b, i) => {
      const a = points[Math.max(0, i - 1)], dx = b.x - a.x, dy = b.y - a.y;
      const t = dx || dy ? clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy), 0, 1) : 0;
      return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy) <= tolerance;
    });
  }
  function frameContains(frame, item, elements = state.board.elements) {
    if (frame.id === item.id) return false;
    if (item.type === 'frame' && item.w * item.h >= frame.w * frame.h) return false;
    const points = item.type === 'connector' ? endpoints(item, true, elements) : ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map(side => objectAnchor(item, side));
    return !!points && points.every(point => {
      const p = localPoint(frame, point), epsilon = 1e-7;
      return p.x >= -epsilon && p.y >= -epsilon && p.x <= frame.w + epsilon && p.y <= frame.h + epsilon;
    });
  }
  // Frame ownership survives overlapping copies. Geometry is used for legacy
  // boards and geometry changes, never to expand an existing selection.
  function initializeFrameMembership(elements = state.board.elements) {
    const frames = elements.slice().reverse().filter(item => item.type === 'frame' && !item.uml).sort((a, b) => a.w * a.h - b.w * b.h);
    const byId = new Map(frames.map(item => [item.id, item]));
    for (const item of elements) {
      if (item.frameId === undefined) item.frameId = frames.find(frame => frameContains(frame, item, elements))?.id || null;
      else if (item.frameId !== null && (!byId.has(item.frameId) || item.frameId === item.id)) item.frameId = null;
    }
    for (const frame of frames) {
      const visited = new Set([frame.id]);
      let parent = byId.get(frame.frameId);
      while (parent) {
        if (visited.has(parent.id)) { frame.frameId = null; break; }
        visited.add(parent.id); parent = byId.get(parent.frameId);
      }
    }
  }
  function refreshFrameMembership(items, adoptContents = false) {
    initializeFrameMembership();
    const ids = new Set(items.map(item => item.id));
    const frames = state.board.elements.slice().reverse().filter(item => item.type === 'frame' && !item.uml).sort((a, b) => a.w * a.h - b.w * b.h);
    for (const item of items) {
      // Moving a frame together with selected descendants preserves their ownership.
      if (ids.has(item.frameId)) continue;
      const owner = frames.find(frame => frame.id === item.frameId);
      if (!owner || !frameContains(owner, item)) item.frameId = frames.find(frame => frameContains(frame, item))?.id || null;
    }
    const changedFrames = frames.filter(item => ids.has(item.id));
    for (const frame of changedFrames) for (const child of state.board.elements) {
      if (child.frameId === frame.id && !ids.has(child.id) && !frameContains(frame, child)) {
        child.frameId = frames.find(candidate => frameContains(candidate, child))?.id || null;
      }
    }
    if (adoptContents || changedFrames.length) for (const frame of changedFrames) {
      for (const item of state.board.elements) {
        if (item.frameId === frame.frameId && frameContains(frame, item)) item.frameId = frame.id;
      }
    }
  }
  function expandedFrameMembers(items) {
    if (state.board.elements.some(item => item.type === 'frame')) initializeFrameMembership();
    const ids = new Set(items.map(item => item.id)), frames = items.filter(item => item.type === 'frame'), visited = new Set();
    while (frames.length) {
      const frame = frames.shift();
      if (visited.has(frame.id)) continue;
      visited.add(frame.id);
      for (const item of state.board.elements) if (item.frameId === frame.id) {
        ids.add(item.id);
        if (item.type === 'frame' && !visited.has(item.id)) frames.push(item);
      }
    }
    return state.board.elements.filter(item => ids.has(item.id));
  }
  function selectionIds(ids, includeFrameContents = false) {
    const selected = new Set(ids), items = state.board.elements.filter(item => selected.has(item.id));
    if (includeFrameContents) expandedFrameMembers(items).forEach(item => selected.add(item.id));
    const existing = new Set(state.board.elements.map(item => item.id));
    return [...selected].filter(key => existing.has(key));
  }
  function selectionRoots(items) {
    if (items.some(item => item.type === 'frame')) initializeFrameMembership();
    const selected = new Set(items.map(item => item.id));
    const byId = new Map(state.board.elements.map(item => [item.id, item]));
    return items.filter(item => {
      let owner = byId.get(item.frameId);
      while (owner) {
        if (selected.has(owner.id)) return false;
        owner = byId.get(owner.frameId);
      }
      return true;
    });
  }
  function frameAtPoint(point) {
    if (state.board.elements.some(item => item.type !== 'frame' && visible(item) && objectContainsPoint(item, point))) return null;
    return state.board.elements.slice().reverse().find(item => item.type === 'frame' && visible(item) && objectContainsPoint(item, point)) || null;
  }
  function selectFrameBackground(point) {
    if (state.tool !== 'select' || state.spaceDown) return false;
    const frame = frameAtPoint(point);
    if (!frame) return false;
    if (state.editing) finishTextEdit(true);
    setSelection([frame.id]);
    return true;
  }
  function selectedFrameAtPoint(point) {
    const frame = frameAtPoint(point);
    return frame && state.selection.includes(frame.id) && !locked(frame) ? frame : null;
  }
  function moveMembers(items) {
    return expandedFrameMembers(items).filter(item => item.type !== 'connector');
  }
  function movementMembers(items) {
    return expandedFrameMembers(items);
  }
  function selectedMembers(items) {
    const selected = new Set([...state.selection, ...items.map(item => item.id)]);
    return expandedFrameMembers(items).filter(item => selected.has(item.id));
  }
  function movementSnapshot(item) {
    if (item.type === 'connector') return { id: item.id, fromId: item.fromId, toId: item.toId,
      fromPoint: item.fromPoint ? { ...item.fromPoint } : null, toPoint: item.toPoint ? { ...item.toPoint } : null };
    return { id: item.id, x: item.x, y: item.y };
  }
  function translateItem(item, start, dx, dy) {
    if (item.type === 'connector') {
      for (const end of ['from', 'to']) if (!item[`${end}Id`] && start[`${end}Point`]) {
        item[`${end}Point`] = { x: start[`${end}Point`].x + dx, y: start[`${end}Point`].y + dy };
      }
    } else { item.x = start.x + dx; item.y = start.y + dy; }
  }
  function duplicate(source = chosen(), offset = 28) {
    if (!editable()) return;
    if (!source.length) return;
    const members = source;
    const objects = members.filter(e => e.type !== 'connector');
    const explicit = members.filter(e => e.type === 'connector');
    const objectIds = new Set();
    walkTagElements(objects, item => objectIds.add(item.id));
    const available = source === clipboard ? source : state.board.elements;
    const connectors = [...new Map([...explicit, ...available.filter(e => e.type === 'connector'
      && objectIds.has(e.fromId) && objectIds.has(e.toId))].map(e => [e.id, e])).values()];
    const placement = snappedTranslation(movementOrigin([...objects, ...connectors].map(movementSnapshot)), offset, offset);
    const mapping = new Map([...objects, ...connectors].map(e => [e.id, id()]));
    walkTagElements(objects, item => { if (item.id && !mapping.has(item.id)) mapping.set(item.id, id()); });
    const graphMap = new Map();
    walkTagElements(objects, item => { if (item.graphId && !graphMap.has(item.graphId)) graphMap.set(item.graphId, id()); });
    const copies = objects.map(e => ({ ...clone(e), id: mapping.get(e.id), x: e.x + placement.dx, y: e.y + placement.dy,
      locked: false, frameId: mapping.get(e.frameId) || e.frameId || null, parentId: mapping.get(e.parentId), graphId: graphMap.get(e.graphId) }));
    const connections = connectors.map(e => {
      const copy = { ...clone(e), id: mapping.get(e.id), fromId: mapping.get(e.fromId) || e.fromId || null,
        toId: mapping.get(e.toId) || e.toId || null, graphId: graphMap.get(e.graphId), frameId: mapping.get(e.frameId) || e.frameId || null, locked: false };
      for (const end of ['from', 'to']) if (!copy[`${end}Id`] && copy[`${end}Point`]) {
        copy[`${end}Point`].x += placement.dx; copy[`${end}Point`].y += placement.dy;
      }
      return copy;
    });
    function rekey(e) { walkTagElements(e.children, child => {
      child.id = mapping.get(child.id) || id();
      for (const key of ['fromId', 'toId', 'frameId', 'parentId']) if (child[key]) child[key] = mapping.get(child[key]) || child[key];
      if (child.graphId) child.graphId = graphMap.get(child.graphId);
    }); }
    copies.forEach(rekey);
    const duplicates = [...copies, ...connections];
    if (!duplicates.length) return;
    commit(() => {
      duplicates.forEach(item => { item.layerId ||= activeLayer(); state.board.elements.push(item); });
      state.selection = duplicates.map(item => item.id);
      setTool('select');
    });
  }
  function decorate(wrapper,item) {
    if (!isStickyNote(item)) return;
    const tag = tagRecord(item.tag); if (!tag || item.w < 32 || item.h < 25) return;
    const maximum = item.w - 18, letters = Array.from(tag.label);
    const context = document.createElement('canvas').getContext?.('2d'); if (context) context.font = '10px "Segoe UI", Arial, sans-serif';
    const measure = value => context ? context.measureText(value).width : Array.from(value).length * 6;
    let shown = tag.label;
    while (measure(shown) + 14 > maximum && letters.length) { letters.pop(); shown = `${letters.join('')}…`; }
    const width = Math.min(maximum, measure(shown) + 14), y = item.h - 25;
    const group = svg('g', { class: 'note-tag', 'data-tag-id': tag.id, 'aria-label': tag.label });
    const title = svg('title'); title.textContent = tag.label;
    group.append(title, svg('rect', { x: 9, y: Math.max(3, y), width, height: 18, rx: 9, fill: tag.color }));
    const text = svg('text', { x: 16, y: Math.max(3, y) + 13, 'font-family': 'Segoe UI, Arial, sans-serif', 'font-size': 10, fill: tagTextColor(tag.color), 'pointer-events': 'none' });
    text.textContent = shown; group.append(text); wrapper.append(group);
  }
  function draw(wrapper,item) {
    if (item.uml) { api.uml.draw(wrapper, item); return true; }
    if (api.wireframes.owns(item)) { api.wireframes.draw(wrapper, item); return true; }
    const {w,h}=item;
    const rect=(fill='#fff',stroke='#e1e1ea',radius=6)=>wrapper.append(svg('rect',{width:w,height:h,rx:radius,fill,stroke,'stroke-width':item.strokeWidth||1}));
    const txt=(text,x,y,width=w-30,height=35,size=15,color='#414052',bold=false)=>{const g=svg('g',{transform:`translate(${x} ${y})`});addText(g,{text,fill:color,fontSize:size,bold,alignX:'left',alignY:'top'},width,height);wrapper.append(g);};
    if (item.type==='connector') {
      const pts=endpoints(item);if(!pts)return true;const [a,b]=pts;
      const markerId=`tip-${item.id}`, defs=svg('defs'), marker=svg('marker',{id:markerId,viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:7,markerHeight:7,orient:'auto-start-reverse'});marker.append(svg('path',{d:'M1 1L9 5L1 9',fill:'none',stroke:item.stroke||'#9290aa','stroke-width':1.5}));defs.append(marker);wrapper.append(defs);
      const d = connectorPath(item);
      wrapper.append(svg('path',{d,fill:'none',stroke:'transparent','stroke-width':16}));
      wrapper.append(svg('path',{d,fill:'none',stroke:item.stroke||'#9290aa','stroke-width':item.strokeWidth||2,'marker-start':item.startArrow?`url(#${markerId})`:'','marker-end':item.arrow===false?'':`url(#${markerId})`,'stroke-linejoin':'round','stroke-dasharray':item.dashed?'7 5':''}));
      if(item.text){const t=svg('text',{x:(a.x+b.x)/2,y:(a.y+b.y)/2-9,'text-anchor':'middle','font-size':item.fontSize||13,fill:'#6a677f',class:'connection-label'});t.textContent=item.text;wrapper.append(t);}return true;
    }
    if(item.type==='frame'){rect(item.fill||'#fff',item.stroke||'#e3e3ed',3);wrapper.lastElementChild.setAttribute('pointer-events','stroke');wrapper.append(svg('rect',{x:0,y:-43,width:Math.min(w,Math.max(120,(item.text||'Frame').length*10)),height:36,fill:'transparent','pointer-events':'all','data-frame-title':item.id}));txt(item.text||'Frame',0,-43,w,35,17,'#75738a',true);return true;}
    if(item.type==='path') {const pts=item.points||[],sx=w/(item.baseW||w),sy=h/(item.baseH||h);wrapper.append(svg('path',{d:pts.map((p,i)=>`${i?'L':'M'}${p[0]*sx} ${p[1]*sy}`).join(' '),fill:'none',stroke:item.stroke||drawColor,'stroke-width':item.strokeWidth||3,'stroke-linecap':'round','stroke-linejoin':'round',opacity:item.opacity||1}));return true;}
    if(item.type==='edge'){const a=item.reverseX?w:0,b=item.reverseY?h:0;wrapper.append(svg('line',{x1:a,y1:b,x2:w-a,y2:h-b,stroke:'transparent','stroke-width':16}));wrapper.append(svg('line',{x1:a,y1:b,x2:w-a,y2:h-b,stroke:item.stroke||'#555467','stroke-width':item.strokeWidth||2}));if(item.arrow){const angle=Math.atan2(h-2*b,w-2*a),ex=w-a,ey=h-b;wrapper.append(svg('path',{d:`M${ex-13*Math.cos(angle-.45)} ${ey-13*Math.sin(angle-.45)}L${ex} ${ey}L${ex-13*Math.cos(angle+.45)} ${ey-13*Math.sin(angle+.45)}`,fill:'none',stroke:item.stroke||'#555467','stroke-width':item.strokeWidth||2}));}if(item.text)txt(item.text,w/2-70,h/2-36,140,35,14);return true;}
    if(['diamond','triangle','cylinder'].includes(item.type)){
      const attrs={fill:item.fill||'#fff',stroke:item.stroke||'#77758e','stroke-width':item.strokeWidth||1.5};
      if(item.type==='diamond')wrapper.append(svg('polygon',{points:`${w/2},0 ${w},${h/2} ${w/2},${h} 0,${h/2}`,...attrs}));
      if(item.type==='triangle')wrapper.append(svg('polygon',{points:`${w/2},0 ${w},${h} 0,${h}`,...attrs}));
      if(item.type==='cylinder'){wrapper.append(svg('path',{d:`M0 16C0 -5 ${w} -5 ${w} 16V${h-16}C${w} ${h+5} 0 ${h+5} 0 ${h-16}Z`,...attrs}),svg('ellipse',{cx:w/2,cy:16,rx:w/2,ry:16,...attrs}));}
      addText(wrapper,{...item,fill:item.textColor||'#414052'},w,h);return true;
    }
    if(item.type==='image'){rect('#f3f3f8');wrapper.append(svg('image',{href:safeMedia(item.src),width:w,height:h,preserveAspectRatio:'xMidYMid meet'}));return true;}
    if(item.type==='file'||item.type==='embed') {rect();txt(item.type==='file'?'▤  DATEI':'↗  VERKNÜPFTER INHALT',10,10,w-20,32,12,'#9390a4',true);txt(item.text||item.name||'Inhalt',10,48,w-20,70,19,'#444255',true);txt(item.type==='file'?'Doppelklick zum Öffnen':displayHost(item.url),10,h-40,w-20,34,12,'#8f8c9f');return true;}
    if(item.type==='table'){
      const layout = tableLayout(item); rect();
      layout.rows.forEach((row, r) => {
        let x = 0;
        row.lines.forEach((lines, col) => {
          const width = layout.widths[col];
          wrapper.append(svg('rect', { x, y: row.y, width, height: row.height, fill: r === 0 ? tableHeaderFill(item) : '#fff', stroke: '#e0dfea', 'stroke-width': 1, 'data-table-row': r, 'data-table-cell': col }));
          const cell = svg('svg', { x, y: row.y, width, height: row.height, overflow: 'hidden', 'pointer-events': 'none' });
          const text = svg('text', { class: 'object-label', 'data-table-text-row': r, 'data-table-text-cell': col, 'font-family': 'Segoe UI, Arial, sans-serif', 'font-size': layout.fontSize,
            'font-weight': r === 0 || item.bold ? 600 : 400, 'font-style': item.italic ? 'italic' : 'normal', fill: item.textColor || '#625d76', 'xml:space': 'preserve' });
          lines.forEach((line, i) => { const span = svg('tspan', { x: 10, y: layout.fontSize + 7 + i * layout.lineHeight }); span.textContent = line; text.append(span); });
          cell.append(text); wrapper.append(cell); x += width;
        });
      });return true;
    }
    if(item.type==='kanban'){
      rect('#f8f8fc');const columns=item.columns||[],gap=12,cw=(w-gap*(columns.length+1))/Math.max(1,columns.length);
      columns.forEach((col,i)=>{const x=gap+i*(cw+gap);wrapper.append(svg('rect',{x,y:14,width:cw,height:30,rx:4,fill:['#eeebf7','#e8f0ff','#e5f3ed'][i%3]}));txt(`${col.name}   ${(col.cards||[]).length}`,x,15,cw,28,12,'#6a627d',true);(col.cards||[]).forEach((c,j)=>{if(54+j*71+62>h)return;wrapper.append(svg('rect',{x,y:54+j*71,width:cw,height:62,rx:5,fill:'#fff',stroke:'#e8e6f0','data-kanban-card':j,'data-kanban-column':i}));txt(typeof c==='string'?c:c.title,x+1,60+j*71,cw-2,52,12,'#696378');});});return true;
    }
    if(item.type==='task'){rect(item.fill||'#fff');wrapper.append(svg('rect',{x:0,y:0,width:5,height:h,rx:2,fill:item.status==='Erledigt'?'#86c2a9':'#9c8bd5'}));txt((item.status||'Offen').toUpperCase(),13,9,w-25,28,10,'#9b8cb6',true);txt(item.text||'Neue Aufgabe',13,39,w-25,h-78,17,'#565068',true);txt(`${item.assignee||'Nicht zugewiesen'}  ·  ${item.due||'Kein Termin'}`,13,h-34,w-25,28,11,'#9b95a9');return true;}
    if(item.type==='timeline'){rect();const entries=item.entries||[],unit=(w-130)/Math.max(1,item.periods||6);txt(item.text||'Projekt-Zeitleiste',8,8,w-15,34,16,'#5e5972',true);for(let i=0;i<(item.periods||6);i++){txt(`W ${i+1}`,120+i*unit,45,unit,28,11,'#9992aa');wrapper.append(svg('line',{x1:130+i*unit,y1:72,x2:130+i*unit,y2:h-15,stroke:'#eeecf3'}));}entries.forEach((e,i)=>{const y=82+i*44;if(y+30>h)return;txt(e.title,6,y,116,32,12,'#827990');wrapper.append(svg('rect',{x:130+e.start*unit,y,width:Math.max(unit*.4,e.duration*unit-8),height:25,rx:4,fill:['#d6cef3','#c5dcf4','#c7e7d5'][i%3]}));});return true;}
    if(item.type==='document'||item.type==='slide'){rect('#fff','#e2dfec',2);if(item.type==='document'){txt('DOKUMENT',15,12,w-30,30,10,'#aea5bc',true);txt(item.title||'Notizen',15,55,w-30,52,25,'#4e465f',true);txt(item.text||'Doppelklick zum Bearbeiten',15,115,w-30,h-135,item.fontSize||15,'#8a8097');}else{wrapper.append(svg('rect',{width:10,height:h,fill:item.accent||'#b9a5df'}));txt(item.title||'Eine neue Perspektive',w*.08,h*.2,w*.82,h*.3,30,'#524563',true);txt(item.text||'Deine Geschichte beginnt hier.',w*.08,h*.58,w*.8,h*.32,18,'#94879f');}return true;}
    return false;
  }
  function openPanel(name) {
    if (!editable()) return;
    if (name === 'wireframes') {
      const opening = dom.library.hidden;
      closePanel(); if (state.editing) finishTextEdit(true);
      dom.library.hidden = !opening; dom.shapePopover.hidden = true; api.setupLibrary();
      $('#library-button').setAttribute('aria-expanded', String(opening)); $('#library-button').classList.toggle('active', opening); renderSelectionMenu(); return;
    }
    if (name === 'uml') { closePanel(); api.uml.open(chosen().length === 1 && chosen()[0].uml ? chosen()[0] : null); return; }
    if(panel===name && !$('#feature-panel').hidden){closePanel();return;}
    if(state.editing)finishTextEdit(true);
    panel=name; $('#feature-panel').hidden=false;dom.shapePopover.hidden=true;
    const titles={notes:'Haftnotizen',connections:'Linien & Verbindungen',drawing:'Freihand zeichnen',media:'Dateien & Medien',more:'Mehr Möglichkeiten',layers:'Frames & Ebenen',settings:'Board-Einstellungen'};
    $('#feature-title').textContent=titles[name]||'Werkzeuge';$('#feature-eyebrow').hidden=name==='settings';$('#feature-eyebrow').textContent='DEIN CANVAS';renderPanel();
  }
  function closePanel() {panel='';$('#feature-panel').hidden=true;}
  function renderBoardTitle() {
    const heading = $('#feature-title'), board = state.board;
    heading.dataset.boardId = board.id; heading.dataset.boardName = board.name;
    const trigger = el('button', 'board-name-button', board.name);
    trigger.type = 'button'; trigger.title = 'Boardnamen bearbeiten'; trigger.setAttribute('aria-label', 'Boardnamen bearbeiten');
    trigger.onclick = () => {
      const input = el('input', 'feature-field board-name-input'); input.value = board.name; input.maxLength = 80;
      input.setAttribute('aria-label', 'Boardname');
      let finished = false;
      const finish = save => {
        if (finished) return; finished = true;
        const name = input.value.trim().slice(0, 80);
        if (save && name && state.board === board && name !== board.name) {
          board.name = name; markChanged(); render();
        }
        renderBoardTitle();
      };
      input.onblur = () => finish(true);
      input.onkeydown = event => {
        if (!['Enter', 'Escape'].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation(); finish(event.key === 'Enter');
        heading.querySelector('button')?.focus();
      };
      heading.replaceChildren(input); input.focus(); input.select();
    };
    heading.replaceChildren(trigger);
  }
  function renderPanel() {
    const c=content();c.replaceChildren();if(!state.board)return;
    if(panel==='notes') {
      intro('Wähle eine Farbe und ziehe auf der Arbeitsfläche die Größe deiner Notiz auf.');
      c.append(api.createColorPalette([noteColor], color => { noteColor = color; setTool('note'); renderPanel(); }));
      const g=grid();card('1:1','□',()=>{setTool('note');closePanel();},g);card('16:9','▭',()=>{setTool('note-wide');closePanel();},g);
      label('Mehrere Notizen erstellen');const textarea=el('textarea','feature-field');textarea.placeholder='Eine Idee pro Zeile …\nNutzer besser verstehen\nOnboarding vereinfachen';textarea.setAttribute('aria-label','Eine Notiz pro Zeile');c.append(textarea);
      button('Notizen erstellen',()=>{const lines=textarea.value.split('\n').map(t=>t.trim()).filter(Boolean).slice(0,100);if(!lines.length){textarea.focus();return;}const p=center(),cols=Math.min(lines.length,4),step=state.board.settings.snap?gridSize()*Math.ceil(180/gridSize()):180;insert(lines.map((t,i)=>note(t,p.x-cols*90+(i%cols)*step,p.y+Math.floor(i/cols)*step-80)));textarea.value='';toast(`${lines.length} Notizen eingefügt.`);},'wide-button primary-button');
    }
    if(panel==='connections') {
      intro('Pfeile auf dem Canvas aufziehen. Anfang und Ende rasten am nächsten der acht Objekt-Anfasser ein und folgen ihm.');
      button('Pfeil zeichnen',()=>{setTool('arrow');closePanel();},'wide-button primary-button');
      const g=grid();card('Freie Linie','╱',()=>{setTool('line');closePanel();},g);card('Freier Pfeil','↗',()=>{setTool('arrow');closePanel();},g);
      label('Diagrammbibliotheken');for(const [kind,t] of [['flow','Flussdiagramm'],['org','Organigramm'],['architecture','Technische Architektur'],['process','Prozessmodell']])button(t,()=>{addDiagram(kind);closePanel();});
    }
    if(panel==='drawing') {
      intro('Für erste Skizzen, schnelle Markierungen und Gedanken, die noch keine Form haben.');const g=grid();for(const [t,name,icon] of [['pen','Stift','〰'],['highlighter','Textmarker','▰'],['eraser','Radierer','◇']])card(name,icon,()=>setTool(t),g);
      label('Stiftfarbe');c.append(api.createColorPalette([drawColor], value => { drawColor = value; renderPanel(); }));label('Strichstärke');const width=field(drawWidth,'range');width.min=1;width.max=18;width.oninput=()=>{drawWidth=Number(width.value);};
      label('Symbole & Sticker');const emojis=el('div','emoji-grid');['💡','✨','❤️','👍','🎯','🚀','✅','⭐','🔥','👀','📌','🌱','☀️','🎉','🔧'].forEach(emoji=>button(emoji,()=>{setTool(`sticker:${emoji}`);closePanel();},'',emojis));c.append(emojis);
    }
    if(panel==='media') {
      intro('Bilder, Dokumente und Links – alles dort, wo es hingehört. Dateien kannst du auch auf das Board ziehen.');
      button('Dateien hochladen',()=>$('#media-input').click(),'wide-button primary-button');
      c.append(el('p','dialog-note','Bilder, PDF, Text und CSV · maximal 8 MB pro Datei. Bilder werden direkt auf dem Board angezeigt.'));
      label('Weblinks');const url=field('');url.type='url';url.placeholder='https://…';url.setAttribute('aria-label','URL für die Linkkarte');
      button('Linkkarte einfügen',()=>{let parsed;try{parsed=new URL(url.value);if(!['http:','https:'].includes(parsed.protocol))throw 0;}catch{toast('Bitte eine gültige HTTP- oder HTTPS-Adresse eingeben.','error');return;}pendingEmbedUrl=parsed.href;setTool('embed');closePanel();});
      label('Strukturierte Inhalte');const g=grid();card('Dokument','▤',()=>addStructured('document'),g);card('Folie','▣',()=>addStructured('slide'),g);
    }
    if(panel==='more') {
      intro('Gib deinen Ideen Struktur – von der ersten Aufgabe bis zum nächsten Meilenstein.');const g=grid();for(const [kind,title,icon] of [['table','Tabelle','▦'],['kanban','Kanban','▥'],['task','Aufgabenkarte','☑'],['timeline','Zeitleiste','☷'],['document','Dokument','▤'],['slide','Folie','▣']])card(title,icon,()=>addStructured(kind),g);
      button('Frames & Ebenen',()=>openPanel('layers'));button('Linien & Pfeile',()=>openPanel('connections'));button('Mehrere Haftnotizen erstellen',()=>openPanel('notes'));button('Mindmap erstellen',()=>addDiagram('mindmap'));button('Wireframebibliothek',()=>openPanel('wireframes'));button('Tastenkürzel anzeigen',shortcuts);
    }
    if(panel==='layers') renderLayers();
    if(panel==='settings') {
      renderBoardTitle();
      const gridWrap=el('label','blank-check'),hideGrid=el('input');hideGrid.type='checkbox';hideGrid.id='hide-board-grid';hideGrid.checked=state.board.settings.grid==='none';hideGrid.onchange=()=>commit(()=>state.board.settings.grid=hideGrid.checked?'none':'dots');gridWrap.append(hideGrid,document.createTextNode('Punktraster ausblenden'));c.append(gridWrap);
      const wrap=el('label','blank-check'),check=el('input');check.type='checkbox';check.id='snap-board-grid';check.checked=state.board.settings.snap;check.onchange=()=>commit(()=>state.board.settings.snap=check.checked);wrap.append(check,document.createTextNode('Am Raster einrasten'));c.append(wrap);
      c.append(el('h3','panel-subtitle','Aktionen'));
      button('Neues, leeres Board',()=>{closePanel();createBoard();});button('Tastenkürzel',shortcuts);
      const exportButton=button('Board als PNG speichern',()=>api.exportBoardPng());exportButton.dataset.exportBoard='';
      c.append(el('p','dialog-note','Deine Boards werden automatisch in diesem Browser gespeichert. Mit einem JSON-Export sicherst du Inhalte und hochgeladene Dateien.'));
    }
  }
  function renderLayers() {
    const c=content();label('Frames');const frames=state.board.elements.filter(e=>e.type==='frame'),list=el('div','frame-list');
    frames.forEach((f,i)=>{const b=button('',()=>focusFrame(f),'',list);b.append(el('span','',String(i+1).padStart(2,'0')),document.createTextNode(f.text||'Frame'));});
    if(!frames.length)list.append(el('p','panel-intro','Noch keine Frames. Mit F einen Bereich aufziehen.'));c.append(list);
    button('+ Frame erstellen',()=>{setTool('frame');closePanel();});label('Ebenen');
    for(const l of state.board.layers){const row=el('div',`layer-row ${activeLayer()===l.id?'active':''}`),eye=button(l.visible?'◉':'○',()=>commit(()=>{l.visible=!l.visible;state.selection=[];renderLayersRefresh();}),'',row);eye.title=l.visible?'Ebene ausblenden':'Ebene einblenden';eye.setAttribute('aria-label',`${l.name} ${l.visible?'ausblenden':'einblenden'}`);const name=el('input');name.value=l.name;name.setAttribute('aria-label','Ebenenname');name.onchange=()=>commit(()=>{l.name=name.value.trim()||'Ebene';});row.append(name);const pick=button('✓',()=>{currentLayer=l.id;renderPanel();},'',row);pick.title='Aktive Ebene';const lock=button(l.locked?'▣':'♧',()=>commit(()=>{l.locked=!l.locked;renderLayersRefresh();}),'',row);lock.title=l.locked?'Ebene entsperren':'Ebene sperren';lock.setAttribute('aria-label',`${l.name} ${l.locked?'entsperren':'sperren'}`);c.append(row);}
    button('+ Neue Ebene',()=>commit(()=>{const l={id:id(),name:`Ebene ${state.board.layers.length+1}`,visible:true,locked:false};state.board.layers.push(l);currentLayer=l.id;renderLayersRefresh();}));
    if(state.selection.length){label('Ausgewählte Objekte');button('In aktive Ebene verschieben',()=>updateSelected(e=>e.layerId=activeLayer()));button('Objekte entsperren',()=>commit(()=>chosen().forEach(e=>e.locked=false)));}
    label('Objekte');const items=state.board.elements.filter(e=>e.type!=='connector').slice().reverse();for(const item of items.slice(0,150)){const row=el('div','layer-row');const b=button(item.text?.slice(0,25)||({image:'Bild',path:'Zeichnung',table:'Tabelle',kanban:'Kanban'}[item.type]||item.type),()=>{setSelection([item.id]);focusObject(item);},'layer-name',row);b.title='Objekt auswählen';const lock=button(locked(item)?'▣':'♧',()=>commit(()=>{item.locked=!item.locked;renderLayersRefresh();}),'',row);lock.title='Objekt sperren / entsperren';c.append(row);}
  }
  function renderLayersRefresh(){if(panel==='layers')renderPanel();}
  function focusObject(item){const b=bounds(item);state.view.x=dom.workspace.clientWidth/2-(b.x+b.w/2)*state.view.zoom;state.view.y=dom.workspace.clientHeight/2-(b.y+b.h/2)*state.view.zoom;render();markChanged();}
  function focusFrame(f){if(!visible(f))return;state.view.zoom=clamp(Math.min((dom.workspace.clientWidth-180)/f.w,(dom.workspace.clientHeight-190)/f.h),.05,3);state.selection=[];focusObject(f);}
  function focusLink(){const key=new URLSearchParams(location.hash.slice(1)).get('frame');if(!key)return;const f=state.board?.elements.find(e=>e.id===key&&e.type==='frame');if(f)focusFrame(f);}
  function dialog(title,build,save){const d=$('#content-dialog');if(d.open)d.close();$('#content-title').textContent=title;const fields=$('#content-fields');fields.replaceChildren();build(fields);d.onclose=()=>{if(d.returnValue==='save'){try{save();}catch(error){toast(error.message||'Inhalt konnte nicht übernommen werden.','error');}}fields.querySelectorAll('iframe').forEach(n=>n.remove());};d.returnValue='cancel';d.showModal();const first=fields.querySelector('input,textarea');first?.focus();}
  function shortcuts(){dialog('Alles im Griff',c=>{for(const t of ['V · Auswählen     H · Verschieben','N · Haftnotiz     T · Text     S · Formen','P · Stift     L · Pfeil     F · Frame','Leertaste + Ziehen · Fläche verschieben','Alt + Mausrad · Zoom in 5-Prozentpunkt-Schritten','Strg/⌘ + Mausrad · Zoom in 10-Prozentpunkt-Schritten','1 · Alles anzeigen','Strg/⌘ + C / V / D · Kopieren / Einfügen / Duplizieren','Strg/⌘ + G · Gruppieren · mit Shift auflösen','Strg/⌘ + Z · Rückgängig     Entf · Löschen','Tab · Mindmap-Zweig ergänzen','Doppelklick · Inhalt bearbeiten'])c.append(el('p','dialog-note',t));},()=>{});}
  function structuredItem(kind) {
    const item = shape(kind, 0, 0, 1, 1);
    if (kind === 'table') { item.cells = [['Aufgabe', 'Verantwortlich', 'Status'], ['', '', ''], ['', '', '']]; item.fontSize = 15; }
    if (kind === 'kanban') item.columns = [{ name: 'Zu erledigen', cards: [] }, { name: 'In Arbeit', cards: [] }, { name: 'Erledigt', cards: [] }];
    if (kind === 'task') Object.assign(item, { status: 'Offen', assignee: '', due: '' });
    if (kind === 'timeline') Object.assign(item, { text: 'Projekt-Zeitleiste', periods: 6, entries: [] });
    if (kind === 'document') Object.assign(item, { title: '', text: '', fontSize: 16 });
    if (kind === 'slide') Object.assign(item, { title: '', text: '', accent: '#bba4e4' });
    return item;
  }
  function addStructured(kind) {
    setTool(`structured:${kind}`);
    closePanel();
  }
  function addDiagram(kind,position=center(),region=null) {
    if(['kanban','timeline'].includes(kind)){addStructured(kind);return;}
    if (!region) { setTool(`diagram:${kind}`); closePanel(); return; }
    const x=position.x-330,y=position.y-200,gid=id(),nodes=[],links=[];let title='';
    function n(type,dx,dy,w,h,text,color='#fff'){const e=shape(type,x+dx,y+dy,w,h,text,color);e.graphId=gid;e.diagramKind=kind;nodes.push(e);return e;}
    function connect(a,b,text='',side='right',targetSide='left'){b.parentId=a.id;links.push({...link(a,b,text,side,targetSide),graphId:gid});}
    if(kind==='mindmap'){
      title='Mindmap';const root=n('roundRect',0,150,180,90,'Die große Idee','#d8ccf4');root.radius=15;
      ['Menschen','Erlebnis','Möglichkeiten'].forEach((t,i)=>{const a=n('roundRect',270,i*145,170,65,t,['#fff0aa','#cbe6dd','#cbe1fa'][i]);connect(root,a,'','right','left');['Erster Gedanke','Weiterdenken'].forEach((label,j)=>{const b=n('roundRect',540,i*145+j*70-30,170,52,label);connect(a,b);});});
    }else if(kind==='org'){
      title='Unser Team';const root=n('roundRect',240,0,180,75,'Team Lead','#d8ccf4');['Produkt','Design','Engineering'].forEach((t,i)=>{const a=n('roundRect',i*240,160,180,75,t,['#fff0aa','#cbe6dd','#cbe1fa'][i]);connect(root,a,'','bottom','top');});
    }else if(kind==='architecture'){
      title='Technische Architektur';const client=n('roundRect',0,110,150,95,'Web Client','#dce9fc'),gateway=n('roundRect',235,110,155,95,'API Gateway','#e2d9f6'),service=n('roundRect',475,30,160,80,'Application\nService','#d3eee2'),db=n('cylinder',480,210,150,100,'Datenbank','#fff0b8');connect(client,gateway,'HTTPS');connect(gateway,service,'REST');connect(service,db,'SQL','bottom','top');
    }else{
      title=kind==='process'?'Prozessmodell':'Vom Gedanken zur Lösung';const a=n('roundRect',0,95,140,70,kind==='process'?'Ereignis':'Eine Idee','#e1d8f6'),b=n('diamond',220,70,150,120,'Passt sie\nzum Ziel?','#fff0ba'),c=n('roundRect',450,0,175,75,'Prototyp bauen','#cfebdd'),d=n('roundRect',450,190,175,75,'Neu denken','#d8e7fb');connect(a,b);connect(b,c,'Ja');connect(b,d,'Noch nicht');
    }
    const minX=Math.min(...nodes.map(e=>e.x)),minY=Math.min(...nodes.map(e=>e.y)),maxX=Math.max(...nodes.map(e=>e.x+e.w)),maxY=Math.max(...nodes.map(e=>e.y+e.h));
    const f=frame(title,minX-35,minY-40,maxX-minX+70,maxY-minY+80);f.graphId=gid;
    const origin = { x: f.x, y: f.y, w: f.w, h: f.h };
    for (const item of [f, ...nodes]) {
      item.x = region.x + (item.x - origin.x) * region.w / origin.w;
      item.y = region.y + (item.y - origin.y) * region.h / origin.h;
      item.w *= region.w / origin.w;
      item.h *= region.h / origin.h;
      item.layerId = region.layerId;
    }
    Object.assign(f, { x: region.x, y: region.y, w: region.w, h: region.h });
    links.forEach(item => { item.layerId = region.layerId; });
    state.board.elements.push(f, ...links, ...nodes);
    [...links, ...nodes].forEach(item => { item.frameId = f.id; });
    refreshFrameMembership([f]);
    state.selection = [f.id];
  }
  function autoLayout() {
    const first=chosen().find(e=>e.graphId&&e.type!=='connector');const gid=first?.graphId;
    const nodes=state.board.elements.filter(e=>e.graphId===gid&&e.type!=='connector'&&e.type!=='frame');
    if(!gid||!nodes.length){toast('Wähle ein Objekt aus einer Diagrammvorlage aus.');return;}
    commit(()=>{const roots=nodes.filter(e=>!nodes.some(n=>n.id===e.parentId)),start=roots[0]||nodes[0],origin={x:start.x,y:start.y},seen=new Set(),levels=new Map();
      function visit(n,depth){if(seen.has(n.id))return;seen.add(n.id);if(!levels.has(depth))levels.set(depth,[]);levels.get(depth).push(n);nodes.filter(e=>e.parentId===n.id).forEach(e=>visit(e,depth+1));}visit(start,0);nodes.filter(n=>!seen.has(n.id)).forEach(n=>visit(n,0));
      const vertical=first.diagramKind==='org';for(const [depth,list]of levels)list.forEach((n,i)=>{n.x=origin.x+(vertical?i*230-(list.length-1)*115:depth*260);n.y=origin.y+(vertical?depth*180:i*140-(list.length-1)*70);});
      const f=state.board.elements.find(e=>e.type==='frame'&&e.graphId===gid);if(f){const bx=Math.min(...nodes.map(e=>e.x)),by=Math.min(...nodes.map(e=>e.y));f.x=bx-35;f.y=by-40;f.w=Math.max(...nodes.map(e=>e.x+e.w))-bx+70;f.h=Math.max(...nodes.map(e=>e.y+e.h))-by+80;}
    });
  }
  function addBranch(){const source=chosen().find(e=>e.diagramKind==='mindmap'&&e.type!=='frame'&&e.type!=='connector');if(!source)return false;const siblings=state.board.elements.filter(e=>e.parentId===source.id),target={...shape('roundRect',source.x+source.w+95,source.y+siblings.length*85,180,60,'Neuer Gedanke','#fff'),parentId:source.id,graphId:source.graphId,diagramKind:'mindmap'};insert([{...link(source,target),graphId:source.graphId},target]);state.selection=[target.id];render();return true;}
  function begin(event,p) {
    if (!editable()) return false;
    const columnHandle = event.target.closest('[data-table-column]');
    if (columnHandle && state.tool === 'select') {
      const item = state.board.elements.find(entry => entry.id === columnHandle.dataset.tableId);
      const column = Number(columnHandle.dataset.tableColumn);
      if (!item || locked(item) || !Number.isInteger(column) || column < 0 || column >= item.cells[0].length - 1) return true;
      state.gesture = { type: 'table-column', itemId: item.id, column, pointer: localPoint(item, p), widths: tableWidths(item),
        initialGeometry: { x: item.x, y: item.y, w: item.w, h: item.h, rotation: item.rotation },
        initialWidths: item.columnWidths ? [...item.columnWidths] : null, history: false, redoBefore: [...state.redo] };
      dom.canvas.setPointerCapture(event.pointerId); event.preventDefault(); return true;
    }
    const endpoint = event.target.closest('[data-endpoint]')?.dataset.endpoint;
    if (endpoint && chosen()[0]?.type === 'connector') {
      const item = chosen()[0];
      if (locked(item)) return true;
      state.gesture = { type: 'connector-end', itemId: item.id, end: endpoint, initial: clone(item),
        screenStart: screenPoint(event), history: false, redoBefore: [...state.redo] };
      dom.canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      return true;
    }

    const resizeHandle=event.target.closest('[data-handle]')?.dataset.handle;
    if (resizeHandle && chosen().some(item => item.type === 'group')) return true;
    if(resizeHandle && resizeHandle!=='rotate' && state.selection.length>1){
      const items=selectedMembers(selectionRoots(chosen()).filter(e=>!locked(e))), boxes=items.map(bounds);
      if(!items.length)return true;
      const x=Math.min(...boxes.map(e=>e.x)),y=Math.min(...boxes.map(e=>e.y)),w=Math.max(...boxes.map(e=>e.x+e.w))-x,h=Math.max(...boxes.map(e=>e.y+e.h))-y;
      pushHistory();state.gesture={type:'multi-resize',handle:resizeHandle,box:{x,y,w,h},proportional:items.some(e=>e.type==='frame'),initial:items.map(e=>({...clone(e),ratio:fixedAspect(e)}))};dom.canvas.setPointerCapture(event.pointerId);event.preventDefault();return true;
    }

    if(event.target.closest('[data-handle="rotate"]')){const item=chosen()[0];if(!item||locked(item))return true;pushHistory();state.gesture={type:'rotate',itemId:item.id};dom.canvas.setPointerCapture(event.pointerId);event.preventDefault();return true;}
    if (state.tool === 'select') {
      const key = event.target.closest('[data-element-id]')?.dataset.elementId;
      const item = state.board.elements.find(e => e.id === key);
      if (item?.type === 'connector' && !locked(item) && !event.shiftKey && !(state.selection.includes(item.id) && state.selection.length > 1)) {
        state.selection = [item.id];
        state.gesture = { type: 'connector-move', itemId: item.id, initial: clone(item), pointer: p,
          history: false, redoBefore: [...state.redo] };
        dom.canvas.setPointerCapture(event.pointerId); renderSelectionMenu(); render(); event.preventDefault(); return true;
      }
    }
    const card=event.target.closest('[data-kanban-card]');if(card&&state.tool==='select'){const item=state.board.elements.find(e=>e.id===card.closest('[data-element-id]')?.dataset.elementId);if(item?.type==='kanban'&&!locked(item)){state.gesture={type:'kanban-card',itemId:item.id,column:Number(card.dataset.kanbanColumn),card:Number(card.dataset.kanbanCard),pointer:p,current:p};dom.canvas.setPointerCapture(event.pointerId);event.preventDefault();return true;}}
    const tool=state.tool;
    if (tool === 'eraser') {
      state.gesture = { type: 'erase', history: false };
      erase(event);
      dom.canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      return true;
    }
    const drawable = ['text', 'note', 'note-wide', 'pen', 'highlighter', 'line', 'arrow', 'connector', 'frame', 'embed'].includes(tool)
      || ['shape:', 'structured:', 'diagram:', 'template:', 'sticker:', 'wireframe:'].some(prefix => tool.startsWith(prefix));
    if (drawable) {
      let item;
      if (['line', 'arrow', 'connector'].includes(tool)) {
        item = { ...shape('connector', 0, 0, 1, 1), arrow: tool !== 'line', route: 'straight', stroke: drawColor, strokeWidth: drawWidth };
        const target = connectionTarget(p);
        attachEndpoint(item, 'from', p, target);
        attachEndpoint(item, 'to', p, target);
      } else if (tool.startsWith('wireframe:')) {
        item = api.wireframes.create(tool.slice(10)); if (!item) return false;
      } else if (tool.startsWith('structured:')) item = structuredItem(tool.slice(11));
      else if (tool === 'note' || tool === 'note-wide') {
        item = note('', 0, 0);
        if (tool === 'note-wide') item.type = 'note';
      } else if (tool === 'text' || tool.startsWith('sticker:')) {
        item = { ...shape('text', 0, 0, 1, 1, tool.startsWith('sticker:') ? tool.slice(8) : '', '#343347'), stroke: 'none', alignX: 'left', fontSize: tool === 'text' ? 24 : 52 };
        if (tool === 'text') { item.autoHeight = true; item.alignY = 'top'; }
      } else if (tool.startsWith('template:')) {
        const template = templates.find(entry => entry.id === tool.slice(9));
        if (!template) return false;
        item = { id: id(), type: 'group', x: 0, y: 0, w: 1, h: 1, baseW: template.width, baseH: template.height, children: clone(template.children), libraryId: template.id, text: '' };
      } else {
        const type = ['pen', 'highlighter'].includes(tool) ? 'path' : ['line', 'arrow'].includes(tool) ? 'edge'
          : tool.startsWith('shape:') ? tool.slice(6) : tool.startsWith('diagram:') ? 'frame' : tool;
        item = shape(type, 0, 0, 1, 1);
      }
      if (item.type === 'path') Object.assign(item, { points: [[0, 0]], stroke: drawColor, strokeWidth: tool === 'highlighter' ? drawWidth * 6 : drawWidth, opacity: tool === 'highlighter' ? .35 : 1, fill: 'none' });
      if (item.type === 'edge') Object.assign(item, { arrow: tool === 'arrow', stroke: drawColor, strokeWidth: drawWidth });
      if (tool === 'frame') item.text = `Frame ${state.board.elements.filter(e => e.type === 'frame').length + 1}`;
      if (tool === 'embed') Object.assign(item, { url: pendingEmbedUrl, text: displayHost(pendingEmbedUrl) });
      item.equalSides = ['circle', 'square', 'note-square'].includes(item.type);
      Object.assign(item, { x: item.type === 'connector' ? 0 : snap(p.x), y: item.type === 'connector' ? 0 : snap(p.y), w: 1, h: 1, layerId: activeLayer() });
      const historyBefore = { undo: [...state.undo], redo: [...state.redo] };
      pushHistory();
      state.board.elements.push(item);
      state.gesture = { type: 'create', itemId: item.id, start: { x: snap(p.x), y: snap(p.y) }, screenStart: screenPoint(event), tool, points: [[p.x, p.y]], moved: false, historyBefore, selectionBefore: [...state.selection] };
      state.selection = [];
      dom.canvas.setPointerCapture(event.pointerId);
      render();
      event.preventDefault();
      return true;
    }
    return false;
  }
  function erase(event){const p=worldPoint(screenPoint(event));const hit=state.board.elements.slice().reverse().find(e=>e.type==='path'&&visible(e)&&!locked(e)&&p.x>=e.x-10&&p.x<=e.x+e.w+10&&p.y>=e.y-10&&p.y<=e.y+e.h+10);if(hit){if(!state.gesture.history){pushHistory();state.gesture.history=true;}state.board.elements=state.board.elements.filter(e=>e.id!==hit.id);render();}}
  function move(event){
    if (!editable()) return false;
    const g=state.gesture;if(!g||!['create','rotate','erase','kanban-card','multi-resize','connector-end','connector-move','table-column'].includes(g.type))return false;
    const p=worldPoint(screenPoint(event));
    if(g.type==='multi-resize'){
      const b=g.box,east=g.handle.includes('e'),south=g.handle.includes('s'),anchorX=east?b.x:b.x+b.w,anchorY=south?b.y:b.y+b.h;
      let sx=Math.max(.05,Math.abs(snap(p.x)-anchorX)/Math.max(1,b.w)),sy=Math.max(.05,Math.abs(snap(p.y)-anchorY)/Math.max(1,b.h));
      if(g.proportional || event.shiftKey) {
        let scale = Math.max(sx, sy);
        if (state.board.settings.snap) {
          const gcd = (a, c) => c ? gcd(c, a % c) : a;
          const width = Math.round(b.w), height = Math.round(b.h);
          const step = gridSize() / gcd(width, height);
          // Use a common grid step when both dimensions can snap without
          // large jumps; otherwise snap the dominant axis and keep the ratio.
          if (Math.abs(width - b.w) < 1e-7 && Math.abs(height - b.h) < 1e-7 && step <= .25) {
            scale = Math.max(step, Math.round(scale / step) * step);
          } else if (sx >= sy) scale = Math.abs(snap(anchorX + (east ? 1 : -1) * b.w * scale) - anchorX) / b.w;
          else scale = Math.abs(snap(anchorY + (south ? 1 : -1) * b.h * scale) - anchorY) / b.h;
        }
        sx = sy = Math.max(.05, scale);
      }
      for (const start of g.initial) {
        const item = state.board.elements.find(e => e.id === start.id);
        if (!item) continue;
        if (item.type === 'connector') {
          for (const end of ['from', 'to']) if (!start[`${end}Id`] && start[`${end}Point`]) {
            const point = start[`${end}Point`];
            item[`${end}Point`] = { x: anchorX + (point.x - anchorX) * sx, y: anchorY + (point.y - anchorY) * sy };
          }
        } else {
          item.x = anchorX + (start.x - anchorX) * sx; item.y = anchorY + (start.y - anchorY) * sy;
          const scale = Math.min(sx, sy);
          item.w = Math.max(1, start.w * (start.ratio ? scale : sx)); item.h = Math.max(1, start.h * (start.ratio ? scale : sy));
        }
        if (g.proportional && Number.isFinite(start.fontSize)) item.fontSize = start.fontSize * sx;
      }
      render();return true;
    }
    if(g.type==='erase'){erase(event);return true;}if(g.type==='kanban-card'){g.current=p;return true;}
    const item=state.board.elements.find(e=>e.id===g.itemId);if(!item)return true;
    if (g.type === 'table-column') {
      if (locked(item)) return true;
      const delta = localPoint(g.initialGeometry, p).x - g.pointer.x;
      if (!g.history && Math.abs(delta) * state.view.zoom < 3) return true;
      const pair = g.widths[g.column] + g.widths[g.column + 1], min = Math.min(24, pair / 2);
      const width = clamp(g.widths[g.column] + delta, min, pair - min);
      if (!g.history && Math.abs(width - g.widths[g.column]) < .001) return true;
      if (!g.history) { g.undoBefore = [...state.undo]; pushHistory(); g.history = true; }
      item.columnWidths = [...g.widths]; item.columnWidths[g.column] = width; item.columnWidths[g.column + 1] = pair - width;
      render(); event.preventDefault(); return true;
    }
    if (g.type === 'connector-move') {
      const dx = p.x - g.pointer.x, dy = p.y - g.pointer.y;
      if (item.fromId && item.toId || Math.hypot(dx, dy) * state.view.zoom < 3 && !g.history) return true;
      if (!g.history) { g.undoBefore = [...state.undo]; pushHistory(); g.history = true; }
      const initial = movementSnapshot(g.initial), delta = snappedTranslation(movementOrigin([initial]), dx, dy);
      translateItem(item, initial, delta.dx, delta.dy);
      render(); event.preventDefault(); return true;
    }
    if (g.type === 'connector-end') {
      const screen = screenPoint(event);
      if (!g.history && Math.hypot(screen.x - g.screenStart.x, screen.y - g.screenStart.y) < 3) return true;
      if (!g.history) { g.undoBefore = [...state.undo]; pushHistory(); g.history = true; }
      attachEndpoint(item, g.end, p, connectionTarget(p, item.id));
      render(); event.preventDefault(); return true;
    }
    if(g.type==='rotate'){item.rotation=Math.round(Math.atan2(p.y-item.y-item.h/2,p.x-item.x-item.w/2)*180/Math.PI+90);if(event.shiftKey)item.rotation=Math.round(item.rotation/15)*15;}
    if(g.type==='create'){
      const screen = screenPoint(event);
      g.moved ||= Math.hypot(screen.x - g.screenStart.x, screen.y - g.screenStart.y) >= 4;
      if (item.type === 'connector') attachEndpoint(item, 'to', p, connectionTarget(p, item.id));
      else if(item.type==='path'){g.points.push([p.x,p.y]);const xs=g.points.map(v=>v[0]),ys=g.points.map(v=>v[1]);item.x=Math.min(...xs);item.y=Math.min(...ys);item.w=item.baseW=Math.max(1,Math.max(...xs)-item.x);item.h=item.baseH=Math.max(1,Math.max(...ys)-item.y);item.points=g.points.map(v=>[v[0]-item.x,v[1]-item.y]);}
      else {
        let dx=snap(p.x)-g.start.x,dy=snap(p.y)-g.start.y;
        const frame169=item.type==='frame'&&event.altKey;
        const ratio=frame169?16/9:fixedAspect(item);
        if(ratio){const height=Math.max(frame169?1:0,Math.abs(dy),Math.abs(dx)/ratio);dx=Math.sign(dx||1)*height*ratio;dy=Math.sign(dy||1)*height;}
        else if(item.equalSides||event.shiftKey){const size=Math.max(Math.abs(dx),Math.abs(dy));dx=Math.sign(dx||1)*size;dy=Math.sign(dy||1)*size;}
        const x=Math.min(g.start.x,g.start.x+dx),y=Math.min(g.start.y,g.start.y+dy);
        item.x=frame169?x:snap(x);item.y=frame169?y:snap(y);
        item.w=Math.max(1,Math.abs(dx));item.h=Math.max(1,Math.abs(dy));item.reverseX=dx<0;item.reverseY=dy<0;
      }
      if (g.tool.startsWith('wireframe:')) { item.w = Math.max(24, item.w); item.h = Math.max(24, item.h); }
    }
    render();event.preventDefault();return true;
  }
  function end(event) {
    const g = state.gesture;
    if (!g || !['create', 'rotate', 'erase', 'kanban-card', 'multi-resize', 'connector-end', 'connector-move', 'table-column'].includes(g.type)) return false;
    let changed = true;
    let editAfterCreation = null;
    if (g.type === 'create') {
      const item = state.board.elements.find(e => e.id === g.itemId);
      const linePoints = item?.type === 'connector' ? endpoints(item) : null;
      const small = linePoints ? Math.hypot(linePoints[1].x - linePoints[0].x, linePoints[1].y - linePoints[0].y) * state.view.zoom < 4 : item?.type === 'edge' ? Math.max(item.w, item.h) * state.view.zoom < 4 : Math.min(item?.w || 0, item?.h || 0) * state.view.zoom < 4;
      const wireframe = g.tool.startsWith('wireframe:');
      const cancelled = event.type === 'pointercancel' || !wireframe && item?.type !== 'path' && (!g.moved || small);
      if (cancelled || !item) {
        state.board.elements = state.board.elements.filter(e => e.id !== g.itemId);
        state.undo = g.historyBefore.undo;
        state.redo = g.historyBefore.redo;
        state.selection = g.selectionBefore;
        api.updateHistoryButtons();
        changed = false;
      } else {
        if (wireframe && !g.moved) { const config = api.wireframes.catalog.find(entry => entry.id === item.wireframeKind); item.w = config.w; item.h = config.h; }
        if (item.type === 'path' && item.points.length === 1) {
          item.points.push([1, 1]);
          item.baseW = item.baseH = item.w = item.h = 1;
        }
        if (item.type === 'path') snapPlacement([item]);
        state.selection = item.type === 'path' ? [] : [item.id];
        if (g.tool.startsWith('diagram:')) {
          state.board.elements = state.board.elements.filter(e => e.id !== item.id);
          addDiagram(g.tool.slice(8), { x: item.x, y: item.y }, item);
        }
        else refreshFrameMembership([item], item.type === 'frame');
        if (!['pen', 'highlighter'].includes(g.tool)) setTool('select');
        if (['text', 'note', 'note-wide'].includes(g.tool) || g.tool.startsWith('shape:')) editAfterCreation = item;
        if (wireframe && api.wireframes.autoEdit(item)) editAfterCreation = item;
      }
    }
    if (g.type === 'connector-end' || g.type === 'connector-move') {
      changed = g.history;
      if (event.type === 'pointercancel') {
        const item = state.board.elements.find(e => e.id === g.itemId);
        if (item) Object.assign(item, g.initial);
        if (g.history) { state.undo = g.undoBefore; state.redo = g.redoBefore; api.updateHistoryButtons(); }
        changed = false;
      }
    }
    if (g.type === 'table-column') {
      const item = state.board.elements.find(entry => entry.id === g.itemId);
      changed = !!item && g.history && tableWidths(item).some((width, index) => Math.abs(width - g.widths[index]) > .001);
      if (event.type === 'pointercancel' || !changed) {
        if (item) { if (g.initialWidths) item.columnWidths = g.initialWidths; else delete item.columnWidths; }
        if (g.history) { state.undo = g.undoBefore; state.redo = g.redoBefore; api.updateHistoryButtons(); }
        changed = false;
      }
    }
    if (g.type === 'kanban-card' && event.type === 'pointerup') {
      const item = state.board.elements.find(e => e.id === g.itemId);
      if (item) {
        const target = clamp(Math.floor((g.current.x - item.x) / (item.w / item.columns.length)), 0, item.columns.length - 1);
        if (target !== g.column) commit(() => {
          const moved = item.columns[g.column].cards.splice(g.card, 1)[0];
          item.columns[target].cards.push(moved);
        });
        else state.selection = [item.id];
      }
    }
    if (changed && g.type !== 'create') {
      const items = g.type === 'multi-resize' ? state.board.elements.filter(item => g.initial.some(start => start.id === item.id)) : state.board.elements.filter(item => item.id === g.itemId);
      refreshFrameMembership(items);
    }
    state.gesture = null;
    if (editAfterCreation && api.wireframes.owns(editAfterCreation)) api.wireframes.edit(editAfterCreation, null, true);
    else if (editAfterCreation) beginTextEdit(editAfterCreation);
    else render();
    if (changed) markChanged();
    return true;
  }
  function touchDown(event){if(event.pointerType!=='touch')return false;touches.set(event.pointerId,screenPoint(event));if(touches.size===2){const [a,b]=[...touches.values()],mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};pinch={distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),zoom:state.view.zoom,world:worldPoint(mid)};state.gesture=null;dom.canvas.setPointerCapture(event.pointerId);event.preventDefault();return true;}return false;}
  function touchMove(event){if(event.pointerType!=='touch'||!touches.has(event.pointerId))return false;touches.set(event.pointerId,screenPoint(event));if(pinch&&touches.size>=2){const [a,b]=[...touches.values()],mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};state.view.zoom=clamp(pinch.zoom*Math.hypot(a.x-b.x,a.y-b.y)/pinch.distance,.05,6);state.view.x=mid.x-pinch.world.x*state.view.zoom;state.view.y=mid.y-pinch.world.y*state.view.zoom;render();event.preventDefault();return true;}return false;}
  function touchEnd(event){touches.delete(event.pointerId);if(pinch&&touches.size<2){pinch=null;state.gesture=null;markChanged();}}
  function localPoint(item, point) {
    if (!point) return { x: item.w / 2, y: item.h / 2 };
    const angle = -(item.rotation || 0) * Math.PI / 180;
    const dx = point.x - item.x - item.w / 2, dy = point.y - item.y - item.h / 2;
    return { x: item.w / 2 + dx * Math.cos(angle) - dy * Math.sin(angle), y: item.h / 2 + dx * Math.sin(angle) + dy * Math.cos(angle) };
  }
  function edit(item, point) {
    if (!editable()) return;
    if (item.type === 'group') return true;
    if (item.uml) { api.uml.open(item); return true; }
    const p = localPoint(item, point);
    if (api.wireframes.owns(item)) return api.wireframes.edit(item, point ? p : null);
    const start = (path, region, fontSize = 16) => {
      beginTextEdit(item, { path, region, fontSize, alignX: 'left', alignY: 'top' });
      return true;
    };
    if (item.type === 'frame') return start(['text'], { x: 0, y: -43, w: item.w, h: 36 }, 17);
    if (item.type === 'connector') {
      const b = bounds(item);
      return start(['text'], { x: b.x + b.w / 2 - 120, y: b.y + b.h / 2 - 35, w: 240, h: 40 }, item.fontSize || 13);
    }
    if (item.type === 'edge') return start(['text'], { x: item.w / 2 - 90, y: item.h / 2 - 36, w: 180, h: 40 }, 14);
    if (item.type === 'table') {
      const layout = tableLayout(item), widths = layout.widths;
      let c = 0, x = 0;
      while (c < widths.length - 1 && p.x >= x + widths[c]) x += widths[c++];
      const found = layout.rows.findIndex(row => p.y < row.y + row.height), r = found < 0 ? layout.rows.length - 1 : found;
      beginTextEdit(item, { path: ['cells', r, c], region: tableCellRegion(item, r, c), fontSize: layout.fontSize, alignX: 'left', alignY: 'top',
        bold: r === 0 || !!item.bold, color: item.textColor || '#625d76', background: r === 0 ? tableHeaderFill(item) : '#fff' });
      return true;
    }
    if (item.type === 'kanban') {
      const gap = 12, cw = (item.w - gap * (item.columns.length + 1)) / item.columns.length;
      const col = clamp(Math.floor((p.x - gap) / (cw + gap)), 0, item.columns.length - 1);
      if (p.y < 50) return start(['columns', col, 'name'], { x: gap + col * (cw + gap), y: 14, w: cw, h: 30 }, 12);
      const index = Math.floor((p.y - 54) / 71);
      const card = item.columns[col].cards[index];
      if (index >= 0 && card !== undefined) return start(typeof card === 'string' ? ['columns', col, 'cards', index] : ['columns', col, 'cards', index, 'title'], { x: gap + col * (cw + gap), y: 54 + index * 71, w: cw, h: 62 }, 12);
      openObjectProperties(item);
      return true;
    }
    if (item.type === 'task') return start(['text'], { x: 13, y: 39, w: item.w - 25, h: Math.max(40, item.h - 78) }, 17);
    if (item.type === 'timeline') {
      const index = Math.floor((p.y - 82) / 44);
      if (p.y >= 82 && item.entries[index]) return start(['entries', index, 'title'], { x: 6, y: 82 + index * 44, w: 116, h: 34 }, 12);
      return start(['text'], { x: 8, y: 8, w: item.w - 15, h: 34 }, 16);
    }
    if (item.type === 'document') return p.y < 110
      ? start(['title'], { x: 15, y: 55, w: item.w - 30, h: 52 }, 25)
      : start(['text'], { x: 15, y: 115, w: item.w - 30, h: Math.max(35, item.h - 135) }, item.fontSize || 15);
    if (item.type === 'slide') return p.y < item.h * .55
      ? start(['title'], { x: item.w * .08, y: item.h * .2, w: item.w * .82, h: item.h * .3 }, 30)
      : start(['text'], { x: item.w * .08, y: item.h * .58, w: item.w * .8, h: item.h * .32 }, 18);
    if (item.type === 'embed' || item.type === 'file') return start(['text'], { x: 10, y: 48, w: item.w - 20, h: 70 }, 19);
    if (item.type === 'image' || item.type === 'path') return true;
    return false;
  }
  function openObjectProperties(item) {
    if (!editable()) return;
    if (item.uml) { api.uml.open(item); return; }
    if (state.editing) finishTextEdit(true);
    setSelection([item.id]);
    state.contextFlyout = 'content';
    renderSelectionMenu();
  }
  function objectProperties(item, c) {
    if (api.wireframes.owns(item)) { api.wireframes.properties(item, c, commit); return; }
    c.append(el('p', 'dialog-note', 'Beschriftungen direkt auf dem Canvas doppelklicken. Änderungen werden sofort übernommen.'));
    const number = (title, value, change, min = 1, max = 100) => {
      label(title, c);
      const input = field(value, 'number', c);
      input.min = min; input.max = max;
      input.disabled = locked(item);
      input.onchange = () => { if (!locked(item)) commit(() => change(clamp(Number(input.value) || min, min, max))); };
      return input;
    };
    if (item.type === 'table') {
      const resize = (rows, cols) => {
        const widths = tableWidths(item), previousColumns = item.cells[0].length;
        item.cells = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, col) => item.cells[r]?.[col] || ''));
        if (cols !== previousColumns) {
          item.columnWidths = Array.from({ length: cols }, (_, col) => widths[col] || item.w / previousColumns);
          item.w = item.columnWidths.reduce((sum, width) => sum + width, 0);
        }
      };
      number('Zeilen', item.cells.length, rows => resize(Math.round(rows), item.cells[0].length), 1, 100);
      number('Spalten', item.cells[0].length, cols => resize(item.cells.length, Math.round(cols)), 1, 20);
      c.append(el('p', 'dialog-note', 'Spaltengrenzen auf dem Canvas ziehen oder Breiten in Pixeln eingeben. Eine direkte Eingabe passt auch die Tabellenbreite an.'));
      tableWidths(item).forEach((width, col) => {
        number(`Breite Spalte ${col + 1} (px)`, Math.round(width), value => {
          item.columnWidths = tableWidths(item); item.columnWidths[col] = value;
          item.w = item.columnWidths.reduce((sum, entry) => sum + entry, 0);
        }, 1, 5000);
      });
      button('Spalten gleichmäßig verteilen', () => { if (!locked(item)) commit(() => { delete item.columnWidths; }); }, 'wide-button', c).disabled = locked(item);
    }
    if (item.type === 'kanban') {
      item.columns.forEach((col, i) => {
        label(col.name || `Spalte ${i + 1}`, c);
        button('+ Karte', () => commit(() => { col.cards.push('Neue Aufgabe'); item.h = Math.max(item.h, 80 + col.cards.length * 71); }), 'wide-button', c);
        if (col.cards.length) button('Letzte Karte entfernen', () => commit(() => col.cards.pop()), 'wide-button', c);
      });
      if (item.columns.length < 12) button('+ Spalte', () => commit(() => item.columns.push({ name: 'Neue Spalte', cards: [] })), 'wide-button', c);
      if (item.columns.length > 1) button('Letzte Spalte entfernen', () => commit(() => item.columns.pop()), 'wide-button', c);
    }
    if (item.type === 'task') {
      label('Status', c);
      const select = el('select', 'feature-field'); select.setAttribute('aria-label', 'Status');
      for (const status of ['Offen', 'In Arbeit', 'Erledigt']) { const o = el('option', '', status); o.value = status; select.append(o); }
      select.value = item.status || 'Offen'; select.onchange = () => updateSelected(e => e.status = select.value); c.append(select);
      label('Verantwortlich', c); const assignee = field(item.assignee || '', 'text', c); assignee.onchange = () => updateSelected(e => e.assignee = assignee.value);
      label('Fällig am', c); const due = field(item.due || '', 'date', c); due.onchange = () => updateSelected(e => e.due = due.value);
    }
    if (item.type === 'timeline') {
      number('Wochen', item.periods || 6, value => item.periods = value, 1, 104);
      item.entries.forEach((entry, i) => {
        label(entry.title || `Aufgabe ${i + 1}`, c);
        number('Startwoche', entry.start + 1, value => entry.start = value - 1, 1, item.periods || 6);
        number('Dauer (Wochen)', entry.duration, value => { entry.duration = value; item.periods = Math.max(item.periods, entry.start + value); }, 1, 52);
      });
      button('+ Aufgabe', () => commit(() => { item.entries.push({ title: 'Neue Aufgabe', start: 0, duration: 1 }); item.h = Math.max(item.h, 100 + item.entries.length * 44); }), 'wide-button', c);
      if (item.entries.length) button('Letzte Aufgabe entfernen', () => commit(() => item.entries.pop()), 'wide-button', c);
    }
    if (item.type === 'slide') {
      label('Akzentfarbe', c); c.append(api.createColorPalette([item.accent || '#bba4e4'], value => updateSelected(e => e.accent = value), locked(item)));
    }
    if (item.type === 'document' || item.type === 'slide') button('Inhalt beschriften', () => edit(item, { x: item.x + item.w / 2, y: item.y + item.h * .8 }), 'wide-button', c);
    if (item.type === 'embed') {
      label('Adresse', c); const input = field(item.url || '', 'url', c);
      input.onchange = () => { const url = safeUrl(input.value); if (url) updateSelected(e => e.url = url); else toast('Bitte eine gültige HTTP- oder HTTPS-Adresse eingeben.', 'error'); };
      const a = el('a', 'wide-button', 'In neuem Tab öffnen'); a.href = safeUrl(item.url); a.target = '_blank'; a.rel = 'noopener noreferrer'; c.append(a);
    }
    if (item.type === 'file') {
      const a = el('a', 'wide-button', 'Datei herunterladen'); a.href = safeFile(item.src); a.download = item.name || 'datei'; c.append(a);
      if (item.mime === 'application/pdf') button('PDF öffnen', () => {
        dialog(item.name || 'PDF', fields => { const iframe = el('iframe'); iframe.src = safeFile(item.src); iframe.title = item.name; iframe.style.cssText = 'width:100%;height:55vh;border:0'; fields.append(iframe); }, () => {});
      }, 'wide-button', c);
    }
  }
  function connectorProperties(item, c) {
    label('Linienfarbe', c);
    const color = field(item.stroke || '#35364d', 'color', c);
    color.onchange = () => updateSelected(e => e.stroke = color.value);
    label('Linienstärke', c);
    const width = field(item.strokeWidth || 2, 'number', c); width.min = .5; width.max = 30; width.step = .5;
    width.onchange = () => updateSelected(e => e.strokeWidth = clamp(Number(width.value) || 2, .5, 30));
    label('Linienführung', c);
    const route = el('select', 'feature-field'); route.setAttribute('aria-label', 'Linienführung');
    for (const [value, text] of [['straight', 'Gerade'], ['elbow', 'Rechtwinklig'], ['curve', 'Kurve']]) {
      const option = el('option', '', text); option.value = value; route.append(option);
    }
    route.value = item.route || 'straight'; route.onchange = () => updateSelected(e => e.route = route.value); c.append(route);
    for (const [key, title] of [['startArrow', 'Pfeilspitze am Anfang'], ['arrow', 'Pfeilspitze am Ende'], ['dashed', 'Gestrichelte Linie']]) {
      const wrap = el('label', 'blank-check'), check = el('input'); check.type = 'checkbox';
      check.checked = key === 'arrow' ? item.arrow !== false : !!item[key];
      check.onchange = () => updateSelected(e => e[key] = check.checked);
      wrap.append(check, document.createTextNode(title)); c.append(wrap);
    }
    button('Beschriftung bearbeiten', () => edit(item), 'wide-button', c);
    c.append(el('p', 'dialog-note', 'Die Endanfasser ziehen, um den Pfeil neu zu verbinden oder einen Endpunkt frei zu platzieren.'));
  }
  function tagProperties(selected, c) {
    if (!selected.every(isStickyNote)) return;
    const permitted = () => editable() && selected.some(item => !locked(item));
    const definitions = state.board.tagDefinitions || [];
    c.append(el('p', 'dialog-note', 'Ein gemeinsamer Tag-Satz für dieses Board. Pro Haftnotiz kann höchstens ein Tag gewählt werden. Änderungen an Label und Farbe gelten für alle zugeordneten Haftnotizen.'));
    label('Tag für die Auswahl', c);
    const select = el('select', 'feature-field'); select.setAttribute('aria-label', 'Tag für die Auswahl');
    const none = el('option', '', 'Kein Tag'); none.value = ''; select.append(none);
    const chosenId = selected[0].tag?.id || '', mixed = selected.some(item => (item.tag?.id || '') !== chosenId);
    if (mixed) { const option = el('option', '', 'Unterschiedliche Tags'); option.value = '__mixed__'; option.disabled = true; select.append(option); }
    for (const tag of definitions) { const option = el('option', '', tag.label); option.value = tag.id; select.append(option); }
    select.value = mixed ? '__mixed__' : chosenId; select.disabled = !permitted();
    select.onchange = () => {
      if (!permitted()) return;
      const tag = state.board.tagDefinitions.find(item => item.id === select.value);
      updateSelected(item => { if (isStickyNote(item)) { if (tag) item.tag = clone(tag); else delete item.tag; } });
    };
    c.append(select);
    const list = el('div', 'tag-library'); c.append(list);
    const changeDefinition = (tagId, key, value) => {
      if (!permitted()) return;
      const tag = state.board.tagDefinitions.find(item => item.id === tagId);
      if (tag && tag[key] !== value) commit(() => { tag[key] = value; });
    };
    definitions.forEach((tag, index) => {
      const row = el('div', 'tag-definition'); row.dataset.tagDefinition = tag.id;
      const heading = el('div', 'tag-definition-heading');
      const preview = el('span', 'tag-preview', tag.label); preview.style.backgroundColor = tag.color; preview.style.color = tagTextColor(tag.color); preview.title = tag.label;
      heading.append(preview);
      const remove = button('', () => {
        if (!permitted()) return;
        commit(() => {
          state.board.tagDefinitions = state.board.tagDefinitions.filter(item => item.id !== tag.id);
          walkTagElements(state.board.elements, item => { if (item.tag?.id === tag.id) delete item.tag; });
        });
      }, 'tag-remove', heading);
      const trash = svg('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'aria-hidden': 'true' });
      trash.append(svg('path', { d: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 10v7m4-7v7' })); remove.append(trash);
      remove.setAttribute('aria-label', `Tag ${tag.label} vom Board löschen`); remove.title = 'Tag vom Board und allen Haftnotizen entfernen'; remove.disabled = !permitted(); row.append(heading);
      const fields = el('div', 'tag-definition-fields');
      const labelWrap = el('div', 'tag-label-field'); label('Label', labelWrap);
      const text = field(tag.label, 'text', labelWrap); text.maxLength = 40; text.dataset.tagLabel = tag.id;
      text.setAttribute('aria-label', `Label von Tag ${index + 1}`); text.disabled = !permitted();
      text.onchange = () => {
        const value = tagLabel(text.value);
        if (!value) { text.value = tag.label; toast('Bitte ein Label für den Tag eingeben.', 'error'); return; }
        changeDefinition(tag.id, 'label', value);
      };
      const colorWrap = el('div', 'tag-color-field'); label('Farbe', colorWrap);
      const picker = el('details', 'tag-color-picker'), trigger = el('summary');
      trigger.setAttribute('aria-label', `Hintergrundfarbe von Tag ${index + 1}`); trigger.setAttribute('aria-disabled', String(!permitted()));
      trigger.style.backgroundColor = tag.color; trigger.style.color = tagTextColor(tag.color); trigger.textContent = '▾';
      trigger.onclick = event => { if (!permitted()) event.preventDefault(); };
      picker.append(trigger, api.createColorPalette([tag.color], value => changeDefinition(tag.id, 'color', value), !permitted()));
      picker.addEventListener('toggle', () => colorWrap.classList.toggle('expanded', picker.open)); colorWrap.append(picker);
      fields.append(labelWrap, colorWrap); row.append(fields); list.append(row);
    });
    if (!definitions.length) list.append(el('p', 'dialog-note', 'Lege einen Tag an. Er steht anschließend allen Haftnotizen dieses Boards zur Verfügung.'));
    const add = button('+ Tag anlegen', () => {
      if (!permitted()) return;
      const tag = { id: id(), label: 'Neuer Tag', color: palette[state.board.tagDefinitions.length % palette.length] };
      commit(() => { state.board.tagDefinitions.push(tag); for (const item of selected) if (!locked(item)) item.tag = clone(tag); });
      const input = $$('[data-tag-label]', dom.contextContent).find(node => node.dataset.tagLabel === tag.id);
      input?.focus(); input?.select?.();
    }, 'wide-button', c);
    add.disabled = !permitted();
  }
  function context(selected) {
    const kind=state.contextFlyout,c=dom.contextContent,first=selected[0];
    if(!['style','arrange','tags','content'].includes(kind))return false;
    dom.contextFlyoutTitle.textContent={style:'Stil & Eigenschaften',arrange:'Ausrichten & Anordnen',tags:'Tags',content:'Inhalt & Eigenschaften'}[kind];
    if (kind === 'content') { objectProperties(first, c); return true; }
    if (kind === 'style' && first.type === 'connector') { dom.contextFlyoutTitle.textContent = 'Pfeil & Linie'; connectorProperties(first, c); return true; }
    if(kind==='style'){
      label('Rahmenfarbe',c);const stroke=field(first.stroke==='none'?'#77758e':first.stroke||'#77758e','color',c);stroke.onchange=()=>updateSelected(e=>e.stroke=stroke.value);
      label('Rahmenstärke',c);const width=field(first.strokeWidth||1.5,'number',c);width.min=0;width.max=30;width.step=.5;width.onchange=()=>updateSelected(e=>{e.strokeWidth=clamp(Number(width.value),0,30);if(!e.strokeWidth)e.stroke='none';});
      label('Drehung (Grad)',c);const angle=field(first.rotation||0,'number',c);angle.onchange=()=>updateSelected(e=>e.rotation=Number(angle.value)%360);
      const row=el('div','feature-row');for(const [prop,text] of [['bold','Fett'],['italic','Kursiv'],['underline','Unterstrichen']]){const b=button(text,()=>updateSelected(e=>e[prop]=!first[prop]),'wide-button',row);b.style.fontWeight=prop==='bold'?700:400;}c.append(row);
      label('Textfarbe',c);const textColor=field(first.textColor||'#343347','color',c);textColor.onchange=()=>updateSelected(e=>{if(e.type==='text')e.fill=textColor.value;else e.textColor=textColor.value;});
      if(first.type==='connector'){label('Linienführung',c);const select=el('select','feature-field');['straight','elbow','curve'].forEach((value,i)=>{const o=el('option','',['Gerade','Rechtwinklig','Kurve'][i]);o.value=value;select.append(o);});select.value=first.route||'straight';select.onchange=()=>updateSelected(e=>e.route=select.value);c.append(select);button('Pfeilspitze umschalten',()=>updateSelected(e=>e.arrow=e.arrow===false),'wide-button',c);button('Beschriftung bearbeiten',()=>edit(first),'wide-button',c);}
      if(first.graphId){button('Automatisch anordnen',autoLayout,'wide-button',c);button('Einheitlichen Stil anwenden',()=>{const gid=first.graphId;commit(()=>state.board.elements.filter(e=>e.graphId===gid&&e.type!=='frame').forEach(e=>{if(e.type==='connector'){e.stroke='#9b91b6';e.strokeWidth=2;}else{e.fill='#eee8f8';e.stroke='#b8a8d1';e.fontSize=18;e.textColor='#57486b';}}));},'wide-button',c);}
    }
    if(kind==='tags') tagProperties(selected,c);
    if(kind==='arrange'){
      const g=el('div','panel-grid');c.append(g);for(const [mode,title] of [['left','Links'],['center','Horizontal mittig'],['right','Rechts'],['top','Oben'],['middle','Vertikal mittig'],['bottom','Unten'],['distributeX','Horizontal verteilen'],['distributeY','Vertikal verteilen']])button(title,()=>align(mode),'wide-button',g);
      button('Automatisch anordnen',autoLayout,'wide-button',c);
    }
    return true;
  }
  function moreContext(c,selected){
    if (selected.length === 1 && selected[0].uml) button('UML bearbeiten',()=>api.uml.open(selected[0]),'wide-button',c);
    button('Kopieren',()=>copySelection(),'wide-button',c);
    const first=selected[0];button(selected.every(locked)?'Entsperren':'Sperren',()=>commit(()=>{const value=!selected.every(locked);selected.forEach(e=>e.locked=value);renderLayersRefresh();}),'wide-button',c);
    if(first.type==='frame')button('Direktlink zum Frame kopieren',()=>copyFrameLink(first),'wide-button',c);
    if(api.wireframes.owns(first)||['table','kanban','timeline','task','document','slide','embed','file'].includes(first.type))button('Inhalt & Eigenschaften',()=>openObjectProperties(first),'wide-button',c);
    const select=el('select','feature-field');state.board.layers.forEach(l=>{const o=el('option','',l.name);o.value=l.id;select.append(o);});select.value=first.layerId||'default';select.onchange=()=>updateSelected(e=>e.layerId=select.value);label('Ebene',c);c.append(select);
  }
  function align(mode){const items=chosen().filter(e=>!locked(e)&&e.type!=='connector');if(items.length<2){toast('Bitte mindestens zwei Objekte auswählen.');return;}const left=Math.min(...items.map(e=>e.x)),top=Math.min(...items.map(e=>e.y)),right=Math.max(...items.map(e=>e.x+e.w)),bottom=Math.max(...items.map(e=>e.y+e.h));
    commit(()=>{if(mode.startsWith('distribute')){if(items.length<3)return;const horizontal=mode==='distributeX',key=horizontal?'x':'y',size=horizontal?'w':'h',sorted=items.slice().sort((a,b)=>a[key]-b[key]),extent=horizontal?right-left:bottom-top,gap=(extent-items.reduce((s,e)=>s+e[size],0))/(items.length-1);let cursor=horizontal?left:top;sorted.forEach(e=>{e[key]=cursor;cursor+=e[size]+gap;});}else items.forEach(e=>{if(mode==='left')e.x=left;if(mode==='center')e.x=(left+right-e.w)/2;if(mode==='right')e.x=right-e.w;if(mode==='top')e.y=top;if(mode==='middle')e.y=(top+bottom-e.h)/2;if(mode==='bottom')e.y=bottom-e.h;});});
  }
  async function copyFrameLink(item){const url=new URL(location.href);url.hash=new URLSearchParams({board:state.board.id,frame:item.id}).toString();try{await navigator.clipboard.writeText(url.href);toast('Frame-Link kopiert. Öffnet dieses lokal gespeicherte Board.');}catch{dialog('Direktlink zum Frame',c=>{const input=field(url.href,'text',c);input.select();c.append(el('p','dialog-note','Dieser Link funktioniert im selben Browserprofil mit dem lokal gespeicherten Board.'));},()=>{});}}
  function safeUrl(url){try{const u=new URL(url);return ['http:','https:'].includes(u.protocol)?u.href:'';}catch{return '';}}
  function displayHost(url){try{return new URL(url).hostname.replace(/^www\./,'');}catch{return 'Verknüpfter Inhalt';}}
  function safeMedia(src){return typeof src==='string'&&/^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[a-z0-9+/=\s]+$/i.test(src)?src:'';}
  function safeFile(src){return typeof src==='string'&&/^data:(application\/pdf|text\/(plain|markdown|csv))(;charset=[a-z0-9-]+)?;base64,[a-z0-9+/=\s]*$/i.test(src)?src:'';}
  async function importMedia(files,position=center()){
    if (!editable()) return;
    const items=[],placementStep=state.board.settings.snap?gridSize()*Math.ceil(30/gridSize()):30;for(const [i,file]of [...files].entries()){
      if(file.size>8*1024*1024){toast(`${file.name}: maximal 8 MB pro Datei.`,'error');continue;}
      try{const src=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
        if(file.type.startsWith('image/')){if(!safeMedia(src)){toast(`${file.name}: PNG, JPEG, GIF, WebP oder AVIF verwenden.`,'error');continue;}const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=src;});const scale=Math.min(1,600/img.naturalWidth,450/img.naturalHeight);items.push({...shape('image',position.x+i*placementStep,position.y+i*placementStep,img.naturalWidth*scale,img.naturalHeight*scale),src,name:file.name});}
        else if(/\.(txt|md|csv)$/i.test(file.name)){const text=await file.text();if(file.name.endsWith('.csv')){const lines=text.trim().split(/\r?\n/).slice(0,30),delimiter=lines[0]?.includes(';')?';':',',cells=lines.map(l=>l.split(delimiter).slice(0,10));const cols=Math.max(...cells.map(r=>r.length));cells.forEach(r=>{while(r.length<cols)r.push('');});items.push({...shape('table',position.x,position.y,Math.max(300,cols*150),cells.length*45),cells});}else items.push({...shape('document',position.x,position.y,420,540,text),title:file.name,fontSize:15});}
        else if(file.type==='application/pdf'||/\.pdf$/i.test(file.name)){const normalized=String(src).replace(/^data:[^;]+;/,'data:application/pdf;');items.push({...shape('file',position.x+i*placementStep,position.y+i*placementStep,300,180,file.name),name:file.name,mime:'application/pdf',src:normalized});}
        else toast(`${file.name}: Dateiformat nicht unterstützt.`,'error');
      }catch{toast(`${file.name} konnte nicht gelesen werden.`,'error');}
    }if(items.length){insert(items);toast(`${items.length} Datei${items.length===1?'':'en'} eingefügt.`);}
  }
  function miniRender(){
    const mini=$('#minimap'),hidden=mini.hasAttribute('hidden');
    $('#minimap-toggle').setAttribute('aria-pressed',String(!hidden));
    if(hidden){minimapBounds=null;return;}
    const items=state.board.elements.filter(e=>visible(e)&&(e.type!=='connector'||endpoints(e))),viewport={x:-state.view.x/state.view.zoom,y:-state.view.y/state.view.zoom,w:dom.workspace.clientWidth/state.view.zoom,h:dom.workspace.clientHeight/state.view.zoom};
    const all=[...items.map(bounds),viewport],minX=Math.min(...all.map(e=>e.x))-35,minY=Math.min(...all.map(e=>e.y))-35,maxX=Math.max(...all.map(e=>e.x+e.w))+35,maxY=Math.max(...all.map(e=>e.y+e.h))+35,scale=Math.min(180/(maxX-minX),100/(maxY-minY)),ox=(200-(maxX-minX)*scale)/2,oy=(120-(maxY-minY)*scale)/2;
    minimapBounds={minX,minY,scale,ox,oy};mini.replaceChildren();for(const item of items){if(item.type==='connector'){const [a,b]=endpoints(item);mini.append(svg('line',{x1:ox+(a.x-minX)*scale,y1:oy+(a.y-minY)*scale,x2:ox+(b.x-minX)*scale,y2:oy+(b.y-minY)*scale,stroke:item.stroke||'#999', 'stroke-width':1}));continue;}const b=bounds(item);mini.append(svg('rect',{x:ox+(b.x-minX)*scale,y:oy+(b.y-minY)*scale,width:Math.max(1,b.w*scale),height:Math.max(1,b.h*scale),rx:1,fill:item.type==='frame'?'#f8f8fc':(item.fill&&item.fill!=='none'?item.fill:'#d7d4e5'),stroke:item.type==='frame'?'#e1deeb':'none','stroke-width':.5}));}
    mini.append(svg('rect',{x:ox+(viewport.x-minX)*scale,y:oy+(viewport.y-minY)*scale,width:viewport.w*scale,height:viewport.h*scale,rx:2,fill:'#4262ff08',stroke:'#9baaff','stroke-width':1}));
  }
  function renderExtras() {
    if (!state.board) return;
    $('#library-button').setAttribute('aria-expanded', String(!dom.library.hidden));
    $('#library-button').classList.toggle('active', !dom.library.hidden);
    renderConnectionHints(); miniRender();
    if (panel === 'layers') {
      const signature = JSON.stringify([state.board.layers, state.board.elements.map(e => [e.id, e.locked, e.text?.slice(0, 25)]), state.selection]);
      if (signature !== renderExtras.last) { renderExtras.last = signature; renderPanel(); }
    }
    if (panel === 'settings') {
      const heading = $('#feature-title');
      if (heading.dataset.boardId !== state.board.id) renderPanel();
      else if (heading.dataset.boardName !== state.board.name) renderBoardTitle();
      $('#hide-board-grid').checked = state.board.settings.grid === 'none';
      $('#snap-board-grid').checked = state.board.settings.snap;
    }
  }

  function present(step=0){const frames=state.board.elements.filter(e=>e.type==='frame'&&visible(e));if(!frames.length){toast('Erstelle zuerst einen Frame (F).');return;}if(presentation===-1){presentationView={...state.view};closePanel();state.selection=[];presentation=0;}else presentation=(presentation+step+frames.length)%frames.length;document.body.classList.add('presenting');$('#presentation-controls').hidden=false;$('#presentation-label').textContent=`${presentation+1} / ${frames.length} · ${frames[presentation].text}`;focusFrame(frames[presentation]);}
  function stopPresentation(){presentation=-1;document.body.classList.remove('presenting');$('#presentation-controls').hidden=true;if(presentationView)state.view={...presentationView};render();markChanged();}
  function copySelection(){clipboard=clone(chosen());const keys=new Set();walkTagElements(clipboard,item=>keys.add(item.id));clipboard.push(...clone(state.board.elements.filter(e=>e.type==='connector'&&!keys.has(e.id)&&keys.has(e.fromId)&&keys.has(e.toId))));if(clipboard.length)toast('Auswahl kopiert. Mit Strg/⌘ + V einfügen.');}
  function key(event){const mod=event.ctrlKey||event.metaKey,k=event.key.toLowerCase();
    if(presentation!==-1){if(k==='escape')stopPresentation();else if(['arrowright','arrowdown',' '].includes(k))present(1);else if(['arrowleft','arrowup'].includes(k))present(-1);else return false;event.preventDefault();return true;}
    if(mod&&k==='c'&&state.selection.length){copySelection();event.preventDefault();return true;}
    if(mod&&k==='a'){state.selection=selectionIds(state.board.elements.filter(e=>visible(e)&&!locked(e)&&e.type!=='connector').map(e=>e.id),true);render();event.preventDefault();return true;}
    if(mod&&k==='v'&&clipboard.length){duplicate(clipboard);event.preventDefault();return true;}
    if(mod&&k==='g'){event.preventDefault();event.shiftKey?ungroupSelected():groupSelected();return true;}
    if(mod&&['b','i','u'].includes(k)){event.preventDefault();if(chosen().some(item=>item.type==='group'))return true;const prop={b:'bold',i:'italic',u:'underline'}[k];updateSelected(e=>e[prop]=!e[prop]);return true;}
    if(!mod&&event.key==='Tab'&&addBranch()){event.preventDefault();return true;}
    if(!mod&&k==='1'){fitContent();event.preventDefault();return true;}
    if(!mod&&k==='escape'){connectFrom=null;if(state.gesture?.type==='create')end({type:'pointercancel'});return false;}
    if(!mod&&['h','t','n','p','f','l'].includes(k)){setTool({h:'hand',t:'text',n:'note',p:'pen',f:'frame',l:'arrow'}[k]);event.preventDefault();return true;}
    if(!mod&&k==='s'){$('#shapes-button').click();return true;}
    if (!mod && ['arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k) && state.selection.length) {
      event.preventDefault();
      const items = selectedMembers(selectionRoots(chosen()).filter(e => !locked(e))), initial = items.map(movementSnapshot);
      const amount = state.board.settings.snap ? gridSize() * (event.shiftKey ? 10 : 1) : event.shiftKey ? 24 : 1;
      const delta = snappedTranslation(movementOrigin(initial), k === 'arrowleft' ? -amount : k === 'arrowright' ? amount : 0,
        k === 'arrowup' ? -amount : k === 'arrowdown' ? amount : 0);
      commit(() => { items.forEach((item, index) => translateItem(item, initial[index], delta.dx, delta.dy)); refreshFrameMembership(items); });
      return true;
    }
    if(!mod&&k==='enter'&&chosen().length===1&&!locked(chosen()[0])){const item=chosen()[0];if(!edit(item))beginTextEdit(item);event.preventDefault();return true;}
    return false;
  }
  function toolChanged(tool) {
    if (['note','note-wide','arrow','line','connector'].includes(tool)) { closePanel(); dom.shapePopover.hidden = true; }
    if (tool !== 'connector') connectFrom = null;
    $$('.tool-button').forEach(button => {
      if (button.dataset.panel === 'wireframes') {
        button.classList.toggle('active', !dom.library.hidden);
        button.setAttribute('aria-expanded', String(!dom.library.hidden));
      } else if (button.dataset.panel) button.classList.toggle('active', ({ notes: ['note','note-wide'], connections: ['connector','line','arrow'], drawing: ['pen','highlighter','eraser'] }[button.dataset.panel] || []).includes(tool));
    });
    $$('.library-card', dom.libraryList).forEach(button => button.classList.toggle('active', tool === `wireframe:${button.dataset.wireframeKind}`));
  }
  function validate(item){
    if (item.type === 'wireframe' || item.wireframeKind !== undefined) api.wireframes.validate(item);
    if (item.uml !== undefined) {
      if (item.type !== 'frame') throw new Error('UML-Diagramme benötigen einen eigenen Frame.');
      api.uml.validate(item.uml);
    }
    for(const k of ['x','y','w','h','rotation','strokeWidth'])if(item[k]!==undefined&&(!Number.isFinite(Number(item[k]))||Math.abs(Number(item[k]))>1e7))throw new Error('Ungültige Objektabmessungen.');
    if(item.type==='connector'){for(const key of ['fromPoint','toPoint'])if(item[key]!==undefined&&(!item[key]||!Number.isFinite(item[key].x)||!Number.isFinite(item[key].y)||Math.abs(item[key].x)>1e7||Math.abs(item[key].y)>1e7))throw new Error('Ungültiger Pfeilendpunkt.');}
    item.rotation=Number(item.rotation)||0;item.strokeWidth=clamp(Number(item.strokeWidth)||1.5,0,30);
    if(item.type==='image'&&!safeMedia(item.src))throw new Error('Das Board enthält ein ungültiges Bild.');
    if(item.type==='file'&&!safeFile(item.src))throw new Error('Das Board enthält eine ungültige Datei.');
    if(item.type==='embed'&&!safeUrl(item.url))throw new Error('Das Board enthält eine ungültige Webadresse.');
    if(item.type==='path'&&(!Array.isArray(item.points)||item.points.length>50000||item.points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite))))throw new Error('Ungültiger Zeichenpfad.');
    if(item.type==='table'&&(!Array.isArray(item.cells)||!item.cells.length||item.cells.length>100||item.cells.some(r=>!Array.isArray(r)||!r.length||r.length>20||r.some(c=>typeof c!=='string'))||item.cells.some(r=>r.length!==item.cells[0].length)))throw new Error('Ungültige Tabelle.');
    if(item.type==='table'&&item.columnWidths!==undefined&&(!Array.isArray(item.columnWidths)||item.columnWidths.length!==item.cells[0].length||item.columnWidths.some(width=>!Number.isFinite(width)||width<=0||width>1e7)))throw new Error('Ungültige Tabellenspaltenbreiten.');
    if(item.type==='table'&&item.headerFill!==undefined&&(typeof item.headerFill!=='string'||!/^(#[\da-f]{3,8}|none|transparent)$/i.test(item.headerFill)))throw new Error('Ungültige Tabellenkopffarbe.');
    if(item.type==='table')item.h=tableLayout(item).height;
    if(item.type==='text'&&item.autoHeight!==undefined&&typeof item.autoHeight!=='boolean')throw new Error('Ungültige automatische Textfeldhöhe.');
    if(item.type==='text'&&item.autoHeight)item.h=textLayout(item).height;
    if(item.type==='kanban'&&(!Array.isArray(item.columns)||!item.columns.length||item.columns.length>12||item.columns.some(c=>typeof c.name!=='string'||!Array.isArray(c.cards)||c.cards.length>100||c.cards.some(card=>typeof card!=='string'))))throw new Error('Ungültiges Kanban.');
    if(item.type==='timeline'&&(!Array.isArray(item.entries)||item.entries.length>100||item.entries.some(e=>typeof e.title!=='string'||!Number.isFinite(e.start)||!Number.isFinite(e.duration)||e.start<0||e.duration<=0)))throw new Error('Ungültige Zeitleiste.');
    if(item.tag!==undefined&&item.tag!==null&&(!isStickyNote(item)||!tagRecord(item.tag)))throw new Error('Ungültiger Tag.');
    if(item.tag)item.tag=tagRecord(item.tag);
    delete item.tags;
    if(item.type==='timeline')item.periods=clamp(Number(item.periods)||6,1,104);
  }
  function validateLayers(layers){if(!Array.isArray(layers)||!layers.length)return [{id:'default',name:'Inhalte',visible:true,locked:false}];if(layers.length>100||layers.some(l=>!l||typeof l.id!=='string'||typeof l.name!=='string'))throw new Error('Ungültige Ebenen.');return layers.map(l=>({id:l.id,name:l.name.slice(0,80),visible:l.visible!==false,locked:!!l.locked}));}
  function seed(board){
    const left=frame('01   Ideen & Chancen',-630,-230,560,500),right=frame('02   Aus Gedanken wird ein Plan',-25,-230,650,500);
    const headline={...shape('text',-640,-395,1100,85,'Gute Ideen brauchen Raum.','#302d43'),fontSize:43,bold:true,alignX:'left',stroke:'none'};
    const subtitle={...shape('text',-637,-305,1000,38,'Entdecken. Verbinden. Gemeinsam weiterdenken.','#96909f'),fontSize:18,alignX:'left',stroke:'none'};
    const notes=[note('Was wäre, wenn\nunser Produkt\neinfacher wäre?',-602,-193,'#fff2b7',153),note('Den Menschen\nin den Mittelpunkt\nstellen.',-425,-193,'#ffdada',153),note('Mehr Zeit für\ndas Wesentliche.',-248,-193,'#dceaff',153),note('Kleine Schritte.\nGroße Wirkung.',-602,-16,'#daf1df',153),note('Raum für die\nverrückten Ideen ✨',-425,-16,'#e0d4ff',153),note('Einfach mal\nausprobieren!',-248,-16,'#ffe2cb',153)];
    board.tagDefinitions = [{id:'tag-question',label:'Wie könnten wir',color:'#ffffff'},{id:'tag-opportunity',label:'Chance',color:'#ffffff'},{id:'tag-quick-win',label:'Quick Win',color:'#ffffff'}];
    notes[0].tag=clone(board.tagDefinitions[0]);notes[2].tag=clone(board.tagDefinitions[1]);notes[3].tag=clone(board.tagDefinitions[2]);
    const gid=id(),a=shape('roundRect',8,-166,135,72,'Eine gute\nIdee','#e6ddf7'),b=shape('diamond',213,-185,144,110,'Mehrwert\nfür Nutzer?','#fff0b8'),c=shape('roundRect',429,-166,155,72,'Prototyp\nbauen','#d0eadd');[a,b,c].forEach(e=>{e.graphId=gid;e.diagramKind='flow';});b.parentId=a.id;c.parentId=b.id;
    const boardKanban={...shape('kanban',8,-25,580,207),columns:[{name:'Als Nächstes',cards:['Interviews planen','Erkenntnisse sammeln']},{name:'In Arbeit',cards:['Ideen visualisieren']},{name:'Geschafft',cards:['Gemeinsames Ziel ✓']}]};
    const caption={...shape('text',-598,187,490,40,'💡  Doppelklick zum Bearbeiten · N für neue Notizen','#a69ba4'),fontSize:12,alignX:'left',stroke:'none'};
    const caption2={...shape('text',12,198,590,40,'Ein gemeinsamer Überblick. Vom ersten Gedanken bis zum nächsten Schritt.','#a69ba4'),fontSize:12,alignX:'left',stroke:'none'};
    board.elements=[left,right,headline,subtitle,...notes,link(a,b),link(b,c,'Ja'),a,b,c,boardKanban,caption,caption2];board.elements.forEach(e=>e.layerId='default');board.demoFit=true;
  }
  function setup(){
    $$('[data-panel]').forEach(b=>b.onclick=()=>openPanel(b.dataset.panel));$('#close-feature').onclick=closePanel;$('#board-options').onclick=()=>openPanel('settings');
    $('#minimap-toggle').onclick=()=>{$('#minimap').toggleAttribute('hidden');miniRender();};
    $('#minimap').addEventListener('pointerdown',event=>{if(!minimapBounds)return;const rect=event.currentTarget.getBoundingClientRect(),p=minimapBounds,x=(event.clientX-rect.left)*200/rect.width,y=(event.clientY-rect.top)*120/rect.height;state.view.x=dom.workspace.clientWidth/2-((x-p.ox)/p.scale+p.minX)*state.view.zoom;state.view.y=dom.workspace.clientHeight/2-((y-p.oy)/p.scale+p.minY)*state.view.zoom;render();markChanged();});
    $('#fullscreen-button').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{toast('Vollbild wird in dieser Vorschau nicht unterstützt.');}};
    $('#media-input').onchange=event=>{importMedia(event.target.files);event.target.value='';};
    dom.workspace.addEventListener('dragover',event=>{if(event.dataTransfer?.types.includes('Files'))event.preventDefault();});dom.workspace.addEventListener('drop',event=>{if(event.dataTransfer?.files.length){event.preventDefault();importMedia(event.dataTransfer.files,worldPoint(screenPoint(event)));}});
    document.addEventListener('paste',event=>{if(api.uml.isOpen()||$('#profile-dialog').open)return;if(/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)||document.activeElement.isContentEditable||$('#content-dialog').open)return;if(event.clipboardData?.files.length){event.preventDefault();importMedia(event.clipboardData.files);}else if(!clipboard.length){const text=event.clipboardData?.getData('text/plain');if(text?.trim()){event.preventDefault();const p=center();insert(note(text.slice(0,5000),p.x-80,p.y-80));}}});
    const toolbar=$('.context-toolbar');for(const [kind,text,glyph]of[['arrange','Ausrichten & Verteilen','☷'],['tags','Tags','♧'],['content','Inhalt & Eigenschaften','▤']]){const b=el('button','context-tool-button',glyph);b.type='button';b.dataset.flyout=kind;b.title=text;b.setAttribute('aria-label',text);toolbar.append(b);}
    $('#present-button').onclick=()=>present();$('#next-frame').onclick=()=>present(1);$('#previous-frame').onclick=()=>present(-1);$('#stop-presentation').onclick=stopPresentation;
    dom.canvas.addEventListener('contextmenu',event=>{event.preventDefault();const key=event.target.closest('[data-element-id]')?.dataset.elementId;if(key){state.selection=[key];state.contextFlyout=null;renderSelectionMenu();}});
    window.addEventListener('hashchange',()=>{const params=new URLSearchParams(location.hash.slice(1));const boardId=params.get('board');if(boardId&&boardId!==state.board?.id){const board=state.boards.find(b=>b.id===boardId);if(board)api.loadBoard(board.id);}focusLink();});
    window.addEventListener('pagehide',()=>{if(state.board)api.saveNow();});
  }
  return { setup, seed, draw, decorate, visible, locked, activeLayer, snap, bounds, moveMembers, duplicate, render:renderExtras, context, moreContext, begin, move, end, touchDown, touchMove, touchEnd, edit, key, toolChanged, closePanel, validate, validateLayers, normalizeBoardTags, validateBoardTags, focusLink, openObjectProperties, connectionAnchors: connectorSides, endpoints, groupPoint, objectAnchor, connectionTarget, connectorSelection, memberSelection, tableSelection, tableWidths, tableHeaderFill, tableLayout, tableCellRegion, textLayout, fitContentHeights, frameAtPoint, selectFrameBackground, selectedFrameAtPoint, frameContains, selectionIds, selectionRoots, initializeFrameMembership, refreshFrameMembership, movementMembers, selectedMembers, movementSnapshot, movementOrigin, snappedTranslation, snapPlacement, gridSettings, gridSize, translateItem, fixedAspect, normalizeNoteFormats, setObjectDimension };
}
