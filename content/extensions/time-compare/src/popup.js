(function () {
  'use strict';

  var T = globalThis.TZC;
  var DEFAULTS = {
    enabled: true, disabledHosts: [], targetTz: 'Asia/Kolkata', layout: 'stack', relative: true,
    bhOn: true, bhStart: '09:00', bhEnd: '18:00', bhDays: [1, 2, 3, 4, 5],
    followRecord: true, taskTzField: ''
  };
  var QUICK = [
    ['IST', 'Asia/Kolkata'], ['UTC', 'UTC'], ['London', 'Europe/London'], ['Berlin', 'Europe/Berlin'],
    ['New York', 'America/New_York'], ['Singapore', 'Asia/Singapore'], ['Sydney', 'Australia/Sydney']
  ];
  var DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var DAY_NUM = [1, 2, 3, 4, 5, 6, 0];

  var $ = function (id) { return document.getElementById(id); };
  var cfg = Object.assign({}, DEFAULTS);
  var srcTz = null;
  var srcFmt = T.ISO;
  var host = null;
  var statusTimer = null;

  function save(patch) {
    Object.assign(cfg, patch);
    chrome.storage.sync.set(patch, function () { flash('Saved'); });
    render();
  }

  function flash(msg, isErr) {
    var s = $('status');
    s.textContent = msg;
    s.className = 'status' + (isErr ? ' err' : '');
    clearTimeout(statusTimer);
    if (!isErr) statusTimer = setTimeout(function () { s.textContent = ''; }, 1500);
  }

  function setTz(value) {
    var tz = (value || '').trim();
    if (!T.isValidTz(tz)) { flash('Unknown timezone.', true); return; }
    save({ targetTz: tz });
  }

  function renderPreview() {
    var now = Date.now();
    var fromTz = srcTz || 'Asia/Kolkata';
    var d = T.describe(now, {
      fmt: srcFmt, srcTz: fromTz, tgtTz: T.isValidTz(cfg.targetTz) ? cfg.targetTz : 'UTC', relative: cfg.relative, now: now,
      bh: { on: cfg.bhOn, start: cfg.bhStart, end: cfg.bhEnd, days: cfg.bhDays }
    });
    $('pvConv').textContent = d.converted + '  (' + d.tgtOffset + ')';
    $('pvConv').className = 'conv' + (d.bh ? ' ' + d.bh : '');
    $('pvOrig').textContent = d.original + ' ' + d.srcName;
    $('preview').className = 'preview' + (cfg.layout === 'inline' ? ' inline' : '');
  }

  function render() {
    document.body.classList.toggle('disabled', !cfg.enabled);
    $('enabled').checked = !!cfg.enabled;
    fillZones();
    $('follow').checked = !!cfg.followRecord;
    if (document.activeElement !== $('tzField')) $('tzField').value = cfg.taskTzField || '';
    $('adv').open = $('adv').open || !!cfg.taskTzField;
    $('bhHint').hidden = !cfg.followRecord;
    renderCtx();
    Array.prototype.forEach.call($('chips').children, function (b) {
      b.classList.toggle('on', b.getAttribute('data-tz') === cfg.targetTz);
    });
    Array.prototype.forEach.call($('layout').children, function (b) {
      b.classList.toggle('on', b.getAttribute('data-v') === cfg.layout);
    });
    $('relative').checked = !!cfg.relative;
    $('bhOn').checked = !!cfg.bhOn;
    $('bhBox').classList.toggle('off', !cfg.bhOn);
    $('bhStart').value = cfg.bhStart;
    $('bhEnd').value = cfg.bhEnd;
    Array.prototype.forEach.call($('days').children, function (l) {
      var on = cfg.bhDays.indexOf(+l.getAttribute('data-d')) !== -1;
      l.classList.toggle('on', on);
      l.firstChild.checked = on;
    });
    if (host) $('hostEnabled').checked = cfg.disabledHosts.indexOf(host) === -1;
    renderPreview();
  }

  // ---- build static controls
  // A real <select>, grouped by region. (The old text box relied on a <datalist>, which
  // Chrome doesn't show reliably inside extension popups, so no list appeared.)
  var zones = [];
  try { zones = Intl.supportedValuesOf('timeZone').slice(); } catch (e) { /* older engines */ }
  ['Asia/Kolkata', 'UTC'].forEach(function (z) { if (zones.indexOf(z) === -1) zones.push(z); });
  zones.sort();
  var now0 = Date.now();
  var zoneLabel = {};
  zones.forEach(function (z) {
    var off = T.offsetText(z, now0).replace('UTC+00:00', 'UTC');
    zoneLabel[z] = z.replace(/_/g, ' ') + '  (' + off + ')';
  });

  var lastFill = null;
  function fillZones() {
    var q = ($('tzFilter').value || '').trim().toLowerCase().replace(/[\s_]+/g, ' ');
    var key = q + '|' + cfg.targetTz;
    if (key === lastFill) return;
    lastFill = key;
    var sel = $('tz');
    sel.textContent = '';
    var shown = zones.filter(function (z) {
      return q ? zoneLabel[z].toLowerCase().indexOf(q) !== -1 : true;
    });
    var groups = {};
    shown.forEach(function (z) {
      var region = z.indexOf('/') === -1 ? 'Other' : z.split('/')[0];
      if (!groups[region]) {
        groups[region] = document.createElement('optgroup');
        groups[region].label = region;
      }
      var o = document.createElement('option');
      o.value = z;
      o.textContent = zoneLabel[z];
      if (z === cfg.targetTz) o.selected = true;
      groups[region].appendChild(o);
    });
    Object.keys(groups).sort().forEach(function (g) { sel.appendChild(groups[g]); });
    if (!shown.length) {
      var none = document.createElement('option');
      none.textContent = 'No matching timezone';
      none.disabled = true;
      sel.appendChild(none);
    }
    // While searching, show the matches as an open list; otherwise a normal dropdown.
    sel.size = q ? Math.max(2, Math.min(9, sel.options.length + Object.keys(groups).length)) : 1;
  }

  // ---- "This record" box: what the last ServiceNow record page on this instance used
  var pageCtx = null;
  function renderCtx() {
    var box = $('ctx');
    if (!cfg.followRecord || !pageCtx || !host || pageCtx.host !== host) { box.hidden = true; return; }
    box.hidden = false;
    box.textContent = '';
    var add = function (txt, bold) {
      var n = document.createElement(bold ? 'b' : 'span');
      n.textContent = txt;
      box.appendChild(n);
    };
    var what = pageCtx.table ? 'Last record (' + pageCtx.table + '): ' : 'Last record: ';
    add(what);
    if (pageCtx.src === 'sla') {
      add(pageCtx.tz, true);
      add(' from Task SLA schedule ' + (pageCtx.name ? '"' + pageCtx.name + '"' : '') +
        (pageCtx.hours ? ', ' + pageCtx.hours : ', your default hours') +
        (pageCtx.holidays ? ', ' + pageCtx.holidays + ' holiday' + (pageCtx.holidays === 1 ? '' : 's') : ''));
      box.className = 'ctx';
    } else if (pageCtx.src === 'task') {
      add(pageCtx.tz, true);
      add(' from the task field ' + pageCtx.name + ', default hours');
      box.className = 'ctx';
    } else {
      add('no Task SLA or task timezone, so the default is used');
      box.className = 'ctx none';
    }
  }

  QUICK.forEach(function (q) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = q[0];
    b.setAttribute('data-tz', q[1]);
    b.addEventListener('click', function () { setTz(q[1]); });
    $('chips').appendChild(b);
  });

  DAY_NAMES.forEach(function (name, i) {
    var l = document.createElement('label');
    l.setAttribute('data-d', DAY_NUM[i]);
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    l.appendChild(cb);
    l.appendChild(document.createTextNode(name));
    cb.addEventListener('change', function () {
      var d = DAY_NUM[i];
      var days = cfg.bhDays.filter(function (x) { return x !== d; });
      if (cb.checked) days.push(d);
      save({ bhDays: days.sort() });
    });
    $('days').appendChild(l);
  });

  // ---- events
  $('enabled').addEventListener('change', function () { save({ enabled: $('enabled').checked }); });
  $('tz').addEventListener('change', function () { if ($('tz').size === 1) setTz($('tz').value); });
  function pick(value) { $('tzFilter').value = ''; lastFill = null; setTz(value); }
  $('tzFilter').addEventListener('input', fillZones);
  $('tzFilter').addEventListener('keydown', function (e) {
    var first = Array.prototype.filter.call($('tz').options, function (o) { return !o.disabled; })[0];
    if (e.key === 'Enter' && first && $('tzFilter').value.trim()) pick(first.value);
    if (e.key === 'ArrowDown' && $('tz').size > 1) { e.preventDefault(); $('tz').focus(); }
  });
  $('tz').addEventListener('click', function () { if ($('tz').size > 1 && $('tz').value) pick($('tz').value); });
  $('tz').addEventListener('keydown', function (e) { if (e.key === 'Enter' && $('tz').size > 1 && $('tz').value) pick($('tz').value); });
  $('follow').addEventListener('change', function () { save({ followRecord: $('follow').checked }); });
  $('tzField').addEventListener('change', function () {
    var v = $('tzField').value.trim();
    if (v && !/^[a-z0-9_.]+$/i.test(v)) { flash('Use a field name such as u_timezone.', true); return; }
    save({ taskTzField: v });
  });
  Array.prototype.forEach.call($('layout').children, function (b) {
    b.addEventListener('click', function () { save({ layout: b.getAttribute('data-v') }); });
  });
  $('relative').addEventListener('change', function () { save({ relative: $('relative').checked }); });
  $('bhOn').addEventListener('change', function () { save({ bhOn: $('bhOn').checked }); });
  $('bhStart').addEventListener('change', function () { if ($('bhStart').value) save({ bhStart: $('bhStart').value }); });
  $('bhEnd').addEventListener('change', function () { if ($('bhEnd').value) save({ bhEnd: $('bhEnd').value }); });
  $('hostEnabled').addEventListener('change', function () {
    var list = cfg.disabledHosts.filter(function (h) { return h !== host; });
    if (!$('hostEnabled').checked) list.push(host);
    save({ disabledHosts: list });
  });

  // ---- load
  chrome.storage.sync.get(DEFAULTS, function (v) {
    cfg = Object.assign({}, DEFAULTS, v);
    if (!T.isValidTz(cfg.targetTz)) cfg.targetTz = DEFAULTS.targetTz;
    render();
  });

  chrome.storage.local.get({ detectedSourceTz: null, detectedFormat: null, pageCtx: null }, function (v) {
    pageCtx = v.pageCtx;
    renderCtx();
    if (v.detectedSourceTz && T.isValidTz(v.detectedSourceTz)) { srcTz = v.detectedSourceTz; $('srcTz').textContent = srcTz; }
    if (v.detectedFormat && /HH|hh/.test(v.detectedFormat)) srcFmt = v.detectedFormat;
    renderPreview();
  });

  try {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var url = tabs && tabs[0] && tabs[0].url;
      if (!url) return;
      try {
        var h = new URL(url).hostname;
        if (/\.service-now\.com$/.test(h)) {
          host = h;
          $('hostName').textContent = h;
          $('hostRow').hidden = false;
          render();
        }
      } catch (e) { /* ignore */ }
    });
  } catch (e) { /* ignore */ }

  try {
    chrome.commands.getAll(function (cmds) {
      var c = (cmds || []).filter(function (x) { return x.name === 'toggle-conversions'; })[0];
      $('shortcut').textContent = c && c.shortcut ? c.shortcut : 'not set (chrome://extensions/shortcuts)';
    });
  } catch (e) { /* ignore */ }

  setInterval(renderPreview, 1000);

  // ---- update notice: nowkit.json is added to the zip by the NowKit store build,
  // so builds loaded from source simply skip this check.
  var installed = chrome.runtime.getManifest().version;
  $('curVer').textContent = 'v' + installed;

  function newer(a, b) {
    var x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      var d = (x[i] || 0) - (y[i] || 0);
      if (d) return d > 0;
    }
    return false;
  }

  fetch(chrome.runtime.getURL('nowkit.json'))
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (meta) {
      if (!meta || !meta.store || !meta.id) return null;
      return fetch(meta.store + 'catalog.json', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (cat) {
          var ext = cat && (cat.extensions || []).filter(function (e) { return e.id === meta.id; })[0];
          if (!ext || !ext.latest || !newer(ext.latest.version, installed)) return;
          $('upVer').textContent = 'v' + ext.latest.version;
          $('upGet').addEventListener('click', function (e) { e.preventDefault(); chrome.tabs.create({ url: ext.latest.url }); });
          $('upNotes').href = meta.store + '#/' + ext.id;
          $('update').hidden = false;
        });
    })
    .catch(function () { /* offline or store not reachable: no notice */ });
})();
