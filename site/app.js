// NowKit store: renders catalog.json (built by scripts/nowkit.mjs) as a catalog and detail pages.
(function () {
  'use strict';

  var app = document.getElementById('app');
  var catalog = null;
  var state = { q: '', cat: 'All' };

  // ------------------------------------------------------------ helpers
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { append(el, x); });
    else el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  function svg(path) {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = path;
    return s;
  }
  var ICON_DOWNLOAD = '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>';
  var ICON_CHECK = '<path d="m5 12.5 4.5 4.5L19 7.5"/>';
  var ICON_SEARCH = '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>';

  function fmtDate(iso) {
    try { return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
    catch (e) { return iso; }
  }
  function fmtSize(b) { return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
  function fmtCount(n) { return n === 1 ? '1 download' : (n || 0).toLocaleString('en-GB') + ' downloads'; }

  function iconFor(ext, cls) {
    return ext.icon ? h('img', { class: 'icon ' + (cls || ''), src: ext.icon, alt: '', width: 64, height: 64 })
      : h('div', { class: 'icon ' + (cls || ''), 'aria-hidden': 'true' });
  }

  var toastTimer = null;
  function toast(content) {
    var t = document.getElementById('toast');
    t.textContent = '';
    append(t, content);
    t.hidden = false;
    t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 9000);
  }

  // A plain link to the release asset: GitHub serves it as an attachment,
  // so the browser downloads the zip without leaving this page.
  function downloadButton(ext, version, big) {
    var label = big ? 'Download v' + version.version : 'Download';
    var a = h('a', {
      class: 'btn btn-primary' + (big ? ' btn-lg' : ''),
      href: version.url,
      download: version.file,
      'aria-label': 'Download ' + ext.name + ' version ' + version.version,
      onclick: function () {
        a.classList.add('done');
        a.replaceChildren(svg(ICON_CHECK), 'Downloading');
        setTimeout(function () { a.classList.remove('done'); a.replaceChildren(svg(ICON_DOWNLOAD), label); }, 2600);
        toast([
          h('span', null, 'Downloading ', h('b', { text: version.file }), '. Unzip it, then load the folder in Chrome.'),
          h('a', { href: '#/' + ext.id + '/install', text: 'Install steps' })
        ]);
      }
    }, svg(ICON_DOWNLOAD), label);
    return a;
  }

  // ------------------------------------------------------------ home
  function matches(ext) {
    if (state.cat !== 'All' && ext.category !== state.cat) return false;
    if (!state.q) return true;
    var hay = (ext.name + ' ' + ext.tagline + ' ' + ext.category + ' ' +
      (ext.features || []).map(function (f) { return f.title + ' ' + f.text; }).join(' ')).toLowerCase();
    return state.q.toLowerCase().split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
  }

  function renderList(listEl, countEl) {
    var items = catalog.extensions.filter(matches);
    listEl.textContent = '';
    countEl.textContent = items.length === catalog.extensions.length
      ? (items.length === 1 ? '1 extension' : items.length + ' extensions')
      : items.length + ' of ' + catalog.extensions.length + ' extensions';
    if (!items.length) {
      listEl.appendChild(h('li', { class: 'empty' },
        h('p', { text: 'No extensions match "' + state.q + '"' + (state.cat !== 'All' ? ' in ' + state.cat : '') + '.' }),
        h('button', { class: 'btn btn-quiet', type: 'button', onclick: function () {
          state.q = ''; state.cat = 'All'; renderHome();
        } }, 'Clear search')));
      return;
    }
    items.forEach(function (ext) {
      listEl.appendChild(h('li', { class: 'item' },
        iconFor(ext),
        h('div', null,
          h('h2', { class: 'item-name' }, h('a', { href: '#/' + ext.id, text: ext.name })),
          h('p', { class: 'item-tag', text: ext.tagline }),
          h('div', { class: 'item-meta' },
            h('span', { class: 'pill', text: ext.category }),
            h('span', { text: 'Updated ' + fmtDate(ext.latest.date) }),
            ext.downloads ? h('span', { text: fmtCount(ext.downloads) }) : null)),
        h('div', { class: 'item-side' },
          h('span', { class: 'item-ver', text: 'v' + ext.latest.version }),
          downloadButton(ext, ext.latest, false))));
    });
  }

  function renderHome() {
    document.title = catalog.store.name;
    var cats = ['All'].concat(Array.from(new Set(catalog.extensions.map(function (e) { return e.category; }))).sort());
    var listEl = h('ul', { class: 'catalog', 'aria-label': 'Extensions' });
    var countEl = h('p', { class: 'count', 'aria-live': 'polite' });
    var input = h('input', {
      type: 'search', placeholder: 'Search extensions', 'aria-label': 'Search extensions', value: state.q,
      oninput: function (e) { state.q = e.target.value.trim(); renderList(listEl, countEl); }
    });
    var catBar = h('div', { class: 'cats', role: 'group', 'aria-label': 'Filter by category' });
    cats.forEach(function (c) {
      catBar.appendChild(h('button', {
        class: 'cat', type: 'button', 'aria-pressed': String(state.cat === c), text: c,
        onclick: function () {
          state.cat = c;
          Array.prototype.forEach.call(catBar.children, function (b) { b.setAttribute('aria-pressed', String(b.textContent === c)); });
          renderList(listEl, countEl);
        }
      }));
    });

    app.replaceChildren(
      h('section', { class: 'intro' },
        h('h1', { text: catalog.store.tagline }),
        h('p', { text: 'Free browser extensions for ServiceNow agents, admins and developers. Download, unzip, load. No account or sign-in needed.' })),
      h('div', { class: 'tools' },
        h('label', { class: 'search' }, svg(ICON_SEARCH), input),
        cats.length > 2 ? catBar : null),
      countEl,
      listEl);
    renderList(listEl, countEl);
  }

  // ------------------------------------------------------------ detail
  function screenshots(ext) {
    if (!ext.screenshots.length) return null;
    var img = h('img', { src: ext.screenshots[0].src, alt: ext.screenshots[0].caption });
    var cap = h('figcaption', { text: ext.screenshots[0].caption });
    var thumbs = h('div', { class: 'thumbs', role: 'group', 'aria-label': 'Screenshots' });
    ext.screenshots.forEach(function (s, i) {
      thumbs.appendChild(h('button', {
        class: 'thumb', type: 'button', 'aria-current': String(i === 0), 'aria-label': 'Show screenshot: ' + s.caption,
        onclick: function (e) {
          img.src = s.src; img.alt = s.caption; cap.textContent = s.caption;
          Array.prototype.forEach.call(thumbs.children, function (b) { b.setAttribute('aria-current', String(b === e.currentTarget)); });
        }
      }, h('img', { src: s.src, alt: '', loading: 'lazy' })));
    });
    return h('div', { class: 'shots' }, h('figure', { class: 'shot-main' }, img, cap), ext.screenshots.length > 1 ? thumbs : null);
  }

  function installSteps(ext) {
    var folder = ext.latest.file.replace(/\.zip$/, '');
    return h('ol', { class: 'steps' },
      h('li', null, h('div', null, h('strong', { text: 'Download and unzip' }),
        h('span', null, 'Unzip ', h('code', { text: ext.latest.file }), ' to get the folder ', h('code', { text: folder }),
          '. Keep it somewhere permanent, because the browser loads the extension from it.'))),
      h('li', null, h('div', null, h('strong', { text: 'Open the extensions page' }),
        h('span', null, 'Go to ', h('code', { text: 'chrome://extensions' }), ' (or ', h('code', { text: 'edge://extensions' }),
          ') and switch on Developer mode.'))),
      h('li', null, h('div', null, h('strong', { text: 'Load the folder' }),
        h('span', { text: 'Click Load unpacked and choose the unzipped folder. Pin the extension to reach its settings.' }))),
      h('li', null, h('div', null, h('strong', { text: 'Reload your tabs' }),
        h('span', { text: 'Refresh pages that were already open so the extension can start working on them.' }))));
  }

  function versionTable(ext) {
    return h('table', { class: 'versions' },
      h('thead', null, h('tr', null, h('th', { text: 'Version' }), h('th', { text: 'Released' }), h('th', { class: 'sum', text: 'Changes' }), h('th', { text: 'File' }))),
      h('tbody', null, ext.versions.map(function (v) {
        return h('tr', null,
          h('td', { class: 'v', text: v.version }),
          h('td', { text: fmtDate(v.date) }),
          h('td', { class: 'sum', text: v.notes[0] || '' }),
          h('td', null, h('a', { href: v.url, download: v.file, text: fmtSize(v.size) + ' zip' })));
      })));
  }

  function renderDetail(ext, section) {
    document.title = ext.name + ' | ' + catalog.store.name;
    var latest = ext.latest;

    var panel = h('aside', { class: 'aside' }, h('div', { class: 'panel' },
      h('p', { class: 'panel-ver', text: 'Version ' + latest.version }),
      downloadButton(ext, latest, true),
      h('p', { class: 'panel-sub', text: latest.file + ', ' + fmtSize(latest.size) }),
      h('dl', { class: 'facts' },
        h('dt', { text: 'Updated' }), h('dd', { text: fmtDate(latest.date) }),
        h('dt', { text: 'Works in' }), h('dd', { text: ext.browsers }),
        h('dt', { text: 'Category' }), h('dd', { text: ext.category }),
        ext.downloads ? [h('dt', { text: 'Downloads' }), h('dd', { text: ext.downloads.toLocaleString('en-GB') })] : null,
        h('dt', { text: 'Price' }), h('dd', { text: 'Free' }),
        h('dt', { text: 'Source' }), h('dd', null, h('a', { href: ext.sourceUrl, target: '_blank', rel: 'noopener', text: 'GitHub' }))),
      ext.permissions.length ? h('div', { class: 'perm' },
        h('h3', { text: 'What it can access' }),
        h('ul', null, ext.permissions.map(function (p) { return h('li', null, h('b', { text: p.name }), p.why); }))) : null));

    var hero = h('div', { class: 'hero' },
      iconFor(ext),
      h('div', null,
        h('h1', { text: ext.name }),
        h('p', { text: ext.tagline }),
        h('span', { class: 'pill', text: ext.category })));

    var main = h('div', null,
      screenshots(ext),
      h('section', { class: 'block', 'aria-labelledby': 'about' },
        h('h2', { id: 'about', text: 'What it does' }),
        ext.description.map(function (p) { return h('p', { text: p }); })),
      ext.features.length ? h('section', { class: 'block', 'aria-labelledby': 'feat' },
        h('h2', { id: 'feat', text: 'Features' }),
        h('ul', { class: 'features' }, ext.features.map(function (f) { return h('li', null, h('h3', { text: f.title }), h('p', { text: f.text })); }))) : null,
      h('section', { class: 'block', id: 'install', 'aria-labelledby': 'inst' },
        h('h2', { id: 'inst', text: 'Install' }),
        installSteps(ext),
        h('p', { class: 'notes-head', style: 'margin-top:18px', text: 'Updating later: replace the old folder with the new one and click the reload icon on the extension. Your settings are kept.' })),
      latest.notes.length ? h('section', { class: 'block', 'aria-labelledby': 'new' },
        h('h2', { id: 'new', text: "What's new in " + latest.version }),
        h('ul', { class: 'notes' }, latest.notes.map(function (n) { return h('li', { text: n }); }))) : null,
      h('section', { class: 'block', 'aria-labelledby': 'hist' },
        h('h2', { id: 'hist', text: 'Version history' }),
        versionTable(ext)));

    app.replaceChildren(
      h('a', { class: 'back', href: '#/' }, 'All extensions'),
      hero,
      h('div', { class: 'detail' }, main, panel));

    if (section === 'install') document.getElementById('install').scrollIntoView();
    else window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------ routing
  function route() {
    if (!catalog) return;
    var parts = location.hash.replace(/^#\/?/, '').split('/');
    var ext = parts[0] && catalog.extensions.filter(function (e) { return e.id === parts[0]; })[0];
    if (parts[0] && !ext) {
      app.replaceChildren(h('div', { class: 'error' },
        h('p', { text: 'This extension is not in the store. It may have been renamed or removed.' }),
        h('a', { href: '#/', text: 'See all extensions' })));
      return;
    }
    if (ext) renderDetail(ext, parts[1]); else renderHome();
    app.focus({ preventScroll: true });
  }

  window.addEventListener('hashchange', route);

  fetch('catalog.json', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (data) {
      catalog = data;
      catalog.extensions = catalog.extensions || [];
      ['repoLink', 'repoLink2'].forEach(function (id) { document.getElementById(id).href = catalog.store.repoUrl; });
      if (!catalog.extensions.length) {
        app.replaceChildren(h('section', { class: 'intro' }, h('h1', { text: catalog.store.tagline }),
          h('p', { text: 'No extensions are published yet. New releases appear here automatically.' })));
        return;
      }
      route();
    })
    .catch(function () {
      app.replaceChildren(h('div', { class: 'error' },
        h('p', { text: 'The extension list could not be loaded. Check your connection and refresh the page.' })));
    });
})();
