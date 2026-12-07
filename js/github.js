// Publish changes made on the website straight to the GitHub repo (one commit per publish).
// Works only for whoever holds a GitHub token with write access to the repo — visitors can
// still explore and try uploads, but their changes stay in their own browser.
//
// Uses the GitHub REST API from the browser (it allows cross-origin requests), so no server is needed.
// GitHub Pages redeploys the site automatically about a minute after each commit.

const KEY = 'pa-news-map.github';
const API = 'https://api.github.com';

export function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || sessionStorage.getItem(KEY) || '{}'); } catch { }
  // When the site runs on <user>.github.io/<repo>/, fill the repo in automatically.
  const m = location.hostname.match(/^([^.]+)\.github\.io$/);
  if (m) { s.owner ||= m[1]; s.repo ||= location.pathname.split('/').filter(Boolean)[0] || `${m[1]}.github.io`; }
  s.owner ||= 'sumitprahangdale-lab'; s.repo ||= 'pa-news-map'; s.branch ||= 'main';
  if (s.auto === undefined) s.auto = true;
  return s;
}
export function saveSettings(s) {
  const json = JSON.stringify(s), noToken = JSON.stringify({ ...s, token: '' });
  try {
    if (s.remember) { localStorage.setItem(KEY, json); sessionStorage.removeItem(KEY); }
    else { sessionStorage.setItem(KEY, json); localStorage.setItem(KEY, noToken); }
  } catch { }
}
export function forgetToken(s) { s.token = ''; saveSettings(s); }

async function gh(s, path, opts = {}) {
  const r = await fetch(API + path, {
    ...opts,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${s.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) },
  });
  if (!r.ok) {
    let msg = `${r.status}`; try { msg += ' ' + (await r.json()).message; } catch { }
    const e = new Error(msg); e.status = r.status; throw e;
  }
  return opts.raw ? r.text() : r.status === 204 ? null : r.json();
}

/** Check the token can write to the repo. Returns the repo info. */
export async function testConnection(s) {
  if (!s.token) throw new Error('Paste a GitHub token first.');
  const repo = await gh(s, `/repos/${s.owner}/${s.repo}`);
  if (!repo.permissions?.push) throw new Error(`This token can read ${s.owner}/${s.repo} but not write to it. Give it "Contents: Read and write".`);
  return repo;
}

async function readJSON(s, path, ref) {
  try { return JSON.parse(await gh(s, `/repos/${s.owner}/${s.repo}/contents/${path}?ref=${ref}`, { raw: true, headers: { Accept: 'application/vnd.github.raw+json' } })); }
  catch (e) { if (e.status === 404) return null; throw e; }
}

const toBase64 = async file => {
  const buf = new Uint8Array(await file.arrayBuffer()); let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
};

/**
 * Merge local changes onto the LATEST files in the repo (so a push made elsewhere,
 * e.g. by scripts/docx_to_json.py, is never overwritten) and commit everything at once.
 * changes = { articles:{id:obj}, deletedA:[], pas:{id:obj}, deletedP:[], boundaries, sources:Map(name→File), message }
 * Returns { articles, pas, commitUrl }.
 */
export async function publish(s, changes, attempt = 0) {
  const base = `/repos/${s.owner}/${s.repo}`;
  const ref = await gh(s, `${base}/git/ref/heads/${s.branch}`);
  const parent = ref.object.sha;
  const commit = await gh(s, `${base}/git/commits/${parent}`);

  const clean = o => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('__') && k !== 'stats'));
  const merge = (latest, upd, del) => {
    const m = new Map((latest || []).map(x => [x.id, x]));
    Object.values(upd).forEach(x => m.set(x.id, clean(x)));
    del.forEach(id => m.delete(id));
    return [...m.values()];
  };
  const articles = merge(await readJSON(s, 'data/articles.json', parent), changes.articles, changes.deletedA)
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const pas = merge(await readJSON(s, 'data/protected_areas.json', parent), changes.pas, changes.deletedP)
    .sort((a, b) => a.name.localeCompare(b.name));

  const tree = [
    { path: 'data/articles.json', mode: '100644', type: 'blob', content: JSON.stringify(articles, null, 1) + '\n' },
    { path: 'data/protected_areas.json', mode: '100644', type: 'blob', content: JSON.stringify(pas, null, 1) + '\n' },
  ];
  if (changes.boundaries) tree.push({ path: 'data/pa_boundaries.geojson', mode: '100644', type: 'blob', content: JSON.stringify(changes.boundaries) });
  for (const [name, file] of changes.sources || []) {
    const blob = await gh(s, `${base}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: await toBase64(file), encoding: 'base64' }) });
    tree.push({ path: `sources/${name.replace(/[^\w.\- ]+/g, '_')}`, mode: '100644', type: 'blob', sha: blob.sha });
  }
  const newTree = await gh(s, `${base}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: commit.tree.sha, tree }) });
  if (newTree.sha === commit.tree.sha) return { articles, pas, commitUrl: null, unchanged: true };
  const newCommit = await gh(s, `${base}/git/commits`, { method: 'POST', body: JSON.stringify({ message: changes.message || 'Update data via website', tree: newTree.sha, parents: [parent] }) });
  try {
    await gh(s, `${base}/git/refs/heads/${s.branch}`, { method: 'PATCH', body: JSON.stringify({ sha: newCommit.sha }) });
  } catch (e) {
    // someone pushed in between → start again from the new latest commit (once)
    if (e.status === 422 && attempt < 2) return publish(s, changes, attempt + 1);
    throw e;
  }
  return { articles, pas, commitUrl: newCommit.html_url };
}
