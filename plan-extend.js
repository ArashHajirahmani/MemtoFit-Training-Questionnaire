/* Where the student home page sends a student, and the "Continue this program" extension.
   Continue never changes the program: each tap moves the program's dates two weeks later (at most 4 taps),
   stored per student link by student_plan_extend; the home and program pages shift the dates they read. */
(function () {
  var SHIFT_DAYS = 14;
  var MAX_TAPS = 4;
  var DAY = 86400000;

  function parseDay(iso) {
    var p = String(iso || "").split("-");
    if (p.length !== 3 || !/^\d{4}$/.test(p[0])) return null;
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return isNaN(d.getTime()) ? null : d;
  }
  function midnight(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function iso(d) {
    function two(n) { return (n < 10 ? "0" : "") + n; }
    return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
  }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }

  /* Taps that belong to this program: a stored count for an older program does not carry over. */
  function taps(start, ext) {
    if (!ext || !start || ext.start !== start) return 0;
    var n = Number(ext.taps) || 0;
    return Math.max(0, Math.min(MAX_TAPS, n));
  }

  function shiftedStart(start, ext) {
    var d = parseDay(start);
    if (!d) return start;
    return iso(addDays(d, SHIFT_DAYS * taps(start, ext)));
  }

  /* Days left including today; 0 or less once the program has ended. */
  function daysLeft(start, weeks, ext, today) {
    var d = parseDay(shiftedStart(start, ext));
    var w = Number(weeks) || 0;
    if (!d || w < 1) return null;
    var end = addDays(d, w * 7);
    return Math.round((end - midnight(today || new Date())) / DAY);
  }

  /* The program page: show the shifted dates, and mark the week counter red while the program is extended. */
  function shiftHtml(html, ext) {
    html = String(html || "");
    var m = html.match(/data-start="(\d{4}-\d{2}-\d{2})"/);
    if (!m || !taps(m[1], ext)) return html;
    html = html.replace(m[0], 'data-start="' + shiftedStart(m[1], ext) + '"');
    var css = ".week-count{color:#ff6b6b !important}";
    if (html.indexOf("</style>") !== -1) html = html.replace("</style>", css + "</style>");
    return html;
  }

  /* s: { plan, start, weeks, ext, questions, pending, menu, today }
     Returns { open: true } to go straight to today's workout, or the home page state:
     { open: false, say, end, request, glow, more } where request means "Request a new program" is the active tile
     (otherwise "Training profile" is), glow is "request" or "questions", and more shows Continue. */
  function route(s) {
    var questions = !!s.questions;
    if (!s.plan) {
      return { open: false, say: questions ? "questions" : "new", request: true, glow: questions ? "questions" : "request", more: false };
    }
    var left = daysLeft(s.start, s.weeks, s.ext, s.today);
    var used = taps(s.start, s.ext);
    var due = left !== null && left <= 7;
    var ended = left !== null && left <= 0;
    var pending = !!s.pending;
    var state = { open: false, say: "", request: due, glow: null, more: false, left: left, taps: used };
    if (due && !pending) {
      state.glow = "request";
      state.more = used < MAX_TAPS && (ended || used > 0);
      state.say = ended ? (state.more ? "ended-more" : "ended") : "last-week";
      if (!ended) {
        var d = parseDay(shiftedStart(s.start, s.ext));
        state.end = iso(addDays(d, Number(s.weeks) * 7 - 1));
      }
    } else if (ended && pending) {
      state.say = "requested";
    }
    if (questions) { state.glow = "questions"; state.say = "questions"; }
    if (s.menu || questions) return state;
    if (!due) return { open: true };
    if (pending && !ended) return { open: true };
    return state;
  }

  var api = { SHIFT_DAYS: SHIFT_DAYS, MAX_TAPS: MAX_TAPS, taps: taps, shiftedStart: shiftedStart, daysLeft: daysLeft, shiftHtml: shiftHtml, route: route };
  if (typeof window !== "undefined") window.memtofitPlanExtend = api;
  if (typeof module !== "undefined") module.exports = api;
})();
