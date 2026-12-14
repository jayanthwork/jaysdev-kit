// JaysDev Kit: renders catalog.json and items/<id>.json (built by tools/kit.mjs).
(function () {
  'use strict';

  var app = document.getElementById('app');
  var catalog = null;
  var details = {};
  var state = { type: 'all', area: 'All', q: '' };
  var TYPE_ORDER = ['extension', 'update-set', 'script', 'guide'];

  // ------------------------------------------------------------ helpers
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v; // only for HTML built by tools/kit.mjs from this repo's guides
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { add(el, x); });
    else el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  function svg(paths, cls) {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    if (cls) s.setAttribute('class', cls);
    s.innerHTML = paths;
    return s;
  }
  var I = {
    download: '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    extension: '<path d="M9 4.5a2 2 0 1 1 4 0V6h4a1 1 0 0 1 1 1v4h-1.5a2 2 0 1 0 0 4H18v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-4h1.5a2 2 0 1 0 0-4H5V7a1 1 0 0 1 1-1h3z"/>',
    'update-set': '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12.5 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
    script: '<path d="m8 8-4 4 4 4"/><path d="m16 8 4 4-4 4"/><path d="m13.5 5-3 14"/>',
    guide: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v14H6.5A1.5 1.5 0 0 0 5 18.5z"/><path d="M5 18.5A1.5 1.5 0 0 0 6.5 20H19"/><path d="M9 7h6"/>'
  };

  function fmtDate(iso) {
    if (!iso) return '';
    try { return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return iso; }
  }
  function fmtSize(b) { return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
  function typeLabel(t) { return (catalog.types[t] || {}).label || t; }
  function typePlural(t) { return (catalog.types[t] || {}).plural || t; }
  function itemById(id) { return catalog.items.filter(function (i) { return i.id === id; })[0]; }

  function art(item, big) {
    if (item.icon) return h('img', { class: 'icon', src: item.icon, alt: '', width: big ? 84 : 52, height: big ? 84 : 52 });
    return h('div', { class: 'glyph', 'aria-hidden': 'true' }, svg(I[item.type] || I.script));
  }
  function tags(item) {
    return [h('span', { class: 'tag type', text: typeLabel(item.type) })].concat(item.areas.map(function (a) { return h('span', { class: 'tag', text: a }); }));
  }

  var toastTimer = null;
  function toast(content) {
    var t = document.getElementById('toast');
    t.textContent = '';
    add(t, content);
    t.hidden = false;
    t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 9000);
  }

  function flash(btn, label, icon) {
    var before = Array.prototype.slice.call(btn.childNodes);
    btn.classList.add('done');
    btn.replaceChildren(svg(I.check), label);
    setTimeout(function () { btn.classList.remove('done'); btn.replaceChildren.apply(btn, before); }, 2400);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    var ta = h('textarea', { style: 'position:fixed;opacity:0' });
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } finally { ta.remove(); }
    return Promise.resolve();
  }

  var NEXT_STEP = {
    extension: 'Unzip it, then load the folder in Chrome.',
    'update-set': 'Import it from System Update Sets > Retrieved Update Sets.'
  };
  // Plain link to the file: GitHub (or this site) serves it as a download, so the page stays put.
  function downloadButton(item, url, file, label, big) {
    var a = h('a', {
      class: 'btn btn-primary' + (big ? ' btn-lg' : ''), href: url, download: file,
      'aria-label': label + ': ' + item.title,
      onclick: function () {
        flash(a, 'Downloading');
        toast([h('span', null, 'Downloading ', h('b', { text: file }), '. ' + (NEXT_STEP[item.type] || '')),
          NEXT_STEP[item.type] ? h('a', { href: '#/' + item.id + '/install', text: 'Steps' }) : null]);
      }
    }, svg(I.download), label);
    return a;
  }

  // ------------------------------------------------------------ home
  function readFilters() {
    var q = location.hash.split('?')[1] || '';
    var p = new URLSearchParams(q);
    state.type = TYPE_ORDER.indexOf(p.get('type')) !== -1 ? p.get('type') : 'all';
    state.area = p.get('area') || 'All';
    state.q = p.get('q') || '';
  }
  function writeFilters() {
    var p = new URLSearchParams();
    if (state.type !== 'all') p.set('type', state.type);
    if (state.area !== 'All') p.set('area', state.area);
    if (state.q) p.set('q', state.q);
    var s = p.toString();
    history.replaceState(null, '', '#/' + (s ? '?' + s : ''));
  }

  function matches(it, ignoreArea) {
    if (state.type !== 'all' && it.type !== state.type) return false;
    if (!ignoreArea && state.area !== 'All' && it.areas.indexOf(state.area) === -1) return false;
    if (!state.q) return true;
    var hay = [it.title, it.summary, typeLabel(it.type), it.areas.join(' '), (it.tags || []).join(' ')].join(' ').toLowerCase();
    return state.q.toLowerCase().split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
  }

  function actionFor(it) {
    if (it.action && it.action.kind === 'download') {
      return downloadButton(it, it.action.url, it.action.file, it.type === 'update-set' ? 'Download XML' : 'Download', false);
    }
    var label = it.type === 'script' ? 'View code' : it.type === 'guide' ? 'Read' : 'View';
    return h('a', { class: 'btn btn-quiet', href: '#/' + it.id, text: label, 'aria-label': label + ': ' + it.title });
  }

  function renderList(listEl, countEl, areaEl) {
    // area chips reflect what exists for the chosen type
    var areas = [];
    catalog.items.filter(function (i) { return matches(i, true); }).forEach(function (i) {
      i.areas.forEach(function (a) { if (areas.indexOf(a) === -1) areas.push(a); });
    });
    areas.sort();
    if (state.area !== 'All' && areas.indexOf(state.area) === -1) state.area = 'All';
    areaEl.replaceChildren();
    if (areas.length > 1) ['All'].concat(areas).forEach(function (a) {
      areaEl.appendChild(h('button', {
        class: 'area', type: 'button', 'aria-pressed': String(state.area === a), text: a === 'All' ? 'All areas' : a,
        onclick: function () { state.area = a; writeFilters(); renderList(listEl, countEl, areaEl); }
      }));
    });

    var items = catalog.items.filter(function (i) { return matches(i, false); });
    countEl.textContent = items.length === 1 ? '1 item' : items.length + ' items';
    listEl.replaceChildren();
    if (!items.length) {
      listEl.appendChild(h('li', { class: 'empty' },
        h('p', { text: state.q ? 'Nothing matches "' + state.q + '" here.' : 'Nothing here yet.' }),
        h('button', { class: 'btn btn-quiet', type: 'button', text: 'Show everything', onclick: function () {
          state.type = 'all'; state.area = 'All'; state.q = ''; writeFilters(); renderHome();
        } })));
      return;
    }
    items.forEach(function (it) {
      listEl.appendChild(h('li', { class: 'item' },
        art(it),
        h('div', null,
          h('h2', { class: 'item-title' }, h('a', { href: '#/' + it.id, text: it.title })),
          it.summary ? h('p', { class: 'item-sum', text: it.summary }) : null,
          h('div', { class: 'meta' }, tags(it), it.updated ? h('span', { text: 'Updated ' + fmtDate(it.updated) }) : null)),
        h('div', { class: 'item-side' },
          it.version ? h('span', { class: 'item-ver', text: 'v' + it.version }) : h('span'),
          actionFor(it))));
    });
  }

  function renderHome() {
    document.title = catalog.site.name;
    var present = TYPE_ORDER.filter(function (t) { return catalog.items.some(function (i) { return i.type === t; }); });
    if (state.type !== 'all' && present.indexOf(state.type) === -1) state.type = 'all';

    var listEl = h('ul', { class: 'catalog', 'aria-label': 'Items' });
    var countEl = h('p', { class: 'count', 'aria-live': 'polite' });
    var areaEl = h('div', { class: 'areas', role: 'group', 'aria-label': 'Filter by ServiceNow area' });

    var tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Content type' });
    ['all'].concat(present).forEach(function (t) {
      var n = t === 'all' ? catalog.items.length : catalog.items.filter(function (i) { return i.type === t; }).length;
      tabs.appendChild(h('button', {
        class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(state.type === t),
        onclick: function () {
          state.type = t; writeFilters();
          Array.prototype.forEach.call(tabs.children, function (b) { b.setAttribute('aria-selected', String(b === this)); }, this);
          renderList(listEl, countEl, areaEl);
        }
      }, t === 'all' ? 'All' : typePlural(t), h('span', { class: 'n', text: String(n) })));
    });

    var input = h('input', {
      type: 'search', placeholder: 'Search the kit', 'aria-label': 'Search the kit', value: state.q,
      oninput: function (e) { state.q = e.target.value.trim(); writeFilters(); renderList(listEl, countEl, areaEl); }
    });

    app.replaceChildren(
      h('section', { class: 'intro' },
        h('h1', { text: catalog.site.tagline }),
        h('p', { text: 'Extensions, update sets, scripts and guides for ServiceNow agents, admins and developers. Free to download, no sign-in needed.' })),
      present.length > 1 ? tabs : null,
      h('div', { class: 'filters' }, h('label', { class: 'search' }, svg(I.search), input), areaEl),
      countEl,
      listEl);
    renderList(listEl, countEl, areaEl);
  }

  // ------------------------------------------------------------ detail building blocks
  function block(title, id) {
    var kids = Array.prototype.slice.call(arguments, 2);
    return h('section', { class: 'block', id: id || null }, title ? h('h2', { text: title }) : null, kids);
  }
  function paras(list) { return (list || []).map(function (p) { return h('p', { text: p }); }); }
  function facts(pairs) {
    var dl = h('dl', { class: 'facts' });
    pairs.forEach(function (p) { if (p && p[1] !== null && p[1] !== undefined && p[1] !== '') { dl.appendChild(h('dt', { text: p[0] })); dl.appendChild(h('dd', null, p[1])); } });
    return dl;
  }
  function stepList(steps) {
    return h('ol', { class: 'steps' }, steps.map(function (s) { return h('li', null, h('div', null, h('strong', { text: s[0] }), h('span', null, s[1]))); }));
  }
  function codeEl(t) { return h('code', { text: t }); }
  function screenshots(list) {
    if (!list || !list.length) return null;
    var img = h('img', { src: list[0].src, alt: list[0].caption });
    var cap = h('figcaption', { text: list[0].caption });
    var thumbs = h('div', { class: 'thumbs', role: 'group', 'aria-label': 'Screenshots' });
    list.forEach(function (s, i) {
      thumbs.appendChild(h('button', {
        class: 'thumb', type: 'button', 'aria-current': String(i === 0), 'aria-label': 'Show screenshot: ' + s.caption,
        onclick: function (e) {
          img.src = s.src; img.alt = s.caption; cap.textContent = s.caption;
          Array.prototype.forEach.call(thumbs.children, function (b) { b.setAttribute('aria-current', String(b === e.currentTarget)); });
        }
      }, h('img', { src: s.src, alt: '', loading: 'lazy' })));
    });
    return h('div', { class: 'block' }, h('figure', { class: 'shot-main' }, img, cap), list.length > 1 ? thumbs : null);
  }
  function versionTable(rows) {
    return h('table', { class: 'versions' },
      h('thead', null, h('tr', null, h('th', { text: 'Version' }), h('th', { text: 'Released' }), h('th', { class: 'sum', text: 'Changes' }), rows[0] && rows[0].url ? h('th', { text: 'File' }) : null)),
      h('tbody', null, rows.map(function (v) {
        return h('tr', null, h('td', { class: 'v', text: v.version }), h('td', { text: fmtDate(v.date) }), h('td', { class: 'sum', text: (v.notes || [])[0] || '' }),
          v.url ? h('td', null, h('a', { href: v.url, download: v.file, text: fmtSize(v.size) + ' zip' })) : null);
      })));
  }

  // ------------------------------------------------------------ per type
  var RENDER = {};

  RENDER.extension = function (it, d) {
    var folder = d.latest.file.replace(/\.zip$/, '');
    var main = [
      screenshots(d.screenshots),
      block('What it does', null, paras(d.description)),
      d.features.length ? block('Features', null, h('ul', { class: 'features' }, d.features.map(function (f) { return h('li', null, h('h3', { text: f.title }), h('p', { text: f.text })); }))) : null,
      block('Install', 'install',
        stepList([
          ['Download and unzip', ['Unzip ', codeEl(d.latest.file), ' to get the folder ', codeEl(folder), '. Keep it somewhere permanent, because the browser loads the extension from it.']],
          ['Open the extensions page', ['Go to ', codeEl('chrome://extensions'), ' (or ', codeEl('edge://extensions'), ') and switch on Developer mode.']],
          ['Load the folder', 'Click Load unpacked and choose the unzipped folder. Pin the extension to reach its settings.'],
          ['Reload your tabs', 'Refresh pages that were already open so the extension can start working on them.']
        ]),
        h('p', { class: 'small', style: 'margin-top:16px', text: 'Updating later: replace the old folder with the new one and click the reload icon on the extension. Your settings are kept.' })),
      d.latest.notes.length ? block("What's new in " + d.latest.version, null, h('ul', { class: 'notes' }, d.latest.notes.map(function (n) { return h('li', { text: n }); }))) : null,
      block('Version history', null, versionTable(d.versions))
    ];
    var panel = [
      h('p', { class: 'panel-head', text: 'Version ' + d.latest.version }),
      downloadButton(it, d.latest.url, d.latest.file, 'Download v' + d.latest.version, true),
      h('p', { class: 'panel-sub', text: d.latest.file + ', ' + fmtSize(d.latest.size) }),
      facts([['Updated', fmtDate(d.latest.date)], ['Works in', d.browsers], ['Areas', it.areas.join(', ')], d.downloads ? ['Downloads', d.downloads.toLocaleString('en-GB')] : null, ['Price', 'Free']]),
      d.permissions.length ? h('div', { class: 'panel-sec' }, h('h3', { text: 'What it can access' }),
        h('ul', null, d.permissions.map(function (p) { return h('li', null, h('b', { text: p.name }), p.why); }))) : null
    ];
    return { main: main, panel: panel };
  };

  RENDER['update-set'] = function (it, d) {
    var max = d.byType.reduce(function (m, x) { return Math.max(m, x.n); }, 1);
    var fileName = d.files.length === 1 ? d.files[0].name : 'the XML file';
    var main = [
      d.description.length ? block('What it does', null, paras(d.description)) : null,
      block("What's inside", null,
        h('p', { class: 'small', text: d.updates + ' customer update' + (d.updates === 1 ? '' : 's') + (d.sets.length > 1 ? ' across ' + d.sets.length + ' update sets' : '') + '.' }),
        h('ul', { class: 'bars' }, d.byType.map(function (x) {
          return h('li', null, h('span', { text: x.type }), h('span', { class: 'n', text: String(x.n) }),
            h('span', { class: 'bar' }, h('span', { style: 'width:' + Math.round(x.n / max * 100) + '%' })));
        })),
        d.sets.length > 1 ? h('ul', { class: 'notes', style: 'margin-top:16px' }, d.sets.map(function (s) { return h('li', { text: s.name }); })) : null),
      d.prerequisites.length ? block('Before you start', null, h('ul', { class: 'notes' }, d.prerequisites.map(function (p) { return h('li', { text: p }); }))) : null,
      block('Install', 'install',
        stepList([
          ['Open Retrieved Update Sets', 'In the target instance, go to System Update Sets > Retrieved Update Sets.'],
          ['Import the XML', ['Click Import Update Set from XML, choose ', codeEl(fileName), ', then click Upload.']],
          ['Preview', 'Open the imported update set and click Preview Update Set. Resolve any problems it reports before going on.'],
          ['Commit', 'Click Commit Update Set, then test the changes.']
        ]),
        h('p', { class: 'callout', text: 'Import into a sub-production instance first, and commit to production only after testing.' })),
      d.notes.length ? block('After you commit', null, paras(d.notes)) : null,
      d.changes.length ? block('Version history', null, versionTable(d.changes)) : null
    ];
    var panel = [
      h('p', { class: 'panel-head', text: it.version ? 'Version ' + it.version : 'Update set' }),
      d.files.map(function (f, i) {
        return [downloadButton(it, f.url, f.name, d.files.length > 1 ? 'Download ' + f.name : 'Download XML', true),
          h('p', { class: 'panel-sub', text: f.name + ', ' + fmtSize(f.size) }), i < d.files.length - 1 ? h('div', { style: 'height:10px' }) : null];
      }),
      facts([['Updated', fmtDate(it.updated)], ['Tested on', d.families.join(', ')], ['Application', d.application], ['Changes', String(d.updates)], ['Areas', it.areas.join(', ')]])
    ];
    return { main: main, panel: panel };
  };

  RENDER.script = function (it, d) {
    var boxes = d.files.map(function (f) {
      var copyBtn = h('button', { class: 'btn btn-quiet', type: 'button', onclick: function () {
        copyText(f.code).then(function () { flash(copyBtn, 'Copied'); });
      } }, svg(I.copy), 'Copy');
      var pre = h('pre', null, h('code', null, f.code.replace(/\n$/, '').split('\n').map(function (l) { return h('span', { class: 'ln', text: l || ' ' }); })));
      return h('div', { class: 'codebox' },
        h('div', { class: 'codebar' }, h('span', null, h('b', { text: f.name }), h('span', { class: 'small', text: f.language })),
          h('span', null, copyBtn, ' ', h('a', { class: 'btn btn-quiet', href: f.url, download: f.name, 'aria-label': 'Download ' + f.name }, svg(I.download), 'Download'))),
        pre);
    });
    var lines = d.files.reduce(function (n, f) { return n + f.code.replace(/\n$/, '').split('\n').length; }, 0);
    var main = [
      d.description.length ? block('What it does', null, paras(d.description)) : null,
      d.usage.length ? block('How to use it', null, paras(d.usage)) : null,
      block(d.files.length > 1 ? 'Code' : null, null, boxes)
    ];
    var first = d.files[0];
    var copyAll = h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: function () {
      copyText(first.code).then(function () { flash(copyAll, 'Copied'); toast(h('span', { text: 'Copied ' + first.name + ' to your clipboard.' })); });
    } }, svg(I.copy), 'Copy code');
    var panel = [
      h('p', { class: 'panel-head', text: d.kind }),
      copyAll,
      h('p', { class: 'panel-sub', text: first.name + ', ' + lines + ' lines' }),
      facts([['Type', d.kind], ['Table', d.table], ['Scope', d.scope], ['Language', first.language], ['Updated', fmtDate(it.updated)], ['Areas', it.areas.join(', ')]])
    ];
    return { main: main, panel: panel };
  };

  RENDER.guide = function (it, d) {
    var main = [h('div', { class: 'article', html: d.html })];
    var panel = [
      h('p', { class: 'panel-head', text: d.minutes + ' min read' }),
      facts([['Updated', fmtDate(it.updated)], ['Areas', it.areas.join(', ')]]),
      d.toc.length > 1 ? h('div', { class: 'panel-sec toc' }, h('h3', { text: 'On this page' }),
        h('ul', null, d.toc.map(function (t) {
          return h('li', { class: 'l' + t.level }, h('a', { href: '#/' + it.id + '/' + t.id, text: t.text }));
        }))) : null
    ];
    return { main: main, panel: panel };
  };

  function renderDetail(it, section) {
    document.title = it.title + ' | ' + catalog.site.name;
    app.replaceChildren(h('p', { class: 'loading', text: 'Loading' }));
    var load = details[it.id] ? Promise.resolve(details[it.id])
      : fetch('items/' + encodeURIComponent(it.id) + '.json?v=' + catalog.site.stamp).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    load.then(function (d) {
      details[it.id] = d;
      var parts = RENDER[it.type](it, d);
      app.replaceChildren(
        h('a', { class: 'back', href: '#/' + (it.type ? '?type=' + it.type : '') }, 'All ' + typePlural(it.type).toLowerCase()),
        h('div', { class: 'hero' }, art(it, true), h('div', null,
          h('h1', { text: it.title }),
          it.summary ? h('p', { text: it.summary }) : null,
          h('div', { class: 'meta' }, tags(it)))),
        h('div', { class: 'detail' }, h('div', null, parts.main), h('aside', { class: 'aside' }, h('div', { class: 'panel' }, parts.panel))));
      var target = section && document.getElementById(section);
      if (target) target.scrollIntoView(); else window.scrollTo(0, 0);
    }).catch(function () {
      app.replaceChildren(h('div', { class: 'error' }, h('p', { text: 'This page could not be loaded. Refresh to try again.' })));
    });
  }

  // ------------------------------------------------------------ routing
  function route() {
    if (!catalog) return;
    var path = location.hash.replace(/^#\/?/, '').split('?')[0];
    var parts = path.split('/').filter(Boolean);
    if (!parts.length) { readFilters(); renderHome(); app.focus({ preventScroll: true }); return; }
    var it = itemById(decodeURIComponent(parts[0]));
    if (!it) {
      app.replaceChildren(h('div', { class: 'error' },
        h('p', { text: 'This item is not in the kit. It may have been renamed or removed.' }),
        h('a', { href: '#/', text: 'See everything in the kit' })));
      return;
    }
    renderDetail(it, parts[1]);
    app.focus({ preventScroll: true });
  }
  window.addEventListener('hashchange', route);

  fetch('catalog.json', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (data) {
      catalog = data;
      catalog.items = catalog.items || [];
      if (!catalog.items.length) {
        app.replaceChildren(h('section', { class: 'intro' }, h('h1', { text: catalog.site.tagline }),
          h('p', { text: 'Nothing is published yet. New items appear here automatically.' })));
        return;
      }
      route();
    })
    .catch(function () {
      app.replaceChildren(h('div', { class: 'error' }, h('p', { text: 'The kit could not be loaded. Check your connection and refresh the page.' })));
    });
})();
