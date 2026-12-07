// All visualisation types. Each renderer draws into ctx.layers and returns legend blocks.
import { THEMES, OTHER_THEME, PA_TYPES, primaryType } from './extract.js';
const d3 = window.d3;

/* ------------------------------------------------------------------ colours */
const REF_BLUE = ['#cce3fd', '#84b9f3', '#338ced', '#2370cd', '#0e3d7e'];
export const SEQ_SCHEMES = {
  'Reference blue': d3.interpolateRgbBasis(REF_BLUE),
  'Greens': d3.interpolateGreens, 'Blues': d3.interpolateBlues, 'Oranges': d3.interpolateOranges,
  'Reds': d3.interpolateReds, 'Purples': d3.interpolatePurples, 'Greys': d3.interpolateGreys,
  'YlGn': d3.interpolateYlGn, 'YlGnBu': d3.interpolateYlGnBu, 'YlOrRd': d3.interpolateYlOrRd,
  'YlOrBr': d3.interpolateYlOrBr, 'BuGn': d3.interpolateBuGn, 'PuBuGn': d3.interpolatePuBuGn,
  'Viridis': d3.interpolateViridis, 'Magma': d3.interpolateMagma, 'Inferno': d3.interpolateInferno,
  'Cividis': d3.interpolateCividis, 'Turbo (not colour-blind safe)': d3.interpolateTurbo,
};
export const CAT_SCHEMES = {
  'Reference': ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  'Tableau 10': d3.schemeTableau10, 'Set 2': d3.schemeSet2, 'Dark 2': d3.schemeDark2,
  'Paired': d3.schemePaired, 'Earth': ['#7f5539', '#588157', '#bc6c25', '#3a5a40', '#dda15e', '#606c38', '#a3b18a', '#283618'],
};
const BIVAR = { // 3x3 (x: low→high, y: low→high), Stevens blue/pink
  'Blue–Pink': ['#e8e8e8', '#ace4e4', '#5ac8c8', '#dfb0d6', '#a5add3', '#5698b9', '#be64ac', '#8c62aa', '#3b4994'],
  'Green–Purple': ['#e8e8e8', '#b5c0da', '#6c83b5', '#b8d6be', '#90b2b3', '#567994', '#73ae80', '#5a9178', '#2a5a5b'],
};
export const BIVAR_SCHEMES = Object.keys(BIVAR);

export const themeColor = (style, id) => {
  const pal = CAT_SCHEMES[style.catScheme] || CAT_SCHEMES.Reference;
  if (style.themeColors && style.themeColors[id]) return style.themeColors[id];
  const i = THEMES.findIndex(t => t.id === id);
  return i < 0 ? '#9aa09c' : pal[i % pal.length];
};
const TYPE_SYMBOL = { TR: d3.symbolTriangle, NP: d3.symbolCircle, WLS: d3.symbolSquare, BR: d3.symbolDiamond, CR: d3.symbolStar };

function interp(style) {
  const f = SEQ_SCHEMES[style.seqScheme] || SEQ_SCHEMES['Reference blue'];
  // keep the lightest end visible on the land fill
  const g = t => f(0.12 + 0.88 * t);
  return style.reverse ? t => g(1 - t) : g;
}

function jenks(values, k) {
  const v = [...values].sort((a, b) => a - b), n = v.length;
  if (n <= k) return [...new Set(v)];
  const mat1 = Array.from({ length: n + 1 }, () => Array(k + 1).fill(0));
  const mat2 = Array.from({ length: n + 1 }, () => Array(k + 1).fill(Infinity));
  for (let j = 1; j <= k; j++) { mat1[1][j] = 1; mat2[1][j] = 0; }
  for (let l = 2; l <= n; l++) {
    let s1 = 0, s2 = 0, w = 0;
    for (let m = 1; m <= l; m++) {
      const i3 = l - m + 1, val = v[i3 - 1];
      s2 += val * val; s1 += val; w++;
      const vr = s2 - (s1 * s1) / w, i4 = i3 - 1;
      if (i4 !== 0) for (let j = 2; j <= k; j++) if (mat2[l][j] >= vr + mat2[i4][j - 1]) { mat1[l][j] = i3; mat2[l][j] = vr + mat2[i4][j - 1]; }
    }
    mat1[l][1] = 1; mat2[l][1] = s2 - (s1 * s1) / w;
  }
  const br = []; let kk = n;
  for (let j = k; j >= 2; j--) { const id = mat1[kk][j] - 2; br.push(v[id]); kk = mat1[kk][j] - 1; }
  return br.reverse();
}

/** Returns {color(v), legend} for positive values; 0/undefined = no data colour. */
export function seqScale(values, style, title) {
  const vals = values.filter(v => v > 0);
  const I = interp(style);
  if (!vals.length) return { color: () => style.noData, legend: { type: 'note', title, text: 'No data for current filter' } };
  const [mn, mx] = d3.extent(vals);
  if (style.method === 'continuous' || mn === mx) {
    const s = d3.scaleLinear().domain([mn, mx]).range([0, 1]);
    return { color: v => (v > 0 ? I(mn === mx ? 1 : s(v)) : style.noData), legend: { type: 'gradient', title, min: mn, max: mx, I, noData: style.noData } };
  }
  const k = Math.max(2, Math.min(+style.classes || 5, 9));
  let thresholds;
  if (style.method === 'equal') thresholds = d3.range(1, k).map(i => mn + (i * (mx - mn)) / k);
  else if (style.method === 'jenks') thresholds = jenks(vals, k);
  else thresholds = d3.range(1, k).map(i => d3.quantile([...vals].sort(d3.ascending), i / k));
  if (vals.every(Number.isInteger)) thresholds = thresholds.map(t => Math.ceil(t)); // whole counts → whole-number classes
  thresholds = [...new Set(thresholds.map(t => +(+t).toFixed(2)))].filter(t => t > mn && t <= mx);
  const colors = d3.range(thresholds.length + 1).map(i => I(thresholds.length ? i / thresholds.length : 1));
  const sc = d3.scaleThreshold().domain(thresholds).range(colors);
  const edges = [mn, ...thresholds, mx];
  const fmt = d3.format('~r');
  const ints = vals.every(Number.isInteger);
  const rangeLabel = (lo, hi) => (lo === hi ? fmt(lo) : `${fmt(lo)} – ${fmt(hi)}`);
  const items = colors.map((c, i) => ({ color: c, label: ints
    ? rangeLabel(edges[i], i === colors.length - 1 ? edges[i + 1] : edges[i + 1] - 1)
    : `${fmt(+edges[i].toFixed(1))} – ${fmt(+edges[i + 1].toFixed(1))}` }));
  return { color: v => (v > 0 ? sc(v) : style.noData), legend: { type: 'steps', title, items, noData: style.noData } };
}

/* ------------------------------------------------------------------ helpers */
const rng = seed => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const METRIC_LABEL = { articles: 'Articles', pas: 'Protected areas mentioned', mentions: 'Mentions', density: 'Articles per PA' };
const unitValue = (st, metric) => (!st ? 0 : metric === 'pas' ? st.pas.size : metric === 'mentions' ? st.mentions : metric === 'density' ? (st.pas.size ? st.articles.size / st.pas.size : 0) : st.articles.size);
const ABBR = { 'Andaman & Nicobar': 'AN', 'Andhra Pradesh': 'AP', 'Arunachal Pradesh': 'AR', 'Assam': 'AS', 'Bihar': 'BR', 'Chandigarh': 'CH', 'Chhattisgarh': 'CG', 'Dadra & Nagar Haveli': 'DN', 'Daman & Diu': 'DD', 'Delhi': 'DL', 'Goa': 'GA', 'Gujarat': 'GJ', 'Haryana': 'HR', 'Himachal Pradesh': 'HP', 'Jammu & Kashmir': 'JK', 'Jharkhand': 'JH', 'Karnataka': 'KA', 'Kerala': 'KL', 'Ladakh': 'LA', 'Lakshadweep': 'LD', 'Madhya Pradesh': 'MP', 'Maharashtra': 'MH', 'Manipur': 'MN', 'Meghalaya': 'ML', 'Mizoram': 'MZ', 'Nagaland': 'NL', 'Odisha': 'OD', 'Puducherry': 'PY', 'Punjab': 'PB', 'Rajasthan': 'RJ', 'Sikkim': 'SK', 'Tamil Nadu': 'TN', 'Telangana': 'TS', 'Tripura': 'TR', 'Uttar Pradesh': 'UP', 'Uttarakhand': 'UK', 'West Bengal': 'WB' };
const abbrev = n => ABBR[n] || n.split(/[\s&]+/).filter(Boolean).map(w => w[0]).join('').toUpperCase();
const paXY = (ctx, pa) => ctx.projection([pa.lon, pa.lat]);
function areaRadiusPx(ctx, pa) {
  const rKm = Math.sqrt((pa.area_km2 || 100) / Math.PI);
  const a = ctx.projection([pa.lon, pa.lat]), b = ctx.projection([pa.lon, pa.lat + rKm / 111]);
  return Math.abs(a[1] - b[1]);
}
const listArticles = ids => ids;

function pin(sel) { return sel.classed('pin', true); }
function tipFor(ctx, html) { return { mouseenter: e => ctx.tip(html(), e), mousemove: e => ctx.tip(null, e), mouseleave: () => ctx.untip() }; }
function on(sel, ctx, html, select) {
  sel.on('mouseenter', (e, d) => ctx.tip(html(d), e)).on('mousemove', e => ctx.tip(null, e)).on('mouseleave', () => ctx.untip());
  if (select) sel.style('cursor', 'pointer').on('click', (e, d) => { e.stopPropagation(); ctx.select(select(d)); });
  return sel;
}
const paSel = pa => ({ kind: 'pa', id: pa.id, title: pa.name });
const stateSel = name => ({ kind: 'state', id: name, title: name });

function paTip(ctx, pa) {
  const s = pa.stats;
  const th = s.themes.size ? [...s.themes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t, n]) => `${(THEMES.find(x => x.id === t) || OTHER_THEME).label} (${n})`).join('<br>') : '';
  return `<b>${pa.name}</b><div class="muted">${pa.type} · ${pa.states.join(', ')}${pa.area_km2 ? ' · ' + d3.format(',')(pa.area_km2) + ' km²' : ''}</div>
  <div><b>${s.articles.length}</b> article${s.articles.length === 1 ? '' : 's'}${s.years.length ? ` · ${d3.min(s.years)}–${d3.max(s.years)}` : ''}</div>${th ? `<div class="muted">${th}</div>` : ''}`;
}
function unitTip(name, st, metric) {
  return `<b>${name}</b><div>${METRIC_LABEL[metric]}: <b>${d3.format('~r')(+unitValue(st, metric).toFixed(2))}</b></div>
  <div class="muted">${st ? `${st.articles.size} articles · ${st.pas.size} PAs · ${st.mentions} mentions` : 'No mentions'}</div>`;
}

function landFill(ctx) {
  ctx.layers.base.append('path').datum(ctx.geo.country).attr('d', ctx.path).attr('fill', ctx.style.land).attr('stroke', 'none');
}
function paLabels(ctx, pas) {
  if (!ctx.style.labelPAs) return;
  const g = ctx.layers.labels;
  pas.forEach(pa => {
    const [x, y] = paXY(ctx, pa);
    g.append('text').attr('class', 'halo-label pin').datum({ x, y, dx: 8, dy: 3 }).text(pa.short || pa.name.replace(/ (Tiger Reserve|Biosphere Reserve|NP|WLS).*$/, ''));
  });
}
function stateLabels(ctx) {
  if (!ctx.style.labelStates) return;
  ctx.geo.states.features.forEach(f => {
    const [x, y] = ctx.path.centroid(f); if (!isFinite(x)) return;
    ctx.layers.labels.append('text').attr('class', 'halo-label state-label pin').attr('text-anchor', 'middle').datum({ x, y, dx: 0, dy: 3 }).text(abbrev(f.properties.name));
  });
}
const sizeLegend = (title, max, rmax, fmt = d3.format('~r')) => ({ type: 'size', title, values: [max, max / 4, max / 16].filter(v => v >= 1).map(v => Math.round(v)).filter((v, i, a) => a.indexOf(v) === i), r: v => Math.sqrt(v / max) * rmax, fmt });

/* ------------------------------------------------------------------ geographic renderers */

function thematic(ctx) {
  const { style } = ctx; landFill(ctx);
  const pas = ctx.pas.filter(p => p.stats.articles.length || style.showUnmentioned);
  const g = ctx.layers.viz;
  if (style.showAreaCircles) {
    pas.forEach(pa => {
      const dom = pa.stats.domTheme;
      if (ctx.paShapes[pa.id]) g.append('path').datum(ctx.paShapes[pa.id]).attr('d', ctx.path).attr('fill', dom ? themeColor(style, dom) : style.noData).attr('fill-opacity', 0.28).attr('stroke', dom ? themeColor(style, dom) : '#999').attr('stroke-width', 0.8);
      else { const [x, y] = paXY(ctx, pa); g.append('circle').attr('cx', x).attr('cy', y).attr('r', areaRadiusPx(ctx, pa)).attr('fill', dom ? themeColor(style, dom) : style.noData).attr('fill-opacity', 0.22).attr('stroke', 'none'); }
    });
  }
  const sz = 11 * 11 * (style.symbolScale || 1);
  pas.sort((a, b) => a.stats.articles.length - b.stats.articles.length).forEach(pa => {
    const [x, y] = paXY(ctx, pa), dom = pa.stats.domTheme, t = primaryType(pa.type);
    on(pin(g.append('path')).datum({ x, y, pa }).attr('d', d3.symbol(TYPE_SYMBOL[t], dom ? sz : sz * 0.45)())
      .attr('fill', dom ? themeColor(style, dom) : '#b9beba').attr('stroke', ctx.surfaceRing).attr('stroke-width', 1.5),
      ctx, d => paTip(ctx, d.pa), d => paSel(d.pa));
  });
  paLabels(ctx, pas.filter(p => p.stats.articles.length)); stateLabels(ctx);
  const usedThemes = new Set(pas.map(p => p.stats.domTheme).filter(Boolean));
  return [
    { type: 'cat', title: 'Main theme', items: THEMES.filter(t => usedThemes.has(t.id)).map(t => ({ label: t.label, color: themeColor(style, t.id) })) },
    { type: 'cat', title: 'PA type', items: Object.keys(TYPE_SYMBOL).filter(k => pas.some(p => primaryType(p.type) === k)).map(k => ({ label: PA_TYPES[k], color: ctx.style.textColor, symbol: TYPE_SYMBOL[k] })) },
  ];
}

function proportional(ctx) {
  const { style } = ctx; landFill(ctx);
  const pas = ctx.pas.filter(p => p.stats.articles.length).sort((a, b) => b.stats.articles.length - a.stats.articles.length);
  const max = d3.max(pas, p => p.stats.articles.length) || 1, rmax = style.symbolMax;
  const r = v => Math.max(3, Math.sqrt(v / max) * rmax);
  const years = pas.map(p => d3.max(p.stats.years)).filter(Boolean);
  const [y0, y1] = d3.extent(years); const I = interp(style);
  const col = y => (y0 === y1 ? I(1) : I((y - y0) / (y1 - y0)));
  pas.forEach(pa => {
    const [x, y] = paXY(ctx, pa);
    on(pin(ctx.layers.viz.append('circle')).datum({ x, y, pa }).attr('r', r(pa.stats.articles.length))
      .attr('fill', col(d3.max(pa.stats.years))).attr('fill-opacity', style.opacity).attr('stroke', ctx.surfaceRing).attr('stroke-width', 1.5),
      ctx, d => paTip(ctx, d.pa), d => paSel(d.pa));
  });
  paLabels(ctx, pas); stateLabels(ctx);
  return [sizeLegend('Articles per protected area', max, rmax), { type: 'gradient', title: 'Most recent mention', min: y0, max: y1, I, fmt: d3.format('d') }];
}

function choropleth(ctx) {
  const { style } = ctx;
  const U = {
    state: ctx.geo.states && { feats: ctx.geo.states.features, stats: ctx.stateStats, key: f => f.properties.name, label: f => f.properties.name },
    district: ctx.geo.districts && { feats: ctx.geo.districts.features, stats: ctx.districtStats, key: f => f.properties.__key, label: f => `${f.properties.name} (${f.properties.state})` },
    subdistrict: ctx.geo.sub && { feats: ctx.geo.sub.features, stats: ctx.subStats, key: f => f.properties.__key, label: f => `${f.properties.sub} tehsil (${f.properties.dist})` },
    block: ctx.geo.block && { feats: ctx.geo.block.features, stats: ctx.blockStats, key: f => f.properties.__key, label: f => `${f.properties.block} block (${f.properties.dist})` },
  };
  const unit = U[style.unit] ? style.unit : 'state', u = U[unit];
  const feats = u.feats, stats = u.stats, key = u.key;
  const vals = feats.map(f => unitValue(stats.get(key(f)), style.metric));
  const sc = seqScale(vals, style, `${METRIC_LABEL[style.metric]} per ${unit === 'subdistrict' ? 'sub-district (tehsil)' : unit}`);
  on(ctx.layers.viz.selectAll('path.unit').data(feats).join('path').attr('class', 'unit').attr('d', ctx.path)
    .attr('fill', f => sc.color(unitValue(stats.get(key(f)), style.metric))).attr('fill-opacity', style.opacity)
    .attr('stroke', ctx.style.land).attr('stroke-width', unit === 'state' ? 0.5 : 0.2).attr('vector-effect', 'non-scaling-stroke'),
    ctx, f => unitTip(u.label(f), stats.get(key(f)), style.metric),
    f => ({ kind: unit, id: key(f), title: u.label(f) }));
  if (style.choroPoints) ctx.pas.filter(p => p.stats.articles.length).forEach(pa => { const [x, y] = paXY(ctx, pa); pin(ctx.layers.viz.append('circle')).datum({ x, y }).attr('r', 2.5).attr('fill', style.textColor).attr('pointer-events', 'none'); });
  stateLabels(ctx);
  return [sc.legend];
}

function bivariate(ctx) {
  const { style } = ctx;
  const feats = ctx.geo.states.features;
  const xs = feats.map(f => unitValue(ctx.stateStats.get(f.properties.name), 'pas'));
  const ys = feats.map(f => unitValue(ctx.stateStats.get(f.properties.name), 'articles'));
  const tert = arr => { const v = arr.filter(x => x > 0).sort(d3.ascending); return [d3.quantile(v, 1 / 3) || 1, d3.quantile(v, 2 / 3) || 1]; };
  const tx = tert(xs), ty = tert(ys);
  const cls = (v, t) => (v <= t[0] ? 0 : v <= t[1] ? 1 : 2);
  const pal = BIVAR[style.bivarScheme] || BIVAR['Blue–Pink'];
  on(ctx.layers.viz.selectAll('path').data(feats).join('path').attr('d', ctx.path)
    .attr('fill', (f, i) => (xs[i] || ys[i] ? pal[cls(ys[i], ty) * 3 + cls(xs[i], tx)] : style.noData)).attr('fill-opacity', style.opacity)
    .attr('stroke', style.land).attr('stroke-width', 0.5).attr('vector-effect', 'non-scaling-stroke'),
    ctx, f => unitTip(f.properties.name, ctx.stateStats.get(f.properties.name), 'articles'), f => stateSel(f.properties.name));
  stateLabels(ctx);
  return [{ type: 'bivar', title: 'Bivariate (terciles)', pal, xLabel: 'PAs mentioned →', yLabel: 'Articles →' }];
}

// shared cell aggregation for pixel + hex: value = articles of PAs whose area overlaps the cell
function cellValue(ctx, cx, cy, half) {
  let v = 0; const hit = [];
  for (const pa of ctx.pasActive) {
    const [x, y] = pa.__xy, r = Math.max(pa.__r, half * 0.75);
    if ((x - cx) ** 2 + (y - cy) ** 2 <= (r + half * 0.25) ** 2) { v += pa.stats.articles.length; hit.push(pa); }
  }
  return { v, hit };
}
function prepCells(ctx) {
  ctx.pasActive = ctx.pas.filter(p => p.stats.articles.length);
  ctx.pasActive.forEach(p => { p.__xy = paXY(ctx, p); p.__r = areaRadiusPx(ctx, p); });
  const [[x0, y0], [x1, y1]] = ctx.path.bounds(ctx.geo.country);
  return { x0, y0, x1, y1 };
}
const inLand = (ctx, x, y) => { const ll = ctx.projection.invert([x, y]); return ll && d3.geoContains(ctx.geo.country, ll); };
function cellLegend(ctx, cells, title) {
  const sc = seqScale(cells.map(c => c.v), ctx.style, title);
  return sc;
}
function pixel(ctx) {
  const { style } = ctx; const s = Math.max(4, +style.cellSize); const b = prepCells(ctx);
  const cells = [];
  for (let y = b.y0; y < b.y1; y += s) for (let x = b.x0; x < b.x1; x += s) {
    if (!inLand(ctx, x + s / 2, y + s / 2)) continue;
    cells.push({ x, y, ...cellValue(ctx, x + s / 2, y + s / 2, s / 2) });
  }
  const sc = cellLegend(ctx, cells, 'Articles touching each pixel');
  const gap = +style.pixelGap;
  on(ctx.layers.viz.selectAll('rect').data(cells).join('rect').attr('x', d => d.x + gap / 2).attr('y', d => d.y + gap / 2)
    .attr('width', s - gap).attr('height', s - gap).attr('rx', style.pixelRound ? (s - gap) / 2 : 0)
    .attr('fill', d => (d.v ? sc.color(d.v) : style.land)).attr('stroke', d => (d.v ? 'none' : style.noData)).attr('stroke-width', 0.5)
    .attr('fill-opacity', d => (d.v ? style.opacity : 1)),
    ctx, d => (d.v ? `<b>${d.v} article mentions</b><div class="muted">${d.hit.map(p => p.name).join('<br>')}</div>` : 'No mentions'),
    d => (d.hit.length ? { kind: 'pas', id: d.hit.map(p => p.id), title: d.hit.map(p => p.name).join(', ') } : null));
  paLabels(ctx, ctx.pasActive);
  return [sc.legend];
}
function hexbin(ctx) {
  const { style } = ctx; const r = Math.max(4, +style.cellSize * 0.62); const b = prepCells(ctx);
  const w = Math.sqrt(3) * r, h = 1.5 * r, cells = [];
  let row = 0;
  for (let y = b.y0; y < b.y1 + r; y += h, row++) for (let x = b.x0 + (row % 2 ? w / 2 : 0); x < b.x1 + w; x += w) {
    if (!inLand(ctx, x, y)) continue;
    cells.push({ x, y, ...cellValue(ctx, x, y, r) });
  }
  const sc = cellLegend(ctx, cells, 'Articles touching each hexagon');
  const hex = d3.range(6).map(i => { const a = (Math.PI / 3) * i + Math.PI / 6; const rr = r - +style.pixelGap / 2; return [rr * Math.cos(a), rr * Math.sin(a)]; });
  on(ctx.layers.viz.selectAll('path').data(cells).join('path').attr('d', d => 'M' + hex.map(p => [p[0] + d.x, p[1] + d.y].join(',')).join('L') + 'Z')
    .attr('fill', d => (d.v ? sc.color(d.v) : style.land)).attr('stroke', d => (d.v ? 'none' : style.noData)).attr('stroke-width', 0.5)
    .attr('fill-opacity', d => (d.v ? style.opacity : 1)),
    ctx, d => (d.v ? `<b>${d.v} article mentions</b><div class="muted">${d.hit.map(p => p.name).join('<br>')}</div>` : 'No mentions'),
    d => (d.hit.length ? { kind: 'pas', id: d.hit.map(p => p.id), title: d.hit.map(p => p.name).join(', ') } : null));
  paLabels(ctx, ctx.pasActive);
  return [sc.legend];
}

function heatmap(ctx) {
  const { style } = ctx; landFill(ctx);
  const pts = ctx.pas.filter(p => p.stats.articles.length).map(p => ({ p, xy: paXY(ctx, p), w: p.stats.articles.length }));
  const clipId = 'clip-' + Math.random().toString(36).slice(2);
  ctx.layers.viz.append('clipPath').attr('id', clipId).append('path').datum(ctx.geo.country).attr('d', ctx.path);
  const dens = d3.contourDensity().x(d => d.xy[0]).y(d => d.xy[1]).weight(d => d.w).size([ctx.W, ctx.H]).bandwidth(+style.bandwidth).thresholds(Math.max(4, +style.classes * 2))(pts);
  const I = interp(style); const mx = d3.max(dens, d => d.value) || 1;
  ctx.layers.viz.append('g').attr('clip-path', `url(#${clipId})`).selectAll('path').data(dens).join('path')
    .attr('d', d3.geoPath()).attr('fill', d => I(d.value / mx)).attr('fill-opacity', style.opacity).attr('stroke', 'none');
  on(ctx.layers.viz.selectAll('circle.pt').data(pts).join('circle').attr('class', 'pt pin').each(d => { d.x = d.xy[0]; d.y = d.xy[1]; })
    .attr('r', 2.5).attr('fill', style.textColor), ctx, d => paTip(ctx, d.p), d => paSel(d.p));
  paLabels(ctx, pts.map(d => d.p));
  return [{ type: 'gradient', title: 'Mention density (kernel)', min: 'low', max: 'high', I }];
}

function dotDensity(ctx) {
  const { style } = ctx; landFill(ctx);
  const R = rng(42); const dots = [];
  const per = Math.max(1, +style.dotValue || 1);
  for (const f of ctx.geo.states.features) {
    const st = ctx.stateStats.get(f.properties.name); if (!st) continue;
    const [[a, b], [c, d]] = d3.geoBounds(f);
    const byTheme = d3.rollup(st.mentionList, v => v.length, m => m.theme);
    for (const [theme, n] of byTheme) {
      for (let i = 0; i < Math.round(n / per); i++) {
        let tries = 0, ll;
        do { ll = [a + R() * (c - a), b + R() * (d - b)]; } while (!d3.geoContains(f, ll) && ++tries < 200);
        const [x, y] = ctx.projection(ll); dots.push({ x, y, theme, state: f.properties.name });
      }
    }
  }
  on(pin(ctx.layers.viz.selectAll('circle').data(d3.shuffle(dots, R)).join('circle')).attr('r', +style.dotSize || 3)
    .attr('fill', d => themeColor(style, d.theme)).attr('fill-opacity', style.opacity),
    ctx, d => unitTip(d.state, ctx.stateStats.get(d.state), 'mentions'), d => stateSel(d.state));
  stateLabels(ctx);
  const used = new Set(dots.map(d => d.theme));
  return [{ type: 'cat', title: `1 dot = ${per} article mention${per > 1 ? 's' : ''} (placed randomly within the state)`, items: [...THEMES, OTHER_THEME].filter(t => used.has(t.id)).map(t => ({ label: t.label, color: themeColor(style, t.id) })) }];
}

function dorling(ctx) {
  const { style } = ctx; landFill(ctx);
  const nodes = ctx.geo.states.features.map(f => {
    const st = ctx.stateStats.get(f.properties.name); const v = unitValue(st, style.metric); const [x, y] = ctx.path.centroid(f);
    return { name: f.properties.name, v, st, x, y, x0: x, y0: y };
  }).filter(n => n.v > 0 && isFinite(n.x));
  const max = d3.max(nodes, n => n.v) || 1, rmax = style.symbolMax * 1.6;
  nodes.forEach(n => (n.r = Math.max(6, Math.sqrt(n.v / max) * rmax)));
  const sim = d3.forceSimulation(nodes).force('x', d3.forceX(d => d.x0).strength(0.4)).force('y', d3.forceY(d => d.y0).strength(0.4))
    .force('c', d3.forceCollide(d => d.r + 1.5)).stop();
  for (let i = 0; i < 220; i++) sim.tick();
  const sc = seqScale(nodes.map(n => n.v), style, METRIC_LABEL[style.metric] + ' (colour)');
  const g = ctx.layers.viz.selectAll('g').data(nodes).join('g').attr('transform', d => `translate(${d.x},${d.y})`);
  on(g.append('circle').attr('r', d => d.r).attr('fill', d => sc.color(d.v)).attr('fill-opacity', style.opacity).attr('stroke', ctx.surfaceRing).attr('stroke-width', 1.5).attr('vector-effect', 'non-scaling-stroke'),
    ctx, d => unitTip(d.name, d.st, style.metric), d => stateSel(d.name));
  g.filter(d => d.r > 13).append('text').attr('class', 'halo-label').attr('text-anchor', 'middle').attr('dy', 4).text(d => abbrev(d.name)).attr('pointer-events', 'none');
  return [sizeLegend(METRIC_LABEL[style.metric] + ' (size)', max, rmax), sc.legend];
}

function flows(ctx) {
  const { style } = ctx; landFill(ctx);
  const edges = ctx.edges.filter(e => e.w >= (+style.arcMin || 1)); const max = d3.max(edges, e => e.w) || 1;
  const I = interp(style);
  const g = ctx.layers.viz;
  edges.sort((a, b) => a.w - b.w).forEach(e => {
    const [x1, y1] = paXY(ctx, e.a), [x2, y2] = paXY(ctx, e.b);
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1, bend = +style.arcBend || 0.25;
    const cx = mx - dy * bend, cy = my + dx * bend;
    on(g.append('path').datum(e).attr('d', `M${x1},${y1} Q${cx},${cy} ${x2},${y2}`).attr('fill', 'none')
      .attr('stroke', I(0.25 + 0.75 * (e.w / max))).attr('stroke-opacity', style.opacity * 0.6).attr('stroke-width', 1 + 4 * (e.w / max)).attr('vector-effect', 'non-scaling-stroke').attr('stroke-linecap', 'round'),
      ctx, d => `<b>${d.a.name} ↔ ${d.b.name}</b><div>${d.w} shared article${d.w > 1 ? 's' : ''}</div>`, d => ({ kind: 'articles', id: d.arts, title: `${d.a.name} ↔ ${d.b.name}` }));
  });
  const pas = ctx.pas.filter(p => p.stats.articles.length);
  pas.forEach(pa => { const [x, y] = paXY(ctx, pa); on(pin(g.append('circle')).datum({ x, y, pa }).attr('r', 3.5).attr('fill', style.textColor).attr('stroke', ctx.surfaceRing).attr('stroke-width', 1.2), ctx, d => paTip(ctx, d.pa), d => paSel(d.pa)); });
  paLabels(ctx, pas);
  return [{ type: 'gradient', title: 'Articles mentioning both PAs (arc colour & width)', min: 1, max, I }];
}

function spikes(ctx) {
  const { style } = ctx; landFill(ctx);
  const pas = ctx.pas.filter(p => p.stats.articles.length).sort((a, b) => paXY(ctx, a)[1] - paXY(ctx, b)[1]);
  const max = d3.max(pas, p => p.stats.articles.length) || 1, hmax = style.symbolMax * 3, w = 7;
  const sc = seqScale(pas.map(p => p.stats.articles.length), style, 'Articles per PA');
  pas.forEach(pa => {
    const [x, y] = paXY(ctx, pa), h = (pa.stats.articles.length / max) * hmax;
    on(pin(ctx.layers.viz.append('path')).datum({ x, y, pa }).attr('d', `M${-w / 2},0L0,${-h}L${w / 2},0Z`).attr('fill', sc.color(pa.stats.articles.length)).attr('fill-opacity', style.opacity).attr('stroke', sc.color(pa.stats.articles.length)).attr('stroke-width', 0.8),
      ctx, d => paTip(ctx, d.pa), d => paSel(d.pa));
  });
  paLabels(ctx, pas); stateLabels(ctx);
  return [sc.legend];
}

function smallMultiples(ctx) {
  const { style } = ctx;
  const facets = [];
  if (style.facetBy === 'theme') {
    for (const t of [...THEMES, OTHER_THEME]) { const arts = ctx.articles.filter(a => a.themes.includes(t.id)); if (arts.length) facets.push({ title: t.label, arts, color: themeColor(style, t.id) }); }
  } else {
    const step = Math.max(1, +style.periodYears || 5);
    const ys = ctx.articles.map(a => a.year).filter(Boolean);
    if (ys.length) for (let y = Math.floor(d3.min(ys) / step) * step; y <= d3.max(ys); y += step) {
      const arts = ctx.articles.filter(a => a.year >= y && a.year < y + step);
      facets.push({ title: step === 1 ? `${y}` : `${y}–${y + step - 1}`, arts, color: interp(style)(0.85) });
    }
  }
  const n = facets.length || 1, cols = Math.ceil(Math.sqrt(n * (ctx.W / ctx.H))), rows = Math.ceil(n / cols);
  const top = ctx.style.title ? 60 : 6; const cw = ctx.W / cols, ch = (ctx.H - top - 6) / rows;
  const allMax = d3.max(facets, f => d3.max(d3.rollups(f.arts.flatMap(a => a.paIds), v => v.length, d => d), d => d[1]) || 1) || 1;
  facets.forEach((f, i) => {
    const gx = (i % cols) * cw, gy = top + Math.floor(i / cols) * ch;
    const g = ctx.layers.viz.append('g').attr('transform', `translate(${gx},${gy})`);
    const proj = d3.geoMercator().fitExtent([[8, 26], [cw - 8, ch - 6]], ctx.geo.country), p = d3.geoPath(proj);
    g.append('rect').attr('width', cw - 4).attr('height', ch - 4).attr('x', 2).attr('y', 2).attr('rx', 6).attr('fill', 'none').attr('stroke', style.noData);
    g.append('path').datum(ctx.geo.country).attr('d', p).attr('fill', style.land).attr('stroke', style.countryColor).attr('stroke-width', 0.8);
    if (style.showStates) g.append('path').datum(ctx.geo.stateMesh).attr('d', p).attr('fill', 'none').attr('stroke', style.stateColor).attr('stroke-width', 0.4);
    g.append('text').attr('x', 10).attr('y', 18).attr('class', 'facet-title').text(`${f.title} · ${f.arts.length} article${f.arts.length === 1 ? '' : 's'}`);
    const counts = d3.rollup(f.arts.flatMap(a => a.paIds), v => v.length, d => d);
    for (const [id, c] of counts) {
      const pa = ctx.paById.get(id); if (!pa) continue; const [x, y] = proj([pa.lon, pa.lat]);
      on(g.append('circle').datum(pa).attr('cx', x).attr('cy', y).attr('r', 2 + Math.sqrt(c / allMax) * Math.min(14, style.symbolMax / 2)).attr('fill', f.color).attr('fill-opacity', style.opacity).attr('stroke', ctx.surfaceRing).attr('stroke-width', 1),
        ctx, d => `<b>${d.name}</b><div>${c} article${c > 1 ? 's' : ''} in ${f.title}</div>`, () => ({ kind: 'articles', id: f.arts.filter(a => a.paIds.includes(pa.id)).map(a => a.id), title: `${pa.name} · ${f.title}` }));
    }
  });
  return [sizeLegend('Articles per PA in facet', allMax, Math.min(14, style.symbolMax / 2))];
}

/* ------------------------------------------------------------------ schematic & abstract renderers */
const TILE = {
  'Chandigarh': [1, 0], 'Jammu & Kashmir': [2, 0], 'Ladakh': [3, 0],
  'Punjab': [1, 1], 'Himachal Pradesh': [2, 1], 'Uttarakhand': [3, 1], 'Sikkim': [5, 1], 'Arunachal Pradesh': [7, 1],
  'Rajasthan': [0, 2], 'Haryana': [1, 2], 'Delhi': [2, 2], 'Uttar Pradesh': [3, 2], 'Bihar': [4, 2], 'West Bengal': [5, 2], 'Assam': [6, 2], 'Nagaland': [7, 2],
  'Gujarat': [0, 3], 'Madhya Pradesh': [1, 3], 'Chhattisgarh': [2, 3], 'Jharkhand': [3, 3], 'Odisha': [4, 3], 'Meghalaya': [5, 3], 'Manipur': [7, 3],
  'Dadra & Nagar Haveli': [0, 4], 'Maharashtra': [1, 4], 'Telangana': [2, 4], 'Andhra Pradesh': [3, 4], 'Tripura': [5, 4], 'Mizoram': [6, 4],
  'Daman & Diu': [0, 5], 'Goa': [1, 5], 'Karnataka': [2, 5], 'Puducherry': [3, 5], 'Andaman & Nicobar': [5, 6],
  'Lakshadweep': [0, 6], 'Kerala': [1, 6], 'Tamil Nadu': [2, 6],
};
function schematic(ctx) {
  const { style } = ctx;
  const cols = 8, rows = 7, pad = 30;
  const top = style.title ? 64 : 16, left = style.showLegend ? 250 : pad;
  const s = Math.min((ctx.W - left - pad) / cols, (ctx.H - top - pad) / rows), ox = left + (ctx.W - left - pad - s * cols) / 2, oy = top + (ctx.H - top - pad - s * rows) / 2;
  const data = Object.entries(TILE).map(([name, [c, r]]) => ({ name, c, r, st: ctx.stateStats.get(name), v: unitValue(ctx.stateStats.get(name), style.metric) }));
  const sc = seqScale(data.map(d => d.v), style, `${METRIC_LABEL[style.metric]} per state`);
  const g = ctx.layers.viz.selectAll('g').data(data).join('g').attr('transform', d => `translate(${ox + d.c * s},${oy + d.r * s})`);
  const shape = style.tileShape || 'square';
  on(g.append(shape === 'circle' ? 'circle' : 'rect').call(sel => (shape === 'circle'
    ? sel.attr('cx', s / 2).attr('cy', s / 2).attr('r', s / 2 - 3)
    : sel.attr('x', 2).attr('y', 2).attr('width', s - 4).attr('height', s - 4).attr('rx', shape === 'rounded' ? s * 0.18 : 2)))
    .attr('fill', d => sc.color(d.v)).attr('stroke', style.stateColor).attr('stroke-width', 0.8),
    ctx, d => unitTip(d.name, d.st, style.metric), d => stateSel(d.name));
  const ink = d => (d3.hcl(sc.color(d.v)).l < 55 ? '#ffffff' : '#1d2621');
  g.append('text').attr('x', s / 2).attr('y', s / 2 - 2).style('fill', ink).attr('text-anchor', 'middle').attr('class', 'tile-label').style('font-size', Math.max(9, s * 0.2) + 'px').text(d => abbrev(d.name));
  g.append('text').attr('x', s / 2).attr('y', s / 2 + Math.max(10, s * 0.2)).attr('text-anchor', 'middle').attr('class', 'tile-value').style('fill', ink).style('font-size', Math.max(8, s * 0.16) + 'px').text(d => (d.v ? d3.format('~r')(+d.v.toFixed(1)) : ''));
  g.style('pointer-events', 'all').selectAll('text').attr('pointer-events', 'none');
  return [sc.legend, { type: 'note', title: 'Schematic tile map', text: 'Every state gets an equal tile in roughly its real position, so small states stay visible.' }];
}

function network(ctx) {
  const { style } = ctx;
  const pas = ctx.pas.filter(p => p.stats.articles.length);
  const nodes = pas.map(p => ({ id: p.id, kind: 'pa', pa: p, v: p.stats.articles.length }));
  let links = [];
  if (style.networkMode === 'co-mention') links = ctx.edges.map(e => ({ source: e.a.id, target: e.b.id, w: e.w }));
  else {
    const used = new Set();
    pas.forEach(p => p.stats.themes.forEach((n, t) => { used.add(t); links.push({ source: p.id, target: 'theme:' + t, w: n }); }));
    [...THEMES, OTHER_THEME].filter(t => used.has(t.id)).forEach(t => nodes.push({ id: 'theme:' + t.id, kind: 'theme', theme: t, v: ctx.articles.filter(a => a.themes.includes(t.id)).length }));
  }
  const max = d3.max(nodes, n => n.v) || 1;
  nodes.forEach(n => { n.r = n.kind === 'theme' ? 9 + Math.sqrt(n.v / max) * 14 : 4 + Math.sqrt(n.v / max) * 14; if (style.networkGeo && n.pa) { const [x, y] = paXY(ctx, n.pa); n.gx = x; n.gy = y; n.x = x; n.y = y; } });
  const sim = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links).id(d => d.id).distance(l => (l.target.kind === 'theme' ? 90 : 60)).strength(0.25))
    .force('charge', d3.forceManyBody().strength(-160)).force('collide', d3.forceCollide(d => d.r + 6))
    .force('x', d3.forceX(d => (style.networkGeo && d.gx != null ? d.gx : ctx.W / 2)).strength(d => (style.networkGeo && d.gx != null ? 0.6 : 0.05)))
    .force('y', d3.forceY(d => (style.networkGeo && d.gy != null ? d.gy : ctx.H / 2)).strength(d => (style.networkGeo && d.gy != null ? 0.6 : 0.07))).stop();
  for (let i = 0; i < 320; i++) sim.tick();
  if (!style.networkGeo) { // scale the finished layout to fill the stage
    const top = style.title ? 70 : 20, [x0, x1] = d3.extent(nodes, n => n.x), [y0, y1] = d3.extent(nodes, n => n.y);
    const k = Math.min((ctx.W - 320) / Math.max(1, x1 - x0), (ctx.H - top - 40) / Math.max(1, y1 - y0), 3);
    nodes.forEach(n => { n.x = 60 + (n.x - x0) * k + ((ctx.W - 320) - (x1 - x0) * k) / 2; n.y = top + (n.y - y0) * k + ((ctx.H - top - 40) - (y1 - y0) * k) / 2; });
  }
  if (style.networkGeo) landFill(ctx);
  const lmax = d3.max(links, l => l.w) || 1;
  ctx.layers.viz.selectAll('line').data(links).join('line').attr('x1', l => l.source.x).attr('y1', l => l.source.y).attr('x2', l => l.target.x).attr('y2', l => l.target.y)
    .attr('stroke', l => (l.target.kind === 'theme' ? themeColor(style, l.target.theme.id) : style.stateColor)).attr('stroke-opacity', 0.55).attr('stroke-width', l => 0.8 + 3 * (l.w / lmax)).attr('vector-effect', 'non-scaling-stroke');
  const typeColors = CAT_SCHEMES[style.catScheme] || CAT_SCHEMES.Reference;
  const g = ctx.layers.viz.selectAll('g.node').data(nodes).join('g').attr('class', 'node').attr('transform', d => `translate(${d.x},${d.y})`);
  on(g.append('path').attr('d', d => d3.symbol(d.kind === 'theme' ? d3.symbolSquare : TYPE_SYMBOL[primaryType(d.pa.type)], Math.PI * d.r * d.r)())
    .attr('fill', d => (d.kind === 'theme' ? themeColor(style, d.theme.id) : style.textColor)).attr('fill-opacity', d => (d.kind === 'theme' ? 1 : 0.8)).attr('stroke', ctx.surfaceRing).attr('stroke-width', 1.5),
    ctx, d => (d.kind === 'theme' ? `<b>${d.theme.label}</b><div>${d.v} articles</div>` : paTip(ctx, d.pa)),
    d => (d.kind === 'theme' ? { kind: 'theme', id: d.theme.id, title: d.theme.label } : paSel(d.pa)));
  g.append('text').attr('class', 'halo-label').attr('dx', d => d.r + 3).attr('dy', 4).attr('pointer-events', 'none')
    .text(d => (d.kind === 'theme' ? d.theme.label : style.labelPAs ? d.pa.name.replace(/ (Tiger Reserve|Biosphere Reserve).*$/, '') : '')).style('font-weight', d => (d.kind === 'theme' ? 600 : 400));
  void typeColors;
  return [{ type: 'note', title: style.networkMode === 'co-mention' ? 'Co-mention network' : 'Protected area ↔ theme network', text: style.networkMode === 'co-mention' ? 'Lines join PAs named in the same article; thicker = more shared articles.' : 'Squares are themes; other shapes are PAs (by type). Node size = number of articles.' },
    { type: 'cat', title: 'PA type', items: Object.keys(TYPE_SYMBOL).filter(k => pas.some(p => primaryType(p.type) === k)).map(k => ({ label: PA_TYPES[k], color: style.textColor, symbol: TYPE_SYMBOL[k] })) }];
}

function timeline(ctx) {
  const { style } = ctx;
  const arts = ctx.articles.filter(a => a.year);
  const byPA = style.timelineRows === 'pa';
  let rows;
  if (byPA) rows = ctx.pas.filter(p => p.stats.articles.length).sort((a, b) => b.stats.articles.length - a.stats.articles.length).slice(0, 18).map(p => ({ key: p.id, label: p.name.replace(/ (Tiger Reserve|Biosphere Reserve)$/, ''), match: a => a.paIds.includes(p.id) }));
  else rows = [...THEMES, OTHER_THEME].filter(t => arts.some(a => a.themes.includes(t.id))).map(t => ({ key: t.id, label: t.label, match: a => a.themes.includes(t.id), color: themeColor(style, t.id) }));
  const m = { l: 230, r: 30, t: 76, b: 50 };
  const [y0, y1] = d3.extent(arts, a => a.time);
  const x = d3.scaleTime().domain([d3.timeYear.floor(y0 || new Date(2000, 0)), d3.timeYear.ceil(d3.timeMonth.offset(y1 || new Date(2025, 0), 1))]).range([m.l, ctx.W - m.r]);
  const y = d3.scaleBand().domain(rows.map(r => r.key)).range([m.t, ctx.H - m.b]).padding(0.2);
  const g = ctx.layers.viz;
  g.append('g').attr('class', 'axis').attr('transform', `translate(0,${ctx.H - m.b + 8})`).call(d3.axisBottom(x).ticks(Math.min(14, ctx.W / 80)));
  g.selectAll('line.grid').data(rows).join('line').attr('x1', m.l).attr('x2', ctx.W - m.r).attr('y1', r => y(r.key) + y.bandwidth() / 2).attr('y2', r => y(r.key) + y.bandwidth() / 2).attr('stroke', style.noData);
  g.selectAll('text.rowlab').data(rows).join('text').attr('class', 'rowlab').attr('x', m.l - 10).attr('y', r => y(r.key) + y.bandwidth() / 2 + 4).attr('text-anchor', 'end').text(r => r.label);
  const rad = Math.max(4, Math.min(9, y.bandwidth() / 3));
  rows.forEach(r => {
    const items = arts.filter(r.match).map(a => ({ a, x: x(a.time), y: y(r.key) + y.bandwidth() / 2 }));
    const sim = d3.forceSimulation(items).force('x', d3.forceX(d => x(d.a.time)).strength(1)).force('y', d3.forceY(y(r.key) + y.bandwidth() / 2).strength(0.2)).force('c', d3.forceCollide(rad + 1)).stop();
    for (let i = 0; i < 80; i++) sim.tick();
    on(g.append('g').selectAll('circle').data(items).join('circle').attr('cx', d => d.x).attr('cy', d => d.y).attr('r', rad)
      .attr('fill', d => r.color || themeColor(style, d.a.themes[0])).attr('fill-opacity', style.opacity).attr('stroke', ctx.surfaceRing).attr('stroke-width', 1.5),
      ctx, d => `<b>${d.a.headline}</b><div class="muted">${d.a.published_raw || d.a.date} · Issue ${d.a.issue || '–'}</div><div>${d.a.paIds.map(id => ctx.paById.get(id)?.name).filter(Boolean).slice(0, 6).join(', ')}</div>`,
      d => ({ kind: 'articles', id: [d.a.id], title: d.a.headline }));
  });
  const undated = ctx.articles.length - arts.length;
  const note = undated ? [{ type: 'note', title: 'Undated', text: `${undated} article${undated > 1 ? 's have' : ' has'} no date and ${undated > 1 ? 'are' : 'is'} not shown.` }] : [];
  return byPA ? [...note, { type: 'cat', title: 'Dot colour = main theme', items: [...THEMES, OTHER_THEME].filter(t => arts.some(a => a.themes[0] === t.id)).map(t => ({ label: t.label, color: themeColor(style, t.id) })) }] : note;
}

function matrix(ctx) {
  const { style } = ctx;
  const pas = ctx.pas.filter(p => p.stats.articles.length).sort((a, b) => b.stats.articles.length - a.stats.articles.length).slice(0, 40);
  const themes = [...THEMES, OTHER_THEME].filter(t => pas.some(p => p.stats.themes.get(t.id)));
  const m = { l: 250, r: 80, t: 175, b: 80 };
  const cw = Math.min(56, (ctx.W - m.l - m.r) / Math.max(1, themes.length)), chh = Math.min(26, (ctx.H - m.t - m.b) / Math.max(1, pas.length));
  const cells = pas.flatMap((p, i) => themes.map((t, j) => ({ p, t, i, j, v: p.stats.themes.get(t.id) || 0 })));
  const sc = seqScale(cells.map(c => c.v), style, 'Articles (PA × theme)');
  const g = ctx.layers.viz;
  on(g.selectAll('rect.cell').data(cells).join('rect').attr('class', 'cell').attr('x', d => m.l + d.j * cw + 1).attr('y', d => m.t + d.i * chh + 1).attr('width', cw - 2).attr('height', chh - 2).attr('rx', 3)
    .attr('fill', d => sc.color(d.v)), ctx, d => `<b>${d.p.name}</b><div>${d.t.label}: <b>${d.v}</b> article${d.v === 1 ? '' : 's'}</div>`,
    d => (d.v ? { kind: 'articles', id: d.p.stats.articles.filter(a => a.themes.includes(d.t.id)).map(a => a.id), title: `${d.p.name} · ${d.t.label}` } : null));
  g.selectAll('text.cv').data(cells.filter(c => c.v && chh > 14)).join('text').attr('class', 'cv').style('fill', d => (d3.hcl(sc.color(d.v)).l < 55 ? '#fff' : '#1d2621')).attr('x', d => m.l + d.j * cw + cw / 2).attr('y', d => m.t + d.i * chh + chh / 2 + 4).attr('text-anchor', 'middle').attr('pointer-events', 'none').text(d => d.v);
  g.selectAll('text.rl').data(pas).join('text').attr('class', 'rowlab').attr('x', m.l - 8).attr('y', (p, i) => m.t + i * chh + chh / 2 + 4).attr('text-anchor', 'end').text(p => p.name).style('cursor', 'pointer').on('click', (e, p) => ctx.select(paSel(p)));
  g.selectAll('text.cl').data(themes).join('text').attr('class', 'rowlab').attr('transform', (t, j) => `translate(${m.l + j * cw + cw / 2},${m.t - 8}) rotate(-40)`).text(t => t.label);
  const bmax = d3.max(pas, p => p.stats.articles.length) || 1;
  g.selectAll('rect.tot').data(pas).join('rect').attr('x', m.l + themes.length * cw + 8).attr('y', (p, i) => m.t + i * chh + 3).attr('height', chh - 6).attr('rx', 2)
    .attr('width', p => (p.stats.articles.length / bmax) * (m.r - 30)).attr('fill', style.textColor).attr('fill-opacity', 0.35);
  g.selectAll('text.tot').data(pas).join('text').attr('class', 'cv').attr('x', p => m.l + themes.length * cw + 12 + (p.stats.articles.length / bmax) * (m.r - 30)).attr('y', (p, i) => m.t + i * chh + chh / 2 + 4).text(p => p.stats.articles.length);
  return [sc.legend];
}


function yearTheme(ctx) {
  const { style } = ctx;
  const arts = ctx.articles.filter(a => a.year), undated = ctx.articles.length - arts.length;
  const themes = [...THEMES, OTHER_THEME].filter(t => arts.some(a => a.themes.includes(t.id)));
  const [y0, y1] = d3.extent(arts, a => a.year);
  const step = Math.max(1, +style.yearStep || 1);
  const bins = y0 == null ? [] : d3.range(Math.floor(y0 / step) * step, y1 + 1, step);
  const lab = b => (step === 1 ? `${b}` : `${b}–${String(b + step - 1).slice(-2)}`);
  const bh = Math.max(30, Math.min(80, ctx.H * 0.16));
  const m = { l: Math.min(230, ctx.W * 0.3), r: 30, t: (style.title ? 76 : 30) + bh + 30, b: 60 };
  const cw = Math.min(46, (ctx.W - m.l - m.r) / Math.max(1, bins.length)), ch = Math.min(40, (ctx.H - m.t - m.b) / Math.max(1, themes.length));
  const cells = themes.flatMap((t, i) => bins.map((b, j) => { const list = arts.filter(a => a.year >= b && a.year < b + step && a.themes.includes(t.id)); return { t, b, i, j, v: list.length, list }; }));
  const sc = seqScale(cells.map(c => c.v), style, `Articles per theme and ${step === 1 ? 'year' : step + '-year period'}`);
  const g = ctx.layers.viz;
  // totals per period as bars above the grid
  const tot = bins.map(b => arts.filter(a => a.year >= b && a.year < b + step).length), tmax = d3.max(tot) || 1;
  g.selectAll('rect.tb').data(bins).join('rect').attr('x', (b, j) => m.l + j * cw + 2).attr('width', cw - 4).attr('rx', 2)
    .attr('y', (b, j) => m.t - 18 - (tot[j] / tmax) * bh).attr('height', (b, j) => (tot[j] / tmax) * bh).attr('fill', style.textColor).attr('fill-opacity', 0.35);
  g.selectAll('text.tbv').data(bins.filter((b, j) => tot[j])).join('text').attr('class', 'cv').attr('text-anchor', 'middle')
    .attr('x', b => m.l + bins.indexOf(b) * cw + cw / 2).attr('y', b => m.t - 22 - (tot[bins.indexOf(b)] / tmax) * bh).text(b => tot[bins.indexOf(b)]);
  g.append('text').attr('class', 'rowlab').attr('x', m.l - 10).attr('y', m.t - 22).attr('text-anchor', 'end').text('All articles');
  on(g.selectAll('rect.cell').data(cells).join('rect').attr('class', 'cell').attr('x', d => m.l + d.j * cw + 1).attr('y', d => m.t + d.i * ch + 1).attr('width', cw - 2).attr('height', ch - 2).attr('rx', 3)
    .attr('fill', d => sc.color(d.v)), ctx, d => `<b>${d.t.label}</b><div>${lab(d.b)}: <b>${d.v}</b> article${d.v === 1 ? '' : 's'}</div>${d.list.slice(0, 4).map(a => `<div class="muted">• ${a.headline}</div>`).join('')}`,
    d => (d.v ? { kind: 'articles', id: d.list.map(a => a.id), title: `${d.t.label} · ${lab(d.b)}` } : null));
  g.selectAll('text.cv2').data(cells.filter(c => c.v && ch > 14 && cw > 16)).join('text').attr('class', 'cv').attr('text-anchor', 'middle').attr('pointer-events', 'none')
    .attr('x', d => m.l + d.j * cw + cw / 2).attr('y', d => m.t + d.i * ch + ch / 2 + 4).style('fill', d => (d3.hcl(sc.color(d.v)).l < 55 ? '#fff' : '#1d2621')).text(d => d.v);
  g.selectAll('text.rl').data(themes).join('text').attr('class', 'rowlab').attr('x', m.l - 10).attr('y', (t, i) => m.t + i * ch + ch / 2 + 4).attr('text-anchor', 'end').text(t => t.label)
    .style('cursor', 'pointer').on('click', (e, t) => ctx.select({ kind: 'theme', id: t.id, title: t.label }));
  const every = Math.ceil(bins.length / Math.max(1, (ctx.W - m.l - m.r) / 44));
  g.selectAll('text.cl').data(bins.filter((b, j) => j % every === 0)).join('text').attr('class', 'rowlab').attr('text-anchor', 'end')
    .attr('transform', b => `translate(${m.l + bins.indexOf(b) * cw + cw / 2 + 4},${m.t + themes.length * ch + 10}) rotate(-45)`).text(lab);
  const out = [sc.legend];
  if (undated) out.push({ type: 'note', title: 'Undated', text: `${undated} article${undated > 1 ? 's have' : ' has'} no date and ${undated > 1 ? 'are' : 'is'} not shown.` });
  return out;
}

/* ------------------------------------------------------------------ registry */
export const VIEWS = [
  { id: 'thematic',     name: 'Thematic map',          group: 'Point maps',     geo: true, fn: thematic,     desc: 'PA symbols by type, coloured by main theme, with approximate area.' },
  { id: 'proportional', name: 'Proportional symbols',  group: 'Point maps',     geo: true, fn: proportional, desc: 'Circle size = number of articles; colour = most recent mention.' },
  { id: 'spikes',       name: 'Spike map',             group: 'Point maps',     geo: true, fn: spikes,       desc: 'Spike height = number of articles per PA.' },
  { id: 'choropleth',   name: 'Choropleth',            group: 'Area maps',      geo: true, fn: choropleth,   desc: 'States or districts shaded by a metric, with classification options.' },
  { id: 'bivariate',    name: 'Bivariate choropleth',  group: 'Area maps',      geo: true, fn: bivariate,    desc: 'PAs mentioned × articles per state, in a 3×3 colour grid.' },
  { id: 'dots',         name: 'Dot density',           group: 'Area maps',      geo: true, fn: dotDensity,   desc: 'One dot per article mention, coloured by theme.' },
  { id: 'pixel',        name: 'Pixel map',             group: 'Grid & surface', geo: true, fn: pixel,        desc: 'Square pixels over India; value = articles on PAs that touch the pixel.' },
  { id: 'hexbin',       name: 'Hexbin map',            group: 'Grid & surface', geo: true, fn: hexbin,       desc: 'Same as pixel map but on a hexagon grid.' },
  { id: 'heatmap',      name: 'Heatmap (density)',     group: 'Grid & surface', geo: true, fn: heatmap,      desc: 'Kernel-density surface weighted by article count.' },
  { id: 'schematic',    name: 'Schematic tile map',    group: 'Schematic',      geo: false, fn: schematic,   desc: 'Equal-size state tiles in their approximate position.' },
  { id: 'dorling',      name: 'Dorling cartogram',     group: 'Schematic',      geo: true, fn: dorling,      desc: 'Non-overlapping state circles sized by the metric.' },
  { id: 'flows',        name: 'Connection (arc) map',  group: 'Relations',      geo: true, fn: flows,        desc: 'Arcs join PAs that appear in the same article.' },
  { id: 'network',      name: 'Network graph',         group: 'Relations',      geo: false, fn: network,     desc: 'PA ↔ theme or PA co-mention network.' },
  { id: 'timeline',     name: 'Timeline',              group: 'Time & themes',  geo: false, fn: timeline,    desc: 'Articles over time, by theme or by PA.' },
  { id: 'yeartheme',    name: 'Themes over time',      group: 'Time & themes',  geo: false, fn: yearTheme,   desc: 'Heat table of themes × years, with total articles per year on top.' },
  { id: 'matrix',       name: 'Theme matrix',          group: 'Time & themes',  geo: false, fn: matrix,      desc: 'Heat table of PAs × themes.' },
  { id: 'multiples',    name: 'Small multiples',       group: 'Time & themes',  geo: false, fn: smallMultiples, desc: 'One mini-map per period or theme.' },
];

/* ------------------------------------------------------------------ boundaries & legend */
export function drawBoundaries(ctx) {
  const { style } = ctx, g = ctx.layers.bounds;
  const dash = d => (d === 'dashed' ? '6 4' : d === 'dotted' ? '1.5 3' : null);
  const line = (mesh, color, width, d, cls = null) => g.append('path').datum(mesh).attr('class', cls).attr('d', ctx.path).attr('fill', 'none').attr('stroke', color).attr('stroke-width', width).attr('stroke-dasharray', dash(d)).attr('vector-effect', 'non-scaling-stroke').attr('stroke-linejoin', 'round');
  if (style.showVillages) for (const v of ctx.geo.villageMeshes || []) line(v, style.villageColor, style.villageWidth, style.villageDash, 'village-mesh');
  if (style.showBlocks && ctx.geo.blockMesh) line(ctx.geo.blockMesh, style.blockColor, style.blockWidth, style.blockDash);
  if (style.showSubdistricts && ctx.geo.subMesh) line(ctx.geo.subMesh, style.subColor, style.subWidth, style.subDash);
  if (style.showDistricts && ctx.geo.districtMesh) line(ctx.geo.districtMesh, style.districtColor, style.districtWidth, style.districtDash);
  if (style.showStates) g.append('path').datum(ctx.geo.stateMesh).attr('d', ctx.path).attr('fill', 'none').attr('stroke', style.stateColor).attr('stroke-width', style.stateWidth).attr('stroke-dasharray', dash(style.stateDash)).attr('vector-effect', 'non-scaling-stroke');
  if (style.showCountry) g.append('path').datum(ctx.geo.country).attr('d', ctx.path).attr('fill', 'none').attr('stroke', style.countryColor).attr('stroke-width', style.countryWidth).attr('stroke-dasharray', dash(style.countryDash)).attr('vector-effect', 'non-scaling-stroke');
  if (style.showPABounds && Object.keys(ctx.paShapes).length) g.append('g').selectAll('path').data(Object.values(ctx.paShapes)).join('path').attr('d', ctx.path).attr('fill', 'none').attr('stroke', style.paBoundColor).attr('stroke-width', style.paBoundWidth).attr('vector-effect', 'non-scaling-stroke');
  g.attr('pointer-events', 'none');
}

export function drawLegend(ctx, blocks) {
  const { style } = ctx; const L = ctx.layers.legend; L.selectAll('*').remove();
  if (!style.showLegend || !blocks.filter(Boolean).length) return;
  const fmt = d3.format('~r'); let y = 0; const W = 230;
  const g = L.append('g');
  for (const b of blocks.filter(Boolean)) {
    g.append('text').attr('class', 'lg-title').attr('x', 0).attr('y', y + 12).text(b.title); y += 20;
    if (b.type === 'steps') { b.items.forEach(it => { g.append('rect').attr('x', 0).attr('y', y).attr('width', 16).attr('height', 12).attr('rx', 2).attr('fill', it.color); g.append('text').attr('class', 'lg').attr('x', 22).attr('y', y + 10).text(it.label); y += 16; });
      if (b.noData) { g.append('rect').attr('x', 0).attr('y', y).attr('width', 16).attr('height', 12).attr('rx', 2).attr('fill', b.noData); g.append('text').attr('class', 'lg').attr('x', 22).attr('y', y + 10).text('No mentions'); y += 16; } }
    else if (b.type === 'gradient') {
      const id = 'lg' + Math.random().toString(36).slice(2), gr = g.append('defs').append('linearGradient').attr('id', id);
      d3.range(0, 1.01, 0.1).forEach(t => gr.append('stop').attr('offset', t).attr('stop-color', b.I(t)));
      g.append('rect').attr('y', y).attr('width', 180).attr('height', 10).attr('rx', 2).attr('fill', `url(#${id})`);
      const f = b.fmt || (v => (typeof v === 'number' ? fmt(v) : v));
      g.append('text').attr('class', 'lg').attr('y', y + 24).text(f(b.min)); g.append('text').attr('class', 'lg').attr('x', 180).attr('text-anchor', 'end').attr('y', y + 24).text(f(b.max)); y += 32;
    } else if (b.type === 'cat') { b.items.forEach(it => { g.append('path').attr('transform', `translate(8,${y + 6})`).attr('d', d3.symbol(it.symbol || d3.symbolCircle, it.symbol ? 70 : 80)()).attr('fill', it.color); g.append('text').attr('class', 'lg').attr('x', 22).attr('y', y + 10).text(it.label); y += 16; }); }
    else if (b.type === 'size') {
      const rr = b.values.map(b.r), mr = d3.max(rr) || 1;
      b.values.forEach((v, i) => { g.append('circle').attr('cx', mr + 2).attr('cy', y + 2 * mr - rr[i]).attr('r', rr[i]).attr('fill', 'none').attr('stroke', style.textColor).attr('stroke-opacity', 0.7); g.append('text').attr('class', 'lg').attr('x', 2 * mr + 12).attr('y', y + 2 * mr - 2 * rr[i] + 4).text(b.fmt(v)); });
      y += 2 * mr + 8;
    } else if (b.type === 'bivar') {
      const s = 18; b.pal.forEach((c, i) => g.append('rect').attr('x', 18 + (i % 3) * s).attr('y', y + (2 - Math.floor(i / 3)) * s).attr('width', s - 1).attr('height', s - 1).attr('fill', c));
      g.append('text').attr('class', 'lg').attr('x', 18).attr('y', y + 3 * s + 14).text(b.xLabel);
      g.append('text').attr('class', 'lg').attr('transform', `translate(12,${y + 3 * s}) rotate(-90)`).text(b.yLabel); y += 3 * s + 24;
    } else if (b.type === 'note') { const words = b.text.split(' '); let line = ''; for (const w of words) { if ((line + w).length > 40) { g.append('text').attr('class', 'lg').attr('y', y + 10).text(line); y += 14; line = ''; } line += w + ' '; } g.append('text').attr('class', 'lg').attr('y', y + 10).text(line); y += 16; }
    y += 8;
  }
  const bb = g.node().getBBox();
  g.insert('rect', ':first-child').attr('x', bb.x - 10).attr('y', bb.y - 8).attr('width', Math.max(bb.width, 120) + 20).attr('height', bb.height + 14).attr('rx', 8).attr('fill', style.legendBg).attr('fill-opacity', 0.92).attr('stroke', style.noData);
  const pos = style.legendPos || 'bottom-left', h = bb.height + 14;
  const x = pos.includes('left') ? 22 : ctx.W - Math.max(bb.width, 120) - 32;
  const yy = pos.includes('top') ? 22 + (style.title ? 34 : 0) : ctx.H - h - 12;
  L.attr('transform', `translate(${x},${yy})`);
  void W;
}
