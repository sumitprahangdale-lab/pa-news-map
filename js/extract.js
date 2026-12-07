// Text helpers: protected-area detection, theme tagging, date parsing, .docx import.
// Everything here runs in the browser, so new articles are tagged the same way
// whether they come from the repo's data/articles.json or from the "Add" form.

export const THEMES = [
  { id: 'tiger',      label: 'Tiger reserves & Project Tiger', kw: ['tiger reserve', 'project tiger', 'tr', 'trs', 'tiger habitat', 'ntca'] },
  { id: 'biosphere',  label: 'Biosphere reserves & UNESCO',    kw: ['biosphere', 'unesco', 'world network', 'wnbr', 'heritage'] },
  { id: 'rights',     label: 'Forest rights & communities',    kw: ['forest rights', 'fra', 'cfrr', 'gram sabha', 'gramsabha', 'tribal', 'adivasi', 'rally', 'charter of demands', 'indigenous'] },
  { id: 'relocation', label: 'Relocation & displacement',      kw: ['relocat', 'evict', 'displace', 'resettle', 'moved out'] },
  { id: 'monitoring', label: 'Monitoring, surveys & GIS',      kw: ['camera trap', 'survey', 'gis', 'satellite', 'census', 'maps', 'estimation'] },
  { id: 'pressure',   label: 'Livestock & human pressure',     kw: ['livestock', 'dogs', 'cattle', 'grazing', 'encroach', 'poach', 'mining', 'road'] },
  { id: 'governance', label: 'Governance, policy & funding',   kw: ['committee', 'notification', 'ministry', 'moef', 'government', 'grant', 'lakh', 'crore', 'compensation', 'approval'] },
];
export const OTHER_THEME = { id: 'other', label: 'Other' };
export const themeById = id => THEMES.find(t => t.id === id) || OTHER_THEME;

export const PA_TYPES = {
  NP:  'National Park',
  WLS: 'Wildlife Sanctuary',
  TR:  'Tiger Reserve',
  BR:  'Biosphere Reserve',
  CR:  'Conservation / Community Reserve',
};
export function primaryType(typeStr = '') {
  for (const t of ['TR', 'BR', 'NP', 'WLS', 'CR']) if (typeStr.includes(t)) return t;
  return 'WLS';
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function fixMojibake(s = '') {
  return s.replace(/â€“/g, '–').replace(/â€”/g, '—').replace(/â€˜/g, '‘').replace(/â€™/g, '’')
          .replace(/â€œ/g, '“').replace(/â€\u009d/g, '”').replace(/Â /g, ' ').replace(/Â/g, '');
}

/** Find gazetteer PAs mentioned in text. Longest aliases win, so
 *  "Udanti-Sitanadi" maps to the tiger reserve and not to both sanctuaries. */
export function detectPAs(text, pas) {
  const t = ' ' + fixMojibake(text || '') + ' ';
  const cands = [];
  for (const pa of pas) {
    for (const name of [pa.name, ...(pa.aliases || [])]) {
      if (!name) continue;
      const short = name.length <= 4;               // "Bor", "Gir": case-sensitive
      const re = new RegExp('(^|[^A-Za-z])(' + escapeRe(name).replace(/[-–\s]+/g, '[\\s\\-–]*') + ')(?![A-Za-z])', short ? 'g' : 'gi');
      let m;
      while ((m = re.exec(t))) cands.push({ id: pa.id, s: m.index + m[1].length, e: m.index + m[0].length, len: m[2].length });
    }
  }
  cands.sort((a, b) => b.len - a.len);
  const taken = [], hits = new Map();
  for (const c of cands) {
    if (taken.some(([s, e]) => c.s < e && c.e > s)) continue;
    taken.push([c.s, c.e]);
    hits.set(c.id, (hits.get(c.id) || 0) + 1);
  }
  return [...hits.entries()].map(([id, n]) => ({ id, n }));
}

export function detectThemes(text) {
  const t = (text || '').toLowerCase();
  const out = [];
  for (const th of THEMES) {
    // keywords are word-prefixes; short ones (<=4 chars, e.g. "fra", "gis") must be whole words
    const score = th.kw.reduce((s, k) => s + (t.match(new RegExp('\\b' + escapeRe(k) + (k.length <= 4 ? '\\b' : ''), 'g')) || []).length, 0);
    if (score) out.push({ id: th.id, score });
  }
  out.sort((a, b) => b.score - a.score);
  return out.length ? out.map(o => o.id) : ['other'];
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
/** 'Apr-03' -> '2003-04'; '2021-05' stays; 'March 2019' -> '2019-03' */
export function parseDate(s = '') {
  s = s.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
  m = s.match(/([A-Za-z]{3})[a-z]*[\s\-/']*(\d{2,4})/);
  if (m) {
    const mi = MONTHS.indexOf(m[1].toLowerCase().slice(0, 3));
    let y = +m[2]; if (y < 100) y += y < 50 ? 2000 : 1900;
    return `${y}-${String(mi < 0 ? 1 : mi + 1).padStart(2, '0')}`;
  }
  m = s.match(/(\d{4})/);
  return m ? `${m[1]}-01` : '';
}
export const yearOf = a => +(a.date || '0').slice(0, 4) || null;

export function hashId(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return 'a-' + (h >>> 0).toString(16);
}

/** Read a .docx with the same table layout as the PA Update files. */
export async function parseDocx(file) {
  const buf = await file.arrayBuffer();
  const { value: html } = await window.mammoth.convertToHtml({ arrayBuffer: buf });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const firstP = [...doc.querySelectorAll('p')].map(p => p.textContent.trim()).find(Boolean);
  const collection = fixMojibake(firstP || file.name.replace(/\.docx$/i, ''));
  const out = [];
  for (const table of doc.querySelectorAll('table')) {
    const rows = [...table.querySelectorAll('tr')].map(tr => [...tr.children].map(td => fixMojibake(td.textContent.trim())));
    if (!rows.length) continue;
    const hdr = rows[0].map(h => h.toLowerCase());
    const col = (...k) => hdr.findIndex(h => k.some(x => h.includes(x)));
    const ci = { issue: col('issue'), date: col('published', 'date'), head: col('headline', 'title'), desc: col('description', 'text', 'summary') };
    if (ci.head < 0 || ci.desc < 0) continue;
    for (const r of rows.slice(1)) {
      const g = k => (ci[k] >= 0 ? r[ci[k]] || '' : '');
      if (!g('head') && !g('desc')) continue;
      out.push({
        issue: g('issue'), published_raw: g('date'), date: parseDate(g('date')),
        headline: g('head'), description: g('desc'),
        source: 'Protected Area Update', collection, file: file.name,
        id: hashId(g('issue') + g('head')),
      });
    }
  }
  return out;
}

/** Minimal CSV parser (quoted fields supported). Columns: issue,date,headline,description[,collection,url] */
export function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const hdr = rows.shift().map(h => h.trim().toLowerCase());
  return rows.filter(r => r.some(Boolean)).map(r => {
    const o = Object.fromEntries(hdr.map((h, i) => [h, (r[i] || '').trim()]));
    const a = {
      issue: o.issue || o['issue no.'] || '', published_raw: o.date || o['published on'] || '',
      headline: o.headline || o.title || '', description: o.description || o.text || '',
      source: o.source || 'Protected Area Update', collection: o.collection || '', url: o.url || '',
    };
    a.date = parseDate(a.published_raw); a.id = hashId(a.issue + a.headline);
    return a;
  });
}

/** Phrases like "Kawal TR", "Gir National Park" whose name isn't in the gazetteer yet. */
export function findNewPACandidates(text, pas) {
  const t = fixMojibake(text || '');
  const re = /((?:[A-Z][a-zA-Z]+[\s\-–]){1,3}?)(WLS|NP|TR|BR|CR|WLP|Wildlife Sanctuary|National Park|Tiger Reserve|Biosphere Reserve|Conservation Reserve|Community Reserve)\b/g;
  const stop = /^(The|A|An|In|Of|And|At|From|Union|State|Central|New|Three|Four|Its|This|These|Some|All|Major|Other|Old)$/;
  const out = new Set(); let m;
  while ((m = re.exec(t))) {
    const words = m[1].trim().split(/\s+/).filter(w => !stop.test(w));
    if (!words.length) continue;
    const name = words.join(' ') + ' ' + m[2];
    if (!detectPAs(name, pas).length) out.add(name);
  }
  return [...out];
}

/** Turn a pasted dump of many articles into article objects.
 *  Understands: (1) tables copied from Word/Excel (tab-separated, header row optional),
 *  (2) plain text with articles separated by blank lines or lines like ---, ***, ===. */
export function parseBulkText(text, collection = '') {
  text = fixMojibake(text || '').replace(/\r/g, '');
  const lines = text.split('\n');
  const tabbed = lines.filter(l => l.includes('\t')).length;
  const out = [];
  const mk = (o) => {
    const a = { issue: o.issue || '', published_raw: o.date || '', headline: (o.headline || '').trim(), description: (o.description || '').trim(), source: o.source || 'Protected Area Update', collection: o.collection || collection, url: o.url || '' };
    if (!a.headline && !a.description) return;
    if (!a.headline) a.headline = a.description.split(/(?<=[.!?])\s/)[0].slice(0, 140);
    a.date = parseDate(a.published_raw); a.id = hashId(a.issue + a.headline); out.push(a);
  };
  if (tabbed >= Math.max(2, lines.filter(l => l.trim()).length * 0.5)) {
    const rows = lines.filter(l => l.trim()).map(l => l.split('\t').map(c => c.trim()));
    const hdr = rows[0].map(h => h.toLowerCase());
    const has = hdr.some(h => /headline|title|description|issue|date|published/.test(h));
    const col = (...k) => hdr.findIndex(h => k.some(x => h.includes(x)));
    let ci = has ? { issue: col('issue'), date: col('published', 'date'), head: col('headline', 'title'), desc: col('description', 'text', 'summary'), url: col('url', 'link'), coll: col('collection', 'file') } : null;
    if (!ci) { // no header: guess the columns – the longest is the text, a date-like one is the date
      const n = Math.max(...rows.map(r => r.length));
      const avg = i => d3mean(rows.map(r => (r[i] || '').length));
      const order = [...Array(n).keys()].sort((a, b) => avg(b) - avg(a));
      const dateCol = [...Array(n).keys()].find(i => rows.filter(r => parseDate(r[i] || '') && (r[i] || '').length < 20).length > rows.length / 2);
      const issueCol = [...Array(n).keys()].find(i => i !== dateCol && rows.filter(r => /^\d+(&\d+)?$/.test(r[i] || '')).length > rows.length / 2 && avg(i) < 8);
      ci = { desc: order[0], head: order[1] ?? -1, date: dateCol ?? -1, issue: issueCol ?? -1, url: -1, coll: -1 };
    }
    for (const r of has ? rows.slice(1) : rows) {
      const g = k => (ci[k] >= 0 ? r[ci[k]] || '' : '');
      mk({ issue: g('issue'), date: g('date'), headline: g('head'), description: g('desc'), url: g('url'), collection: g('coll') });
    }
    return out;
  }
  const blocks = text.split(/\n\s*(?:-{3,}|\*{3,}|={3,}|_{3,})\s*\n|\n\s*\n(?=\s*\S)/).map(b => b.trim()).filter(Boolean);
  // merge blocks that are only a headline (short, no full stop) with the following paragraph
  const merged = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.length < 160 && !/[.!?]$/.test(b) && !b.includes('\n') && blocks[i + 1]) { merged.push(b + '\n' + blocks[i + 1]); i++; } else merged.push(b);
  }
  for (const b of merged) {
    const ls = b.split('\n').map(l => l.trim()).filter(Boolean);
    let headline = '', date = '', issue = '';
    const meta = [];
    while (ls.length > 1 && ls[0].length < 160 && !/[.!?]$/.test(ls[0])) meta.push(ls.shift());
    for (const m of meta) {
      const im = m.match(/issue\s*(?:no\.?)?\s*[:#]?\s*([\d&\-]+)/i); if (im && !issue) { issue = im[1]; continue; }
      if (!date && /^[\w\s,.\-/']{3,24}$/.test(m) && parseDate(m) && /\d/.test(m) && m.split(/\s+/).length <= 4) { date = m; continue; }
      if (!headline) headline = m; else headline += ' – ' + m;
    }
    const body = ls.join(' ');
    if (!date) { const dm = body.match(/\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s\-']+\d{2,4}|\d{4}-\d{2})\b/); if (dm) date = dm[1]; }
    mk({ headline, description: body, date, issue });
  }
  return out;
}
const d3mean = arr => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : 0);
