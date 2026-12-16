// Runs in the page's own JavaScript world, because only the page can see ServiceNow's globals
// (g_tz, g_form, g_ck). It talks to the content script only through attributes on <html>:
//
// Published by this file:
//   data-tzc-src-tz   timezone ServiceNow renders times in for this user (g_tz)
//   data-tzc-src-fmt  the user's date/time format (g_user_date_time_format)
//   data-tzc-fields   JSON list of date/time fields on a classic form ("table.field"),
//                     taken from g_form so date-only and duration fields are never touched
//   data-tzc-ctx      JSON timezone context of the record on this page (see resolveRecord)
//   data-tzc-rows     JSON timezone contexts for classic list rows, by sys_id
//
// Written by the content script, read here:
//   data-tzc-opts       JSON {follow: bool, field: "u_timezone"}
//   data-tzc-want-rows  comma-separated sys_ids of list rows that show a date/time
//
// All lookups are read-only Table API GETs made with the user's own session, cached for
// 5 minutes per tab, so ServiceNow's own ACLs decide what can be read.
(function () {
  'use strict';

  var root = document.documentElement;
  var DATETIME_TYPES = /^(glide_date_time|due_date|date_time|glide_scheduled_date_time)$/;
  var SYS_ID = /^[0-9a-f]{32}$/;
  var TTL = 5 * 60 * 1000;
  var TASK_TZ_FIELDS = ['time_zone', 'timezone', 'u_time_zone', 'u_timezone', 'location.time_zone'];

  function set(name, value) {
    if (value && root.getAttribute(name) !== value) root.setAttribute(name, value);
  }

  function opts() {
    try { return JSON.parse(root.getAttribute('data-tzc-opts') || 'null'); } catch (e) { return null; }
  }

  // ------------------------------------------------------------------ profile timezone and format
  function publishFields() {
    try {
      var gf = window.g_form;
      if (!gf || !gf.elements || !gf.getTableName) return;
      var tbl = gf.getTableName();
      var ids = [];
      gf.elements.forEach(function (e) {
        if (e && e.fieldName && DATETIME_TYPES.test(e.type || '')) ids.push(tbl + '.' + e.fieldName);
      });
      set('data-tzc-fields', JSON.stringify(ids));
    } catch (e) { /* not a classic form */ }
  }

  function restFallback() {
    try {
      if (!window.g_user || !window.g_user.userID) return;
      api('/api/now/table/sys_user/' + window.g_user.userID + '?sysparm_fields=time_zone').then(function (r) {
        if (r && r.time_zone) set('data-tzc-src-tz', r.time_zone);
      });
    } catch (e) { /* ignore */ }
  }

  // ------------------------------------------------------------------ REST helpers (read-only GETs)
  var memo = {};
  function api(path) {
    if (memo[path] && Date.now() - memo[path].t < TTL) return memo[path].p;
    var cached = null;
    try { cached = JSON.parse(sessionStorage.getItem('tzc:' + path) || 'null'); } catch (e) { /* ignore */ }
    var p;
    if (cached && Date.now() - cached.t < TTL) {
      p = Promise.resolve(cached.r);
    } else {
      var headers = { Accept: 'application/json' };
      if (window.g_ck) headers['X-UserToken'] = window.g_ck;
      p = fetch(path, { headers: headers, credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          var r = j ? j.result : null;
          if (j) { try { sessionStorage.setItem('tzc:' + path, JSON.stringify({ t: Date.now(), r: r })); } catch (e) { /* full */ } }
          return r;
        })
        .catch(function () { return null; });
    }
    memo[path] = { t: Date.now(), p: p };
    return p;
  }

  function query(tbl, q, fields, limit) {
    return api('/api/now/table/' + tbl + '?sysparm_query=' + encodeURIComponent(q) +
      '&sysparm_fields=' + encodeURIComponent(fields) + '&sysparm_limit=' + (limit || 100) +
      '&sysparm_exclude_reference_link=true').then(function (r) { return Array.isArray(r) ? r : []; });
  }

  function validTz(tz) {
    if (!tz || typeof tz !== 'string') return false;
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch (e) { return false; }
  }

  // ------------------------------------------------------------------ Task SLA / schedule lookups
  var SLA_FIELDS = 'sys_id,task,active,timezone,schedule,schedule.name,schedule.time_zone';

  // The timezone an SLA runs in: the Task SLA's own timezone (set from the SLA definition's
  // timezone source), else its schedule's timezone. Neither means a "floating" schedule.
  function slaTz(s) {
    if (validTz(s.timezone)) return s.timezone;
    if (validTz(s['schedule.time_zone'])) return s['schedule.time_zone'];
    return null;
  }

  // One SLA per task: active ones with a timezone first. (SLAs on a task normally share a schedule.)
  function pickSla(list) {
    var best = null;
    (list || []).forEach(function (s) {
      if (!slaTz(s)) return;
      if (!best || (String(s.active) === 'true' && String(best.active) !== 'true')) best = s;
    });
    return best;
  }

  // Entries of several schedules -> {scheduleId: [span rows]}. Holiday schedules are usually
  // linked to a business-hours schedule as child schedules (cmn_other_schedule) of type
  // "exclude"; their entries are added with _mode 'exclude' (or 'include' for extra hours).
  // Two calls in total, however many schedules are asked for.
  var SPAN_FIELDS = 'schedule,type,repeat_type,days_of_week,all_day,start_date_time,end_date_time';
  function spansFor(ids) {
    ids = ids.filter(function (x, i) { return SYS_ID.test(x || '') && ids.indexOf(x) === i; });
    if (!ids.length) return Promise.resolve({});
    return query('cmn_other_schedule', 'scheduleIN' + ids.sort().join(','), 'schedule,child_schedule,type', 500)
      .then(function (links) {
        var all = ids.slice();
        links.forEach(function (l) { if (SYS_ID.test(l.child_schedule || '') && all.indexOf(l.child_schedule) === -1) all.push(l.child_schedule); });
        return query('cmn_schedule_span', 'scheduleIN' + all.sort().join(','), SPAN_FIELDS, 2000).then(function (rows) {
          var own = {};
          rows.forEach(function (r) { (own[r.schedule] = own[r.schedule] || []).push(r); });
          var by = {};
          ids.forEach(function (id) {
            var list = (own[id] || []).map(function (r) { return Object.assign({ _mode: 'main' }, r); });
            links.forEach(function (l) {
              if (l.schedule !== id) return;
              var mode = /incl/i.test(l.type || '') ? 'include' : 'exclude';
              (own[l.child_schedule] || []).forEach(function (r) { list.push(Object.assign({ _mode: mode }, r)); });
            });
            if (list.length) by[id] = list;
          });
          return by;
        });
      });
  }

  function slaCtx(s, spans) {
    return {
      tz: slaTz(s), src: 'sla', name: s['schedule.name'] || '', schedule: s.schedule || '',
      spans: (spans && spans[s.schedule]) || null
    };
  }

  function taskTzCtx(tbl, id, field) {
    var fields = (field ? [field] : []).concat(TASK_TZ_FIELDS);
    return api('/api/now/table/' + tbl + '/' + id + '?sysparm_fields=' + encodeURIComponent(fields.join(',')) +
      '&sysparm_exclude_reference_link=true').then(function (r) {
      if (!r) return null;
      for (var i = 0; i < fields.length; i++) {
        if (validTz(r[fields[i]])) return { tz: r[fields[i]], src: 'task', name: fields[i] };
      }
      return null;
    });
  }

  // Context for the record shown on this page:
  //   1. a Task SLA on the task (or the Task SLA itself) -> its schedule's timezone and hours
  //   2. a timezone field on the task                   -> that zone, popup hours
  //   3. nothing                                        -> null (popup default zone and hours)
  function resolveRecord(tbl, id, o) {
    var taskTbl = tbl, taskId = id, list;
    if (tbl === 'task_sla') {
      list = query('task_sla', 'sys_id=' + id, SLA_FIELDS + ',task.sys_class_name', 1).then(function (l) {
        taskId = l[0] ? l[0].task : null;
        taskTbl = (l[0] && l[0]['task.sys_class_name']) || 'task';
        if (l[0] && slaTz(l[0])) return l;
        return taskId ? query('task_sla', 'task=' + taskId + '^ORDERBYDESCsys_created_on', SLA_FIELDS, 20) : l;
      });
    } else {
      list = query('task_sla', 'task=' + id + '^ORDERBYDESCsys_created_on', SLA_FIELDS, 20);
    }
    return list.then(function (l) {
      var s = pickSla(l);
      if (s) return spansFor([s.schedule]).then(function (sp) { return slaCtx(s, sp); });
      if (!taskId || !SYS_ID.test(taskId)) return null;
      return taskTzCtx(taskTbl, taskId, o && o.field);
    });
  }

  // ------------------------------------------------------------------ which record is on this page
  function currentRecord() {
    try {
      var gf = window.g_form;
      if (gf && gf.getUniqueValue && gf.getTableName) {
        var id = gf.getUniqueValue(), t = gf.getTableName();
        if (SYS_ID.test(id || '') && t) return { table: t, id: id };
      }
    } catch (e) { /* ignore */ }
    var href = location.pathname + location.search;
    var m = /\/record\/([a-z0-9_]+)\/([0-9a-f]{32})/.exec(href) ||        // Workspace
      /\/([a-z0-9_]+)\.do\?(?:.*&)?sys_id=([0-9a-f]{32})/.exec(href);      // classic form
    return m ? { table: m[1], id: m[2] } : null;
  }

  var recordKey = null;
  function updateRecord() {
    var o = opts();
    if (!o) return; // content script not ready yet
    var rec = o.follow ? currentRecord() : null;
    var key = rec ? rec.table + ':' + rec.id + ':' + (o.field || '') : 'none';
    if (key === recordKey) return;
    recordKey = key;
    if (!rec) { root.setAttribute('data-tzc-ctx', JSON.stringify({ key: key, ctx: null })); return; }
    // Tell the content script a lookup is running, so it doesn't flash the default zone first.
    root.setAttribute('data-tzc-ctx', JSON.stringify({ key: key, table: rec.table, pending: true }));
    resolveRecord(rec.table, rec.id, o).then(function (ctx) {
      if (recordKey !== key) return; // navigated away meanwhile
      root.setAttribute('data-tzc-ctx', JSON.stringify({ key: key, table: rec.table, ctx: ctx }));
    });
  }

  // ------------------------------------------------------------------ list rows (classic)
  var rowCtx = {};       // sys_id -> ctx, or null when the row has no Task SLA
  var rowsPending = {};
  function updateRows() {
    var o = opts();
    if (!o || !o.follow) return;
    var want = (root.getAttribute('data-tzc-want-rows') || '').split(',').filter(function (x) {
      return SYS_ID.test(x) && !(x in rowCtx) && !rowsPending[x];
    }).slice(0, 200);
    if (!want.length) return;
    want.forEach(function (x) { rowsPending[x] = 1; });
    // One query finds both the SLAs of task rows and Task SLA rows themselves.
    var q = 'taskIN' + want.join(',') + '^NQsys_idIN' + want.join(',');
    query('task_sla', q, SLA_FIELDS, 1000).then(function (l) {
      var byTask = {}, bySla = {}, chosen = {};
      l.forEach(function (s) { (byTask[s.task] = byTask[s.task] || []).push(s); bySla[s.sys_id] = s; });
      want.forEach(function (x) {
        var s = bySla[x] ? (pickSla([bySla[x]]) || pickSla(byTask[bySla[x].task])) : pickSla(byTask[x]);
        if (s) chosen[x] = s;
      });
      return spansFor(Object.keys(chosen).map(function (x) { return chosen[x].schedule; })).then(function (sp) {
        want.forEach(function (x) { rowCtx[x] = chosen[x] ? slaCtx(chosen[x], sp) : null; delete rowsPending[x]; });
        publishRows();
        updateRows(); // more rows may have been asked for meanwhile
      });
    });
  }

  function publishRows() {
    var ctxs = {}, map = {};
    Object.keys(rowCtx).forEach(function (id) {
      var c = rowCtx[id];
      if (!c) { map[id] = ''; return; } // looked up, no Task SLA
      var k = c.tz + '|' + c.schedule;
      ctxs[k] = c;
      map[id] = k;
    });
    root.setAttribute('data-tzc-rows', JSON.stringify({ ctx: ctxs, map: map }));
  }

  new MutationObserver(function () { updateRecord(); updateRows(); })
    .observe(root, { attributes: true, attributeFilter: ['data-tzc-opts', 'data-tzc-want-rows'] });

  // ------------------------------------------------------------------ polling for globals
  // Quick ticks while the page loads (so times appear fast), slower afterwards, stop at ~15 s.
  var started = Date.now(), restTried = false;
  function tick() {
    try {
      if (typeof window.g_tz === 'string') set('data-tzc-src-tz', window.g_tz);
      if (typeof window.g_user_date_time_format === 'string') set('data-tzc-src-fmt', window.g_user_date_time_format);
    } catch (e) { /* ignore */ }
    publishFields();
    updateRecord();
    var age = Date.now() - started;
    if (!restTried && age > 5000 && !root.getAttribute('data-tzc-src-tz')) { restTried = true; restFallback(); }
    if (age < 15000) setTimeout(tick, age < 3000 ? 80 : 250);
  }
  tick();
  document.addEventListener('DOMContentLoaded', tick, { once: true });

  // Workspace switches records without reloading the page: watch the address (a cheap string compare).
  var lastHref = location.href;
  setInterval(function () {
    if (location.href !== lastHref) { lastHref = location.href; updateRecord(); }
  }, 700);
})();
