(function () {
  'use strict';

  var T = globalThis.TZC;
  var DEFAULTS = {
    enabled: true, disabledHosts: [], targetTz: 'Asia/Kolkata', layout: 'stack', relative: true,
    bhOn: true, bhStart: '09:00', bhEnd: '18:00', bhDays: [1, 2, 3, 4, 5]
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
    if (!T.isValidTz(tz)) {
      $('tz').classList.add('bad');
      flash('Unknown timezone. Use an IANA name such as Asia/Kolkata.', true);
      return;
    }
    $('tz').classList.remove('bad');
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
    if (document.activeElement !== $('tz')) $('tz').value = cfg.targetTz;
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
  var zones = [];
  try { zones = Intl.supportedValuesOf('timeZone').slice(); } catch (e) { /* older engines */ }
  ['Asia/Kolkata', 'UTC'].forEach(function (z) { if (zones.indexOf(z) === -1) zones.push(z); });
  zones.sort().forEach(function (z) {
    var o = document.createElement('option');
    o.value = z;
    $('zones').appendChild(o);
  });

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
  $('tz').addEventListener('change', function () { setTz($('tz').value); });
  $('tz').addEventListener('keydown', function (e) { if (e.key === 'Enter') setTz($('tz').value); });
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

  chrome.storage.local.get({ detectedSourceTz: null, detectedFormat: null }, function (v) {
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
