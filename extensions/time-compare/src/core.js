// ServiceNow Time Compare - shared, DOM-free helpers (used by content script, popup and tests).
(function (global) {
  'use strict';

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var ISO = 'yyyy-MM-dd HH:mm:ss';

  // ---------------- timezone maths (DST-safe, Intl only) ----------------
  var dtfCache = {};
  function dtf(tz) {
    if (!dtfCache[tz]) {
      dtfCache[tz] = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hourCycle: 'h23',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
      });
    }
    return dtfCache[tz];
  }

  function isValidTz(tz) {
    if (!tz || typeof tz !== 'string') return false;
    try { dtf(tz); return true; } catch (e) { return false; }
  }

  function utcToWall(ms, tz) {
    var p = {};
    dtf(tz).formatToParts(new Date(ms)).forEach(function (x) {
      if (x.type !== 'literal') p[x.type] = parseInt(x.value, 10);
    });
    return { y: p.year, mo: p.month, d: p.day, h: p.hour % 24, mi: p.minute, s: p.second };
  }

  function offsetAt(ms, tz) {
    var w = utcToWall(ms, tz);
    return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000;
  }

  function wallToUtc(w, tz) {
    var naive = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
    var off1 = offsetAt(naive, tz);
    var utc = naive - off1;
    var off2 = offsetAt(utc, tz);
    if (off2 !== off1) utc = naive - off2; // crossed a DST change
    return utc;
  }

  function offsetText(tz, ms) {
    var mins = Math.round(offsetAt(ms, tz) / 60000);
    var sign = mins < 0 ? '-' : '+';
    mins = Math.abs(mins);
    return 'UTC' + sign + pad(Math.floor(mins / 60)) + ':' + pad(mins % 60);
  }

  var nameCache = {};
  function shortName(tz, ms) {
    if (tz === 'Asia/Kolkata' || tz === 'Asia/Calcutta') return 'IST';
    if (tz === 'UTC' || tz === 'Etc/UTC' || tz === 'Etc/GMT') return 'UTC';
    var key = tz + '|' + Math.round(offsetAt(ms, tz) / 60000);
    if (nameCache[key]) return nameCache[key];
    var best = null;
    ['en-US', 'en-GB', 'en-AU'].some(function (loc) {
      try {
        var parts = new Intl.DateTimeFormat(loc, { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date(ms));
        for (var i = 0; i < parts.length; i++) {
          if (parts[i].type === 'timeZoneName') {
            if (!best) best = parts[i].value;
            if (!/^(GMT|UTC)/.test(parts[i].value)) { best = parts[i].value; return true; }
          }
        }
      } catch (e) { /* ignore */ }
      return false;
    });
    nameCache[key] = best || tz;
    return nameCache[key];
  }

  // ---------------- ServiceNow date/time formats ----------------
  var TOKEN_RE = /yyyy|yy|MMM|MM|dd|HH|hh|mm|ss|a/g;
  var TOKEN_PATTERN = {
    yyyy: '(\\d{4})', yy: '(\\d{2})', MMM: '([A-Za-z]{3})', MM: '(\\d{1,2})',
    dd: '(\\d{1,2})', HH: '(\\d{1,2})', hh: '(\\d{1,2})', mm: '(\\d{2})',
    ss: '(\\d{2})', a: '([AaPp][Mm])'
  };
  var compiled = {};

  function pad(n, len) { var s = String(n); while (s.length < (len || 2)) s = '0' + s; return s; }
  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  function compile(fmt) {
    if (compiled[fmt]) return compiled[fmt];
    var fields = [], re = '', last = 0, m;
    TOKEN_RE.lastIndex = 0;
    while ((m = TOKEN_RE.exec(fmt))) {
      re += escapeRe(fmt.slice(last, m.index)) + TOKEN_PATTERN[m[0]];
      fields.push(m[0]);
      last = m.index + m[0].length;
    }
    re += escapeRe(fmt.slice(last));
    compiled[fmt] = {
      re: new RegExp('^\\s*' + re + '\\s*$'),
      fields: fields,
      hasTime: fields.indexOf('HH') !== -1 || fields.indexOf('hh') !== -1
    };
    return compiled[fmt];
  }

  // Parse a date/time string. Returns wall-clock fields, or null.
  // Strings without a time part (date-only fields) never match, by design.
  function parse(text, fmt) {
    if (typeof text !== 'string' || !text) return null;
    var c = compile(fmt);
    if (!c.hasTime) return null;
    var m = c.re.exec(text);
    if (!m) return null;
    var o = { y: 1970, mo: 1, d: 1, h: 0, mi: 0, s: 0 }, h12 = null, pm = null, i, v;
    for (i = 0; i < c.fields.length; i++) {
      v = m[i + 1];
      switch (c.fields[i]) {
        case 'yyyy': o.y = +v; break;
        case 'yy': o.y = 2000 + +v; break;
        case 'MMM': o.mo = MONTHS.indexOf(v.charAt(0).toUpperCase() + v.slice(1, 3).toLowerCase()) + 1; break;
        case 'MM': o.mo = +v; break;
        case 'dd': o.d = +v; break;
        case 'HH': o.h = +v; break;
        case 'hh': h12 = +v; break;
        case 'mm': o.mi = +v; break;
        case 'ss': o.s = +v; break;
        case 'a': pm = v.toLowerCase() === 'pm'; break;
      }
    }
    if (h12 !== null) o.h = (h12 % 12) + (pm ? 12 : 0);
    if (o.mo < 1 || o.mo > 12 || o.d < 1 || o.d > 31 || o.h > 23 || o.mi > 59 || o.s > 59) return null;
    if (o.y === 1970 && o.mo === 1 && o.d === 1) return null; // durations stored as 1970-01-01 xx:xx:xx
    return o;
  }

  // Try the user's format first, then ServiceNow's internal format.
  function parseFlexible(text, fmt) {
    return parse(text, fmt) || (fmt !== ISO ? parse(text, ISO) : null) || parse(text, 'yyyy-MM-dd HH:mm');
  }

  function format(w, fmt) {
    if (!compile(fmt).hasTime) fmt = ISO;
    return fmt.replace(TOKEN_RE, function (t) {
      switch (t) {
        case 'yyyy': return pad(w.y, 4);
        case 'yy': return pad(w.y % 100);
        case 'MMM': return MONTHS[w.mo - 1];
        case 'MM': return pad(w.mo);
        case 'dd': return pad(w.d);
        case 'HH': return pad(w.h);
        case 'hh': return pad(w.h % 12 || 12);
        case 'mm': return pad(w.mi);
        case 'ss': return pad(w.s);
        case 'a': return w.h < 12 ? 'AM' : 'PM';
      }
      return t;
    });
  }

  // "2026-06-29 13:21:02" (always UTC, as in ServiceNow's timeago attribute) -> ms
  function parseUtc(text) {
    var w = parse(text, ISO);
    return w ? Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) : null;
  }

  // Text shown in the source timezone -> ms
  function toUtc(text, fmt, srcTz) {
    var w = parseFlexible(text, fmt);
    return w ? wallToUtc(w, srcTz) : null;
  }

  // ---------------- relative time ----------------
  function relative(ms, now) {
    var diff = (now === undefined ? Date.now() : now) - ms;
    var future = diff < 0;
    var s = Math.abs(diff) / 1000;
    var out;
    if (s < 45) return 'just now';
    if (s < 3600) out = Math.round(s / 60) + 'm';
    else if (s < 86400) out = Math.round(s / 3600) + 'h';
    else if (s < 86400 * 45) out = Math.round(s / 86400) + 'd';
    else if (s < 86400 * 365) out = Math.round(s / (86400 * 30.44)) + 'mo';
    else out = (Math.round(s / (86400 * 365.25) * 10) / 10) + 'y';
    return future ? 'in ' + out : out + ' ago';
  }

  // ---------------- business hours ----------------
  function toMinutes(hhmm) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  }

  // wall = wall-clock in the zone being judged. cfg = {start:'09:00', end:'18:00', days:[1..5] (0=Sun)}
  // -> 'in' (working hours), 'edge' (within 1h of start/end), 'out'
  function businessState(wall, cfg) {
    var start = toMinutes(cfg.start), end = toMinutes(cfg.end);
    if (start === null || end === null) return null;
    var day = new Date(Date.UTC(wall.y, wall.mo - 1, wall.d)).getUTCDay();
    var workday = (cfg.days || []).indexOf(day) !== -1;
    var m = wall.h * 60 + wall.mi;
    var EDGE = 60;
    var inside = end > start ? (m >= start && m < end) : (m >= start || m < end); // overnight shifts
    if (workday && inside) return 'in';
    if (workday && ((m >= start - EDGE && m < start) || (m >= end && m < end + EDGE))) return 'edge';
    return 'out';
  }

  // ---------------- one call that builds everything the UI shows ----------------
  // opts: {fmt, srcTz, tgtTz, relative:bool, bh:{on,start,end,days}, now}
  function describe(utcMs, opts) {
    var tgtWall = utcToWall(utcMs, opts.tgtTz);
    var srcWall = utcToWall(utcMs, opts.srcTz);
    var tgtName = shortName(opts.tgtTz, utcMs);
    var converted = tgtName + ' ' + format(tgtWall, opts.fmt);
    if (opts.relative) converted += ' · ' + relative(utcMs, opts.now);
    return {
      converted: converted,
      original: format(srcWall, opts.fmt),
      srcName: shortName(opts.srcTz, utcMs),
      tgtName: tgtName,
      tgtOffset: offsetText(opts.tgtTz, utcMs),
      srcOffset: offsetText(opts.srcTz, utcMs),
      bh: opts.bh && opts.bh.on ? businessState(tgtWall, opts.bh) : null
    };
  }

  var api = {
    ISO: ISO, isValidTz: isValidTz, utcToWall: utcToWall, wallToUtc: wallToUtc, offsetText: offsetText,
    shortName: shortName, parse: parse, parseFlexible: parseFlexible, format: format, parseUtc: parseUtc,
    toUtc: toUtc, relative: relative, businessState: businessState, describe: describe
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.TZC = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
