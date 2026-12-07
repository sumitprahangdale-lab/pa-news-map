// PDF layout composer: page size, orientation, margins, title block, 1–4 maps (any view),
// legend placement, north arrow, scale bar, notes, credits, article appendix → PDF (jsPDF).
const d3 = window.d3;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY = 'pa-news-map.layout';
const PAGES = { A4: [210, 297], A3: [297, 420], A2: [420, 594], A5: [148, 210], Letter: [215.9, 279.4], Legal: [215.9, 355.6] };
const FONT_CSS = { helvetica: 'Helvetica, Arial, sans-serif', times: '"Times New Roman", Times, serif', courier: '"Courier New", Courier, monospace' };
const PT = 0.3528; // mm per point

let A = null; // app hooks
let L = null; // layout settings
const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

function defaults() {
  return {
    page: 'A4', orient: 'landscape', margin: 12,
    title: A.S.style.title || 'Protected Area news – India', subtitle: '', author: '', showDate: true, date: '',
    notes: '', credits: 'Data: Protected Area Update (Kalpavriksh). Boundaries: datta07/INDIAN-SHAPEFILES (simplified). Protected-area locations are approximate unless official boundaries were uploaded.',
    count: 1, arrange: 'auto', views: [A.S.view, 'choropleth', 'yeartheme', 'timeline'], useZoom: true, slotTitles: true,
    legend: 'right', northArrow: true, scaleBar: true, frame: true, mapBorder: true, filterLine: true, pageNumbers: true, rule: true,
    font: 'helvetica', titleSize: 20, bodySize: 9, titleColor: '#1f2a24', accent: '#2d6a4f', textScale: 0.85,
    appendix: 'none', dpi: 200,
  };
}
function load() { try { return { ...defaults(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return defaults(); } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(L)); } catch { } }

/* ------------------------------------------------------------------ controls */
const CTRL = [
  ['Page', [['page', 'Paper size', 'select', Object.keys(PAGES)], ['orient', 'Orientation', 'select', ['landscape', 'portrait']], ['margin', 'Margins (mm)', 'range', [5, 30, 1]], ['frame', 'Frame around page', 'check']]],
  ['Title block', [['title', 'Title', 'text'], ['subtitle', 'Subtitle', 'text'], ['author', 'Author / organisation', 'text'], ['showDate', 'Show date', 'check'], ['date', 'Date text (empty = today)', 'text'], ['rule', 'Coloured line under title', 'check']]],
  ['Maps', [['count', 'Maps on the page', 'select', ['1', '2', '3', '4']], ['arrange', 'Arrangement', 'select', ['auto', 'side by side', 'stacked', 'grid']], '__views', ['useZoom', 'Use the area zoomed to on screen', 'check'], ['slotTitles', 'Name above each map', 'check'], ['mapBorder', 'Border around maps', 'check'], ['textScale', 'Map text & symbol size', 'range', [0.5, 2, 0.05]]]],
  ['Map furniture', [['legend', 'Legend', 'select', ['right', 'bottom', 'inside', 'none']], ['northArrow', 'North arrow', 'check'], ['scaleBar', 'Scale bar', 'check']]],
  ['Text & colours', [['font', 'Font', 'select', ['helvetica', 'times', 'courier']], ['titleSize', 'Title size (pt)', 'range', [10, 40, 1]], ['bodySize', 'Text size (pt)', 'range', [6, 14, 0.5]], ['titleColor', 'Title colour', 'color'], ['accent', 'Accent colour', 'color']]],
  ['Notes & credits', [['notes', 'Notes / description', 'area'], ['credits', 'Sources & credits', 'area'], ['filterLine', 'Show active filters', 'check'], ['pageNumbers', 'Page numbers', 'check']]],
  ['Output', [['appendix', 'Article list after the map', 'select', ['none', 'list', 'full']], ['dpi', 'Map resolution (dpi)', 'select', ['150', '200', '300']]]],
];
const LABEL = { none: 'None', list: 'Table: date, headline, PAs, themes', full: 'Table with full article text', right: 'Panel at the right', bottom: 'Panel at the bottom', inside: 'Inside each map', auto: 'Automatic', helvetica: 'Helvetica (sans)', times: 'Times (serif)', courier: 'Courier (mono)' };

function ctl([k, label, type, opt]) {
  const v = L[k];
  if (type === 'check') return `<label class="ctl check"><input type="checkbox" data-k="${k}" ${v ? 'checked' : ''}> ${label}</label>`;
  if (type === 'color') return `<label class="ctl color"><span>${label}</span><input type="color" data-k="${k}" value="${v}"></label>`;
  if (type === 'text') return `<label class="ctl"><span>${label}</span><input data-k="${k}" value="${esc(v)}"></label>`;
  if (type === 'area') return `<label class="ctl"><span>${label}</span><textarea rows="3" data-k="${k}">${esc(v)}</textarea></label>`;
  if (type === 'range') return `<label class="ctl"><span>${label} <output>${v}</output></span><input type="range" data-k="${k}" min="${opt[0]}" max="${opt[1]}" step="${opt[2]}" value="${v}"></label>`;
  if (type === 'select') return `<label class="ctl"><span>${label}</span><select data-k="${k}">${opt.map(o => `<option value="${o}" ${String(o) === String(v) ? 'selected' : ''}>${LABEL[o] || o}</option>`).join('')}</select></label>`;
}
function viewsCtl() {
  const n = +L.count;
  return Array.from({ length: n }, (_, i) => `<label class="ctl"><span>Map ${i + 1}</span><select data-view="${i}">${d3.groups(A.VIEWS, v => v.group).map(([g, vs]) => `<optgroup label="${g}">${vs.map(v => `<option value="${v.id}" ${L.views[i] === v.id ? 'selected' : ''}>${v.name}</option>`).join('')}</optgroup>`).join('')}</select></label>`).join('');
}
function buildControls() {
  $('#layout-controls').innerHTML = CTRL.map(([g, cs], i) => `<details class="group" ${i < 3 ? 'open' : ''}><summary>${g}</summary>${cs.map(c => (c === '__views' ? `<div id="lv-views">${viewsCtl()}</div>` : ctl(c))).join('')}</details>`).join('')
    + `<p class="small muted">Map colours, boundaries and symbols come from the <b>Style</b> tab; filters from the <b>Visualise</b> tab.</p>`;
}
function onInput(e) {
  const el = e.target;
  if (el.dataset.view) { L.views[+el.dataset.view] = el.value; }
  else if (el.dataset.k) {
    const k = el.dataset.k, def = defaults()[k];
    L[k] = el.type === 'checkbox' ? el.checked : typeof def === 'number' ? +el.value : el.value;
    if (el.type === 'range') el.previousElementSibling.querySelector('output').textContent = el.value;
    if (k === 'count') $('#lv-views').innerHTML = viewsCtl();
  }
  save(); schedule();
}

/* ------------------------------------------------------------------ text helpers */
const WIN = '–—‘’“”•…€™ŠšŽžŒœŸ†‡‰ƒˆ˜‹›';
const clean = s => String(s ?? '').replace(/↔/g, '<->').replace(/→/g, '->').replace(/₹/g, 'Rs.').replace(/[^\x00-\xFF]/g, c => (WIN.includes(c) ? c : '?'));
let measurer = null;
function measure() { if (!measurer) measurer = new window.jspdf.jsPDF({ unit: 'mm' }); return measurer; }
function wrap(text, font, style, pt, width) {
  if (!text) return [];
  const d = measure(); d.setFont(font, style); d.setFontSize(pt);
  return String(text).split('\n').flatMap(par => d.splitTextToSize(clean(par), width));
}
function filterSummary() {
  const F = A.S.filters, parts = [];
  if (A.S.dataset === 'dump') parts.push('dataset: dump');
  if (F.from || F.to) parts.push(`years ${F.from || '…'}–${F.to || '…'}`);
  if (F.themes.size) parts.push('themes: ' + [...F.themes].map(t => A.themeById(t).label).join(', '));
  if (F.collection) parts.push('collection: ' + F.collection);
  if (F.type) parts.push('PA type: ' + F.type);
  if (F.q) parts.push(`text contains "${F.q}"`);
  const D = A.getD();
  return `${D.articles.length} of ${D.articlesAll.length} articles${parts.length ? ' · Filters: ' + parts.join(' · ') : ' · no filters'}`;
}

/* ------------------------------------------------------------------ geometry */
function computeLayout() {
  let [pw, ph] = PAGES[L.page]; if (L.orient === 'landscape') [pw, ph] = [ph, pw];
  const m = +L.margin, W = pw - 2 * m, font = L.font, ts = +L.titleSize, bs = +L.bodySize;
  const lh = pt => pt * PT * 1.22;
  const items = []; let y = m + (L.frame ? 3 : 0);
  const inner = L.frame ? 3 : 0, x0 = m + inner, cw = W - 2 * inner;
  // header
  const tl = wrap(L.title, font, 'bold', ts, cw);
  tl.forEach(t => { y += lh(ts) * 0.82; items.push({ t: 'text', x: x0, y, s: t, pt: ts, bold: true, color: L.titleColor }); y += lh(ts) * 0.18; });
  if (L.subtitle) wrap(L.subtitle, font, 'normal', bs + 3, cw).forEach(t => { y += lh(bs + 3); items.push({ t: 'text', x: x0, y: y - lh(bs + 3) * 0.22, s: t, pt: bs + 3, color: '#444444' }); });
  const meta = [L.author, L.showDate ? (L.date || today()) : ''].filter(Boolean).join('  ·  ');
  if (meta) { y += lh(bs); items.push({ t: 'text', x: x0, y: y - lh(bs) * 0.22, s: meta, pt: bs, color: '#666666' }); }
  y += 2.5;
  if (L.rule) { items.push({ t: 'line', x1: x0, x2: x0 + cw, y, color: L.accent, w: 0.8 }); y += 3; }
  // footer (measured from the bottom up)
  let fy = ph - m - inner - 1;
  const foot = [];
  if (L.pageNumbers) foot.push({ s: '{page}', pt: bs - 1, color: '#888888', align: 'right' });
  wrap(L.credits, font, 'normal', bs - 1.5, cw).reverse().forEach(s => foot.push({ s, pt: bs - 1.5, color: '#777777' }));
  if (L.filterLine) wrap(filterSummary(), font, 'italic', bs - 1, cw).reverse().forEach(s => foot.push({ s, pt: bs - 1, color: '#666666', style: 'italic' }));
  if (L.notes) { foot.push({ gap: 1.5 }); wrap(L.notes, font, 'normal', bs, cw).reverse().forEach(s => foot.push({ s, pt: bs, color: '#222222' })); }
  for (const f of foot) { if (f.gap) { fy -= f.gap; continue; } if (f.align === 'right') { items.push({ t: 'text', x: x0 + cw, y: fy, s: f.s, pt: f.pt, color: f.color, align: 'right' }); continue; } items.push({ t: 'text', x: x0, y: fy, s: f.s, pt: f.pt, color: f.color, style: f.style }); fy -= lh(f.pt); }
  const contentBottom = fy - 3;
  // legend panel
  let area = { x: x0, y, w: cw, h: contentBottom - y }, legendBox = null;
  if (L.legend === 'right') { const lw = Math.min(70, Math.max(48, cw * 0.2)); legendBox = { x: x0 + cw - lw, y, w: lw, h: area.h }; area.w -= lw + 5; }
  if (L.legend === 'bottom') { const lhh = Math.min(48, Math.max(30, area.h * 0.22)); legendBox = { x: x0, y: contentBottom - lhh, w: cw, h: lhh }; area.h -= lhh + 4; }
  // map slots
  const n = +L.count, gap = 5;
  let cols = 1, rows = 1;
  const arr = L.arrange === 'auto' ? (n === 1 ? 'one' : n === 4 ? 'grid' : area.w >= area.h ? 'side by side' : 'stacked') : L.arrange;
  if (n > 1) { if (arr === 'side by side') { cols = n; rows = 1; } else if (arr === 'stacked') { cols = 1; rows = n; } else { cols = 2; rows = Math.ceil(n / 2); } }
  const sw = (area.w - gap * (cols - 1)) / cols, sh = (area.h - gap * (rows - 1)) / rows;
  const titleH = L.slotTitles ? lh(bs + 1) + 1.5 : 0;
  const slots = Array.from({ length: n }, (_, i) => {
    const c = i % cols, r = Math.floor(i / cols), sx = area.x + c * (sw + gap), sy = area.y + r * (sh + gap);
    return { i, view: L.views[i] || 'thematic', title: { x: sx, y: sy + lh(bs + 1) * 0.8 }, x: sx, y: sy + titleH, w: sw, h: sh - titleH };
  });
  return { pw, ph, m, items, slots, legendBox, frame: L.frame ? { x: m, y: m, w: W, h: ph - 2 * m } : null };
}

/* ------------------------------------------------------------------ map rendering */
const PX_PER_MM = 96 / 25.4;
function renderSlots(lay) {
  const pxmm = PX_PER_MM / (+L.textScale || 1);
  return lay.slots.map(s => {
    let W = Math.max(120, Math.round(s.w * pxmm)), H = Math.max(100, Math.round(s.h * pxmm));
    // charts (timeline, matrices, networks, tile maps) need room for their labels: draw them
    // larger and let the PDF scale them down, keeping the shape of the slot
    const view = A.VIEWS.find(v => v.id === s.view), geo = view?.geo && s.view !== 'multiples';
    let up = 1;
    if (!geo) { up = Math.max(1, 720 / W, 460 / H); W = Math.round(W * up); H = Math.round(H * up); }
    const r = A.drawMapInto({ viewId: s.view, W, H, useZoom: L.useZoom && s.i === 0, legend: L.legend === 'inside' ? 'inside' : L.legend === 'none' ? 'none' : 'outside', styleOver: { legendPos: A.S.style.legendPos } });
    return { ...r, W, H, pxmm: pxmm * up, lpxmm: pxmm, kmPerMm: r.kmPerPx ? r.kmPerPx * pxmm : null };
  });
}
function niceScale(kmPerMm, maxMm) {
  const target = kmPerMm * maxMm, p = Math.pow(10, Math.floor(Math.log10(target)));
  const nice = [5, 2, 1].map(f => f * p).find(v => v <= target) || p;
  return { km: nice, mm: nice / kmPerMm };
}
// legend panel: stack the legends of all maps, scaled to fit
function legendPlacement(lay, maps) {
  const b = lay.legendBox; if (!b) return [];
  const leg = maps.map((m, i) => ({ m, i })).filter(o => o.m.legendSvg);
  if (!leg.length) return [];
  const multi = leg.length > 1, head = multi && L.slotTitles ? 5 : 0;
  if (L.legend === 'right') {
    const total = d3.sum(leg, o => o.m.legendH / o.m.lpxmm), fixed = leg.length * (head + 3);
    const k = Math.min(1, (b.h - fixed) / total, ...leg.map(o => b.w / (o.m.legendW / o.m.lpxmm)));
    let y = b.y; return leg.map(o => { const w = (o.m.legendW / o.m.lpxmm) * k, h = (o.m.legendH / o.m.lpxmm) * k; const r = { ...o, x: b.x, y: y + head, w, h, label: multi ? `Map ${o.i + 1}` : '', ly: y + 3.5 }; y += h + head + 3; return r; });
  }
  const colW = (b.w - 4 * (leg.length - 1)) / leg.length;
  const k = Math.min(1, ...leg.map(o => colW / (o.m.legendW / o.m.lpxmm)), ...leg.map(o => (b.h - head) / (o.m.legendH / o.m.lpxmm)));
  return leg.map((o, j) => ({ ...o, x: b.x + j * (colW + 4), y: b.y + head, w: (o.m.legendW / o.m.lpxmm) * k, h: (o.m.legendH / o.m.lpxmm) * k, label: multi ? `Map ${o.i + 1}` : '', ly: b.y + 3.5 }));
}

/* ------------------------------------------------------------------ preview */
let timer = null, lastMaps = null;
function schedule() { clearTimeout(timer); timer = setTimeout(preview, 220); }
function svgUrl(s) { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s); }
function preview() {
  const lay = computeLayout(), maps = renderSlots(lay); lastMaps = maps;
  const wrapEl = document.querySelector('.layout-stage');
  const k = Math.min((wrapEl.clientWidth - 40) / lay.pw, (wrapEl.clientHeight - 60) / lay.ph);
  const P = $('#layout-preview'); P.style.width = lay.pw * k + 'px'; P.style.height = lay.ph * k + 'px';
  const fam = FONT_CSS[L.font], h = [];
  const txt = (x, y, s, pt, o = {}) => h.push(`<div class="pv" style="left:${x * k}px;top:${(y - pt * PT * 0.78) * k}px;font:${o.style === 'italic' ? 'italic ' : ''}${o.bold ? '700 ' : ''}${pt * PT * k}px/1 ${fam};color:${o.color || '#222'};${o.align === 'right' ? 'transform:translateX(-100%)' : ''}">${esc(s)}</div>`);
  if (lay.frame) h.push(`<svg style="left:0;top:0" width="${lay.pw * k}" height="${lay.ph * k}"><rect x="${lay.frame.x * k}" y="${lay.frame.y * k}" width="${lay.frame.w * k}" height="${lay.frame.h * k}" fill="none" stroke="#333" stroke-width="${Math.max(0.6, 0.35 * k)}"/></svg>`);
  for (const it of lay.items) {
    if (it.t === 'text') txt(it.x, it.y, it.s.replace('{page}', 'Page 1 of 1'), it.pt, it);
    else h.push(`<svg style="left:0;top:0" width="${lay.pw * k}" height="${lay.ph * k}"><line x1="${it.x1 * k}" x2="${it.x2 * k}" y1="${it.y * k}" y2="${it.y * k}" stroke="${it.color}" stroke-width="${it.w * k}"/></svg>`);
  }
  lay.slots.forEach((s, i) => {
    const m = maps[i];
    if (L.slotTitles) txt(s.title.x, s.title.y, `${L.count > 1 ? i + 1 + '. ' : ''}${m.name}`, +L.bodySize + 1, { bold: true });
    h.push(`<img src="${svgUrl(m.svg)}" style="left:${s.x * k}px;top:${s.y * k}px;width:${s.w * k}px;height:${s.h * k}px;${L.mapBorder ? 'outline:1px solid #888;' : ''}">`);
    h.push(furnitureSvg(s, m, k));
  });
  for (const lg of legendPlacement(lay, maps)) {
    if (lg.label) txt(lg.x, lg.ly, lg.label, +L.bodySize, { bold: true });
    h.push(`<img src="${svgUrl(lg.m.legendSvg)}" style="left:${lg.x * k}px;top:${lg.y * k}px;width:${lg.w * k}px;height:${lg.h * k}px">`);
  }
  P.innerHTML = h.join('');
  const D = A.getD();
  $('#layout-note').textContent = `${lay.pw} × ${lay.ph} mm · ${L.count} map${L.count > 1 ? 's' : ''} · ${D.articles.length} articles${L.appendix !== 'none' ? ' · article table on the following page(s)' : ''}`;
}
function furnitureSvg(s, m, k) {
  if (!m.geo) return '';
  const parts = [];
  if (L.northArrow) {
    const cx = s.x + s.w - 8, cy = s.y + 9;
    parts.push(`<path d="M${cx * k},${(cy - 5) * k} L${(cx + 3) * k},${(cy + 3) * k} L${cx * k},${(cy + 1.5) * k} L${(cx - 3) * k},${(cy + 3) * k}Z" fill="#222"/><text x="${cx * k}" y="${(cy - 6.2) * k}" text-anchor="middle" font-family="${FONT_CSS[L.font]}" font-weight="700" font-size="${3.2 * k}">N</text>`);
  }
  if (L.scaleBar && m.kmPerMm) {
    const sb = niceScale(m.kmPerMm, Math.min(45, s.w * 0.28)), x = s.x + s.w - 6 - sb.mm, y = s.y + s.h - 7;
    for (let i = 0; i < 4; i++) parts.push(`<rect x="${(x + (i * sb.mm) / 4) * k}" y="${y * k}" width="${(sb.mm / 4) * k}" height="${1.4 * k}" fill="${i % 2 ? '#fff' : '#222'}" stroke="#222" stroke-width="${0.2 * k}"/>`);
    [[0, '0'], [sb.mm / 2, fmtKm(sb.km / 2)], [sb.mm, fmtKm(sb.km) + ' km']].forEach(([dx, t]) => parts.push(`<text x="${(x + dx) * k}" y="${(y + 4.2) * k}" text-anchor="middle" font-family="${FONT_CSS[L.font]}" font-size="${2.6 * k}" paint-order="stroke" stroke="#fff" stroke-width="${0.6 * k}">${t}</text>`));
  }
  return `<svg style="left:0;top:0;overflow:visible" width="1" height="1">${parts.join('')}</svg>`;
}
const fmtKm = v => d3.format('~r')(v);

/* ------------------------------------------------------------------ PDF */
function rasterize(svgStr, wMm, hMm, dpi, transparent) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = Math.round((wMm / 25.4) * dpi); c.height = Math.round((hMm / 25.4) * dpi);
      const g = c.getContext('2d'); if (!transparent) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
      g.drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/png'));
    };
    img.onerror = () => rej(new Error('Could not render a map image'));
    img.src = svgUrl(svgStr);
  });
}
const rgb = hex => { const c = d3.rgb(hex); return [c.r, c.g, c.b]; };
async function exportPDF() {
  const btn = $('#layout-pdf'); btn.disabled = true; $('#layout-status').textContent = 'Building PDF…';
  try {
    const { jsPDF } = window.jspdf;
    const lay = computeLayout(), maps = lastMaps && lastMaps.length === lay.slots.length ? lastMaps : renderSlots(lay);
    const doc = new jsPDF({ orientation: L.orient, unit: 'mm', format: L.page.toLowerCase() === 'letter' || L.page === 'Legal' ? L.page.toLowerCase() : L.page.toLowerCase() });
    doc.setProperties({ title: clean(L.title), author: clean(L.author), creator: 'Protected Area News Map' });
    const dpi = +L.dpi, font = L.font;
    const text = (s, x, y, pt, o = {}) => { doc.setFont(font, o.bold ? 'bold' : o.style || 'normal'); doc.setFontSize(pt); doc.setTextColor(...rgb(o.color || '#222222')); doc.text(clean(s), x, y, { align: o.align || 'left', baseline: 'alphabetic' }); };
    const drawPageChrome = () => {
      if (lay.frame) { doc.setDrawColor(51); doc.setLineWidth(0.35); doc.rect(lay.frame.x, lay.frame.y, lay.frame.w, lay.frame.h); }
    };
    drawPageChrome();
    const pageNumItems = [];
    for (const it of lay.items) {
      if (it.t === 'line') { doc.setDrawColor(...rgb(it.color)); doc.setLineWidth(it.w); doc.line(it.x1, it.y, it.x2, it.y); continue; }
      if (it.s === '{page}') { pageNumItems.push(it); continue; }
      text(it.s, it.x, it.y, it.pt, it);
    }
    for (const [i, s] of lay.slots.entries()) {
      const m = maps[i];
      $('#layout-status').textContent = `Rendering map ${i + 1} of ${lay.slots.length}…`;
      if (L.slotTitles) text(`${L.count > 1 ? i + 1 + '. ' : ''}${m.name}`, s.title.x, s.title.y, +L.bodySize + 1, { bold: true });
      doc.addImage(await rasterize(m.svg, s.w, s.h, dpi), 'PNG', s.x, s.y, s.w, s.h, undefined, 'FAST');
      if (L.mapBorder) { doc.setDrawColor(136); doc.setLineWidth(0.25); doc.rect(s.x, s.y, s.w, s.h); }
      if (m.geo && L.northArrow) {
        const cx = s.x + s.w - 8, cy = s.y + 9; doc.setFillColor(34, 34, 34);
        doc.triangle(cx, cy - 5, cx + 3, cy + 3, cx, cy + 1.5, 'F'); doc.triangle(cx, cy - 5, cx - 3, cy + 3, cx, cy + 1.5, 'F');
        text('N', cx, cy - 6.2, 9, { bold: true, align: 'center' });
      }
      if (m.geo && L.scaleBar && m.kmPerMm) {
        const sb = niceScale(m.kmPerMm, Math.min(45, s.w * 0.28)), x = s.x + s.w - 6 - sb.mm, y = s.y + s.h - 7;
        doc.setDrawColor(34); doc.setLineWidth(0.2);
        for (let q = 0; q < 4; q++) { doc.setFillColor(...(q % 2 ? [255, 255, 255] : [34, 34, 34])); doc.rect(x + (q * sb.mm) / 4, y, sb.mm / 4, 1.4, 'FD'); }
        [[0, '0'], [sb.mm / 2, fmtKm(sb.km / 2)], [sb.mm, fmtKm(sb.km) + ' km']].forEach(([dx, t]) => text(t, x + dx, y + 4.2, 7, { align: 'center' }));
      }
    }
    for (const lg of legendPlacement(lay, maps)) {
      if (lg.label) text(lg.label, lg.x, lg.ly, +L.bodySize, { bold: true });
      doc.addImage(await rasterize(lg.m.legendSvg, lg.w, lg.h, dpi, true), 'PNG', lg.x, lg.y, lg.w, lg.h, undefined, 'FAST');
    }
    // appendix: article table
    if (L.appendix !== 'none' && doc.autoTable) {
      const D = A.getD();
      const arts = [...D.articles].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
      const head = [['Date', 'Issue', 'Headline', 'Protected areas', 'Themes', ...(L.appendix === 'full' ? ['Text'] : [])]];
      const body = arts.map(a => [a.published_raw || a.date || '', a.issue || '', a.headline, a.paIds.map(id => D.paById.get(id)?.name).filter(Boolean).join(', '), a.themes.map(t => A.themeById(t).label).join(', '), ...(L.appendix === 'full' ? [a.description] : [])].map(clean));
      doc.addPage(L.page.toLowerCase(), L.orient); drawPageChrome();
      text(`Articles (${arts.length})`, lay.m + 3, lay.m + 10, +L.bodySize + 5, { bold: true, color: L.titleColor });
      doc.autoTable({
        head, body, startY: lay.m + 14, margin: { left: lay.m + 3, right: lay.m + 3, top: lay.m + 6, bottom: lay.m + 8 },
        styles: { font, fontSize: Math.max(6, +L.bodySize - 1.5), cellPadding: 1.4, overflow: 'linebreak', valign: 'top' },
        headStyles: { fillColor: rgb(L.accent), textColor: 255 }, alternateRowStyles: { fillColor: [246, 247, 245] },
        columnStyles: L.appendix === 'full' ? { 0: { cellWidth: 16 }, 1: { cellWidth: 11 }, 2: { cellWidth: 40 }, 3: { cellWidth: 36 }, 4: { cellWidth: 30 } } : { 0: { cellWidth: 18 }, 1: { cellWidth: 12 } },
        didDrawPage: () => drawPageChrome(),
      });
    }
    const pages = doc.getNumberOfPages();
    if (L.pageNumbers) for (let p = 1; p <= pages; p++) { doc.setPage(p); const it = pageNumItems[0] || { x: lay.pw - lay.m - 3, y: lay.ph - lay.m - 4, pt: 8, color: '#888888' }; text(`Page ${p} of ${pages}`, it.x, it.y, it.pt, { color: it.color, align: 'right' }); }
    const name = (clean(L.title) || 'map').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'map';
    doc.save(`${name}.pdf`);
    $('#layout-status').textContent = `PDF ready: ${pages} page${pages > 1 ? 's' : ''}.`;
  } catch (e) { console.error(e); $('#layout-status').textContent = 'Could not build the PDF: ' + e.message; }
  btn.disabled = false;
}

/* ------------------------------------------------------------------ open / close */
function loadScript(src) { return new Promise((res, rej) => { if ([...document.scripts].some(s => s.src.endsWith(src))) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s); }); }
async function open() {
  $('#layout-modal').hidden = false; $('#layout-status').textContent = 'Loading…';
  try { await loadScript('vendor/jspdf.umd.min.js'); await loadScript('vendor/jspdf.plugin.autotable.min.js'); } catch (e) { $('#layout-status').textContent = e.message; return; }
  L = load(); if (L.views[0] == null) L.views[0] = A.S.view;
  buildControls(); $('#layout-status').textContent = ''; preview();
}
export function initLayout(app) {
  A = app;
  $('#layout-btn').addEventListener('click', open);
  $('#layout-close').addEventListener('click', () => ($('#layout-modal').hidden = true));
  $('#layout-modal').addEventListener('click', e => { if (e.target.id === 'layout-modal') $('#layout-modal').hidden = true; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#layout-modal').hidden) $('#layout-modal').hidden = true; });
  $('#layout-controls').addEventListener('input', onInput);
  $('#layout-pdf').addEventListener('click', exportPDF);
  $('#layout-reset').addEventListener('click', () => { localStorage.removeItem(KEY); L = defaults(); buildControls(); preview(); });
  window.addEventListener('resize', () => { if (!$('#layout-modal').hidden) schedule(); });
}
