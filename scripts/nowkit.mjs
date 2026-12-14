#!/usr/bin/env node
// NowKit build tool. No dependencies: Node 18+, the `zip` CLI and (for GitHub) the `gh` CLI.
//
//   node scripts/nowkit.mjs release        Create a GitHub Release for every extension whose
//                                          manifest version has no release yet (tag <id>-v<version>).
//   node scripts/nowkit.mjs site           Build the store into _site/ from GitHub Releases.
//   node scripts/nowkit.mjs site --local   Build the store with zips served from _site/downloads/
//                                          (local preview, no GitHub needed).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT_DIR = path.join(ROOT, 'extensions');
const SITE_SRC = path.join(ROOT, 'site');
const OUT = path.join(ROOT, '_site');
const REPO = process.env.GITHUB_REPOSITORY || process.env.NOWKIT_REPO || 'owner/nowkit';
const STORE = { name: 'NowKit', tagline: 'Small tools for the ServiceNow work you do every day.' };

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
const log = (...a) => console.log('[nowkit]', ...a);

function semverCmp(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

// ---------------------------------------------------------------- extensions on disk
function loadExtensions() {
  if (!fs.existsSync(EXT_DIR)) return [];
  return fs.readdirSync(EXT_DIR)
    .filter((d) => fs.existsSync(path.join(EXT_DIR, d, 'extension.json')))
    .map((dir) => {
      const base = path.join(EXT_DIR, dir);
      const meta = readJson(path.join(base, 'extension.json'));
      const manifestFile = path.join(base, 'src', 'manifest.json');
      if (!fs.existsSync(manifestFile)) throw new Error(`${dir}: src/manifest.json is missing`);
      const manifest = readJson(manifestFile);
      const id = meta.id || dir;
      if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`${dir}: id must be lowercase letters, digits and dashes`);
      return { id, dir: base, meta, manifest, changelog: parseChangelog(path.join(base, 'CHANGELOG.md')) };
    });
}

// "## 1.2.0 (2026-12-10)" followed by "- note" lines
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

function notesFromBody(body) {
  return String(body || '').split(/\r?\n/).map((l) => l.replace(/^\s*[-*]\s+/, '').trim()).filter(Boolean).slice(0, 20);
}

// ---------------------------------------------------------------- packaging
function storeUrl() {
  if (process.env.NOWKIT_STORE_URL) return process.env.NOWKIT_STORE_URL.replace(/\/?$/, '/');
  try {
    const url = run('gh', ['api', `repos/${REPO}/pages`, '--jq', '.html_url']);
    if (url) return url.replace(/\/?$/, '/');
  } catch { /* Pages not set up yet */ }
  const [owner, repo] = REPO.split('/');
  return `https://${owner.toLowerCase()}.github.io/${repo}/`;
}

// Zip src/ as <id>-<version>/ so unzipping gives one folder ready for "Load unpacked".
function packageExtension(ext, store, outDir) {
  const version = ext.manifest.version;
  const name = `${ext.id}-${version}`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nowkit-'));
  const folder = path.join(tmp, name);
  fs.cpSync(path.join(ext.dir, 'src'), folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'nowkit.json'), JSON.stringify({ id: ext.id, store }, null, 2) + '\n');
  fs.mkdirSync(outDir, { recursive: true });
  const zipFile = path.join(outDir, `${name}.zip`);
  fs.rmSync(zipFile, { force: true });
  run('zip', ['-r', '-X', '-q', zipFile, name], { cwd: tmp });
  fs.rmSync(tmp, { recursive: true, force: true });
  return zipFile;
}

// ---------------------------------------------------------------- release
function releaseExists(tag) {
  try { run('gh', ['release', 'view', tag, '--repo', REPO, '--json', 'tagName']); return true; } catch { return false; }
}

function release() {
  const store = storeUrl();
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nowkit-rel-'));
  let created = 0;
  for (const ext of loadExtensions()) {
    const version = ext.manifest.version;
    const tag = `${ext.id}-v${version}`;
    if (releaseExists(tag)) { log(`${tag} already released`); continue; }
    const zip = packageExtension(ext, store, outDir);
    const notes = (ext.changelog[version] && ext.changelog[version].notes.length)
      ? ext.changelog[version].notes.map((n) => `- ${n}`).join('\n')
      : '- Maintenance release.';
    const notesFile = path.join(outDir, `${tag}.md`);
    fs.writeFileSync(notesFile, notes + '\n');
    run('gh', ['release', 'create', tag, zip, '--repo', REPO, '--title', `${ext.meta.name} v${version}`, '--notes-file', notesFile]);
    log(`released ${tag}`);
    created++;
  }
  log(created ? `${created} release(s) created` : 'nothing new to release');
}

// ---------------------------------------------------------------- site
function githubReleases() {
  const jq = '.[] | {tag: .tag_name, body, draft, published_at, assets: [.assets[] | {name, size, download_count, url: .browser_download_url}]}';
  const out = run('gh', ['api', `repos/${REPO}/releases`, '--paginate', '--jq', jq]);
  return out ? out.split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}

function versionsFromReleases(ext, releases) {
  const prefix = `${ext.id}-v`;
  return releases
    .filter((r) => !r.draft && r.tag.startsWith(prefix))
    .map((r) => {
      const version = r.tag.slice(prefix.length);
      const zip = r.assets.find((a) => a.name.endsWith('.zip'));
      if (!zip) return null;
      const cl = ext.changelog[version];
      return {
        version,
        date: r.published_at,
        notes: cl && cl.notes.length ? cl.notes : notesFromBody(r.body),
        url: zip.url,
        file: zip.name,
        size: zip.size,
        downloads: zip.download_count
      };
    })
    .filter(Boolean);
}

function versionsLocal(ext) {
  const zip = packageExtension(ext, process.env.NOWKIT_STORE_URL || 'http://localhost:8000/', path.join(OUT, 'downloads'));
  const v = ext.manifest.version;
  const cl = ext.changelog[v];
  return [{
    version: v,
    date: cl && cl.date ? new Date(cl.date + 'T12:00:00Z').toISOString() : new Date().toISOString(),
    notes: cl ? cl.notes : [],
    url: 'downloads/' + path.basename(zip),
    file: path.basename(zip),
    size: fs.statSync(zip).size,
    downloads: 0
  }];
}

function copyAsset(ext, rel) {
  const from = path.join(ext.dir, rel);
  if (!fs.existsSync(from)) { log(`warning: ${ext.id}: ${rel} not found`); return null; }
  const to = path.join(OUT, 'assets', ext.id, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  return `assets/${ext.id}/${rel.split(path.sep).join('/')}`;
}

function site(local) {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.cpSync(SITE_SRC, OUT, { recursive: true });
  // Stamp asset URLs per deploy so browsers never pair a cached old app.js with a new page.
  const index = path.join(OUT, 'index.html'), stamp = Date.now().toString(36);
  fs.writeFileSync(index, fs.readFileSync(index, 'utf8').replace(/(app\.js|styles\.css)"/g, `$1?v=${stamp}"`));
  const releases = local ? [] : githubReleases();
  const extensions = [];
  for (const ext of loadExtensions()) {
    const versions = (local ? versionsLocal(ext) : versionsFromReleases(ext, releases))
      .sort((a, b) => semverCmp(b.version, a.version));
    if (!versions.length) { log(`${ext.id}: no release yet, not listed`); continue; }
    const m = ext.meta;
    extensions.push({
      id: ext.id,
      name: m.name || ext.manifest.name,
      tagline: m.tagline || ext.manifest.description || '',
      category: m.category || 'Other',
      browsers: m.browsers || `Chrome ${ext.manifest.minimum_chrome_version || ''}`.trim(),
      icon: m.icon ? copyAsset(ext, m.icon) : null,
      description: [].concat(m.description || []),
      features: m.features || [],
      permissions: m.permissions || [],
      screenshots: (m.screenshots || []).map((s) => ({ src: copyAsset(ext, s.file), caption: s.caption || '' })).filter((s) => s.src),
      sourceUrl: `https://github.com/${REPO}/tree/main/extensions/${path.basename(ext.dir)}`,
      downloads: versions.reduce((n, v) => n + (v.downloads || 0), 0),
      latest: versions[0],
      versions
    });
  }
  extensions.sort((a, b) => String(b.latest.date).localeCompare(String(a.latest.date)));
  const catalog = {
    store: { ...STORE, repo: REPO, repoUrl: `https://github.com/${REPO}`, generatedAt: new Date().toISOString() },
    extensions
  };
  fs.writeFileSync(path.join(OUT, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n');
  fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
  log(`site built in _site/ with ${extensions.length} extension(s)`);
}

// ---------------------------------------------------------------- main
const [cmd, ...flags] = process.argv.slice(2);
try {
  if (cmd === 'release') release();
  else if (cmd === 'site') site(flags.includes('--local'));
  else { console.log('usage: node scripts/nowkit.mjs release | site [--local]'); process.exit(1); }
} catch (e) {
  console.error('[nowkit] ' + (e.stderr || e.message || e));
  process.exit(1);
}
