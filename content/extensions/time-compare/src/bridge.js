// Runs in the page's own JavaScript world, because only the page can see ServiceNow's globals.
// Publishes, as attributes on <html>, what the content script needs:
//   data-tzc-src-tz   timezone ServiceNow renders times in for this user (g_tz)
//   data-tzc-src-fmt  the user's date/time format (g_user_date_time_format)
//   data-tzc-fields   JSON list of date/time fields on a classic form ("table.field"),
//                     taken from g_form so date-only and duration fields are never touched
(function () {
  'use strict';

  var root = document.documentElement;
  var DATETIME_TYPES = /^(glide_date_time|due_date|date_time|glide_scheduled_date_time)$/;

  function set(name, value) {
    if (value && root.getAttribute(name) !== value) root.setAttribute(name, value);
  }

  function publishFields() {
    try {
      var gf = window.g_form;
      if (!gf || !gf.elements || !gf.getTableName) return;
      var table = gf.getTableName();
      var ids = [];
      gf.elements.forEach(function (e) {
        if (e && e.fieldName && DATETIME_TYPES.test(e.type || '')) ids.push(table + '.' + e.fieldName);
      });
      set('data-tzc-fields', JSON.stringify(ids));
    } catch (e) { /* not a classic form */ }
  }

  function restFallback() {
    try {
      if (!window.g_user || !window.g_user.userID || !window.g_ck) return;
      fetch('/api/now/table/sys_user/' + window.g_user.userID + '?sysparm_fields=time_zone', {
        headers: { Accept: 'application/json', 'X-UserToken': window.g_ck },
        credentials: 'same-origin'
      })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { if (j && j.result && j.result.time_zone) set('data-tzc-src-tz', j.result.time_zone); })
        .catch(function () {});
    } catch (e) { /* ignore */ }
  }

  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    try {
      if (typeof window.g_tz === 'string') set('data-tzc-src-tz', window.g_tz);
      if (typeof window.g_user_date_time_format === 'string') set('data-tzc-src-fmt', window.g_user_date_time_format);
    } catch (e) { /* ignore */ }
    publishFields();
    if (tries === 20 && !root.getAttribute('data-tzc-src-tz')) restFallback();
    if (tries > 60) clearInterval(timer); // ~15 s; forms finish loading well before this
  }, 250);
})();
