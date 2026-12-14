// ServiceNow Time Compare v2 - content script (every frame of *.service-now.com).
//
// Finds date/time values that ServiceNow rendered in the user's profile timezone and shows
// the time converted to the chosen timezone next to the original.
//
// It never edits ServiceNow's text or input values. It only sets data-tzc-* attributes on
// existing elements, and a stylesheet draws the extra line with ::before/::after. That keeps
// it safe for classic UI (Jelly/Angular) and Workspace (web components / virtual DOM) alike.
(function () {
  'use strict';

  if (window.__tzc2Loaded) return;
  window.__tzc2Loaded = true;

  var T = globalThis.TZC;
  if (!T || typeof chrome === 'undefined' || !chrome.storage) return;

  var DEFAULTS = {
    enabled: true,
    disabledHosts: [],
    targetTz: 'Asia/Kolkata',
    layout: 'stack',          // 'stack' = converted on top, original below; 'inline' = one line
    relative: true,
    bhOn: true,
    bhStart: '09:00',
    bhEnd: '18:00',
    bhDays: [1, 2, 3, 4, 5]   // 0 = Sunday
  };
  var ATTRS = ['data-tzc-c', 'data-tzc-z', 'data-tzc-o', 'data-tzc-k', 'data-tzc-bh', 'data-tzc-sig'];
  var DATETIME_TH = { glide_date_time: 1, due_date: 1, date_time: 1, glide_scheduled_date_time: 1 };

  var html = document.documentElement;
  var cfg = Object.assign({}, DEFAULTS);
  var src = { tz: null, fmt: T.ISO };
  var version = 0;
  var annotated = new Set();
  var observedRoots = new WeakSet();
  var fallbackStyles = new Set();
  var sheet = null;
  var scanTimer = null;

  // ------------------------------------------------------------------ styles
  function buildCss() {
    var stack = cfg.layout !== 'inline';
    var line = 'white-space:nowrap;font-size:12px;line-height:15px;font-weight:600;font-style:normal;' +
      'letter-spacing:normal;text-transform:none;text-decoration:none;color:#0b4aa8;' +
      'border-left:3px solid #1f6feb;padding-left:4px;';
    var grey = 'white-space:nowrap;font-size:11px;line-height:14px;font-weight:400;font-style:normal;' +
      'letter-spacing:normal;text-transform:none;color:#6b7a82;';
    return [
      // converted line for elements that display a time as text
      '[data-tzc-c][data-tzc-k="text"]::before{content:attr(data-tzc-c);' + line +
        (stack ? 'display:block;margin:0 0 1px 0;' : 'display:inline;margin-right:6px;') + '}',
      // the original stays where it is; in stacked mode it becomes the small grey second line
      stack ? '[data-tzc-c][data-tzc-k="text"]{font-size:11px !important;color:#6b7a82 !important;}' : '',
      // zone label after the original, e.g. "2026-06-29 19:59:54 IST"
      '[data-tzc-c][data-tzc-k="text"][data-tzc-z]::after{content:"\\00a0" attr(data-tzc-z);' +
        'font-size:10px;font-weight:700;font-style:normal;color:#8a979e;}',
      // where ServiceNow shows "2 days ago", add the original absolute time too
      // (it stays on the same grey line: "about a day ago · IST 2026-12-09 19:21:45")
      '[data-tzc-c][data-tzc-k="text"][data-tzc-o]::after{content:"\\00a0\\00b7\\00a0" attr(data-tzc-o);' + grey + 'display:inline;}',
      // form fields: the input shows the original, the converted line goes underneath
      '[data-tzc-c][data-tzc-k="field"]::after{content:attr(data-tzc-c);display:block;margin-top:3px;' + line + '}',
      // business-hours colouring of the bar
      '[data-tzc-bh="in"][data-tzc-k="text"]::before,[data-tzc-bh="in"][data-tzc-k="field"]::after{border-left-color:#2e7d32;}',
      '[data-tzc-bh="edge"][data-tzc-k="text"]::before,[data-tzc-bh="edge"][data-tzc-k="field"]::after{border-left-color:#ed8f00;}',
      '[data-tzc-bh="out"][data-tzc-k="text"]::before,[data-tzc-bh="out"][data-tzc-k="field"]::after{border-left-color:#c62828;}'
    ].join('\n');
  }

  function refreshStyles() {
    var css = buildCss();
    if (sheet) { try { sheet.replaceSync(css); } catch (e) { /* ignore */ } }
    fallbackStyles.forEach(function (s) { if (s.isConnected) s.textContent = css; else fallbackStyles.delete(s); });
  }

  function ensureStyle(r) {
    if (sheet === null) {
      try { sheet = new CSSStyleSheet(); sheet.replaceSync(buildCss()); } catch (e) { sheet = false; }
    }
    if (sheet) {
      try {
        var list = r.adoptedStyleSheets;
        for (var i = 0; i < list.length; i++) if (list[i] === sheet) return;
        r.adoptedStyleSheets = Array.prototype.slice.call(list).concat([sheet]);
        return;
      } catch (e) { /* fall back to a <style> element */ }
    }
    var parent = r === document ? (document.head || html) : r;
    for (var c = parent.firstElementChild; c; c = c.nextElementSibling) {
      if (c.tagName === 'STYLE' && c.hasAttribute('data-tzc-style')) return;
    }
    var st = document.createElement('style');
    st.setAttribute('data-tzc-style', '');
    st.textContent = buildCss();
    parent.appendChild(st);
    fallbackStyles.add(st);
  }

  // ------------------------------------------------------------------ state
  function readSource() {
    var tz = html.getAttribute('data-tzc-src-tz');
    var fmt = html.getAttribute('data-tzc-src-fmt');
    if (tz && T.isValidTz(tz)) src.tz = tz;
    if (fmt && /HH|hh/.test(fmt)) src.fmt = fmt; // a format without a time part would match date-only values
  }

  function active() {
    return cfg.enabled &&
      (cfg.disabledHosts || []).indexOf(location.hostname) === -1 &&
      !!src.tz && T.isValidTz(cfg.targetTz);
  }

  // ------------------------------------------------------------------ annotate / clear
  function clear(el) {
    for (var i = 0; i < ATTRS.length; i++) el.removeAttribute(ATTRS[i]);
    annotated.delete(el);
  }

  function clearAll() {
    annotated.forEach(function (el) { clear(el); });
    annotated.clear();
  }

  // kind: 'text' (element shows the time as text) | 'field' (an input shows it)
  // showOrig: the element shows something else (e.g. "2 days ago"), so add the original time too
  function annotate(el, utc, kind, showOrig, r, done) {
    done.add(el);
    var sig = [utc, version, kind, showOrig ? 1 : 0, cfg.relative ? Math.floor(Date.now() / 60000) : 0].join('|');
    if (el.getAttribute('data-tzc-sig') === sig && annotated.has(el)) return;

    var d = T.describe(utc, {
      // where ServiceNow already shows "2 days ago", don't repeat it in the converted line
      fmt: src.fmt, srcTz: src.tz, tgtTz: cfg.targetTz, relative: cfg.relative && !showOrig,
      bh: { on: cfg.bhOn, start: cfg.bhStart, end: cfg.bhEnd, days: cfg.bhDays }
    });

    el.setAttribute('data-tzc-c', d.converted);
    el.setAttribute('data-tzc-k', kind);
    if (kind === 'text' && showOrig) {
      el.setAttribute('data-tzc-o', d.srcName + ' ' + d.original);
      el.removeAttribute('data-tzc-z');
    } else if (kind === 'text') {
      el.setAttribute('data-tzc-z', d.srcName);
      el.removeAttribute('data-tzc-o');
    } else {
      el.removeAttribute('data-tzc-z');
      el.removeAttribute('data-tzc-o');
    }
    if (d.bh) el.setAttribute('data-tzc-bh', d.bh); else el.removeAttribute('data-tzc-bh');
    el.setAttribute('data-tzc-sig', sig);
    annotated.add(el);
    ensureStyle(r);
  }

  function ownText(el) { return (el.textContent || '').replace(/\s+/g, ' ').trim(); }

  // Innermost element (or el itself) whose whole text is exactly the given time.
  function findHolder(el, text) {
    if (el.childElementCount === 0) return ownText(el) === text ? el : null;
    var all = el.querySelectorAll('*');
    for (var i = 0; i < all.length; i++) {
      if (all[i].childElementCount === 0 && ownText(all[i]) === text) return all[i];
    }
    return null;
  }

  function annotateText(el, r, done) {
    if (done.has(el)) return;
    var utc = T.toUtc(ownText(el), src.fmt, src.tz);
    if (utc !== null) annotate(el, utc, 'text', false, r, done);
  }

  // ------------------------------------------------------------------ finders
  function scanRoot(r, done) {
    var i, list;

    // 1. Classic lists / related lists / history & audit lists.
    //    ServiceNow puts the UTC value in the timeago attribute, so no parsing guesswork.
    list = r.querySelectorAll('div.datex[timeago]');
    for (i = 0; i < list.length; i++) {
      var utc = T.parseUtc(list[i].getAttribute('timeago'));
      if (utc !== null) annotate(list[i], utc, 'text', list[i].classList.contains('date-timeago'), r, done);
    }

    // 2. Classic lists without datex markup: use the column type from the header.
    list = r.querySelectorAll('table.list_table, table.data_list_table');
    for (i = 0; i < list.length; i++) scanClassicTable(list[i], r, done);

    // 3. Classic Activity stream: entry timestamps and date/time values in field changes.
    list = r.querySelectorAll('.sn-card-component-time .date-calendar');
    for (i = 0; i < list.length; i++) annotateText(list[i], r, done);
    list = r.querySelectorAll('.h-card-wrapper .sn-card-component_records *, .h-card-wrapper .sn-widget-list-table-cell');
    for (i = 0; i < list.length; i++) {
      if (list[i].childElementCount === 0) annotateText(list[i], r, done);
    }

    // 4. Classic form fields, typed via g_form (bridge.js), so date-only and durations are skipped.
    if (r === document) scanClassicForm(done);

    // 5. Workspace lists (now-list).
    list = r.querySelectorAll('.date-time-cell-content');
    for (i = 0; i < list.length; i++) annotateText(list[i], r, done);

    // 6. Workspace activity stream and other components that keep the absolute time in a tooltip.
    list = r.querySelectorAll('[data-tooltip]');
    for (i = 0; i < list.length; i++) {
      var el = list[i];
      if (done.has(el)) continue;
      var tip = (el.getAttribute('data-tooltip') || '').trim();
      var u = T.toUtc(tip, src.fmt, src.tz);
      if (u === null) continue;
      // The tooltip often sits on a wrapper (e.g. a now-grid <td> that also holds hidden
      // screen-reader text). Mark the innermost element that actually shows the time, so the
      // original shrinks to the grey line and stays inside the cell's own padding.
      var holder = findHolder(el, tip);
      if (holder) {
        if (!done.has(holder)) annotate(holder, u, 'text', false, r, done);
      } else {
        // nothing shows the absolute time (e.g. "about a day ago"): add the original as well
        annotate(el, u, 'text', ownText(el).indexOf(tip) === -1, r, done);
      }
    }

    // 7. Workspace form date/time fields.
    list = r.querySelectorAll('now-record-date-picker, now-record-date-time-picker, sn-record-date-time-picker');
    for (i = 0; i < list.length; i++) {
      var host = list[i];
      var inner = host.shadowRoot && host.shadowRoot.querySelector('input');
      var val = (inner && inner.value) || host.getAttribute('value') || '';
      var u2 = T.toUtc(val.trim(), src.fmt, src.tz); // date-only values never parse
      if (u2 !== null) annotate(host, u2, 'field', false, r, done);
    }
  }

  function scanClassicTable(table, r, done) {
    var head = table.querySelector(':scope > thead > tr');
    if (!head) return;
    var cols = [];
    for (var c = 0; c < head.children.length; c++) {
      if (DATETIME_TH[head.children[c].getAttribute('glide_type')]) cols.push(c);
    }
    if (!cols.length) return;
    var rows = table.querySelectorAll(':scope > tbody > tr');
    for (var i = 0; i < rows.length; i++) {
      for (var k = 0; k < cols.length; k++) {
        var cell = rows[i].children[cols[k]];
        if (!cell || cell.querySelector('div.datex')) continue;
        annotateText(cell, r, done);
      }
    }
  }

  var watchedInputs = new WeakSet();
  function scanClassicForm(done) {
    var ids;
    try { ids = JSON.parse(html.getAttribute('data-tzc-fields') || '[]'); } catch (e) { return; }
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var container = document.getElementById('element.' + id);
      if (!container) continue;
      var input = document.getElementById(id);
      var ro = document.getElementById('sys_readonly.' + id);
      var val = ((input && input.value) || (ro && ro.value) || '').trim();
      var target = container.querySelector('.form-field') || container;
      [input, ro].forEach(function (inp) {
        if (inp && !watchedInputs.has(inp)) {
          watchedInputs.add(inp);
          ['input', 'change', 'blur'].forEach(function (ev) { inp.addEventListener(ev, function () { schedule(50); }); });
        }
      });
      var utc = T.toUtc(val, src.fmt, src.tz);
      if (utc !== null) annotate(target, utc, 'field', false, document, done);
    }
  }

  // ------------------------------------------------------------------ roots (document + open shadow roots)
  function collectRoots() {
    var roots = [document];
    (function walk(r) {
      var all = r.querySelectorAll('*');
      for (var i = 0; i < all.length; i++) {
        var sr = all[i].shadowRoot;
        if (sr) { roots.push(sr); walk(sr); }
      }
    })(document);
    return roots;
  }

  var OBS_OPTS = {
    childList: true, subtree: true, characterData: true, attributes: true,
    attributeFilter: ['value', 'data-tooltip', 'timeago', 'data-tzc-src-tz', 'data-tzc-src-fmt', 'data-tzc-fields']
  };
  function observe(r) {
    if (observedRoots.has(r)) return;
    observedRoots.add(r);
    new MutationObserver(function () { schedule(); }).observe(r === document ? html : r, OBS_OPTS);
  }

  // ------------------------------------------------------------------ scan loop
  function scan() {
    scanTimer = null;
    readSource();
    if (!active()) { if (annotated.size) clearAll(); return; }
    var done = new Set();
    var roots = collectRoots();
    for (var i = 0; i < roots.length; i++) {
      observe(roots[i]);
      try { scanRoot(roots[i], done); } catch (e) { /* one odd component must not stop the rest */ }
    }
    // anything annotated earlier that no longer shows a date/time (recycled list rows, etc.)
    annotated.forEach(function (el) { if (!done.has(el)) clear(el); });
    reportSource();
  }

  function schedule(delay) {
    if (scanTimer === null) scanTimer = setTimeout(scan, delay === undefined ? 200 : delay);
  }

  var reported = null;
  function reportSource() {
    if (src.tz && src.tz !== reported) {
      reported = src.tz;
      try { chrome.storage.local.set({ detectedSourceTz: src.tz, detectedFormat: src.fmt }); } catch (e) { /* ignore */ }
    }
  }

  // ------------------------------------------------------------------ settings
  function applySettings(values) {
    var layoutBefore = cfg.layout;
    Object.keys(DEFAULTS).forEach(function (k) { if (values[k] !== undefined) cfg[k] = values[k]; });
    version++;
    if (cfg.layout !== layoutBefore) refreshStyles();
    if (!active()) clearAll();
    schedule(0);
  }

  chrome.storage.sync.get(DEFAULTS, function (v) { applySettings(v || {}); });
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'sync') return;
    var v = {};
    Object.keys(changes).forEach(function (k) { v[k] = changes[k].newValue; });
    applySettings(v);
  });

  // Typing in date fields (input events cross shadow boundaries), periodic safety net,
  // and a minute tick so relative times ("5m ago") stay current.
  document.addEventListener('input', function () { schedule(150); }, true);
  document.addEventListener('focusout', function () { schedule(150); }, true);
  setInterval(function () { if (document.visibilityState === 'visible') schedule(0); }, 5000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') schedule(0); });

  observe(document);
  schedule(0);
})();
