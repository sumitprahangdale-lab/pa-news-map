import { THEMES, OTHER_THEME, themeById, PA_TYPES, detectPAs, detectThemes, parseDate, parseDocx, parseCSV, hashId, fixMojibake, findNewPACandidates, parseBulkText } from './extract.js';
import { initLayout } from './layout.js';
import { loadSettings, saveSettings, forgetToken, testConnection, publish } from './github.js';
import { VIEWS, SEQ_SCHEMES, CAT_SCHEMES, BIVAR_SCHEMES, drawBoundaries, drawLegend, themeColor } from './viz.js';
const d3 = window.d3;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LS = 'pa-news-map.v1';

/* ------------------------------------------------------------------ defaults */
export const DEFAULT_STYLE = {
  title: 'Protected Area news – India', subtitle: 'Protected Area Update articles mapped by the PAs they mention',
  bg: '#f4f2ec', land: '#ffffff', textColor: '#1f2a24', legendBg: '#ffffff', noData: '#e6e8e4',
  showCountry: true, countryColor: '#2f3b35', countryWidth: 1.2, countryDash: 'solid',
  showStates: true, stateColor: '#8b968f', stateWidth: 0.6, stateDash: 'solid',
  showDistricts: false, districtColor: '#c9cfcb', districtWidth: 0.3, districtDash: 'solid',
  showSubdistricts: false, subColor: '#b4bdb7', subWidth: 0.35, subDash: 'solid',
  showBlocks: false, blockColor: '#b59f6b', blockWidth: 0.35, blockDash: 'dashed',
  showVillages: false, villageColor: '#9fb0a6', villageWidth: 0.3, villageDash: 'solid', villageMode: 'auto', villageMinZoom: 4, villageStates: [],
  showPABounds: true, paBoundColor: '#2d6a4f', paBoundWidth: 0.8,
  seqScheme: 'Reference blue', reverse: false, classes: 5, method: 'quantile', catScheme: 'Reference', bivarScheme: 'Blue–Pink',
  opacity: 0.9, symbolMax: 26, symbolScale: 1, cellSize: 14, pixelGap: 1, pixelRound: false, bandwidth: 22, dotSize: 3, dotValue: 1, arcBend: 0.25, arcMin: 1,
  labelPAs: true, labelStates: false, fontSize: 11, fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
  showAreaCircles: true, showUnmentioned: true, choroPoints: true, showLegend: true, legendPos: 'bottom-left',
  unit: 'state', metric: 'articles', networkMode: 'pa-theme', networkGeo: false, timelineRows: 'theme', facetBy: 'period', periodYears: 5, yearStep: 1, tileShape: 'rounded',
  themeColors: {},
};
const PRESETS = {
  'Light (default)': {},
  'Dark': { bg: '#14181a', land: '#1f2528', textColor: '#e8ecea', legendBg: '#1f2528', noData: '#2c3437', countryColor: '#cfd8d3', stateColor: '#56625c', districtColor: '#353e3a', seqScheme: 'Viridis' },
  'Forest': { bg: '#eef3ea', land: '#fbfdf8', textColor: '#1b3022', countryColor: '#1b4332', stateColor: '#74a57f', seqScheme: 'Greens', catScheme: 'Earth', paBoundColor: '#1b4332' },
  'Print (grey)': { bg: '#ffffff', land: '#ffffff', textColor: '#111111', countryColor: '#000000', stateColor: '#777777', seqScheme: 'Greys', catScheme: 'Dark 2', noData: '#eeeeee' },
  'Atlas': { bg: '#dfe9ee', land: '#f7f3e8', textColor: '#2b2b2b', countryColor: '#6b4f2a', stateColor: '#b39b72', stateDash: 'dashed', seqScheme: 'YlOrBr' },
};

/* ------------------------------------------------------------------ state */
const S = {
  base: { articles: [], pas: [] }, local: { articles: {}, pas: {}, deletedA: [], deletedP: [], style: {}, view: 'thematic', boundaries: null },
  geo: {}, style: { ...DEFAULT_STYLE }, view: 'thematic', filters: { from: null, to: null, themes: new Set(), collection: '', q: '', type: '' },
  selection: null, editing: null, pickCb: null, zoomT: d3.zoomIdentity, sources: new Map(), dataset: 'main', dump: [],
};
function saveLocal() {
  S.local.style = diffStyle(); S.local.view = S.view;
  try { localStorage.setItem(LS, JSON.stringify(S.local)); $('#storage-warn').hidden = true; }
  catch (e) { $('#storage-warn').hidden = false; }
}
const diffStyle = () => Object.fromEntries(Object.entries(S.style).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(DEFAULT_STYLE[k])));

/* merged collections (repo data + your local edits) */
const allPAs = () => {
  const m = new Map(S.base.pas.map(p => [p.id, p]));
  for (const [id, p] of Object.entries(S.local.pas)) m.set(id, p);
  S.local.deletedP.forEach(id => m.delete(id));
  return [...m.values()];
};
const DUMP_KEY = 'pa-news-map.dump';
const allArticles = () => {
  if (S.dataset === 'dump') return S.dump;
  const m = new Map(S.base.articles.map(a => [a.id, a]));
  for (const [id, a] of Object.entries(S.local.articles)) m.set(id, a);
  S.local.deletedA.forEach(id => m.delete(id));
  return [...m.values()];
};

/* ------------------------------------------------------------------ derived data */
let D = null;
function derive() {
  const pas = allPAs().map(p => ({ ...p, states: p.states || [], aliases: p.aliases || [] }));
  const paById = new Map(pas.map(p => [p.id, p]));
  let arts = allArticles().map(a => {
    const text = `${a.headline} ${a.description}`;
    const auto = detectPAs(text, pas);
    const paIds = (a.pas_manual || auto.map(h => h.id)).filter(id => paById.has(id));
    const themes = a.themes_manual?.length ? a.themes_manual : detectThemes(text);
    const date = a.date || parseDate(a.published_raw || '');
    const year = +date.slice(0, 4) || null;
    return { ...a, paIds, themes, date, year, time: year ? new Date(year, (+date.slice(5, 7) || 1) - 1, 15) : null };
  });
  const allYears = arts.map(a => a.year).filter(Boolean);
  const F = S.filters, q = F.q.trim().toLowerCase();
  const filtered = arts.filter(a => (!F.from || !a.year || a.year >= F.from) && (!F.to || !a.year || a.year <= F.to)
    && (!F.themes.size || a.themes.some(t => F.themes.has(t))) && (!F.collection || a.collection === F.collection)
    && (!q || `${a.headline} ${a.description} ${a.issue}`.toLowerCase().includes(q))
    && (!F.type || a.paIds.some(id => (paById.get(id)?.type || '').includes(F.type))));

  pas.forEach(p => (p.stats = { articles: [], years: [], themes: new Map(), domTheme: null }));
  const stateStats = new Map(), districtStats = new Map(), subStats = new Map(), blockStats = new Map(), edgeMap = new Map();
  const getU = (m, k) => { if (!m.has(k)) m.set(k, { articles: new Set(), pas: new Set(), mentions: 0, mentionList: [] }); return m.get(k); };
  for (const a of filtered) {
    for (const id of a.paIds) {
      const p = paById.get(id); p.stats.articles.push(a); if (a.year) p.stats.years.push(a.year);
      a.themes.forEach(t => p.stats.themes.set(t, (p.stats.themes.get(t) || 0) + 1));
      for (const st of p.states) { const u = getU(stateStats, st); u.articles.add(a.id); u.pas.add(id); u.mentions++; u.mentionList.push({ a, theme: a.themes[0] }); }
      if (p.__district) { const u = getU(districtStats, p.__district); u.articles.add(a.id); u.pas.add(id); u.mentions++; }
      if (p.__sub) { const u = getU(subStats, p.__sub); u.articles.add(a.id); u.pas.add(id); u.mentions++; }
      if (p.__block) { const u = getU(blockStats, p.__block); u.articles.add(a.id); u.pas.add(id); u.mentions++; }
    }
    const ids = [...new Set(a.paIds)].sort();
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const k = ids[i] + '|' + ids[j]; if (!edgeMap.has(k)) edgeMap.set(k, { a: paById.get(ids[i]), b: paById.get(ids[j]), w: 0, arts: [] });
      const e = edgeMap.get(k); e.w++; e.arts.push(a.id);
    }
  }
  pas.forEach(p => { const t = [...p.stats.themes.entries()].sort((x, y) => y[1] - x[1])[0]; p.stats.domTheme = t ? t[0] : null; });
  D = { pas, paById, articlesAll: arts, articles: filtered, stateStats, districtStats, subStats, blockStats, edges: [...edgeMap.values()], years: d3.extent(allYears) };
  return D;
}

/* assign each PA to the district that contains its point (for district choropleths) */
function assignDistricts() {
  if (!S.geo.districts) return;
  const feats = S.geo.districts.features;
  for (const p of [...S.base.pas, ...Object.values(S.local.pas)]) {
    const f = feats.find(f => d3.geoContains(f, [p.lon, p.lat]));
    p.__district = f ? f.properties.__key : null;
  }
}

/* PA polygons uploaded by the user (or data/pa_boundaries.geojson) matched by name */
function matchPAShapes(pas) {
  const fc = S.local.boundaries || S.geo.paBoundaries; const out = {};
  if (!fc) return out;
  const norm = s => (s || '').toLowerCase().replace(/[^a-z]/g, '');
  for (const f of fc.features) {
    const pr = f.properties || {}; const nm = norm(pr.pa_id || pr.NAME || pr.name || pr.ORIG_NAME || pr.Name);
    const pa = pas.find(p => p.id === pr.pa_id || norm(p.name) === nm || p.aliases.some(a => norm(a) === nm) || (nm.length > 4 && norm(p.name).startsWith(nm)));
    if (pa) out[pa.id] = out[pa.id] ? { type: 'FeatureCollection', features: [...(out[pa.id].features || [out[pa.id]]), f] } : f;
  }
  return out;
}

/* ------------------------------------------------------------------ rendering */
const svg = d3.select('#map');
const world = svg.append('g').attr('class', 'world');
const layers = { base: world.append('g'), viz: world.append('g'), bounds: world.append('g'), labels: world.append('g') };
const titleG = svg.append('g').attr('class', 'titles');
layers.legend = svg.append('g').attr('class', 'legend');
const zoom = d3.zoom().scaleExtent([0.5, 200]).on('zoom', e => { S.zoomT = e.transform; world.attr('transform', e.transform); updatePins(); }).on('end', () => { clearTimeout(S._vz); S._vz = setTimeout(refreshVillages, 250); });
svg.call(zoom).on('dblclick.zoom', null);

function updatePins() {
  const k = S.zoomT.k;
  world.selectAll('.village-mesh').style('display', S.style.villageMode === 'auto' && k < S.style.villageMinZoom ? 'none' : null);
  world.selectAll('.pin').attr('transform', d => (d ? `translate(${d.x},${d.y}) scale(${1 / k})` : null)).attr('dx', d => d?.dx ?? null).attr('dy', d => d?.dy ?? null);
}

function tip(html, e) {
  const t = $('#tooltip');
  if (html != null) { t.innerHTML = html; t.hidden = false; }
  const r = $('#stage').getBoundingClientRect();
  let x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
  if (x + t.offsetWidth > r.width - 8) x -= t.offsetWidth + 28;
  if (y + t.offsetHeight > r.height - 8) y -= t.offsetHeight + 28;
  t.style.left = x + 'px'; t.style.top = y + 'px';
}
const untip = () => ($('#tooltip').hidden = true);

export function render() {
  const st = S.style; derive();
  const box = $('#stage').getBoundingClientRect(); const W = Math.max(400, box.width), H = Math.max(360, box.height);
  svg.attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H).style('background', st.bg)
    .style('font-family', st.fontFamily).style('--fs', st.fontSize + 'px').style('--ink', st.textColor).style('--halo', st.bg === st.land ? st.land : st.land);
  document.documentElement.style.setProperty('--map-ink', st.textColor);
  Object.values(layers).forEach(l => l.selectAll('*').remove()); titleG.selectAll('*').remove();
  const view = VIEWS.find(v => v.id === S.view) || VIEWS[0];
  const top = st.title ? 56 : 16;
  const projection = d3.geoMercator().fitExtent([[24, top], [W - 24, H - 16]], S.geo.country);
  const ctx = {
    W, H, style: st, projection, path: d3.geoPath(projection), layers, geo: S.geo, pas: D.pas, paById: D.paById,
    articles: D.articles, stateStats: D.stateStats, districtStats: D.districtStats, subStats: D.subStats, blockStats: D.blockStats, edges: D.edges, tip, untip,
    select: sel => { if (sel) showSelection(sel); }, surfaceRing: st.land, paShapes: matchPAShapes(D.pas),
  };
  if (view.geo) { svg.select('rect.bgclick').remove(); }
  let legend = [];
  try { legend = view.fn(ctx) || []; } catch (e) { console.error(e); legend = [{ type: 'note', title: 'Could not draw this view', text: e.message }]; }
  if (view.geo && S.view !== 'multiples') drawBoundaries(ctx);
  if (st.title) {
    titleG.append('text').attr('class', 'map-title').attr('x', 24).attr('y', 30).text(st.title);
    titleG.append('text').attr('class', 'map-sub').attr('x', 24).attr('y', 48).text(`${st.subtitle ? st.subtitle + ' · ' : ''}${view.name} · ${D.articles.length} of ${D.articlesAll.length} articles`);
  }
  drawLegend(ctx, legend);
  world.attr('transform', S.zoomT); S.ctx = ctx; drawHighlight(); updatePins();
  $('#view-desc').textContent = view.desc;
  document.querySelectorAll('.view-btn').forEach(b => b.classList.toggle('active', b.dataset.id === S.view));
  updateViewOptions(view);
  renderStats();
  if (S.selection) showSelection(S.selection, true);
}

// pick-on-map for placing a new PA
svg.on('click', e => {
  if (!S.pickCb) return;
  const [x, y] = d3.pointer(e, world.node()); const ll = S.ctx.projection.invert([x, y]);
  const cb = S.pickCb; S.pickCb = null; $('#stage').classList.remove('picking'); $('#pick-hint').hidden = true;
  cb(ll);
});

/* ------------------------------------------------------------------ side panel: selection */
function articlesForSelection(sel) {
  const ids = Array.isArray(sel.id) ? sel.id : [sel.id];
  if (sel.kind === 'pa' || sel.kind === 'pas') return D.articles.filter(a => a.paIds.some(id => ids.includes(id)));
  if (sel.kind === 'state') return D.articles.filter(a => a.paIds.some(id => D.paById.get(id)?.states.includes(sel.id)));
  if (sel.kind === 'subdistrict') return D.articles.filter(a => a.paIds.some(id => D.paById.get(id)?.__sub === sel.id));
  if (sel.kind === 'block') return D.articles.filter(a => a.paIds.some(id => D.paById.get(id)?.__block === sel.id));
  if (sel.kind === 'district') return D.articles.filter(a => a.paIds.some(id => D.paById.get(id)?.__district === sel.id));
  if (sel.kind === 'theme') return D.articles.filter(a => a.themes.includes(sel.id));
  if (sel.kind === 'articles') return D.articles.filter(a => ids.includes(a.id));
  return [];
}
function highlight(text, a) {
  let t = esc(text);
  const names = a.paIds.flatMap(id => { const p = D.paById.get(id); return p ? [p.name, ...p.aliases] : []; }).sort((x, y) => y.length - x.length);
  for (const n of names) t = t.replace(new RegExp('(' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')(?![^<]*>)', 'g'), '<mark>$1</mark>');
  return t;
}
function articleCard(a) {
  return `<article class="card" data-id="${a.id}">
    <div class="card-meta">${esc(a.published_raw || a.date || '')}${a.issue ? ` · Issue ${esc(a.issue)}` : ''}${a.collection ? ` · <span class="muted">${esc(a.collection)}</span>` : ''}</div>
    <h4>${esc(a.headline)}</h4>
    <div class="chips">${a.themes.map(t => `<span class="chip" style="--c:${themeColor(S.style, t)}">${esc(themeById(t).label)}</span>`).join('')}</div>
    <div class="chips">${a.paIds.map(id => `<button class="chip pa-chip" data-pa="${id}">${esc(D.paById.get(id)?.name)}</button>`).join('')}</div>
    <details><summary>Read article text</summary><p>${highlight(a.description, a)}</p>${a.url ? `<p><a href="${esc(a.url)}" target="_blank" rel="noopener">Source link ↗</a></p>` : ''}</details>
    <div class="card-actions"><button class="link edit-art">Edit</button><button class="link danger del-art">Delete</button></div>
  </article>`;
}
function showSelection(sel, silent) {
  S.selection = sel;
  const arts = articlesForSelection(sel);
  let head = `<h3>${esc(sel.title)}</h3>`;
  if (sel.kind === 'pa') {
    const p = D.paById.get(sel.id);
    if (p) head += `<div class="muted">${esc(p.type)} · ${esc(p.states.join(', '))}${p.area_km2 ? ` · ${d3.format(',')(p.area_km2)} km²` : ''}<br><small>${esc(p.location_note || '')}</small></div><button class="link edit-pa" data-pa="${p.id}">Edit this protected area</button>`;
  }
  $('#selection').innerHTML = `<div class="sel-head">${head}<button class="icon close-sel" title="Close">✕</button></div>
    <div class="muted">${arts.length} article${arts.length === 1 ? '' : 's'} (current filters)</div>${arts.sort((a, b) => (a.date < b.date ? 1 : -1)).map(articleCard).join('')}`;
  $('#selection').hidden = false;
  if (!silent) switchTab('articles-panel', true);
}
$('#selection').addEventListener('click', e => {
  const t = e.target;
  if (t.closest('.close-sel')) { S.selection = null; $('#selection').hidden = true; return; }
  if (t.closest('.pa-chip')) { const p = D.paById.get(t.closest('.pa-chip').dataset.pa); showSelection({ kind: 'pa', id: p.id, title: p.name }); }
  if (t.closest('.edit-pa')) { openPAForm(t.closest('.edit-pa').dataset.pa); }
  if (t.closest('.edit-art')) openArticleForm(t.closest('.card').dataset.id);
  if (t.closest('.del-art')) deleteArticle(t.closest('.card').dataset.id);
});

function renderStats() {
  const used = D.pas.filter(p => p.stats.articles.length).length;
  $('#stats').innerHTML = `<div><b>${D.articles.length}</b><span>articles</span></div><div><b>${used}</b><span>PAs mentioned</span></div><div><b>${D.stateStats.size}</b><span>states</span></div><div><b>${D.years[0] ?? '–'}–${D.years[1] ?? ''}</b><span>years</span></div>`;
  // article list tab
  const list = [...D.articles].sort((a, b) => (a.date < b.date ? 1 : -1));
  $('#article-list').innerHTML = list.map(articleCard).join('') || '<p class="muted">No articles match the filters.</p>';
}
$('#article-list').addEventListener('click', e => {
  const t = e.target;
  if (t.closest('.pa-chip')) { const p = D.paById.get(t.closest('.pa-chip').dataset.pa); showSelection({ kind: 'pa', id: p.id, title: p.name }); }
  if (t.closest('.edit-art')) openArticleForm(t.closest('.card').dataset.id);
  if (t.closest('.del-art')) deleteArticle(t.closest('.card').dataset.id);
});

/* ------------------------------------------------------------------ tabs */
function switchTab(id, keepSel) {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === id));
  document.querySelectorAll('.tab-panel').forEach(p => (p.hidden = p.id !== id));
  if (!keepSel && id !== 'articles-panel') { /* keep selection visible in its own panel */ }
}
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));

/* ------------------------------------------------------------------ view picker + filters */
function buildViewPicker() {
  const groups = d3.groups(VIEWS, v => v.group);
  $('#views').innerHTML = groups.map(([g, vs]) => `<div class="view-group"><div class="view-group-title">${g}</div>${vs.map(v => `<button class="view-btn" data-id="${v.id}" title="${esc(v.desc)}">${viewIcon(v.id)}<span>${v.name}</span></button>`).join('')}</div>`).join('');
  $('#views').addEventListener('click', e => { const b = e.target.closest('.view-btn'); if (!b) return; S.view = b.dataset.id; S.zoomT = d3.zoomIdentity; svg.call(zoom.transform, d3.zoomIdentity); saveLocal(); render(); });
}
function viewIcon(id) {
  const ic = {
    thematic: '<path d="M4 15l4-7 4 7z M14 6h5v5h-5z"/>', proportional: '<circle cx="7" cy="12" r="4"/><circle cx="16" cy="8" r="2.5"/><circle cx="16" cy="16" r="1.5"/>',
    spikes: '<path d="M3 18l2-12 2 12M9 18l2-7 2 7M15 18l2-14 2 14"/>', choropleth: '<path d="M3 4h8v7H3zM13 4h8v10h-8zM3 13h8v7H3zM13 16h8v4h-8z"/>',
    bivariate: '<path d="M4 4h5v5H4zM10 4h5v5h-5zM16 4h4v5h-4zM4 10h5v5H4zM10 10h5v5h-5zM4 16h5v4H4z"/>', dots: '<circle cx="6" cy="7" r="1.4"/><circle cx="11" cy="12" r="1.4"/><circle cx="16" cy="6" r="1.4"/><circle cx="7" cy="17" r="1.4"/><circle cx="17" cy="15" r="1.4"/><circle cx="13" cy="18" r="1.4"/>',
    pixel: '<path d="M4 4h4v4H4zM9 4h4v4H9zM9 9h4v4H9zM14 9h4v4h-4zM4 14h4v4H4zM14 14h4v4h-4z"/>', hexbin: '<path d="M8 3l4 2.3v4.6L8 12.2 4 9.9V5.3zM16 7l4 2.3v4.6l-4 2.3-4-2.3V9.3zM8 12l4 2.3v4.6L8 21.2 4 18.9v-4.6z"/>',
    heatmap: '<ellipse cx="12" cy="12" rx="9" ry="6" opacity=".35"/><ellipse cx="12" cy="12" rx="5.5" ry="3.5" opacity=".6"/><ellipse cx="12" cy="12" rx="2" ry="1.4"/>',
    schematic: '<path d="M4 4h5v5H4zM10 4h5v5h-5zM10 10h5v5h-5zM16 10h4v5h-4zM10 16h5v4h-5z"/>', dorling: '<circle cx="8" cy="9" r="5"/><circle cx="16" cy="8" r="3"/><circle cx="15" cy="16" r="4"/>',
    flows: '<path d="M4 18Q12 2 20 14" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="4" cy="18" r="2"/><circle cx="20" cy="14" r="2"/>',
    network: '<path d="M6 6L12 12L18 7M12 12L8 18M12 12l7 6" stroke="currentColor" stroke-width="1.6" fill="none"/><circle cx="6" cy="6" r="2"/><circle cx="12" cy="12" r="2.6"/><circle cx="18" cy="7" r="2"/><circle cx="8" cy="18" r="2"/><circle cx="19" cy="18" r="2"/>',
    timeline: '<path d="M3 19h18" stroke="currentColor" stroke-width="1.6"/><circle cx="6" cy="8" r="2"/><circle cx="11" cy="13" r="2"/><circle cx="15" cy="8" r="2"/><circle cx="19" cy="14" r="2"/>',
    yeartheme: '<path d="M3 3h4v6H3zM8 6h4v3H8zM13 2h4v7h-4zM3 11h4v4H3zM8 11h4v4H8zM13 11h4v4h-4zM18 11h3v4h-3zM3 16h4v4H3zM13 16h4v4h-4z"/>',
    matrix: '<path d="M4 4h4v4H4zM10 4h4v4h-4z M16 10h4v4h-4zM4 10h4v4H4zM10 16h4v4h-4zM16 16h4v4h-4z"/>', multiples: '<path d="M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z" fill="none" stroke="currentColor" stroke-width="1.5"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${ic[id] || ''}</svg>`;
}

function buildFilters() {
  const [y0, y1] = D.years;
  $('#f-from').min = $('#f-to').min = y0 || 1990; $('#f-from').max = $('#f-to').max = y1 || 2030;
  $('#f-from').placeholder = y0 || ''; $('#f-to').placeholder = y1 || '';
  $('#f-themes').innerHTML = [...THEMES, OTHER_THEME].map(t => `<label class="chip toggle" style="--c:${themeColor(S.style, t.id)}"><input type="checkbox" value="${t.id}" ${S.filters.themes.has(t.id) ? 'checked' : ''}>${t.label}</label>`).join('');
  const cols = [...new Set(D.articlesAll.map(a => a.collection).filter(Boolean))];
  $('#f-collection').innerHTML = '<option value="">All collections / files</option>' + cols.map(c => `<option ${c === S.filters.collection ? 'selected' : ''}>${esc(c)}</option>`).join('');
  $('#collections').innerHTML = cols.map(c => `<option value="${esc(c)}">`).join('');
}
$('#filters').addEventListener('input', e => {
  const F = S.filters;
  F.from = +$('#f-from').value || null; F.to = +$('#f-to').value || null; F.q = $('#f-q').value; F.collection = $('#f-collection').value; F.type = $('#f-type').value;
  F.themes = new Set([...document.querySelectorAll('#f-themes input:checked')].map(i => i.value));
  render();
});
$('#f-reset').addEventListener('click', () => { S.filters = { from: null, to: null, themes: new Set(), collection: '', q: '', type: '' }; ['#f-from', '#f-to', '#f-q'].forEach(s => ($(s).value = '')); $('#f-type').value = ''; buildFilters(); render(); });

/* ------------------------------------------------------------------ style controls */
const CONTROLS = [
  ['Layout', [
    ['title', 'Map title', 'text'], ['subtitle', 'Subtitle', 'text'],
    ['showLegend', 'Show legend', 'check'], ['legendPos', 'Legend position', 'select', ['bottom-left', 'bottom-right', 'top-left', 'top-right']],
    ['fontSize', 'Label size', 'range', [8, 18, 1]], ['fontFamily', 'Font', 'select', ['system-ui, -apple-system, Segoe UI, sans-serif', 'Georgia, serif', '"Trebuchet MS", sans-serif', '"Courier New", monospace', 'Inter, Arial, sans-serif']],
  ]],
  ['Background & land', [['bg', 'Background colour', 'color'], ['land', 'Land / empty colour', 'color'], ['noData', 'No-data colour', 'color'], ['textColor', 'Text colour', 'color'], ['legendBg', 'Legend background', 'color']]],
  ['Boundaries', [
    ['showCountry', 'Country outline', 'check'], ['countryColor', 'Country colour', 'color'], ['countryWidth', 'Country width', 'range', [0, 5, 0.1]], ['countryDash', 'Country line', 'select', ['solid', 'dashed', 'dotted']],
    ['showStates', 'State boundaries', 'check'], ['stateColor', 'State colour', 'color'], ['stateWidth', 'State width', 'range', [0, 4, 0.1]], ['stateDash', 'State line', 'select', ['solid', 'dashed', 'dotted']],
    ['showDistricts', 'District boundaries', 'check'], ['districtColor', 'District colour', 'color'], ['districtWidth', 'District width', 'range', [0, 2, 0.05]], ['districtDash', 'District line', 'select', ['solid', 'dashed', 'dotted']],
    ['showSubdistricts', 'Sub-district (tehsil) boundaries', 'check'], ['subColor', 'Tehsil colour', 'color'], ['subWidth', 'Tehsil width', 'range', [0, 2, 0.05]], ['subDash', 'Tehsil line', 'select', ['solid', 'dashed', 'dotted']],
    ['showBlocks', 'Block (CD block) boundaries', 'check'], ['blockColor', 'Block colour', 'color'], ['blockWidth', 'Block width', 'range', [0, 2, 0.05]], ['blockDash', 'Block line', 'select', ['solid', 'dashed', 'dotted']],
    ['showVillages', 'Village boundaries', 'check'], ['villageMode', 'Which villages', 'select', ['auto', 'states']], ['villageMinZoom', 'Show villages from zoom level', 'range', [1, 12, 0.5]], '__villageStates',
    ['villageColor', 'Village colour', 'color'], ['villageWidth', 'Village width', 'range', [0, 1.5, 0.05]], ['villageDash', 'Village line', 'select', ['solid', 'dashed', 'dotted']],
    ['showPABounds', 'Uploaded PA boundaries', 'check'], ['paBoundColor', 'PA boundary colour', 'color'], ['paBoundWidth', 'PA boundary width', 'range', [0, 4, 0.1]],
  ]],
  ['Colour', [
    ['seqScheme', 'Sequential scheme', 'select', Object.keys(SEQ_SCHEMES)], ['reverse', 'Reverse scheme', 'check'],
    ['method', 'Classification', 'select', ['quantile', 'equal', 'jenks', 'continuous']], ['classes', 'Number of classes', 'range', [2, 9, 1]],
    ['catScheme', 'Theme colours (categorical)', 'select', Object.keys(CAT_SCHEMES)], ['bivarScheme', 'Bivariate scheme', 'select', BIVAR_SCHEMES],
    ['opacity', 'Fill opacity', 'range', [0.1, 1, 0.05]],
  ]],
  ['Symbols & labels', [
    ['labelPAs', 'Label protected areas', 'check'], ['labelStates', 'Label states', 'check'],
    ['showAreaCircles', 'Show approx. PA area', 'check'], ['showUnmentioned', 'Show PAs with no articles', 'check'],
    ['symbolScale', 'Symbol scale', 'range', [0.5, 3, 0.1]], ['symbolMax', 'Max symbol size', 'range', [8, 60, 1]],
  ]],
];
const VIEW_OPTS = {
  choropleth: [['unit', 'Areal unit', 'select', ['state', 'district', 'subdistrict', 'block']], ['metric', 'Metric', 'select', ['articles', 'pas', 'mentions', 'density']], ['choroPoints', 'Show PA points', 'check']],
  bivariate: [], dorling: [['metric', 'Metric', 'select', ['articles', 'pas', 'mentions', 'density']]],
  schematic: [['metric', 'Metric', 'select', ['articles', 'pas', 'mentions', 'density']], ['tileShape', 'Tile shape', 'select', ['square', 'rounded', 'circle']]],
  pixel: [['cellSize', 'Pixel size (px)', 'range', [5, 40, 1]], ['pixelGap', 'Gap between pixels', 'range', [0, 4, 0.5]], ['pixelRound', 'Round pixels (dots)', 'check']],
  hexbin: [['cellSize', 'Hexagon size', 'range', [5, 40, 1]], ['pixelGap', 'Gap between hexagons', 'range', [0, 4, 0.5]]],
  heatmap: [['bandwidth', 'Smoothing (bandwidth)', 'range', [5, 80, 1]]],
  dots: [['dotSize', 'Dot size', 'range', [1, 8, 0.5]], ['dotValue', 'Mentions per dot', 'range', [1, 5, 1]]],
  flows: [['arcBend', 'Arc curvature', 'range', [0, 0.6, 0.05]], ['arcMin', 'Min. shared articles', 'range', [1, 5, 1]]],
  network: [['networkMode', 'Network type', 'select', ['pa-theme', 'co-mention']], ['networkGeo', 'Anchor PAs to map position', 'check']],
  timeline: [['timelineRows', 'Rows', 'select', ['theme', 'pa']]],
  yeartheme: [['yearStep', 'Years per column', 'range', [1, 10, 1]]],
  multiples: [['facetBy', 'One map per', 'select', ['period', 'theme']], ['periodYears', 'Years per period', 'range', [1, 10, 1]]],
};
const LABELS = { auto: 'Load automatically when zoomed in', articles: 'Articles', pas: 'PAs mentioned', mentions: 'Mentions', density: 'Articles per PA', 'pa-theme': 'PA ↔ theme', 'co-mention': 'PA co-mentions', theme: 'Themes', pa: 'Protected areas', period: 'Time period', state: 'State', district: 'District', subdistrict: 'Sub-district (tehsil)', block: 'Block', states: 'Only the states I tick', solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted', quantile: 'Quantile', equal: 'Equal interval', jenks: 'Natural breaks (Jenks)', continuous: 'Continuous' };

function control(c) {
  if (c === '__villageStates') return villageStatesControl();
  const [key, label, type, opt] = c;
  const v = S.style[key], id = 'st-' + key;
  if (type === 'check') return `<label class="ctl check"><input type="checkbox" id="${id}" data-key="${key}" ${v ? 'checked' : ''}> ${label}</label>`;
  if (type === 'color') return `<label class="ctl color"><span>${label}</span><input type="color" id="${id}" data-key="${key}" value="${v}"></label>`;
  if (type === 'text') return `<label class="ctl"><span>${label}</span><input type="text" id="${id}" data-key="${key}" value="${esc(v)}"></label>`;
  if (type === 'range') return `<label class="ctl"><span>${label} <output>${v}</output></span><input type="range" id="${id}" data-key="${key}" min="${opt[0]}" max="${opt[1]}" step="${opt[2]}" value="${v}"></label>`;
  if (type === 'select') return `<label class="ctl"><span>${label}</span><select id="${id}" data-key="${key}">${opt.map(o => `<option value="${esc(o)}" ${o == v ? 'selected' : ''}>${esc(LABELS[o] || o.split(',')[0].replace(/"/g, ''))}</option>`).join('')}</select></label>`;
}
function buildStyle() {
  $('#style-controls').innerHTML = `<label class="ctl"><span>Preset</span><select id="preset"><option value="">Choose a preset…</option>${Object.keys(PRESETS).map(p => `<option>${p}</option>`).join('')}</select></label>` +
    CONTROLS.map(([g, cs], i) => `<details class="group" ${i < 3 ? 'open' : ''}><summary>${g}</summary>${cs.map(control).join('')}${g === 'Colour' ? themeColorControls() : ''}</details>`).join('');
}
function themeColorControls() {
  return `<div class="sub">Theme colours</div>` + [...THEMES, OTHER_THEME].map(t => `<label class="ctl color"><span>${t.label}</span><input type="color" data-theme="${t.id}" value="${toHex(themeColor(S.style, t.id))}"></label>`).join('');
}
const toHex = c => d3.color(c)?.formatHex() || '#888888';
function updateViewOptions(view) {
  const opts = VIEW_OPTS[view.id] || [];
  $('#view-options').innerHTML = opts.length ? opts.map(control).join('') : '<p class="muted small">No extra options for this view — see the Style tab.</p>';
}
function onStyleInput(e) {
  const el = e.target;
  if (el.id === 'preset') { if (!el.value) return; S.style = { ...DEFAULT_STYLE, ...PRESETS[el.value] }; buildStyle(); saveLocal(); render(); return; }
  if (el.dataset.vstate) { S.style.villageStates = [...document.querySelectorAll('[data-vstate]:checked')].map(i => i.dataset.vstate); saveLocal(); refreshVillages(); return; }
  if (el.dataset.theme) { S.style.themeColors = { ...S.style.themeColors, [el.dataset.theme]: el.value }; saveLocal(); buildFilters(); render(); return; }
  const key = el.dataset.key; if (!key) return;
  const def = DEFAULT_STYLE[key];
  S.style[key] = el.type === 'checkbox' ? el.checked : typeof def === 'number' ? +el.value : el.value;
  if (el.type === 'range') el.previousElementSibling.querySelector('output').textContent = el.value;
  if (key === 'catScheme') { S.style.themeColors = {}; buildStyle(); buildFilters(); }
  if ((key === 'showDistricts' && el.checked) || (key === 'unit' && el.value === 'district')) { ensureDistricts().then(() => { saveLocal(); render(); }); return; }
  if ((key === 'showSubdistricts' && el.checked) || (key === 'unit' && el.value === 'subdistrict')) { ensureAdmin('sub').then(() => { saveLocal(); render(); }); return; }
  if ((key === 'showBlocks' && el.checked) || (key === 'unit' && el.value === 'block')) { ensureAdmin('block').then(() => { saveLocal(); render(); }); return; }
  if (['showVillages', 'villageMode', 'villageMinZoom'].includes(key)) { saveLocal(); refreshVillages(); render(); return; }
  // keep same controls in both panels in sync
  document.querySelectorAll(`[data-key="${key}"]`).forEach(o => { if (o !== el) { if (o.type === 'checkbox') o.checked = el.checked; else o.value = el.value; } });
  saveLocal(); render();
}
['#style-controls', '#view-options'].forEach(s => { $(s).addEventListener('input', onStyleInput); });

async function ensureDistricts() {
  if (S.geo.districts) return;
  $('#loading').hidden = false;
  const d = rewindFC(await fetch('data/india_districts.geojson').then(r => r.json()));
  d.features.forEach((f, i) => (f.properties.__key = `${f.properties.state}|${f.properties.name}|${i}`));
  S.geo.districts = d; S.geo.districtMesh = { type: 'MultiLineString', coordinates: d.features.flatMap(f => (f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates.flat())) };
  assignDistricts(); $('#loading').hidden = true;
}

/* ------------------------------------------------------------------ export */
function download(name, text, type = 'application/json') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function svgString(src = svg.node(), bg = S.style.bg) {
  const node = src.cloneNode(true);
  node.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const css = [...document.styleSheets].flatMap(s => { try { return [...s.cssRules].map(r => r.cssText); } catch { return []; } }).filter(t => /^(\.mapsvg|\.halo-label|\.map-|\.lg|\.tile|\.rowlab|\.cv|\.facet|\.axis|\.state-label)/.test(t)).join('\n');
  const st = document.createElementNS('http://www.w3.org/2000/svg', 'style'); st.textContent = css; node.insertBefore(st, node.firstChild);
  const bgr = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); bgr.setAttribute('width', '100%'); bgr.setAttribute('height', '100%'); bgr.setAttribute('fill', bg); if (bg !== 'none') node.insertBefore(bgr, node.firstChild);
  node.setAttribute('style', src.getAttribute('style') || '');
  return new XMLSerializer().serializeToString(node);
}
$('#export-svg').addEventListener('click', () => download(`pa-map-${S.view}.svg`, svgString(), 'image/svg+xml'));
export { svgString };
$('#export-png').addEventListener('click', () => {
  const img = new Image(), W = +svg.attr('width'), H = +svg.attr('height'), sc = 2;
  img.onload = () => { const c = document.createElement('canvas'); c.width = W * sc; c.height = H * sc; const g = c.getContext('2d'); g.scale(sc, sc); g.drawImage(img, 0, 0); c.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `pa-map-${S.view}.png`; a.click(); }); };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgString());
});
$('#export-data').addEventListener('click', () => {
  const clean = o => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('__') && k !== 'stats'));
  download('articles.json', JSON.stringify(allArticles().map(clean), null, 1));
  setTimeout(() => download('protected_areas.json', JSON.stringify(allPAs().map(clean), null, 1)), 400);
  if (S.local.boundaries) setTimeout(() => download('pa_boundaries.geojson', JSON.stringify(S.local.boundaries)), 800);
});
$('#export-style').addEventListener('click', () => download('map-style.json', JSON.stringify(S.style, null, 1)));
$('#import-style').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; S.style = { ...DEFAULT_STYLE, ...JSON.parse(await f.text()) }; buildStyle(); saveLocal(); render(); e.target.value = ''; });
$('#reset-local').addEventListener('click', () => {
  if (!confirm('Remove all articles, PAs, boundaries and style changes stored in this browser? (Data in the GitHub repo is not touched.)')) return;
  localStorage.removeItem(LS); location.reload();
});
$('#reset-style').addEventListener('click', () => { S.style = { ...DEFAULT_STYLE }; buildStyle(); saveLocal(); render(); });

/* ------------------------------------------------------------------ article form */
let formState = { pas: null, themes: null };
function openArticleForm(id) {
  const a = id ? D.articlesAll.find(x => x.id === id) : null; S.editing = id || null;
  const f = $('#article-form');
  f.reset();
  f.headline.value = a?.headline || ''; f.issue.value = a?.issue || ''; f.date.value = a?.published_raw || a?.date || '';
  f.description.value = a?.description || ''; f.collection.value = a?.collection || ''; f.url.value = a?.url || ''; f.source.value = a?.source || 'Protected Area Update';
  formState = { pas: a?.pas_manual ? new Set(a.pas_manual) : null, themes: a?.themes_manual ? new Set(a.themes_manual) : null };
  $('#form-title').textContent = a ? 'Edit article' : 'Add an article';
  switchTab('data-panel'); $('#add-section').open = true; updateDetections(); f.headline.focus();
}
function updateDetections() {
  const f = $('#article-form'); const text = `${f.headline.value} ${f.description.value}`;
  const pas = allPAs(); const auto = detectPAs(text, pas).map(h => h.id);
  const chosen = formState.pas || new Set(auto);
  const shown = [...new Set([...auto, ...chosen])];
  $('#det-pas').innerHTML = shown.map(id => { const p = pas.find(x => x.id === id); return `<label class="chip toggle"><input type="checkbox" data-pa="${id}" ${chosen.has(id) ? 'checked' : ''}>${esc(p?.name || id)}</label>`; }).join('') || '<span class="muted small">None found yet — add one below or create a new PA.</span>';
  $('#add-pa-select').innerHTML = '<option value="">+ link another PA…</option>' + pas.filter(p => !shown.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name)).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  const autoT = detectThemes(text), chosenT = formState.themes || new Set(autoT);
  $('#det-themes').innerHTML = [...THEMES, OTHER_THEME].map(t => `<label class="chip toggle" style="--c:${themeColor(S.style, t.id)}"><input type="checkbox" data-theme="${t.id}" ${chosenT.has(t.id) ? 'checked' : ''}>${t.label}</label>`).join('');
  const cands = findNewPACandidates(text, pas);
  $('#new-cands').innerHTML = cands.length ? `<div class="small">Possible protected areas not yet in the gazetteer:</div>` + cands.map(c => `<button type="button" class="chip cand" data-name="${esc(c)}">＋ ${esc(c)}</button>`).join('') : '';
}
$('#article-form').addEventListener('input', e => {
  if (e.target.dataset.pa) { formState.pas = new Set([...document.querySelectorAll('#det-pas input:checked')].map(i => i.dataset.pa)); return; }
  if (e.target.dataset.theme) { formState.themes = new Set([...document.querySelectorAll('#det-themes input:checked')].map(i => i.dataset.theme)); return; }
  if (e.target.id === 'add-pa-select' && e.target.value) {
    const cur = formState.pas || new Set([...document.querySelectorAll('#det-pas input:checked')].map(i => i.dataset.pa)); cur.add(e.target.value); formState.pas = cur; updateDetections(); return;
  }
  if (['headline', 'description'].includes(e.target.name)) updateDetections();
});
$('#new-cands').addEventListener('click', e => { const b = e.target.closest('.cand'); if (b) openPAForm(null, b.dataset.name); });
$('#article-form').addEventListener('submit', e => {
  e.preventDefault(); const f = e.target;
  const auto = detectPAs(`${f.headline.value} ${f.description.value}`, allPAs()).map(h => h.id);
  const pasSel = [...document.querySelectorAll('#det-pas input:checked')].map(i => i.dataset.pa);
  const themesSel = [...document.querySelectorAll('#det-themes input:checked')].map(i => i.dataset.theme);
  const autoT = detectThemes(`${f.headline.value} ${f.description.value}`);
  const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  const a = {
    id: S.editing || hashId(f.issue.value + f.headline.value + Date.now()), headline: f.headline.value.trim(), issue: f.issue.value.trim(),
    published_raw: f.date.value.trim(), date: parseDate(f.date.value), description: fixMojibake(f.description.value.trim()),
    source: f.source.value.trim(), collection: f.collection.value.trim(), url: f.url.value.trim(),
  };
  if (!same(pasSel, auto)) a.pas_manual = pasSel;
  if (!same(themesSel, autoT)) a.themes_manual = themesSel;
  if (S.dataset === 'dump') { S.dump = [...S.dump.filter(x => x.id !== a.id), a]; saveDump(); }
  else { S.local.articles[a.id] = a; S.local.deletedA = S.local.deletedA.filter(x => x !== a.id); dataChanged(); } S.editing = null; f.reset(); formState = { pas: null, themes: null }; updateDetections();
  flash(`Saved “${a.headline}”. ${pasSel.length} PA(s) linked.`); buildFilters(); render();
});
$('#form-clear').addEventListener('click', () => { S.editing = null; formState = { pas: null, themes: null }; $('#form-title').textContent = 'Add an article'; setTimeout(updateDetections); });
function deleteArticle(id) {
  const a = D.articlesAll.find(x => x.id === id); if (!a || !confirm(`Delete “${a.headline}”?`)) return;
  if (S.dataset === 'dump') { S.dump = S.dump.filter(x => x.id !== id); saveDump(); render(); return; }
  delete S.local.articles[id]; if (S.base.articles.some(x => x.id === id)) S.local.deletedA.push(id);
  dataChanged(); render();
}
function flash(msg) { const t = $('#flash'); t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => (t.hidden = true), 3500); }

/* ------------------------------------------------------------------ file import */
let pending = [], pendingFiles = [];
$('#import-file').addEventListener('change', async e => { await importFiles([...e.target.files]); e.target.value = ''; });
async function importFiles(files) {
  files = files.filter(f => /\.(docx|csv|json)$/i.test(f.name));
  if (!files.length) { flash('Only .docx, .csv or .json files can be imported.'); return; }
  pending = []; pendingFiles = files.filter(f => /\.docx$/i.test(f.name));
  switchTab('data-panel'); document.querySelector('#import-preview').closest('details').open = true;
  for (const f of files) {
    try {
      if (/\.docx$/i.test(f.name)) pending.push(...(await parseDocx(f)));
      else if (/\.csv$/i.test(f.name)) pending.push(...parseCSV(await f.text()));
      else if (/\.json$/i.test(f.name)) { const j = JSON.parse(await f.text()); (Array.isArray(j) ? j : j.articles || []).forEach(a => pending.push({ ...a, id: a.id || hashId((a.issue || '') + a.headline), date: a.date || parseDate(a.published_raw || '') })); }
    } catch (err) { alert(`Could not read ${f.name}: ${err.message}`); }
  }
  const existing = new Set(allArticles().map(a => a.id)), pas = allPAs();
  const cands = [...new Set(pending.flatMap(a => findNewPACandidates(`${a.headline} ${a.description}`, pas)))];
  $('#import-preview').innerHTML = pending.length ? `<p><b>${pending.length}</b> articles found${pending.filter(a => existing.has(a.id)).length ? ` (${pending.filter(a => existing.has(a.id)).length} already in your data — they will be updated)` : ''}.</p>
    <ol class="small">${pending.map(a => `<li>${esc(a.published_raw || a.date)} – ${esc(a.headline)} <span class="muted">→ ${detectPAs(a.headline + ' ' + a.description, pas).map(h => pas.find(p => p.id === h.id).name).join(', ') || 'no PA detected'}</span></li>`).join('')}</ol>
    ${cands.length ? `<div class="small">PAs named in these articles that are not in the gazetteer yet (click to add &amp; place on the map):</div>${cands.map(c => `<button type="button" class="chip cand" data-name="${esc(c)}">＋ ${esc(c)}</button>`).join('')}` : ''}
    <div class="row"><button class="primary" id="import-confirm">Import ${pending.length} articles${GH.connected && GH.s.auto ? ' and publish' : ''}</button><button id="import-cancel">Cancel</button></div>` : '<p class="muted">No article table found. The file needs columns like Issue No. | Published On | Headline | Description.</p>';
  $('#import-preview').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
$('#import-preview').addEventListener('click', e => {
  if (e.target.closest('.cand')) openPAForm(null, e.target.closest('.cand').dataset.name);
  if (e.target.id === 'import-confirm') { pending.forEach(a => { S.local.articles[a.id] = a; S.local.deletedA = S.local.deletedA.filter(x => x !== a.id); }); pendingFiles.forEach(f => S.sources.set(f.name, f)); pendingFiles = []; dataChanged(); flash(`Imported ${pending.length} articles.`); pending = []; $('#import-preview').innerHTML = ''; buildFilters(); render(); }
  if (e.target.id === 'import-cancel') { pending = []; pendingFiles = []; $('#import-preview').innerHTML = ''; }
});

/* ------------------------------------------------------------------ protected-area form */
function openPAForm(id, suggestedName) {
  const p = id ? allPAs().find(x => x.id === id) : null; const f = $('#pa-form');
  f.reset(); f.dataset.id = id || '';
  f.name.value = p?.name || suggestedName || ''; f.type.value = p?.type || (/(TR|Tiger)/.test(suggestedName || '') ? 'TR' : /(NP|National)/.test(suggestedName || '') ? 'NP' : /(BR|Biosphere)/.test(suggestedName || '') ? 'BR' : 'WLS');
  f.states.value = (p?.states || []).join(', '); f.area.value = p?.area_km2 || ''; f.lat.value = p?.lat ?? ''; f.lon.value = p?.lon ?? '';
  f.aliases.value = (p?.aliases || (suggestedName ? [suggestedName.replace(/\s+(WLS|NP|TR|BR|CR|Wildlife Sanctuary|National Park|Tiger Reserve|Biosphere Reserve|Conservation Reserve)$/i, '')] : [])).join('; ');
  $('#pa-form-title').textContent = p ? `Edit ${p.name}` : 'Add a protected area';
  $('#pa-delete').hidden = !p;
  switchTab('data-panel'); $('#pa-section').open = true; f.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
$('#pa-pick').addEventListener('click', () => {
  $('#stage').classList.add('picking'); $('#pick-hint').hidden = false;
  S.pickCb = ll => {
    const f = $('#pa-form'); f.lat.value = ll[1].toFixed(4); f.lon.value = ll[0].toFixed(4);
    const st = S.geo.states.features.find(s => d3.geoContains(s, ll)); if (st && !f.states.value) f.states.value = st.properties.name;
    flash(`Location set: ${ll[1].toFixed(3)}, ${ll[0].toFixed(3)}${st ? ' (' + st.properties.name + ')' : ''}`);
  };
});
$('#pa-form').addEventListener('submit', e => {
  e.preventDefault(); const f = e.target;
  const lat = +f.lat.value, lon = +f.lon.value;
  if (!f.name.value.trim() || !isFinite(lat) || !isFinite(lon) || (!lat && !lon)) { alert('Please give a name and a location (type coordinates or use “Pick on map”).'); return; }
  const id = f.dataset.id || f.name.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const states = f.states.value.split(',').map(s => s.trim()).filter(Boolean);
  if (!states.length) { const st = S.geo.states.features.find(s => d3.geoContains(s, [lon, lat])); if (st) states.push(st.properties.name); }
  const p = { id, name: f.name.value.trim(), type: f.type.value.trim(), states, lat, lon, area_km2: +f.area.value || null, aliases: f.aliases.value.split(';').map(s => s.trim()).filter(Boolean), location_note: f.dataset.id ? (allPAs().find(x => x.id === id)?.location_note || '') : 'added by user' };
  S.local.pas[id] = p; S.local.deletedP = S.local.deletedP.filter(x => x !== id);
  if (S.geo.districts) assignDistricts();
  dataChanged(); flash(`Saved ${p.name}. Articles that mention it are now linked automatically.`); buildPAList(); updateDetections(); render();
});
$('#pa-delete').addEventListener('click', () => {
  const id = $('#pa-form').dataset.id; if (!id || !confirm('Delete this protected area from your data?')) return;
  delete S.local.pas[id]; if (S.base.pas.some(p => p.id === id)) S.local.deletedP.push(id); dataChanged(); $('#pa-form').reset(); buildPAList(); render();
});
function buildPAList() {
  const q = ($('#pa-search').value || '').toLowerCase();
  $('#pa-list').innerHTML = allPAs().filter(p => !q || (p.name + p.aliases.join(' ')).toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name))
    .map(p => `<li><button class="link" data-pa="${p.id}">${esc(p.name)}</button> <span class="muted small">${esc(p.type)} · ${esc((p.states || []).join(', '))}</span></li>`).join('');
  $('#datalist-states').innerHTML = S.geo.states.features.map(f => `<option value="${esc(f.properties.name)}">`).join('');
}
$('#pa-search').addEventListener('input', buildPAList);
$('#pa-list').addEventListener('click', e => { const b = e.target.closest('[data-pa]'); if (b) openPAForm(b.dataset.pa); });

$('#boundary-file').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const gj = JSON.parse(await f.text()); if (!gj.features) throw new Error('Not a GeoJSON FeatureCollection');
    rewindFC(gj);
    S.local.boundaries = gj; const m = matchPAShapes(allPAs().map(p => ({ ...p, aliases: p.aliases || [] })));
    dataChanged(); flash(`${gj.features.length} shapes loaded, ${Object.keys(m).length} matched to protected areas by name.`); render();
  } catch (err) { alert('Could not read boundaries: ' + err.message); }
  e.target.value = '';
});
// d3 expects clockwise outer rings; RFC 7946 files (QGIS, WDPA exports) are counter-clockwise.
function rewind(g) {
  // a ring that covers more than half the globe is wound the wrong way for d3 → reverse it
  const fixRing = r => (d3.geoArea({ type: 'Polygon', coordinates: [r] }) > 2 * Math.PI ? r.slice().reverse() : r);
  const fix = rings => rings.map((r, i) => { const f = fixRing(r); return i === 0 ? f : (f === r ? r.slice().reverse() : r); });
  if (g.type === 'Polygon') return { ...g, coordinates: fix(g.coordinates) };
  if (g.type === 'MultiPolygon') return { ...g, coordinates: g.coordinates.map(fix) };
  return g;
}
const rewindFC = fc => { fc.features = fc.features.filter(f => f.geometry); fc.features.forEach(f => (f.geometry = rewind(f.geometry))); return fc; };
$('#boundary-clear').addEventListener('click', () => { S.local.boundaries = null; dataChanged(); render(); });

/* ------------------------------------------------------------------ boot */
async function boot() {
  try { Object.assign(S.local, JSON.parse(localStorage.getItem(LS) || '{}')); } catch { }
  S.style = { ...DEFAULT_STYLE, ...S.local.style }; S.view = S.local.view || 'thematic';
  try { S.dump = JSON.parse(localStorage.getItem(DUMP_KEY) || '[]'); } catch { S.dump = []; }
  const v = Date.now(), j = u => fetch(u + (u.endsWith('.json') ? '?v=' + v : '')).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const [pas, arts, country, states, paB] = await Promise.all([j('data/protected_areas.json'), j('data/articles.json'), j('data/india_country.geojson'), j('data/india_states.geojson'), j('data/pa_boundaries.geojson?v=' + v)]);
  if (!country) { $('#loading').textContent = 'Could not load map data. Open the site through a web server (GitHub Pages or "python -m http.server"), not by double-clicking index.html.'; return; }
  S.base = { pas: pas || [], articles: arts || [] }; rewindFC(country); rewindFC(states);
  S.geo = { country: country.features[0], states, stateMesh: { type: 'MultiLineString', coordinates: states.features.flatMap(f => (f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates.flat())) } };
  if (paB) S.geo.paBoundaries = rewindFC(paB);
  if (S.style.showDistricts || S.style.unit === 'district') await ensureDistricts();
  if (S.style.showSubdistricts || S.style.unit === 'subdistrict') await ensureAdmin('sub');
  if (S.style.showBlocks || S.style.unit === 'block') await ensureAdmin('block');
  S.villageIndex = (await j('data/villages/index.json')) || [];
  derive(); buildViewPicker(); buildFilters(); buildStyle(); buildPAList(); updateDetections();
  $('#loading').hidden = true; updateDataset(); render(); initGitHub(); initVillageSearch(); refreshVillages();
  initLayout({ S, getD: () => D, drawMapInto, svgString, VIEWS, flash, THEMES, OTHER_THEME, themeById });
  new ResizeObserver(() => { clearTimeout(boot._r); boot._r = setTimeout(render, 120); }).observe($('#stage'));
}
$('#zoom-in').addEventListener('click', () => svg.transition().call(zoom.scaleBy, 1.5));
$('#zoom-out').addEventListener('click', () => svg.transition().call(zoom.scaleBy, 1 / 1.5));
$('#zoom-reset').addEventListener('click', () => svg.transition().call(zoom.transform, d3.zoomIdentity));
$('#new-article-btn').addEventListener('click', () => openArticleForm(null));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.pickCb) { S.pickCb = null; $('#stage').classList.remove('picking'); $('#pick-hint').hidden = true; } });
boot();

/* ------------------------------------------------------------------ drag & drop files anywhere */
let dragDepth = 0;
window.addEventListener('dragenter', e => { if (![...(e.dataTransfer?.types || [])].includes('Files')) return; e.preventDefault(); dragDepth++; $('#drop-overlay').hidden = false; $('#drop-zone').classList.add('over'); });
window.addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#drop-overlay').hidden = true; $('#drop-zone').classList.remove('over'); } });
window.addEventListener('drop', e => {
  if (!e.dataTransfer?.files?.length) return; e.preventDefault(); dragDepth = 0;
  $('#drop-overlay').hidden = true; $('#drop-zone').classList.remove('over');
  const files = [...e.dataTransfer.files];
  if (files.length === 1 && /\.(geo)?json$/i.test(files[0].name) && /geojson$/i.test(files[0].name)) { const dt = new DataTransfer(); dt.items.add(files[0]); $('#boundary-file').files = dt.files; $('#boundary-file').dispatchEvent(new Event('change')); return; }
  importFiles(files);
});

/* ------------------------------------------------------------------ GitHub publishing */
const GH = { s: null, connected: false, busy: false, timer: null, last: null, error: null };
const pendingCount = () => Object.keys(S.local.articles).length + S.local.deletedA.length + Object.keys(S.local.pas).length + S.local.deletedP.length + (S.local.boundaries ? 1 : 0) + S.sources.size;

function dataChanged() {
  saveLocal(); updateSync();
  if (GH.connected && GH.s.auto) { clearTimeout(GH.timer); GH.timer = setTimeout(doPublish, 1200); }
}
function updateSync() {
  const n = pendingCount(), b = $('#sync-badge'), st = $('#gh-status');
  b.hidden = !GH.connected && !n;
  b.className = 'sync-badge ' + (GH.error ? 'err' : GH.busy || n ? 'pending' : 'ok');
  b.textContent = GH.busy ? 'Publishing…' : GH.error ? 'Publish failed – retry' : n ? (GH.connected ? `Publish ${n} change${n > 1 ? 's' : ''}` : `${n} unpublished change${n > 1 ? 's' : ''}`) : 'All changes published';
  $('#gh-connect').hidden = GH.connected; $('#gh-connected').hidden = !GH.connected;
  st.className = 'gh-status ' + (GH.error ? 'err' : GH.busy ? 'busy' : GH.connected ? 'ok' : '');
  st.innerHTML = GH.error ? `${GH.connected ? 'Could not publish' : 'Could not connect'}: ${esc(GH.error)}`
    : GH.busy ? 'Publishing to GitHub…'
    : GH.connected ? `Connected to <b>${esc(GH.s.owner)}/${esc(GH.s.repo)}</b> (${esc(GH.s.branch)}).<br>${n ? `${n} change${n > 1 ? 's' : ''} waiting to be published.` : 'Everything is published.'}${GH.last ? `<br>Last commit: <a href="${esc(GH.last)}" target="_blank" rel="noopener">view on GitHub ↗</a> · the live site refreshes in about a minute.` : ''}`
    : `Not connected. ${n ? `${n} change${n > 1 ? 's are' : ' is'} saved only in this browser.` : ''}`;
}
async function doPublish() {
  if (!GH.connected || GH.busy) return;
  if (!pendingCount()) { updateSync(); return; }
  GH.busy = true; GH.error = null; updateSync();
  // snapshot, so edits made while publishing stay pending instead of being lost
  const snap = { articles: { ...S.local.articles }, deletedA: [...S.local.deletedA], pas: { ...S.local.pas }, deletedP: [...S.local.deletedP], boundaries: S.local.boundaries, sources: new Map(S.sources) };
  const parts = [];
  const na = Object.keys(snap.articles).length, np = Object.keys(snap.pas).length;
  if (na) parts.push(`${na} article${na > 1 ? 's' : ''}`); if (np) parts.push(`${np} protected area${np > 1 ? 's' : ''}`);
  if (snap.deletedA.length + snap.deletedP.length) parts.push(`${snap.deletedA.length + snap.deletedP.length} deletion(s)`);
  if (snap.boundaries) parts.push('PA boundaries'); if (snap.sources.size) parts.push(`${snap.sources.size} source file(s)`);
  try {
    const res = await publish(GH.s, { ...snap, message: `Update via website: ${parts.join(', ')}` });
    S.base.articles = res.articles; S.base.pas = res.pas;
    for (const [id, a] of Object.entries(snap.articles)) if (S.local.articles[id] === a) delete S.local.articles[id];
    for (const [id, p] of Object.entries(snap.pas)) if (S.local.pas[id] === p) delete S.local.pas[id];
    S.local.deletedA = S.local.deletedA.filter(id => !snap.deletedA.includes(id));
    S.local.deletedP = S.local.deletedP.filter(id => !snap.deletedP.includes(id));
    if (snap.boundaries && S.local.boundaries === snap.boundaries) { S.geo.paBoundaries = snap.boundaries; S.local.boundaries = null; }
    for (const k of snap.sources.keys()) S.sources.delete(k);
    if (S.geo.districts) assignDistricts();
    GH.last = res.commitUrl || GH.last; saveLocal();
    flash(res.unchanged ? 'Nothing new to publish – the repo already has these changes.' : 'Published to GitHub. The live site updates in about a minute.');
    buildFilters(); buildPAList(); render();
  } catch (e) {
    GH.error = e.status === 401 ? 'the token is invalid or expired' : e.status === 403 || e.status === 404 ? 'the token has no write access to this repo' : e.message;
  }
  GH.busy = false; updateSync();
  if (!GH.error && pendingCount() && GH.s.auto) { clearTimeout(GH.timer); GH.timer = setTimeout(doPublish, 1200); }
}
async function connect(silent) {
  const s = GH.s;
  try { await testConnection(s); GH.connected = true; GH.error = null; saveSettings(s); if (!silent) flash(`Connected to ${s.owner}/${s.repo}.`); if (pendingCount() && s.auto) doPublish(); }
  catch (e) { GH.connected = false; if (!silent) GH.error = e.status === 401 ? 'the token is invalid or expired' : e.message; }
  updateSync();
}
function initGitHub() {
  GH.s = loadSettings();
  $('#gh-owner').value = GH.s.owner; $('#gh-repo').value = GH.s.repo; $('#gh-branch').value = GH.s.branch;
  $('#gh-remember').checked = !!GH.s.remember; $('#gh-auto').checked = GH.s.auto;
  $('#gh-connect-btn').addEventListener('click', () => {
    Object.assign(GH.s, { owner: $('#gh-owner').value.trim(), repo: $('#gh-repo').value.trim(), branch: $('#gh-branch').value.trim() || 'main', token: $('#gh-token').value.trim(), remember: $('#gh-remember').checked });
    $('#gh-token').value = ''; GH.error = null; connect(false);
  });
  $('#gh-auto').addEventListener('change', e => { GH.s.auto = e.target.checked; saveSettings(GH.s); if (GH.s.auto) doPublish(); });
  $('#gh-publish').addEventListener('click', doPublish);
  $('#gh-disconnect').addEventListener('click', () => { forgetToken(GH.s); GH.connected = false; GH.error = null; updateSync(); });
  $('#sync-badge').addEventListener('click', () => { if (GH.connected) doPublish(); else { switchTab('data-panel'); $('#gh-section').open = true; $('#gh-section').scrollIntoView({ behavior: 'smooth' }); } });
  updateSync();
  if (GH.s.token) connect(true);
}

/* ------------------------------------------------------------------ off-screen rendering (used by the PDF layout) */
/** Draw any view into a hidden SVG at the given size and return it as a string.
 *  legend: 'inside' | 'outside' | 'none'. useZoom: keep the map extent currently shown on screen. */
export function drawMapInto({ viewId, W, H, styleOver = {}, useZoom = false, legend = 'inside' }) {
  derive();
  const st = { ...S.style, ...styleOver, title: '', showLegend: legend !== 'none', legendPos: styleOver.legendPos || S.style.legendPos };
  const host = $('#offscreen'); host.innerHTML = '';
  const sv = d3.select(host).append('svg').attr('class', 'mapsvg').attr('xmlns', 'http://www.w3.org/2000/svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H)
    .attr('style', `background:${st.bg};font-family:${st.fontFamily};--fs:${st.fontSize}px;--ink:${st.textColor};--halo:${st.land}`);
  const w = sv.append('g');
  const L = { base: w.append('g'), viz: w.append('g'), bounds: w.append('g'), labels: w.append('g') }; L.legend = sv.append('g').attr('class', 'legend');
  const view = VIEWS.find(v => v.id === viewId) || VIEWS[0];
  let fitObj = S.geo.country;
  if (useZoom && view.geo && S.ctx && viewId !== 'multiples') {
    const t = S.zoomT, c = S.ctx;
    const pts = [[0, 0], [c.W, 0], [c.W, c.H], [0, c.H], [c.W / 2, c.H / 2]].map(p => c.projection.invert(t.invert(p))).filter(p => p && isFinite(p[0]));
    if (pts.length >= 4) fitObj = { type: 'MultiPoint', coordinates: pts };
  }
  const projection = d3.geoMercator().fitExtent([[8, 8], [W - 8, H - 8]], fitObj);
  const ctx = { W, H, style: st, projection, path: d3.geoPath(projection), layers: L, geo: S.geo, pas: D.pas, paById: D.paById, articles: D.articles,
    stateStats: D.stateStats, districtStats: D.districtStats, subStats: D.subStats, blockStats: D.blockStats, edges: D.edges, tip: () => {}, untip: () => {}, select: () => {}, surfaceRing: st.land, paShapes: matchPAShapes(D.pas) };
  let blocks = [];
  try { blocks = view.fn(ctx) || []; } catch (e) { console.error(e); blocks = [{ type: 'note', title: 'Could not draw this view', text: e.message }]; }
  const isGeo = view.geo && viewId !== 'multiples';
  if (isGeo) drawBoundaries(ctx);
  w.selectAll('.pin').attr('transform', d => (d ? `translate(${d.x},${d.y})` : null)).attr('dx', d => d?.dx ?? null).attr('dy', d => d?.dy ?? null);
  let legendSvg = null, legendW = 0, legendH = 0;
  if (legend !== 'none') {
    drawLegend(ctx, blocks);
    if (legend === 'outside') {
      const node = L.legend.node(), bb = node.getBBox();
      const ls = d3.create('svg').attr('class', 'mapsvg').attr('xmlns', 'http://www.w3.org/2000/svg').attr('viewBox', `${bb.x} ${bb.y} ${bb.width} ${bb.height}`)
        .attr('width', bb.width).attr('height', bb.height).attr('style', sv.attr('style').replace(/background:[^;]+;/, ''));
      [...node.childNodes].forEach(n => ls.node().appendChild(n.cloneNode(true)));
      host.appendChild(ls.node()); legendSvg = svgString(ls.node(), 'none'); legendW = bb.width; legendH = bb.height; ls.remove();
      L.legend.remove();
    }
  }
  let kmPerPx = null;
  if (isGeo) { const a = projection.invert([W / 2 - 50, H / 2]), b = projection.invert([W / 2 + 50, H / 2]); kmPerPx = (d3.geoDistance(a, b) * 6371.0088) / 100; }
  const out = { svg: svgString(sv.node(), st.bg), legendSvg, legendW, legendH, kmPerPx, geo: isGeo, name: view.name };
  host.innerHTML = '';
  return out;
}

/* ------------------------------------------------------------------ dump many articles + dataset switch */
function saveDump() { try { localStorage.setItem(DUMP_KEY, JSON.stringify(S.dump)); } catch { flash('The dump is too large to keep after a reload – it is still available until you close the page.'); } updateDataset(); }
function updateDataset() {
  const sel = $('#dataset');
  sel.innerHTML = `<option value="main">Main data (${allArticlesMainCount()})</option>` + (S.dump.length ? `<option value="dump">Dump (${S.dump.length})</option>` : '');
  if (S.dataset === 'dump' && !S.dump.length) S.dataset = 'main';
  sel.value = S.dataset; sel.hidden = !S.dump.length;
  document.body.classList.toggle('dump-mode', S.dataset === 'dump');
  $('#dump-actions').hidden = !S.dump.length;
  $('#dump-count').textContent = S.dump.length ? `${S.dump.length} articles in the dump.` : '';
}
function allArticlesMainCount() { const d = S.dataset; S.dataset = 'main'; const n = allArticles().length; S.dataset = d; return n; }
let dumpParsed = [];
async function parseDumpInput() {
  const coll = $('#dump-collection').value.trim();
  let arts = parseBulkText($('#dump-text').value, coll);
  for (const f of [...$('#dump-files').files]) {
    try {
      if (/\.docx$/i.test(f.name)) arts.push(...(await parseDocx(f)));
      else if (/\.csv$/i.test(f.name)) arts.push(...parseCSV(await f.text()));
      else if (/\.json$/i.test(f.name)) { const j = JSON.parse(await f.text()); (Array.isArray(j) ? j : j.articles || []).forEach(a => arts.push({ ...a, id: a.id || hashId((a.issue || '') + a.headline), date: a.date || parseDate(a.published_raw || '') })); }
      else arts.push(...parseBulkText(await f.text(), coll || f.name.replace(/\.\w+$/, '')));
    } catch (e) { flash(`Could not read ${f.name}: ${e.message}`); }
  }
  if (coll) arts.forEach(a => (a.collection ||= coll));
  const seen = new Set(); dumpParsed = arts.filter(a => !seen.has(a.id) && seen.add(a.id));
  const pas = allPAs(), dated = dumpParsed.filter(a => a.date).length;
  const linked = dumpParsed.filter(a => detectPAs(a.headline + ' ' + a.description, pas).length).length;
  $('#dump-preview').innerHTML = dumpParsed.length ? `<p><b>${dumpParsed.length}</b> articles recognised · ${dated} with a date · ${linked} mention a known protected area.</p>
    <ol class="small dump-list">${dumpParsed.slice(0, 60).map(a => `<li><b>${esc(a.headline.slice(0, 90))}</b> <span class="muted">${esc(a.published_raw || 'no date')}</span></li>`).join('')}${dumpParsed.length > 60 ? `<li class="muted">… and ${dumpParsed.length - 60} more</li>` : ''}</ol>
    <div class="row"><button class="primary" id="dump-visualise">Visualise as a separate dump</button><button id="dump-replace">Replace current dump</button><button id="dump-main">Add to main data</button></div>
    <p class="small muted">A dump is only for exploring: it doesn't change the main data or your GitHub repo.</p>` : '<p class="muted">Nothing recognised yet. Paste text or choose files.</p>';
}
$('#dump-parse').addEventListener('click', parseDumpInput);
$('#dump-preview').addEventListener('click', e => {
  const id = e.target.id; if (!['dump-visualise', 'dump-replace', 'dump-main'].includes(id)) return;
  if (id === 'dump-main') {
    dumpParsed.forEach(a => { S.local.articles[a.id] = a; S.local.deletedA = S.local.deletedA.filter(x => x !== a.id); });
    S.dataset = 'main'; dataChanged(); flash(`Added ${dumpParsed.length} articles to the main data.`);
  } else {
    const m = new Map((id === 'dump-replace' ? [] : S.dump).map(a => [a.id, a])); dumpParsed.forEach(a => m.set(a.id, a));
    S.dump = [...m.values()]; S.dataset = 'dump'; saveDump(); flash(`Showing the dump: ${S.dump.length} articles. Pick a view below.`);
  }
  dumpParsed = []; $('#dump-preview').innerHTML = ''; $('#dump-text').value = ''; $('#dump-files').value = '';
  updateDataset(); S.filters = { from: null, to: null, themes: new Set(), collection: '', q: '', type: '' }; buildFilters(); render();
  $('#dump-actions').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});
$('#dump-actions').addEventListener('click', e => {
  const b = e.target.closest('[data-goto]');
  if (b) { const [view, opt, val] = b.dataset.goto.split(':'); if (opt) { S.style[opt] = isNaN(+val) ? val : +val; buildStyle(); } S.dataset = S.dump.length ? 'dump' : 'main'; updateDataset(); S.view = view; S.zoomT = d3.zoomIdentity; svg.call(zoom.transform, d3.zoomIdentity); saveLocal(); render(); switchTab('viz-panel'); }
  if (e.target.id === 'dump-to-main') { S.dump.forEach(a => { S.local.articles[a.id] = a; S.local.deletedA = S.local.deletedA.filter(x => x !== a.id); }); const n = S.dump.length; S.dump = []; S.dataset = 'main'; saveDump(); dataChanged(); buildFilters(); render(); flash(`Moved ${n} articles into the main data.`); }
  if (e.target.id === 'dump-clear') { if (!confirm('Delete the whole dump?')) return; S.dump = []; S.dataset = 'main'; saveDump(); buildFilters(); render(); }
});
$('#dataset').addEventListener('change', e => { S.dataset = e.target.value; updateDataset(); S.filters = { from: null, to: null, themes: new Set(), collection: '', q: '', type: '' }; buildFilters(); render(); });

/* ------------------------------------------------------------------ sub-district, block and village boundaries */
const ADMIN_FILE = { sub: 'data/admin/subdistricts.topo.json', block: 'data/admin/blocks.topo.json' };
async function ensureAdmin(level) {
  if (S.geo[level]) return;
  $('#loading').hidden = false; $('#loading').textContent = `Loading ${level === 'sub' ? 'sub-district' : 'block'} boundaries…`;
  try {
    const topo = await fetch(ADMIN_FILE[level]).then(r => r.json());
    const obj = topo.objects[Object.keys(topo.objects)[0]];
    const fc = window.topojson.feature(topo, obj);
    fc.features.forEach((f, i) => (f.properties.__key = `${f.properties.dist}|${f.properties[level === 'sub' ? 'sub' : 'block']}|${i}`));
    S.geo[level] = rewindFC(fc); S.geo[level + 'Mesh'] = window.topojson.mesh(topo, obj, (a, b) => a !== b);
    const key = level === 'sub' ? '__sub' : '__block';
    for (const p of [...S.base.pas, ...Object.values(S.local.pas)]) { const f = S.geo[level].features.find(f => d3.geoContains(f, [p.lon, p.lat])); p[key] = f ? f.properties.__key : null; }
  } catch (e) { flash('Could not load boundaries: ' + e.message); }
  $('#loading').hidden = true; $('#loading').textContent = 'Loading map…';
}
S.villages = new Map(); // slug -> { features, mesh, bbox, name }
async function loadVillageState(slug) {
  if (S.villages.has(slug)) return S.villages.get(slug);
  const entry = S.villageIndex.find(v => v.slug === slug); if (!entry) return null;
  S.villages.set(slug, null); // loading
  flash(`Loading ${entry.villages.toLocaleString()} village boundaries for ${entry.name}…`);
  try {
    const topo = await fetch(`data/villages/${slug}.topo.json`).then(r => r.json());
    const obj = topo.objects.villages;
    const fc = window.topojson.feature(topo, obj);
    fc.features.forEach(f => (f.bbox = d3.geoBounds(f)));
    const v = { slug, name: entry.name, features: fc.features, mesh: window.topojson.mesh(topo, obj) };
    S.villages.set(slug, v); updateVillageMeshes(); render(); return v;
  } catch (e) { S.villages.delete(slug); flash(`Could not load villages for ${entry.name}: ${e.message}`); return null; }
}
function updateVillageMeshes() { S.geo.villageMeshes = [...S.villages.values()].filter(Boolean).map(v => v.mesh); }
function visibleBounds() {
  const c = S.ctx; if (!c) return null;
  const pts = [[0, 0], [c.W, 0], [c.W, c.H], [0, c.H]].map(p => c.projection.invert(S.zoomT.invert(p))).filter(Boolean);
  return [[d3.min(pts, p => p[0]), d3.min(pts, p => p[1])], [d3.max(pts, p => p[0]), d3.max(pts, p => p[1])]];
}
function refreshVillages() {
  const st = S.style;
  if (!st.showVillages || !S.villageIndex?.length) { updateVillageStatus(); return; }
  let want = [];
  if (st.villageMode === 'states') want = st.villageStates;
  else if (S.zoomT.k >= st.villageMinZoom) {
    const b = visibleBounds();
    if (b) want = S.villageIndex.filter(v => v.bbox[0] < b[1][0] && v.bbox[2] > b[0][0] && v.bbox[1] < b[1][1] && v.bbox[3] > b[0][1]).sort((x, y) => x.villages - y.villages).slice(0, 4).map(v => v.slug);
  }
  want.filter(sl => !S.villages.has(sl)).forEach(loadVillageState);
  updateVillageStatus(want);
}
function updateVillageStatus(want = []) {
  const el = $('#village-status'); if (!el) return;
  const loaded = [...S.villages.values()].filter(Boolean);
  el.textContent = !S.style.showVillages ? '' : S.style.villageMode === 'auto' && S.zoomT.k < S.style.villageMinZoom
    ? `Zoom in (level ${S.style.villageMinZoom}+, now ${S.zoomT.k.toFixed(1)}) to see village boundaries.`
    : loaded.length ? `Villages loaded: ${loaded.map(v => v.name).join(', ')}.` : want.length ? 'Loading villages…' : 'No village data for this area.';
}
function villageStatesControl() {
  const idx = S.villageIndex || [];
  return `<div class="ctl"><span>States for village boundaries (used when “Only the states I tick” is chosen)</span><div class="vstates">${idx.map(v => `<label class="ctl check small"><input type="checkbox" data-vstate="${v.slug}" ${S.style.villageStates.includes(v.slug) ? 'checked' : ''}> ${esc(v.name)} <span class="muted">(${(v.villages / 1000).toFixed(1)}k · ${(v.bytes / 1e6).toFixed(1)} MB)</span></label>`).join('')}</div>
    <p id="village-status" class="small muted"></p><p class="small muted">Village data: LGD/Survey of India via india-geodata (CC0). Not available for ${idx.length ? 'Arunachal Pradesh, Himachal Pradesh, Jammu & Kashmir, Ladakh, Manipur, Meghalaya, Mizoram, Nagaland and Sikkim' : '—'}.</p></div>`;
}
// hover: show the village / tehsil under the cursor
let hoverRaf = null;
svg.on('mousemove.admin', e => {
  if (hoverRaf || !S.style.showVillages || !S.villages.size) return;
  if (e.target !== svg.node() && !e.target.closest('.world > g:first-child')) return; // only over the background / land
  hoverRaf = requestAnimationFrame(() => {
    hoverRaf = null;
    if (S.style.villageMode === 'auto' && S.zoomT.k < S.style.villageMinZoom) return;
    const [x, y] = d3.pointer(e, world.node()), ll = S.ctx.projection.invert([x, y]); if (!ll) return;
    for (const v of S.villages.values()) {
      if (!v) continue;
      const f = v.features.find(f => ll[0] >= f.bbox[0][0] && ll[0] <= f.bbox[1][0] && ll[1] >= f.bbox[0][1] && ll[1] <= f.bbox[1][1] && d3.geoContains(f, ll));
      if (f) { const p = f.properties; tip(`<b>${esc(p.name || 'Unnamed village')}</b><div class="muted">${[p.block && p.block + ' block', p.sub && p.sub + ' tehsil', p.dist].filter(Boolean).map(esc).join(' · ')}</div><div class="muted small">${esc(v.name)}${p.code ? ' · LGD ' + p.code : ''}</div>`, e); return; }
    }
    untip();
  });
});
svg.on('mouseleave.admin', untip);

// find a village by name and zoom to it
async function findVillage(q) {
  q = q.trim().toLowerCase(); const out = $('#village-results');
  if (q.length < 2) { out.innerHTML = ''; return; }
  const slug = $('#village-state').value;
  if (slug && !S.villages.get(slug)) { out.innerHTML = '<li class="muted">Loading villages…</li>'; await loadVillageState(slug); }
  const pool = (slug ? [S.villages.get(slug)] : [...S.villages.values()]).filter(Boolean);
  if (!pool.length) { out.innerHTML = '<li class="muted">Choose a state first.</li>'; return; }
  const hits = [];
  for (const v of pool) for (const f of v.features) { const n = (f.properties.name || '').toLowerCase(); if (n.startsWith(q) || (q.length > 3 && n.includes(q))) { hits.push({ v, f, exact: n === q, starts: n.startsWith(q) }); if (hits.length > 400) break; } }
  hits.sort((a, b) => b.exact - a.exact || b.starts - a.starts || a.f.properties.name.localeCompare(b.f.properties.name));
  out.innerHTML = hits.slice(0, 12).map((h, i) => `<li><button class="link" data-hit="${i}">${esc(h.f.properties.name)}</button> <span class="muted small">${esc([h.f.properties.sub, h.f.properties.dist].filter(Boolean).join(', '))}</span></li>`).join('') || '<li class="muted">No village found.</li>';
  out._hits = hits;
}
function zoomToFeature(f) {
  const c = S.ctx, [[x0, y0], [x1, y1]] = c.path.bounds(f);
  const k = Math.min(120, 0.18 / Math.max((x1 - x0) / c.W, (y1 - y0) / c.H, 1e-6));
  const t = d3.zoomIdentity.translate(c.W / 2, c.H / 2).scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
  svg.transition().duration(900).call(zoom.transform, t);
  S.highlight = f; drawHighlight();
}
function drawHighlight() {
  layers.labels.selectAll('.hl-village').remove();
  const f = S.highlight; if (!f || !S.ctx) return;
  const g = layers.labels.append('g').attr('class', 'hl-village');
  g.append('path').datum(f).attr('d', S.ctx.path).attr('fill', '#d1495b').attr('fill-opacity', 0.15).attr('stroke', '#d1495b').attr('stroke-width', 2.5).attr('vector-effect', 'non-scaling-stroke');
  const [x, y] = S.ctx.path.centroid(f);
  g.append('text').attr('class', 'halo-label pin').datum({ x, y, dx: 0, dy: -10 }).attr('text-anchor', 'middle').style('font-weight', 700).text(f.properties.name);
  g.on('click', () => { S.highlight = null; drawHighlight(); });
  updatePins();
}
function initVillageSearch() {
  $('#village-state').innerHTML = '<option value="">State…</option>' + (S.villageIndex || []).map(v => `<option value="${v.slug}">${esc(v.name)}</option>`).join('');
  let t; $('#village-q').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => findVillage(e.target.value), 200); });
  $('#village-state').addEventListener('change', () => findVillage($('#village-q').value));
  $('#village-results').addEventListener('click', e => {
    const b = e.target.closest('[data-hit]'); if (!b) return; const h = $('#village-results')._hits[+b.dataset.hit];
    if (!S.style.showVillages) { S.style.showVillages = true; buildStyle(); saveLocal(); render(); }
    zoomToFeature(h.f); const p = h.f.properties;
    flash(`${p.name} · ${[p.block && p.block + ' block', p.sub && p.sub + ' tehsil', p.dist, h.v.name].filter(Boolean).join(' · ')}`);
  });
}
