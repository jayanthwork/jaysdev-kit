#!/usr/bin/env node
// JaysDev Kit build tool. No dependencies: Node 18+, `zip`, `git`, and `gh` for GitHub releases.
//
//   node tools/kit.mjs release        Create a GitHub Release for every extension whose manifest
//                                     version has no release yet (tag <id>-v<version>).
//   node tools/kit.mjs site           Build the site into _site/ (extension downloads from GitHub Releases).
//   node tools/kit.mjs site --local   Same, with extension zips served from _site/files/ (offline preview).
//
// Content lives in content/<type>/:
//   extensions/<id>/                  extension.json, src/ (manifest.json), icon.png, CHANGELOG.md, screenshots/
//   update-sets/<name>.xml            an exported update set; optional <name>.json with extra details
//   update-sets/<id>/                 item.json + one or more .xml files
//   scripts/<name>.js                 a script; details in a /** @title ... */ header comment
//   guides/<name>.md                  a guide; details in --- front matter ---
//   guides/<id>/guide.md              a guide with its own images next to it
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = path.join(ROOT, 'content');
const SITE_SRC = path.join(ROOT, 'site');
const OUT = path.join(ROOT, '_site');
const REPO = process.env.GITHUB_REPOSITORY || process.env.KIT_REPO || 'owner/jaysdev-kit';
const SITE = {
  name: 'JaysDev Kit',
  tagline: 'ServiceNow tools and know-how, ready to use.',
  portfolio: 'https://jaysdev.vercel.app/'
};
const TYPES = {
  extension: { dir: 'extensions', label: 'Extension', plural: 'Extensions' },
  'update-set': { dir: 'update-sets', label: 'Update set', plural: 'Update sets' },
  script: { dir: 'scripts', label: 'Script', plural: 'Scripts' },
  guide: { dir: 'guides', label: 'Guide', plural: 'Guides' }
};
const SCRIPT_EXT = { '.js': 'JavaScript', '.ts': 'TypeScript', '.html': 'HTML', '.css': 'CSS', '.xml': 'XML', '.json': 'JSON', '.sql': 'SQL', '.txt': 'Text', '.ps1': 'PowerShell', '.py': 'Python', '.sh': 'Shell' };
const AREA_NAMES = { itsm: 'ITSM', csm: 'CSM', hrsd: 'HRSD', itom: 'ITOM', irm: 'IRM', grc: 'IRM', cmdb: 'CMDB', csdm: 'CSDM', spm: 'SPM', fsm: 'FSM', som: 'SOM', secops: 'SecOps', platform: 'Platform', integrations: 'Integrations', integration: 'Integrations', 'service portal': 'Service Portal', workspace: 'Workspace', flow: 'Flow Designer', 'flow designer': 'Flow Designer', atf: 'ATF' };

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const readJsonIf = (f) => (fs.existsSync(f) ? readJson(f) : null);
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
const log = (...a) => console.log('[kit]', ...a);
const slug = (s) => String(s).toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
const titleFromName = (s) => slug(s).split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
const list = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim()).filter(Boolean);
const areas = (v) => [...new Set(list(v).map((a) => AREA_NAMES[a.toLowerCase()] || a))];
const paragraphs = (v) => [].concat(v || []).flatMap((p) => String(p).split(/\n\s*\n/)).map((p) => p.trim()).filter(Boolean);

function semverCmp(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
  return 0;
}

// Last commit date of a path (needs full history: checkout with fetch-depth 0). Null when unknown.
function gitDate(p) {
  try { return run('git', ['log', '-1', '--format=%cI', '--', p], { cwd: ROOT }) || null; } catch { return null; }
}

function parseChangelog(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  let cur = null;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const h = /^##\s+v?(\d+(?:\.\d+)*)\s*(?:\(([^)]+)\))?/.exec(line);
    if (h) { cur = out[h[1]] = { date: h[2] || null, notes: [] }; continue; }
    const b = /^\s*[-*]\s+(.+)$/.exec(line);
    if (cur && b) cur.notes.push(b[1].trim());
  }
  return out;
}
const changelogList = (cl) => Object.keys(cl).sort((a, b) => semverCmp(b, a)).map((v) => ({ version: v, date: cl[v].date, notes: cl[v].notes }));

// ================================================================ markdown (small, safe subset)
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function safeUrl(u) {
  u = String(u).trim();
  return /^(https?:|mailto:|#|\/|\.{0,2}\/?[\w-])/i.test(u) && !/^javascript:/i.test(u) ? u : '#';
}
function inline(s, assetBase) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = esc(s);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => `<img src="${esc(resolveAsset(src, assetBase))}" alt="${alt}" loading="lazy">`);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<a href="${esc(safeUrl(u))}"${/^https?:/i.test(u) ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*\w])\*([^*\n]+)\*(?=[^*\w]|$)/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[i])}</code>`);
}
function resolveAsset(src, base) {
  if (/^(https?:|data:|\/)/i.test(src) || !base) return src;
  return base + src.replace(/^\.\//, '');
}
function markdown(md, assetBase) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const html = [], toc = [];
  let i = 0;
  const used = {};
  const anchor = (t) => { let a = slug(t); if (used[a]) a += '-' + (++used[a]); else used[a] = 1; return a; };
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const lang = line.slice(3).trim();
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      html.push(`<pre class="code"${lang ? ` data-lang="${esc(lang)}"` : ''}><code>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }
    const h = /^(#{1,4})\s+(.+?)\s*#*$/.exec(line);
    if (h) {
      const level = Math.min(4, h[1].length + 1); // # becomes h2: the page title is the h1
      const text = h[2];
      const id = anchor(text.replace(/[`*]/g, ''));
      if (level <= 3) toc.push({ id, text: text.replace(/[`*]/g, ''), level });
      html.push(`<h${level} id="${id}">${inline(text, assetBase)}</h${level}>`);
      i++; continue;
    }
    if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(line)) { html.push('<hr>'); i++; continue; }
    if (/^>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      html.push(`<blockquote><p>${inline(buf.join(' '), assetBase)}</p></blockquote>`);
      continue;
    }
    const li = /^\s*([-*+]|\d+[.)])\s+/.exec(line);
    if (li) {
      const ordered = /\d/.test(li[1]);
      const items = [];
      while (i < lines.length) {
        const m = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (m) { items.push(m[2]); i++; continue; }
        if (/^\s{2,}\S/.test(lines[i]) && items.length) { items[items.length - 1] += ' ' + lines[i].trim(); i++; continue; }
        break;
      }
      const tag = ordered ? 'ol' : 'ul';
      html.push(`<${tag}>${items.map((t) => `<li>${inline(t, assetBase)}</li>`).join('')}</${tag}>`);
      continue;
    }
    if (/^\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const row = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = row(line);
      i += 2;
      const body = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) body.push(row(lines[i++]));
      html.push(`<div class="table-wrap"><table><thead><tr>${head.map((c) => `<th>${inline(c, assetBase)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c, assetBase)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|>\s?|\s*([-*+]|\d+[.)])\s+|\|)/.test(lines[i])) buf.push(lines[i++].trim());
    html.push(`<p>${inline(buf.join(' '), assetBase)}</p>`);
  }
  const words = md.split(/\s+/).filter(Boolean).length;
  return { html: html.join('\n'), toc, minutes: Math.max(1, Math.round(words / 200)) };
}
function frontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (kv) meta[kv[1].toLowerCase()] = kv[2].replace(/^["']|["']$/g, '').trim();
  }
  return { meta, body: text.slice(m[0].length) };
}

// ================================================================ readers per type
function copyFile(from, id, name) {
  const rel = `files/${id}/${name || path.basename(from)}`;
  const to = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  return { url: rel, name: path.basename(rel), size: fs.statSync(from).size };
}

// ---- extensions (folder with extension.json + src/manifest.json)
function readExtensions() {
  const dir = path.join(CONTENT, TYPES.extension.dir);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, 'extension.json'))).map((d) => {
    const base = path.join(dir, d);
    const meta = readJson(path.join(base, 'extension.json'));
    const manifest = readJson(path.join(base, 'src', 'manifest.json'));
    return { id: meta.id || slug(d), base, meta, manifest, changelog: parseChangelog(path.join(base, 'CHANGELOG.md')) };
  });
}

// ---- update sets: <name>.xml (+ <name>.json) or <id>/item.json + *.xml
function decodeXml(s) {
  s = String(s || '').replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1');
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&').trim();
}
function xmlField(block, name) {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(block);
  return m ? decodeXml(m[1]) : '';
}
function inspectUpdateSetXml(file) {
  const xml = fs.readFileSync(file, 'utf8');
  if (!/<unload[\s>]/.test(xml) || !/<sys_remote_update_set[\s>]/.test(xml)) throw new Error(`${path.relative(ROOT, file)} is not an exported update set (expected <unload> with <sys_remote_update_set>)`);
  const sets = [...xml.matchAll(/<sys_remote_update_set[\s>][\s\S]*?<\/sys_remote_update_set>/g)].map((m) => ({
    name: xmlField(m[0], 'name'),
    description: xmlField(m[0], 'description'),
    application: xmlField(m[0], 'application_name')
  }));
  const updates = [...xml.matchAll(/<sys_update_xml[\s>][\s\S]*?<\/sys_update_xml>/g)];
  const byType = {};
  for (const u of updates) { const t = xmlField(u[0], 'type') || 'Other'; byType[t] = (byType[t] || 0) + 1; }
  return { sets, count: updates.length, byType: Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([type, n]) => ({ type, n })) };
}
function readUpdateSets() {
  const dir = path.join(CONTENT, TYPES['update-set'].dir);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (fs.statSync(full).isDirectory()) {
      const xmls = fs.readdirSync(full).filter((f) => /\.xml$/i.test(f)).map((f) => path.join(full, f));
      if (xmls.length) out.push({ id: slug(entry), files: xmls, meta: readJsonIf(path.join(full, 'item.json')) || {}, base: full, changelog: parseChangelog(path.join(full, 'CHANGELOG.md')) });
    } else if (/\.xml$/i.test(entry)) {
      out.push({ id: slug(entry), files: [full], meta: readJsonIf(full.replace(/\.xml$/i, '.json')) || {}, base: full, changelog: {} });
    }
  }
  return out;
}

// ---- scripts: <name>.<ext> with a /** @key value */ header, or <id>/item.json + files
function scriptHeader(code) {
  const m = /^\s*\/\*\*([\s\S]*?)\*\//.exec(code);
  if (!m) return { meta: {}, body: code };
  const meta = {}; let key = null;
  for (const raw of m[1].split('\n')) {
    const line = raw.replace(/^\s*\*\s?/, '');
    const kv = /^@(\w+)\s*(.*)$/.exec(line.trim());
    if (kv) { key = kv[1].toLowerCase(); meta[key] = kv[2].trim(); }
    else if (key && line.trim()) meta[key] += (meta[key] ? ' ' : '') + line.trim();
  }
  return { meta, body: code };
}
function readScripts() {
  const dir = path.join(CONTENT, TYPES.script.dir);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (fs.statSync(full).isDirectory()) {
      const files = fs.readdirSync(full).filter((f) => SCRIPT_EXT[path.extname(f).toLowerCase()] && f !== 'item.json').map((f) => path.join(full, f));
      if (files.length) out.push({ id: slug(entry), files, meta: readJsonIf(path.join(full, 'item.json')) || {}, base: full });
    } else if (SCRIPT_EXT[path.extname(entry).toLowerCase()] && !/\.json$/i.test(entry)) {
      out.push({ id: slug(entry), files: [full], meta: readJsonIf(full.replace(/\.[^.]+$/, '.json')) || {}, base: full });
    }
  }
  return out;
}

// ---- guides: <name>.md or <id>/guide.md (images beside it)
function readGuides() {
  const dir = path.join(CONTENT, TYPES.guide.dir);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (fs.statSync(full).isDirectory()) {
      const md = ['guide.md', 'index.md', 'README.md'].map((f) => path.join(full, f)).find((f) => fs.existsSync(f))
        || fs.readdirSync(full).filter((f) => /\.md$/i.test(f)).map((f) => path.join(full, f))[0];
      if (md) out.push({ id: slug(entry), file: md, folder: full, base: full });
    } else if (/\.md$/i.test(entry) && !/^readme\.md$/i.test(entry)) {
      out.push({ id: slug(entry), file: full, folder: null, base: full });
    }
  }
  return out;
}

// ================================================================ release (extensions only)
function storeUrl() {
  if (process.env.KIT_STORE_URL) return process.env.KIT_STORE_URL.replace(/\/?$/, '/');
  try {
    const url = run('gh', ['api', `repos/${REPO}/pages`, '--jq', '.html_url']);
    if (url) return url.replace(/\/?$/, '/');
  } catch { /* Pages not set up yet */ }
  const [owner, repo] = REPO.split('/');
  return `https://${owner.toLowerCase()}.github.io/${repo}/`;
}

function packageExtension(ext, store, outDir) {
  const name = `${ext.id}-${ext.manifest.version}`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-'));
  fs.cpSync(path.join(ext.base, 'src'), path.join(tmp, name), { recursive: true });
  // nowkit.json: read by the extension popup to find this site's catalog for update notices
  fs.writeFileSync(path.join(tmp, name, 'nowkit.json'), JSON.stringify({ id: ext.id, store }, null, 2) + '\n');
  fs.mkdirSync(outDir, { recursive: true });
  const zipFile = path.join(outDir, `${name}.zip`);
  fs.rmSync(zipFile, { force: true });
  run('zip', ['-r', '-X', '-q', zipFile, name], { cwd: tmp });
  fs.rmSync(tmp, { recursive: true, force: true });
  return zipFile;
}

function release() {
  const store = storeUrl();
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-rel-'));
  let created = 0;
  for (const ext of readExtensions()) {
    const version = ext.manifest.version;
    const tag = `${ext.id}-v${version}`;
    try { run('gh', ['release', 'view', tag, '--repo', REPO, '--json', 'tagName']); log(`${tag} already released`); continue; } catch { /* not released yet */ }
    const zip = packageExtension(ext, store, outDir);
    const cl = ext.changelog[version];
    const notesFile = path.join(outDir, `${tag}.md`);
    fs.writeFileSync(notesFile, (cl && cl.notes.length ? cl.notes.map((n) => `- ${n}`).join('\n') : '- Maintenance release.') + '\n');
    run('gh', ['release', 'create', tag, zip, '--repo', REPO, '--title', `${ext.meta.name} v${version}`, '--notes-file', notesFile]);
    log(`released ${tag}`);
    created++;
  }
  log(created ? `${created} release(s) created` : 'nothing new to release');
}

// ================================================================ site
function githubReleases() {
  const jq = '.[] | {tag: .tag_name, body, draft, published_at, assets: [.assets[] | {name, size, download_count, url: .browser_download_url}]}';
  const out = run('gh', ['api', `repos/${REPO}/releases`, '--paginate', '--jq', jq]);
  return out ? out.split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}

function extensionVersions(ext, releases, local) {
  if (local) {
    const zip = packageExtension(ext, process.env.KIT_STORE_URL || 'http://localhost:8000/', path.join(OUT, 'files', ext.id));
    const v = ext.manifest.version, cl = ext.changelog[v];
    return [{ version: v, date: cl && cl.date ? new Date(cl.date + 'T12:00:00Z').toISOString() : new Date().toISOString(), notes: cl ? cl.notes : [], url: `files/${ext.id}/${path.basename(zip)}`, file: path.basename(zip), size: fs.statSync(zip).size, downloads: 0 }];
  }
  const prefix = `${ext.id}-v`;
  return releases.filter((r) => !r.draft && r.tag.startsWith(prefix)).map((r) => {
    const version = r.tag.slice(prefix.length);
    const zip = r.assets.find((a) => a.name.endsWith('.zip'));
    if (!zip) return null;
    const cl = ext.changelog[version];
    const notes = cl && cl.notes.length ? cl.notes : String(r.body || '').split(/\r?\n/).map((l) => l.replace(/^\s*[-*]\s+/, '').trim()).filter(Boolean);
    return { version, date: r.published_at, notes, url: zip.url, file: zip.name, size: zip.size, downloads: zip.download_count };
  }).filter(Boolean).sort((a, b) => semverCmp(b.version, a.version));
}

function assetFrom(base, rel, id) {
  const from = path.join(base, rel);
  if (!fs.existsSync(from)) { log(`warning: ${id}: ${rel} not found`); return null; }
  const to = path.join(OUT, 'files', id, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  return `files/${id}/${rel.split(path.sep).join('/')}`;
}

function buildItems(local) {
  const items = [];
  const releases = local ? [] : githubReleases();

  for (const ext of readExtensions()) {
    const versions = extensionVersions(ext, releases, local);
    if (!versions.length) { log(`${ext.id}: no release yet, not listed`); continue; }
    const m = ext.meta;
    items.push({
      id: ext.id, type: 'extension', title: m.name || ext.manifest.name, summary: m.tagline || ext.manifest.description || '',
      areas: areas(m.areas || m.category || 'Platform'), tags: list(m.tags), updated: versions[0].date,
      version: versions[0].version, icon: m.icon ? assetFrom(ext.base, m.icon, ext.id) : null,
      detail: {
        description: paragraphs(m.description), features: m.features || [], permissions: m.permissions || [],
        browsers: m.browsers || `Chrome ${ext.manifest.minimum_chrome_version || ''}`.trim(),
        screenshots: (m.screenshots || []).map((s) => ({ src: assetFrom(ext.base, s.file, ext.id), caption: s.caption || '' })).filter((s) => s.src),
        downloads: versions.reduce((n, v) => n + (v.downloads || 0), 0), latest: versions[0], versions
      }
    });
  }

  for (const us of readUpdateSets()) {
    const info = us.files.map(inspectUpdateSetXml);
    const first = info[0].sets[0] || {};
    const m = us.meta;
    const files = us.files.map((f) => copyFile(f, us.id));
    const byType = {};
    info.forEach((x) => x.byType.forEach(({ type, n }) => { byType[type] = (byType[type] || 0) + n; }));
    items.push({
      id: us.id, type: 'update-set', title: m.title || first.name || titleFromName(us.id),
      summary: m.summary || (first.description || '').split(/\n/)[0].slice(0, 180) || 'ServiceNow update set.',
      areas: areas(m.areas || m.area || 'Platform'), tags: list(m.tags), updated: m.updated || gitDate(us.base), version: m.version || null,
      detail: {
        description: paragraphs(m.description || first.description),
        families: list(m.families || m.tested),
        application: m.application || first.application || 'Global',
        sets: info.flatMap((x) => x.sets),
        updates: info.reduce((n, x) => n + x.count, 0),
        byType: Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([type, n]) => ({ type, n })),
        prerequisites: list(m.prerequisites), notes: paragraphs(m.notes),
        files, changes: changelogList(us.changelog)
      }
    });
  }

  for (const sc of readScripts()) {
    const mainFile = sc.files[0];
    const code = fs.readFileSync(mainFile, 'utf8');
    const head = scriptHeader(code).meta;
    const m = { ...head, ...sc.meta };
    items.push({
      id: sc.id, type: 'script', title: m.title || titleFromName(sc.id), summary: m.summary || m.description || '',
      areas: areas(m.areas || m.area || 'Platform'), tags: list(m.tags), updated: m.updated || gitDate(sc.base), version: m.version || null,
      detail: {
        kind: m.kind || m.type || 'Script', table: m.table || null, scope: m.scope || null, usage: paragraphs(m.usage), description: paragraphs(m.description && m.summary ? m.description : ''),
        files: sc.files.map((f) => ({ ...copyFile(f, sc.id), code: fs.readFileSync(f, 'utf8'), language: SCRIPT_EXT[path.extname(f).toLowerCase()] }))
      }
    });
  }

  for (const g of readGuides()) {
    const { meta, body } = frontMatter(fs.readFileSync(g.file, 'utf8'));
    let assetBase = null;
    if (g.folder) {
      for (const f of fs.readdirSync(g.folder)) if (/\.(png|jpe?g|gif|webp|svg)$/i.test(f)) copyFile(path.join(g.folder, f), g.id);
      assetBase = `files/${g.id}/`;
    }
    const md = markdown(body, assetBase);
    const firstPara = (md.html.match(/<p>([\s\S]*?)<\/p>/) || [])[1] || '';
    items.push({
      id: g.id, type: 'guide', title: meta.title || titleFromName(g.id),
      summary: meta.summary || firstPara.replace(/<[^>]+>/g, '').slice(0, 180),
      areas: areas(meta.areas || meta.area || 'Platform'), tags: list(meta.tags), updated: meta.updated || gitDate(g.base), version: null,
      detail: { html: md.html, toc: md.toc, minutes: md.minutes }
    });
  }

  // ids must be unique across types: prefix duplicates with their type
  const seen = {};
  for (const it of items) {
    if (seen[it.id]) it.id = `${it.type}-${it.id}`;
    seen[it.id] = true;
  }
  return items;
}

function site(local) {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.cpSync(SITE_SRC, OUT, { recursive: true });
  // Stamp asset URLs per deploy so browsers never pair a cached old app.js with a new page.
  const index = path.join(OUT, 'index.html'), stamp = Date.now().toString(36);
  fs.writeFileSync(index, fs.readFileSync(index, 'utf8').replace(/(app\.js|styles\.css)"/g, `$1?v=${stamp}"`));

  const items = buildItems(local).sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
  fs.mkdirSync(path.join(OUT, 'items'), { recursive: true });
  for (const it of items) fs.writeFileSync(path.join(OUT, 'items', `${it.id}.json`), JSON.stringify(it.detail) + '\n');

  const catalog = {
    site: { ...SITE, repo: REPO, generatedAt: new Date().toISOString(), stamp },
    types: Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, { label: v.label, plural: v.plural }])),
    items: items.map(({ detail, ...summary }) => ({
      ...summary,
      action: summary.type === 'extension' ? { kind: 'download', url: detail.latest.url, file: detail.latest.file }
        : summary.type === 'update-set' && detail.files.length === 1 ? { kind: 'download', url: detail.files[0].url, file: detail.files[0].name }
        : { kind: 'open' }
    })),
    // kept for the extension popup's "update available" check (it reads extensions[].latest)
    extensions: items.filter((i) => i.type === 'extension').map((i) => ({ id: i.id, latest: { version: i.detail.latest.version, url: i.detail.latest.url } }))
  };
  fs.writeFileSync(path.join(OUT, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n');
  fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
  const counts = Object.keys(TYPES).map((t) => `${items.filter((i) => i.type === t).length} ${TYPES[t].plural.toLowerCase()}`).join(', ');
  log(`site built in _site/: ${counts}`);
}

// ================================================================ main
const [cmd, ...flags] = process.argv.slice(2);
try {
  if (cmd === 'release') release();
  else if (cmd === 'site') site(flags.includes('--local'));
  else { console.log('usage: node tools/kit.mjs release | site [--local]'); process.exit(1); }
} catch (e) {
  console.error('[kit] ' + (e.stderr || e.message || e));
  process.exit(1);
}
