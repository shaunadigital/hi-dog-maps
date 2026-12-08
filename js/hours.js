/* Hours reader for "Open now" (Dec 2026).
 *
 * The data stores hours as free text in ~70 shapes ("Open daily, dawn to
 * dusk", "Daily 5:00 AM - 10:00 PM; closed Tuesdays 7:00 AM - 12:00 PM for
 * maintenance", "Mon-Thu 3pm-10pm, Fri 3pm-12am"). parseHours() turns the
 * shapes it is sure about into rules, and returns null for anything vague
 * ("Check posted hours", "Varies by truck", seasonal gates), so "Open now"
 * never guesses: an unreadable place is simply left out of the filter.
 *
 * Times are always Hawaiʻi time, whatever the visitor's own clock says.
 * Sunrise and sunset are computed for each place's own lat/lng (NOAA's
 * simplified solar equations, accurate to a minute or two), and "dawn" /
 * "dusk" add civil twilight (~25 min in Hawaiʻi).
 *
 * Shared by app.js (browser) and tools/test-hours.mjs (node).
 */
(function (root) {
  var DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  var TWILIGHT = 25;

  function dayIndex(word) {
    var w = word.toLowerCase().slice(0, 3);
    return DAYS.indexOf(w);
  }

  // "Mon-Thu", "Tue–Sun", "Mon/Wed/Fri", "Monday - Friday", "Wed-Mon", "Tuesday and Thursday"
  function parseDaySpec(s) {
    var set = [];
    var re = /(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?(?:\s*[-–]\s*(sun|mon|tue|wed|thu|fri|sat)[a-z]*)?/gi;
    var m, found = false;
    while ((m = re.exec(s))) {
      found = true;
      var a = dayIndex(m[1]);
      if (m[2]) {
        var b = dayIndex(m[2]);
        for (var i = a; ; i = (i + 1) % 7) { set.push(i); if (i === b) break; }
      } else set.push(a);
    }
    return found ? set : null;
  }

  // "5:00 AM", "7am", "12am", "6 a.m.", "8:30 pm" -> minutes after midnight
  function toMin(h, m, ap) {
    h = +h; m = +(m || 0);
    ap = (ap || "").replace(/\./g, "").toLowerCase();
    if (ap === "pm" && h !== 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    return h * 60 + m;
  }
  var T = "(\\d{1,2})(?::(\\d{2}))?\\s*(a\\.?m\\.?|p\\.?m\\.?)?";
  var RANGE = new RegExp(T + "\\s*(?:-|–|to)\\s*" + T, "gi");

  function parseRanges(s) {
    var out = [], m;
    RANGE.lastIndex = 0;
    while ((m = RANGE.exec(s))) {
      var apEnd = m[6], apStart = m[3] || m[6];
      if (!apEnd && !m[3]) continue; // bare numbers ("2–6") without any am/pm: not trusted
      var start = toMin(m[1], m[2], apStart);
      var end = toMin(m[4], m[5], apEnd);
      // "8–10 AM": start inherits AM; "3–5 PM": inherits PM
      if (end <= start) end += 24 * 60; // "11am-12am" runs to midnight
      out.push([start, end]);
    }
    return out;
  }

  var SUN = /dawn|dusk|sunrise|sunset|daylight/i;
  // Tested on the raw text, parentheses included: "(office hours; grounds/fields may vary)" must count.
  var VAGUE = /posted on site|varies|vary|office hours|business hours|check nps|gate opens|rest of year|grounds open|other facilities|humane society business/i;

  /* Returns null (unknown) or { windows: [{days, from, to}], closures: [{days, from, to}] }
     where from/to are minutes or the strings "rise"/"set"/"dawn"/"dusk". */
  function parseHours(text) {
    if (!text) return null;
    if (VAGUE.test(text)) return null;
    var t = String(text).replace(/\([^)]*\)/g, " ")
      .replace(/;?\s*lifeguard[^;]*/i, " ") // lifeguard hours are not park hours
      .replace(/\s+/g, " ").trim();

    var closures = [];
    // Split off "closed ..." clauses.
    var parts = t.split(/[;,]\s*(?=closed\b)|;\s*/i);
    var openParts = [];
    parts.forEach(function (p) {
      var c = p.match(/^\s*closed\s+(.*)$/i);
      if (!c) { openParts.push(p); return; }
      var rest = c[1];
      var days = parseDaySpec(rest);
      if (!days) return;
      var ranges = parseRanges(rest);
      if (ranges.length) ranges.forEach(function (r) { closures.push({ days: days, from: r[0], to: r[1] }); });
      else if (/morning/i.test(rest)) closures.push({ days: days, from: 0, to: 12 * 60 });
      else closures.push({ days: days, from: 0, to: 24 * 60 });
    });

    var windows = [];
    var joined = openParts.join(", ");
    if (SUN.test(joined)) {
      var from = /dawn/i.test(joined) ? "dawn" : "rise";
      var to = /dusk/i.test(joined) ? "dusk" : "set";
      windows.push({ days: [0, 1, 2, 3, 4, 5, 6], from: from, to: to });
    } else {
      // Segments like "Mon-Thu 3pm-10pm, Fri 3pm-12am" or "Daily 5:00 AM - 10:00 PM"
      var segs = joined.split(/,\s*(?=(?:sun|mon|tue|wed|thu|fri|sat|daily))/i);
      var pending = []; // "Mon, Wed, Fri–Sun 8 AM – 5 PM": day-only segments carry into the next one with times
      segs.forEach(function (seg) {
        var ranges = parseRanges(seg);
        var days = /daily/i.test(seg) ? null : parseDaySpec(seg.replace(new RegExp(RANGE.source, "gi"), " "));
        if (!ranges.length) { if (days) pending = pending.concat(days); return; }
        var d = days ? pending.concat(days) : [0, 1, 2, 3, 4, 5, 6];
        pending = [];
        ranges.forEach(function (r) { windows.push({ days: d, from: r[0], to: r[1] }); });
      });
      if (pending.length) return null; // trailing days with no times: can't tell what they mean
      // A segment-level "closed Mon" without a leading "closed" split ("Tue-Sun 10am-9pm, closed Mon")
      // is handled above; anything left with no times is unknown.
    }
    if (!windows.length) return null;
    return { windows: windows, closures: closures };
  }

  /* ---------- Sun ---------- */
  function sunTimes(lat, lng, y, mo, d) {
    // Minutes after local Hawaiʻi midnight (UTC-10) for sunrise/sunset.
    var rad = Math.PI / 180;
    var N = Math.floor(275 * mo / 9) - Math.floor((mo + 9) / 12) * (1 + Math.floor((y - 4 * Math.floor(y / 4) + 2) / 3)) + d - 30;
    function calc(rising) {
      var lngHour = lng / 15;
      var t = N + ((rising ? 6 : 18) - lngHour) / 24;
      var M = 0.9856 * t - 3.289;
      var L = M + 1.916 * Math.sin(M * rad) + 0.020 * Math.sin(2 * M * rad) + 282.634;
      L = (L + 360) % 360;
      var RA = Math.atan(0.91764 * Math.tan(L * rad)) / rad;
      RA = (RA + 360) % 360;
      RA = (RA + Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90) / 15;
      var sinDec = 0.39782 * Math.sin(L * rad);
      var cosDec = Math.cos(Math.asin(sinDec));
      var cosH = (Math.cos(90.833 * rad) - sinDec * Math.sin(lat * rad)) / (cosDec * Math.cos(lat * rad));
      var H = rising ? 360 - Math.acos(cosH) / rad : Math.acos(cosH) / rad;
      H /= 15;
      var Tl = H + RA - 0.06571 * t - 6.622;
      var UT = (Tl - lngHour + 24) % 24;
      return ((UT - 10 + 24) % 24) * 60;
    }
    return { rise: calc(true), set: calc(false) };
  }

  /* ---------- Now in Hawaiʻi ---------- */
  function hawaiiNow(date) {
    var f = new Intl.DateTimeFormat("en-US", {
      timeZone: "Pacific/Honolulu", year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", hourCycle: "h23", weekday: "short"
    }).formatToParts(date || new Date());
    var o = {};
    f.forEach(function (p) { o[p.type] = p.value; });
    return { y: +o.year, mo: +o.month, d: +o.day, dow: dayIndex(o.weekday), min: +o.hour * 60 + +o.minute };
  }

  function resolve(v, sun) {
    if (v === "rise") return sun.rise;
    if (v === "set") return sun.set;
    if (v === "dawn") return sun.rise - TWILIGHT;
    if (v === "dusk") return sun.set + TWILIGHT;
    return v;
  }

  /* true / false, or null when the hours can't be read. */
  function isOpenNow(place, date) {
    var h = place._hours !== undefined ? place._hours : (place._hours = parseHours(place.hours));
    if (!h) return null;
    var now = hawaiiNow(date);
    var sun = sunTimes(place.lat, place.lng, now.y, now.mo, now.d);
    function inWin(w, dow, min) {
      if (w.days.indexOf(dow) === -1) return false;
      var a = resolve(w.from, sun), b = resolve(w.to, sun);
      return min >= a && min < b;
    }
    var prevDow = (now.dow + 6) % 7;
    var open = h.windows.some(function (w) {
      return inWin(w, now.dow, now.min) ||
        // a window like 11am-12am that started yesterday and runs past midnight
        (typeof w.to === "number" && w.to > 1440 && w.days.indexOf(prevDow) !== -1 && now.min < w.to - 1440);
    });
    if (!open) return false;
    var closed = h.closures.some(function (c) { return inWin(c, now.dow, now.min); });
    return !closed;
  }

  var api = { parseHours: parseHours, isOpenNow: isOpenNow, sunTimes: sunTimes, hawaiiNow: hawaiiNow };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HDMHours = api;
})(this);
