(function () {
  var need = document.getElementById("need-link");
  var later = document.getElementById("later");
  var app = document.getElementById("app");
  var frame = document.getElementById("plan-frame");
  var planStatus = document.getElementById("plan-status");
  var session = null;
  var state = { unit: "lb", loads: {}, days: {}, active: null, progress_rev: "" };
  var clearSession = false;
  var trainerNotes = [];

  function logKey(id) {
    return "memtofit-log-" + id;
  }

  function placeKey(id) {
    return "memtofit-place-" + id;
  }

  function readPlace() {
    if (!session) return { week: 0, day: 0 };
    try {
      var parsed = JSON.parse(sessionStorage.getItem(placeKey(session.id)) || "null");
      if (!parsed || typeof parsed.week !== "number" || typeof parsed.day !== "number") return { week: 0, day: 0 };
      if (parsed.week < 0 || parsed.day < 0) return { week: 0, day: 0 };
      return { week: parsed.week, day: parsed.day };
    } catch (err) {
      return { week: 0, day: 0 };
    }
  }

  function writePlace(week, day) {
    if (!session) return;
    try {
      sessionStorage.setItem(placeKey(session.id), JSON.stringify({ week: week, day: day }));
    } catch (err) {}
  }

  function readLocal(id) {
    try {
      var parsed = JSON.parse(localStorage.getItem(logKey(id)) || "null");
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (err) {
      return null;
    }
  }

  function writeLocal() {
    if (!session) return;
    localStorage.setItem(logKey(session.id), JSON.stringify(state));
  }

  function asObject(value) {
    if (!value) return null;
    if (typeof value === "string") {
      try { value = JSON.parse(value); } catch (err) { return null; }
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    return value;
  }

  function stamp(rec) {
    return rec && rec.at ? rec.at : "";
  }

  function pad(n) {
    return (n < 10 ? "0" : "") + n;
  }

  function localDay(date) {
    var d = date || new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function aliasLoadKey(key) {
    // Match build_plan.slug: expand bare "db" segments so DB/Dumbbell spellings share one series.
    return String(key || "")
      .replace(/(^|-)db(?=-|$)/g, "$1dumbbell")
      .replace(/--+/g, "-");
  }

  function canonicalKey(key) {
    return aliasLoadKey(String(key || "").replace(/^\d+:/, ""));
  }

  function entryScore(text, unit) {
    var raw = String(text == null ? "" : text).trim().toLowerCase().replace(",", ".");
    var clock = raw.match(/^(\d+):(\d{1,2})$/);
    if (clock) return (Number(clock[1]) * 60) + Number(clock[2]);
    var minutes = raw.match(/^(\d+(?:\.\d+)?)\s*(?:min|m)$/);
    if (minutes) return Math.round(parseFloat(minutes[1]) * 60);
    var seconds = raw.match(/^(\d+(?:\.\d+)?)\s*(?:sec|s)$/);
    if (seconds) return parseFloat(seconds[1]);
    var n = parseFloat(raw);
    if (!isFinite(n)) return null;
    if (unit === "min") return Math.round(n * 60);
    return n;
  }

  function asDays(rec) {
    var days = {};
    var kind = rec && rec.kind === "time" ? "time" : "load";
    var unit = rec && rec.unit === "min" ? "min" : (kind === "time" ? "sec" : "lb");
    if (rec && rec.days && typeof rec.days === "object" && !Array.isArray(rec.days)) {
      var day;
      for (day in rec.days) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
        var item = rec.days[day];
        var text = item && typeof item === "object" ? item.v : item;
        text = String(text == null ? "" : text).trim();
        if (!text) continue;
        days[day] = { v: text, at: item && item.at ? item.at : "" };
      }
    }
    if (!Object.keys(days).length && rec && rec.v) {
      var when = "";
      if (rec.at) {
        var parsed = new Date(rec.at);
        if (!isNaN(parsed.getTime())) when = localDay(parsed);
      }
      if (!when) when = localDay();
      days[when] = { v: String(rec.v).trim(), at: rec.at || "" };
    }
    return { kind: kind, unit: unit, days: days };
  }

  function finish(kind, unit, days, extras) {
    var dates = Object.keys(days);
    if (!dates.length) return null;
    var scoreUnit = kind === "time" ? (unit === "min" ? "min" : "sec") : "lb";
    var bestText = "";
    var bestN = null;
    function consider(text) {
      if (text == null || text === "") return;
      var n = entryScore(text, scoreUnit);
      if (n == null) return;
      if (bestN == null || n > bestN) {
        bestN = n;
        bestText = String(text);
      }
    }
    dates.forEach(function (day) { consider(days[day].v); });
    (extras || []).forEach(function (rec) {
      if (!rec) return;
      consider(rec.best);
    });
    dates.sort();
    var last = days[dates[dates.length - 1]];
    var out = { kind: kind, unit: scoreUnit, days: days, v: last.v, at: last.at || "" };
    if (bestText) out.best = bestText;
    return out;
  }

  function mergeSeries(a, b) {
    var left = asDays(a);
    var right = asDays(b);
    var kind = left.kind === "time" || right.kind === "time" ? "time" : "load";
    var unit = left.unit === "min" || right.unit === "min" ? "min" : (kind === "time" ? "sec" : "lb");
    var days = {};
    [left, right].forEach(function (src) {
      var day;
      for (day in src.days) {
        if (!days[day] || stamp(src.days[day]) >= stamp(days[day])) days[day] = src.days[day];
      }
    });
    return finish(kind, unit, days, [a, b]);
  }

  function foldLoads(map) {
    var grouped = {};
    var key;
    map = map || {};
    for (key in map) {
      if (!map[key] || typeof map[key] !== "object") continue;
      var canon = canonicalKey(key);
      if (!canon) continue;
      var parsed = asDays(map[key]);
      var packed = finish(parsed.kind, parsed.unit, parsed.days, [map[key]]);
      grouped[canon] = grouped[canon] && packed ? mergeSeries(grouped[canon], packed) : (packed || grouped[canon]);
    }
    var out = {};
    for (key in grouped) if (grouped[key]) out[key] = grouped[key];
    return out;
  }

  function mergeLoadMaps(server, local) {
    var folded = foldLoads(server);
    var extra = foldLoads(local);
    var key;
    for (key in extra) folded[key] = folded[key] ? mergeSeries(folded[key], extra[key]) : extra[key];
    return folded;
  }

  function presentLoads(loads) {
    var out = {};
    var key;
    var i;
    for (key in loads) {
      out[key] = loads[key];
      if (/^\d+:/.test(key)) continue;
      for (i = 0; i < 7; i++) out[i + ":" + key] = loads[key];
    }
    return out;
  }

  function mergeMaps(server, local) {
    var out = {};
    var seen = {};
    var key;
    server = server || {};
    local = local || {};
    for (key in server) seen[key] = true;
    for (key in local) seen[key] = true;
    for (key in seen) {
      if (!server[key]) out[key] = local[key];
      else if (!local[key]) out[key] = server[key];
      else out[key] = stamp(server[key]) >= stamp(local[key]) ? server[key] : local[key];
    }
    return out;
  }

  function unitFromAnswers(text) {
    var match = String(text || "").match(/\*\*(?:Gym weight units|Weight unit):\*\*\s*(.+)/i);
    if (!match) return "";
    var value = match[1].toLowerCase();
    if (value.indexOf("kg") !== -1 || value.indexOf("metric") !== -1) return "kg";
    if (value.indexOf("lb") !== -1 || value.indexOf("pound") !== -1) return "lb";
    return "";
  }

  function asActive(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    if (raw.idle) return { idle: true };
    var panel = String(raw.panel || "");
    if (!/^\d+-\d+$/.test(panel)) return null;
    var pending = !!raw.pending;
    var at = raw.at ? String(raw.at) : null;
    if (!pending && !at) return null;
    return { panel: panel, at: pending ? null : at, pending: pending };
  }

  function progressRev(raw) {
    return String(raw || "").trim();
  }

  function snapshot() {
    return JSON.parse(JSON.stringify({
      unit: state.unit,
      loads: state.loads,
      days: state.days,
      active: state.active,
      progress_rev: state.progress_rev || ""
    }));
  }

  function same(a, b) {
    return JSON.stringify(a || {}) === JSON.stringify(b || {});
  }

  var saving = false;
  var dirty = false;

  function persist() {
    writeLocal();
    dirty = true;
    if (saving) return;
    saving = true;
    function step(tries) {
      dirty = false;
      var saved = snapshot();
      return memtofitSlot.saveLog(session, saved).then(function () {
        if (dirty) return step(0);
        saving = false;
      }, function () {
        if (dirty && tries < 2) return step(tries + 1);
        saving = false;
      });
    }
    step(0);
  }

  function put(map, key, value) {
    if (!key) return;
    if (value) map[key] = { v: value, at: new Date().toISOString() };
    else delete map[key];
    persist();
  }

  function putLoad(key, value, kind, unit) {
    var canon = canonicalKey(key);
    if (!canon) return;
    value = String(value || "").trim();
    var prev = state.loads[canon];
    var parsed = asDays(prev);
    if (kind === "time") parsed.kind = "time";
    if (parsed.kind === "time") parsed.unit = unit === "min" || parsed.unit === "min" ? "min" : "sec";
    var day = localDay();
    if (value) parsed.days[day] = { v: value, at: new Date().toISOString() };
    else delete parsed.days[day];
    var packed = finish(parsed.kind, parsed.unit, parsed.days, [prev]);
    if (packed) state.loads[canon] = packed;
    else delete state.loads[canon];
    persist();
  }

  function putActive(raw) {
    state.active = asActive(raw);
    persist();
  }

  /* ───────── trainer voice notes + push (docs/trainer-voice-plan.md §3–4) ───────── */

  var dayReads = {};               // day note key -> { at, by }: latest read by the student's current trainer
  var voiceKnown = false;          // true once student_trainer_notes answered (seen/played marks are real)
  var openVoice = /(?:^|[?&])open=voice(?:&|$)/.test(location.search || "");
  var pushNow = "unknown";
  var photoMap = null;
  var voiceAt = 0;
  var NOTE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function asTrainerNotes(raw, known) {
    if (!Array.isArray(raw)) return [];
    return raw.filter(function (note) {
      return note && typeof note === "object";
    }).map(function (note) {
      var t = note.trainer && typeof note.trainer === "object" ? note.trainer : {};
      var at = note.recorded_at ? String(note.recorded_at) : "";
      return {
        id: note.id ? String(note.id) : "",
        recorded_at: at,
        transcript: note.transcript == null ? "" : String(note.transcript),
        voice_url: note.voice_url ? String(note.voice_url) : "",
        duration_s: Number(note.duration_s) || 0,
        // Without the new function (older backend) every note counts as seen and played: nothing glows.
        read_at: known ? (note.read_at ? String(note.read_at) : "") : at || "seen",
        heard_at: known ? (note.heard_at ? String(note.heard_at) : "") : at || "played",
        trainer_name: t.name ? String(t.name) : "",
        trainer_slug: t.slug ? String(t.slug) : "",
        photo: ""
      };
    });
  }

  function trainerPhotos() {
    if (photoMap) return photoMap;
    photoMap = fetch("trainers/trainers.json", { cache: "no-cache" }).then(function (r) { return r.json(); }).then(function (data) {
      var map = {};
      (data.trainers || []).forEach(function (t) {
        var p = t.avatar || t.photo;
        if (t.slug && p) map[t.slug] = new URL("trainers/" + p, location.href).href;
      });
      return map;
    }).catch(function () { return {}; });
    return photoMap;
  }

  function refreshVoice() {
    if (!session || typeof memtofitSlot.trainerNotes !== "function") return;
    voiceAt = Date.now();
    Promise.all([memtofitSlot.trainerNotes(session), trainerPhotos()]).then(function (r) {
      var res = r[0], photos = r[1] || {};
      if (!res || !Array.isArray(res.notes)) return;
      voiceKnown = true;
      trainerNotes = asTrainerNotes(res.notes, true).map(function (n) { n.photo = photos[n.trainer_slug] || ""; return n; });
      dayReads = res.day_reads && typeof res.day_reads === "object" && !Array.isArray(res.day_reads) ? res.day_reads : {};
      sendVoice();
      sendSeen();
    }).catch(function () {});
  }

  function sendVoice() {
    var win = frame.contentWindow;
    if (!win) return;
    var open = openVoice && voiceKnown;
    win.postMessage({ type: "memtofit-voice", notes: trainerNotes, push: pushNow, open: open }, "*");
    if (open) openVoice = false;
  }

  /* "Seen by <trainer>" in a day note: only while the trainer's read is newer than the note's latest text. */
  function seenNotes() {
    var out = {};
    Object.keys(dayReads || {}).forEach(function (key) {
      var r = dayReads[key], note = state.days && state.days[key];
      if (!r || typeof r !== "object" || !note) return;
      var text = typeof note === "object" ? note.v : note;
      if (!String(text == null ? "" : text).trim()) return;
      var read = Date.parse(r.at), wrote = typeof note === "object" && note.at ? Date.parse(note.at) : NaN;
      if (isNaN(read) || (!isNaN(wrote) && wrote > read)) return;
      out[key] = { by: r.by ? String(r.by).slice(0, 60) : "", at: String(r.at) };
    });
    return out;
  }

  function sendSeen() {
    var win = frame.contentWindow;
    if (!win) return;
    win.postMessage({ type: "memtofit-note-seen", seen: seenNotes() }, "*");
  }

  function markNotes(ids, what) {
    ids = (ids || []).filter(function (id) { return typeof id === "string" && NOTE_ID.test(id); }).slice(0, 200);
    if (!ids.length || !voiceKnown) return;
    var now = new Date().toISOString();
    trainerNotes.forEach(function (n) {
      if (ids.indexOf(n.id) === -1) return;
      if (!n.read_at) n.read_at = now;
      if (what === "heard" && !n.heard_at) n.heard_at = now;
    });
    memtofitSlot.markNotes(session, ids, what).catch(function () {});
  }

  function pushSupport() {
    var ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    var standalone = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      return ios && !standalone ? "ios-install" : "unsupported";
    }
    return "";
  }

  function pushKey() {
    var cfg = window.MEMTOFIT || {};
    return fetch(String(cfg.url || "").replace(/\/$/, "") + "/functions/v1/student-push?action=key", {
      method: "POST", headers: { apikey: cfg.key, "Content-Type": "application/json" }, body: "{}"
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.key) throw new Error("no key");
      var pad = "=".repeat((4 - j.key.length % 4) % 4);
      var bin = atob((j.key + pad).replace(/-/g, "+").replace(/_/g, "/"));
      var out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    });
  }

  function saveSub(sub) {
    var j = sub.toJSON();
    return memtofitSlot.pushSubscribe(session, j.endpoint, j.keys.p256dh, j.keys.auth, navigator.userAgent.slice(0, 200));
  }

  function subscribePush() {
    return navigator.serviceWorker.register("sw.js?v=5").then(function () {
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
      return reg.pushManager.getSubscription().then(function (sub) {
        return sub || pushKey().then(function (key) {
          return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        });
      });
    }).then(saveSub);
  }

  function readPush() {
    var s = pushSupport();
    if (s) return Promise.resolve(s);
    if (Notification.permission === "denied") return Promise.resolve("denied");
    return navigator.serviceWorker.getRegistration().then(function (reg) {
      if (!reg || Notification.permission !== "granted") return "off";
      return reg.pushManager.getSubscription().then(function (sub) {
        if (!sub) return "off";
        saveSub(sub).catch(function () {});        // keeps this device linked to this student
        return "on";
      });
    }).catch(function () { return "off"; });
  }

  function setPush(state) {
    pushNow = state;
    var win = frame.contentWindow;
    if (win) win.postMessage({ type: "memtofit-push-state", state: state }, "*");
    paintPushBar();
  }

  // perm: the answer already given inside the program (the request ran there, inside the tap).
  function turnOnPush(perm) {
    var asked = perm ? Promise.resolve(perm)
      : Notification.permission === "default" ? Notification.requestPermission() : Promise.resolve(Notification.permission);
    return asked.then(function (p) {
      if (p !== "granted") return p === "denied" ? "denied" : "off";
      return subscribePush().then(function () { return "on"; });
    }).catch(function () { return "error"; }).then(setPush);
  }

  function pushBarKey() { return "memtofit-push-bar-" + (session ? session.id : ""); }

  function paintPushBar() {
    var bar = document.getElementById("push-bar");
    var dismissed = false;
    try { dismissed = localStorage.getItem(pushBarKey()) === "1"; } catch (e) {}
    if (pushNow !== "off" || dismissed || !session) { if (bar) bar.remove(); return; }
    if (bar) return;
    bar = document.createElement("div");
    bar.id = "push-bar";
    bar.className = "push-bar";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Notifications");
    bar.innerHTML = "<span>Get a notification when your trainer sends a voice note or your program changes.</span>" +
      '<button type="button" class="push-on">Turn on</button><button type="button" class="push-x" aria-label="Not now">×</button>';
    bar.querySelector(".push-on").addEventListener("click", function () { turnOnPush(); });
    bar.querySelector(".push-x").addEventListener("click", function () {
      try { localStorage.setItem(pushBarKey(), "1"); } catch (e) {}
      bar.remove();
    });
    document.body.appendChild(bar);
  }

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && voiceKnown && Date.now() - voiceAt > 60000) refreshVoice();
  });

  /* Runs inside the stored program, added by preparePlan (no program is rebuilt). A day note the trainer has read gets a
     soft green tint and "✓ Seen by <trainer>" in the box's bottom-right corner, so the student knows a person read it.
     The first edit of a seen note clears the box for a new note (see below). */
  function seenUi() {
    if (window.__memtofitSeen) return;
    window.__memtofitSeen = true;
    var seen = {};
    function clear(note) {
      note.classList.remove("mnr-on");
      note.removeAttribute("data-mnr-old");
      var wrap = note.parentElement, label = wrap && wrap.querySelector(".mnr-seen");
      if (label) label.remove();
    }
    function paint() {
      Array.prototype.forEach.call(document.querySelectorAll("textarea.day-note[data-day]"), function (note) {
        var hit = seen[note.getAttribute("data-day")], wrap = note.parentElement;
        if (!hit || !wrap || !String(note.value || "").trim()) { clear(note); return; }
        var label = wrap.querySelector(".mnr-seen");
        if (!label) {
          label = document.createElement("em");   /* not a span: the program styles .day-note-wrap span as its heading */
          label.className = "mnr-seen";
          note.insertAdjacentElement("afterend", label);
        }
        label.textContent = "✓ Seen by " + (hit.by || "your trainer");
        wrap.classList.add("mnr-wrap");
        note.classList.add("mnr-on");
        note.setAttribute("data-mnr-old", note.value);
      });
    }
    /* The first edit of a seen note starts a fresh one: the old text and the mark go together and what was typed or
       pasted stays in the empty box. The program saves on change, so the new text gets a new time and the trainer sees
       it as unread. While a keyboard is still composing a word (Android, Farsi) the box is replaced when it ends. */
    var fresh = null;
    function inserted(before, after) {
      var a = 0, b = 0;
      while (a < before.length && a < after.length && before.charAt(a) === after.charAt(a)) a++;
      while (b < before.length - a && b < after.length - a &&
             before.charAt(before.length - 1 - b) === after.charAt(after.length - 1 - b)) b++;
      return after.slice(a, after.length - b);
    }
    function restart(t) {
      if (!fresh || fresh.note !== t) return;
      var text = inserted(fresh.old, t.value);
      fresh = null;
      t.value = text;
      try { t.setSelectionRange(text.length, text.length); } catch (err) {}
    }
    document.addEventListener("input", function (e) {
      var t = e.target;
      if (!t || !t.classList || !t.classList.contains("day-note")) return;
      if (t.classList.contains("mnr-on")) fresh = { note: t, old: t.getAttribute("data-mnr-old") || "" };
      delete seen[t.getAttribute("data-day")];
      clear(t);
      if (fresh && fresh.note === t && !e.isComposing) restart(t);
    }, true);
    document.addEventListener("compositionend", function (e) {
      var t = e.target;
      if (t && fresh && fresh.note === t) setTimeout(function () { restart(t); }, 0);
    }, true);
    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var msg = e.data || {};
      if (msg.type !== "memtofit-note-seen") return;
      seen = msg.seen && typeof msg.seen === "object" ? msg.seen : {};
      paint();
    });
    try { window.parent.postMessage({ type: "memtofit-seen-ready" }, "*"); } catch (e) {}
  }

  /* Runs inside the stored program, added by preparePlan (no program is rebuilt). Takes over the note button under
     the trainer's name: glows while a note is unread; the list shows the trainer's photo, highlights unread notes and
     marks the ones not played yet. Talks to this page only through postMessage. */
  function voiceUi() {
    var card = document.querySelector(".trainer");
    var set = card && card.querySelector(".trainer-set");
    if (!set || document.querySelector(".mvn-btn")) return;
    var notes = [], push = "unknown", audio = null, playing = "", highlight = {};
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mvn-btn";
    btn.hidden = true;
    btn.setAttribute("aria-haspopup", "dialog");
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>' +
      '<span class="mvn-label">Voice notes</span>';
    var label = btn.querySelector(".mvn-label");
    var old = set.querySelector(".trainer-note");
    var nameRow = set.querySelector(".trainer-name");
    if (old) { old.parentNode.insertBefore(btn, old); old.remove(); }
    else if (nameRow) nameRow.parentNode.insertBefore(btn, nameRow.nextSibling);
    else return;

    var modal = document.createElement("div");
    modal.className = "mvn-modal";
    modal.hidden = true;
    modal.innerHTML = '<div class="mvn-card" role="dialog" aria-modal="true" aria-label="Voice notes from your trainer">' +
      '<div class="mvn-head"><h2>Voice notes</h2><button type="button" class="mvn-x" aria-label="Close">×</button></div>' +
      '<div class="mvn-push"></div><div class="mvn-list"></div></div>';
    document.body.appendChild(modal);
    var list = modal.querySelector(".mvn-list"), pushBox = modal.querySelector(".mvn-push");

    function tell(msg) { try { window.parent.postMessage(msg, "*"); } catch (e) {} }
    function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; }
    function trainerName() { return String(card.dataset.name || "").replace(/\s+/g, " ").trim() || "Your trainer"; }
    function fallbackPhoto() {
      var face = card.querySelector(".trainer-face");
      return (face && !face.hidden && face.getAttribute("src")) || card.dataset.photo || "profile-not-trainer.svg";
    }
    function day(raw) {
      var d = new Date(raw);
      if (isNaN(d.getTime())) return "";
      try { return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }); } catch (e) { return String(raw).slice(0, 10); }
    }
    function unreadCount() { return notes.filter(function (n) { return !n.read_at; }).length; }

    function paintBtn() {
      var unread = unreadCount();
      btn.hidden = !notes.length;
      btn.classList.toggle("mvn-glow", unread > 0);
      label.textContent = unread ? (unread === 1 ? "New voice note" : unread + " new voice notes")
        : "Voice notes · " + notes.length;
      btn.setAttribute("aria-label", label.textContent);
    }

    function stop() {
      if (audio) { audio.pause(); audio = null; }
      playing = "";
      Array.prototype.forEach.call(list.querySelectorAll(".mvn-play"), function (b) { b.textContent = "▶ Play"; });
    }

    function drawPush() {
      pushBox.innerHTML = "";
      if (push === "on") { pushBox.textContent = "🔔 Notifications are on for this device."; return; }
      if (push === "denied") { pushBox.textContent = "Notifications are blocked for MemtoFit in this device's settings."; return; }
      if (push === "ios-install") {
        pushBox.textContent = "To get notifications on iPhone: tap Share, then Add to Home Screen, and open MemtoFit from there.";
        return;
      }
      if (push !== "off" && push !== "error") return;
      var b = el("button", "mvn-bell", "🔔 Turn on notifications");
      b.type = "button";
      b.addEventListener("click", function () {
        b.disabled = true;
        if (window.Notification && Notification.permission === "default") {
          Notification.requestPermission().then(function (p) { tell({ type: "memtofit-push", action: "enable", perm: p }); },
            function () { tell({ type: "memtofit-push", action: "enable" }); });
        } else {
          tell({ type: "memtofit-push", action: "enable" });
        }
      });
      pushBox.appendChild(b);
      pushBox.appendChild(el("span", "", push === "error" ? " That did not work. Try again." : " for new voice notes and program changes."));
    }

    function draw() {
      stop();
      list.innerHTML = "";
      if (!notes.length) { list.appendChild(el("p", "mvn-empty", "No voice notes yet.")); return; }
      notes.forEach(function (n) {
        var item = el("div", "mvn-item" + (highlight[n.id] ? " unread" : "") + (n.heard_at ? "" : " unheard"));
        var img = el("img", "mvn-face");
        img.alt = "";
        img.src = n.photo || fallbackPhoto();
        img.onerror = function () { img.onerror = null; img.src = "profile-not-trainer.svg"; };
        var body = el("div", "mvn-body");
        var top = el("p", "mvn-top", (n.trainer_name || trainerName()) + " · " + day(n.recorded_at));
        if (highlight[n.id]) top.appendChild(el("span", "mvn-new", "New"));
        body.appendChild(top);
        body.appendChild(el("p", "mvn-text", n.transcript || ""));
        var row = el("div", "mvn-row");
        if (n.voice_url) {
          var play = el("button", "mvn-play", "▶ Play");
          play.type = "button";
          play.addEventListener("click", function () {
            if (playing === n.id && audio && !audio.paused) { audio.pause(); play.textContent = "▶ Play"; return; }
            if (playing !== n.id) {
              stop();
              audio = new Audio(n.voice_url);
              playing = n.id;
              audio.addEventListener("ended", function () { play.textContent = "▶ Play"; });
            }
            audio.play().then(function () {
              play.textContent = "❚❚ Pause";
              if (!n.heard_at) {
                n.heard_at = new Date().toISOString();
                item.classList.remove("unheard");
                tell({ type: "memtofit-voice-heard", id: n.id });
              }
            }, function () { play.textContent = "▶ Play"; });
          });
          row.appendChild(play);
        }
        row.appendChild(el("span", "mvn-dot", n.heard_at ? "" : "Not played yet"));
        body.appendChild(row);
        item.appendChild(img);
        item.appendChild(body);
        list.appendChild(item);
      });
    }

    function open() {
      highlight = {};
      var unread = [];
      notes.forEach(function (n) { if (!n.read_at) { highlight[n.id] = 1; unread.push(n.id); } });
      draw();
      drawPush();
      modal.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      if (unread.length) {
        var now = new Date().toISOString();
        notes.forEach(function (n) { if (!n.read_at) n.read_at = now; });
        tell({ type: "memtofit-voice-read", ids: unread });
        paintBtn();
      }
      var x = modal.querySelector(".mvn-x");
      if (x) x.focus();
    }

    function close() {
      stop();
      modal.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      btn.focus();
    }

    btn.addEventListener("click", open);
    modal.querySelector(".mvn-x").addEventListener("click", close);
    modal.addEventListener("click", function (e) { if (e.target === modal) close(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !modal.hidden) close(); });

    window.addEventListener("message", function (e) {
      if (e.source !== window.parent) return;
      var msg = e.data || {};
      if (msg.type === "memtofit-voice") {
        notes = Array.isArray(msg.notes) ? msg.notes.filter(function (n) { return n && typeof n === "object" && n.id; }) : [];
        if (msg.push) push = msg.push;
        paintBtn();
        if (!modal.hidden) { draw(); drawPush(); }
        if (msg.open && notes.length && modal.hidden) open();
      } else if (msg.type === "memtofit-push-state") {
        push = msg.state || push;
        drawPush();
      }
    });
    tell({ type: "memtofit-voice-ready" });
  }

  var VOICE_CSS = ".mvn-btn{display:inline-flex;align-items:center;gap:6px;margin:5px 0 3px;padding:4px 11px;border:1px solid #FAAF5899;" +
    "border-radius:999px;background:#ffffff14;color:#FAAF58;font:inherit;font-size:12px;font-weight:700;line-height:1.2;cursor:pointer}" +
    ".mvn-btn[hidden]{display:none}.mvn-btn:hover{background:#FAAF5826}.mvn-btn svg{display:block}" +
    ".mvn-btn.mvn-glow{background:#FAAF58;color:#1f2a1c;border-color:#FAAF58;animation:mvn-pulse 1.8s ease-in-out infinite}" +
    "@keyframes mvn-pulse{0%,100%{box-shadow:0 0 0 0 #FAAF58b3}50%{box-shadow:0 0 0 8px #FAAF5800}}" +
    "@media (prefers-reduced-motion:reduce){.mvn-btn.mvn-glow{animation:none}}" +
    ".mvn-modal{position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;padding:1rem;background:#181F1759}" +
    ".mvn-modal[hidden]{display:none}" +
    ".mvn-card{width:min(30rem,100%);max-height:min(84vh,42rem);display:flex;flex-direction:column;border-radius:16px;background:#fff;" +
    "box-shadow:0 12px 32px #22301C33;text-align:left;overflow:hidden}" +
    ".mvn-head{display:flex;align-items:center;justify-content:space-between;padding:.9rem 1rem .4rem}" +
    ".mvn-head h2{margin:0;font-size:16px;font-weight:750;color:#181F17}" +
    ".mvn-x{border:0;background:none;font-size:26px;line-height:1;color:#5d6b5a;cursor:pointer;padding:0 .2rem}" +
    ".mvn-push{padding:0 1rem .7rem;font-size:13px;line-height:1.4;color:#4a5547}.mvn-push:empty{display:none}" +
    ".mvn-bell{border:1px solid #2C4A27;border-radius:999px;background:#fff;color:#2C4A27;padding:4px 10px;font:inherit;font-weight:700;cursor:pointer}" +
    ".mvn-list{overflow:auto;padding:0 .6rem .8rem}" +
    ".mvn-item{display:flex;gap:.7rem;align-items:flex-start;padding:.75rem .55rem;border-radius:12px;border-top:1px solid #ece8de}" +
    ".mvn-item:first-child{border-top-color:transparent}.mvn-item.unread{background:#FDF0DE;border-top-color:transparent}" +
    ".mvn-face{flex:0 0 42px;width:42px;height:42px;border-radius:10px;object-fit:cover;background:#F7F6F1}" +
    ".mvn-body{min-width:0;flex:1}" +
    ".mvn-top{margin:0 0 .25rem;font-size:12px;font-weight:700;color:#5d6b5a;display:flex;align-items:center;gap:6px;flex-wrap:wrap}" +
    ".mvn-new{padding:1px 7px;border-radius:999px;background:#FAAF58;color:#1f2a1c;font-size:11px}" +
    ".mvn-text{margin:0;white-space:pre-wrap;font-size:14px;line-height:1.45;color:#181F17;overflow-wrap:anywhere}" +
    ".mvn-row{display:flex;align-items:center;gap:.6rem;margin-top:.5rem}" +
    ".mvn-play{border:0;border-radius:999px;background:#2C4A27;color:#fff;padding:5px 12px;font:inherit;font-size:13px;font-weight:700;cursor:pointer}" +
    ".mvn-dot{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:#8a5310}" +
    ".mvn-item.unheard .mvn-dot::before{content:'';width:8px;height:8px;border-radius:50%;background:#FAAF58}" +
    ".mvn-empty{padding:1rem;color:#5d6b5a;font-size:14px}";

  var SEEN_CSS = ".mnr-wrap{position:relative;display:block}" +
    ".day-note.mnr-on{padding-bottom:28px;border-color:#c9d8c3;background:#f3f7f0}" +
    ".mnr-seen{position:absolute;right:24px;bottom:10px;margin:0;color:#2C4A27;font-size:12px;font-style:normal;font-weight:700;" +
    "letter-spacing:0;text-transform:none;pointer-events:none}" +
    ".panel.on-history .mnr-seen{display:none}";

  /* The trainer card in the program header: the student's assigned trainer (same source as Invite a friend),
     with the photo and public profile from trainers/trainers.json. Nothing is sent when no trainer is assigned. */
  var trainerCard = null;
  function assignedTrainer() {
    if (trainerCard) return trainerCard;
    if (!session || typeof memtofitSlot.friendInvites !== "function") return Promise.resolve(null);
    trainerCard = Promise.all([
      memtofitSlot.friendInvites(session).catch(function () { return null; }),
      fetch("trainers/trainers.json", { cache: "no-cache" }).then(function (r) { return r.json(); }).catch(function () { return {}; })
    ]).then(function (r) {
      var t = r[0] && r[0].trainer;
      if (!t || !t.slug) return null;
      var info = ((r[1] && r[1].trainers) || []).filter(function (x) { return x.slug === t.slug; })[0] || {};
      var pic = "img/" + t.slug + "-face.jpg";   /* square 512 px, made by build_trainers.py */
      return {
        type: "memtofit-trainer",
        name: String(t.display_name || ""),
        photo: new URL("trainers/" + pic, location.href).href,
        portfolio: info.active ? "https://memtofit.com/t/" + t.slug + ".html" : "",
        chat: ""
      };
    });
    return trainerCard;
  }
  function sendTrainer() {
    assignedTrainer().then(function (msg) {
      var win = frame.contentWindow;
      if (msg && win) win.postMessage(msg, "*");
    }).catch(function () {});
  }

  function sendHydrate() {
    var win = frame.contentWindow;
    if (!win) return;
    var data = snapshot();
    data.loads = presentLoads(data.loads);
    win.postMessage({
      type: "memtofit-hydrate",
      data: data,
      place: readPlace(),
      clearSession: clearSession
    }, "*");
    clearSession = false;
    sendTrainer();
    sendVoice();
    sendSeen();
  }

  function onMessage(e) {
    if (!frame.contentWindow || e.source !== frame.contentWindow) return;
    var msg = e.data || {};
    if (msg.type === "memtofit-ready") sendHydrate();
    if (msg.type === "memtofit-place" && typeof msg.week === "number" && typeof msg.day === "number") {
      writePlace(msg.week, msg.day);
    }
    if (msg.type === "memtofit-save-load") putLoad(msg.key, String(msg.value || "").trim(), msg.kind, msg.unit);
    if (msg.type === "memtofit-save-day") { put(state.days, msg.key, String(msg.value || "").trim()); sendSeen(); }
    if (msg.type === "memtofit-seen-ready") sendSeen();
    if (msg.type === "memtofit-save-active") putActive(msg.active);
    if (msg.type === "memtofit-voice-ready") sendVoice();
    if (msg.type === "memtofit-voice-read" && Array.isArray(msg.ids)) markNotes(msg.ids, "read");
    if (msg.type === "memtofit-voice-heard" && typeof msg.id === "string") markNotes([msg.id], "heard");
    if (msg.type === "memtofit-push" && msg.action === "enable" && !pushSupport()) {
      turnOnPush(msg.perm === "granted" || msg.perm === "denied" ? msg.perm : "");
    }
  }

  function preparePlan(html) {
    html = String(html || "").replace(
      "if (focus) load.focus();",
      "if (focus) { load.blur(); setTimeout(function () { if (document.activeElement === load) load.blur(); }, 0); }"
    );
    if (html.indexOf("site-foot") === -1 && html.indexOf("</body>") !== -1) {
      var css = ".site-foot{margin:0;padding:8px 14px calc(18px + env(safe-area-inset-bottom,0px));text-align:center;color:#667061;font-size:12px;line-height:1.4}.site-foot p{margin:0}";
      var foot = '<footer class="site-foot"><p>© 2026 Memtoria Tech Inc.</p></footer>';
      if (html.indexOf("</style>") !== -1) html = html.replace("</style>", css + "</style>");
      html = html.replace("</body>", foot + "</body>");
    }
    if (html.indexOf("privacy.html") === -1) {
      var legal = '<p style="margin-top:2px"><a href="privacy.html" target="_blank" rel="noopener" style="color:inherit">Privacy</a> · ' +
        '<a href="terms.html" target="_blank" rel="noopener" style="color:inherit">Terms</a></p>';
      html = html.replace(/(<footer class="site-foot">[\s\S]*?)(<\/footer>)/, "$1" + legal + "$2");
    }
    if (html.indexOf("mvn-btn") === -1 && html.indexOf("</body>") !== -1) {
      var voice = "<style>" + VOICE_CSS + "</style><script>(" + voiceUi.toString() + ")();<\/script>";
      html = html.replace("</body>", function () { return voice + "</body>"; });
    }
    if (html.indexOf("mnr-seen{") === -1 && html.indexOf("</body>") !== -1) {
      var seenJs = "<style>" + SEEN_CSS + "</style><script>(" + seenUi.toString() + ")();<\/script>";
      html = html.replace("</body>", function () { return seenJs + "</body>"; });
    }
    return html;
  }

  function linkHome(html) {
    var app = "";
    try {
      if (document.documentElement.classList.contains("memtofit-app") || /(?:^|[?&])app=1(?:&|$)/.test(location.search || "")) app = "&app=1";
    } catch (err) {}
    var href = "/?s=" + encodeURIComponent(session.id) + "&home=1" + app;
    var catalog = window.MEMTOFIT_FOLLOWUPS;
    if (catalog && catalog.waiting && catalog.waiting(session.row && session.row.followup)) href += "#check-in";
    var css = "h1 a.home{color:inherit;text-decoration:none;cursor:pointer}";
    if (html.indexOf("h1 a.home") === -1 && html.indexOf("</style>") !== -1) {
      html = html.replace("</style>", css + "</style>");
    }
    /* "MemtoFit" under the title is the Home link (programs built before the template change get it here). */
    css = "a.brand{width:fit-content;text-decoration:none}a.brand:hover,a.brand:focus-visible{text-decoration:underline}";
    if (html.indexOf("a.brand{width:fit-content") === -1 && html.indexOf("</style>") !== -1) {
      html = html.replace("</style>", css + "</style>");
    }
    html = html.replace(/<p class="brand">(<img[^>]*>)MemtoFit<\/p>/i, '<a class="brand" href="#" target="_top">$1MemtoFit - Home</a>');
    html = html.replace(/(<a class="brand" href=")[^"]*(" target="_top">)/i, "$1" + href.replace(/\$/g, "$$$$") + "$2");
    return html.replace(/<h1>([^<]*)(<button|<\/h1>)/i, function (_match, text, rest) {
      if (!String(text || "").trim()) return "<h1>" + text + rest;
      return '<h1><a class="home" href="' + href + '" target="_top">' + text + "</a>" + rest;
    });
  }

  /* Trainer card (programs built before 2026-12-15 get it here, none is rebuilt): "Your coach: <name>", the name
     links to the trainer's public profile; the old "your personal trainer" line is hidden. */
  function coachCard(html) {
    if (html.indexOf("trainer-who-link") !== -1) return html;
    var css = ".trainer-role{display:none}.trainer-name{flex-wrap:wrap;column-gap:5px;row-gap:1px}.trainer-label{font-weight:600;color:#f2f2f2cc;white-space:nowrap}a.trainer-who-link{color:inherit;text-decoration:underline;text-decoration-color:var(--amber);text-underline-offset:3px}a.trainer-who-link[href='#']{pointer-events:none;text-decoration:none}";
    if (html.indexOf("</style>") !== -1) html = html.replace("</style>", css + "</style>");
    return html.replace('<p class="trainer-name"><span class="trainer-who"></span>',
      '<p class="trainer-name"><span class="trainer-label">Your coach:</span><a class="trainer-portfolio trainer-who-link" href="#"><span class="trainer-who"></span></a>');
  }

  function transferRemain() {
    try {
      if (typeof sessionStorage === "undefined") return 0;
      var stamp = Number(sessionStorage.getItem("memtofit-transfer") || 0);
      if (!stamp) return 0;
      var age = Date.now() - stamp;
      if (age < 0 || age > 15000) return 0;
      return Math.max(0, 1000 - age);
    } catch (err) {
      return 0;
    }
  }

  function endTransfer(now) {
    var wait = now ? 0 : transferRemain();
    function done() {
      try { if (typeof sessionStorage !== "undefined") sessionStorage.removeItem("memtofit-transfer"); } catch (err) {}
      try { document.documentElement.classList.remove("memtofit-hold"); } catch (err) {}
      try {
        if (!document.querySelectorAll) return;
        var nodes = document.querySelectorAll("header, main, footer");
        for (var i = 0; i < nodes.length; i++) nodes[i].removeAttribute("inert");
      } catch (err) {}
    }
    if (wait > 0 && typeof setTimeout === "function") setTimeout(done, wait);
    else done();
  }

  try {
    if (document.documentElement.classList.contains("memtofit-hold") && document.querySelectorAll) {
      var held = document.querySelectorAll("header, main, footer");
      for (var n = 0; n < held.length; n++) held[n].setAttribute("inert", "");
    }
  } catch (err) {}

  function paintPlan(html) {
    html = preparePlan(html);
    if (/^\s*(<!doctype|<html)/i.test(html)) {
      document.body.classList.add("plan-doc");
      frame.classList.add("full");
    }
    function reveal() {
      var body = "";
      try { body = frame.contentDocument && frame.contentDocument.body ? frame.contentDocument.body.innerHTML : ""; } catch (err) {}
      if (!String(body || "").trim()) return;
      frame.removeEventListener("load", reveal);
      endTransfer();
    }
    frame.addEventListener("load", reveal);
    frame.srcdoc = html;
  }

  function showPlan(html) {
    paintPlan(coachCard(linkHome(html)));
  }

  function setStatus(text) {
    planStatus.hidden = false;
    planStatus.classList.add("bad");
    planStatus.textContent = text;
  }

  window.addEventListener("message", onMessage);
  frame.addEventListener("load", sendHydrate);

  memtofitGate.start().then(function (opened) {
    if (!opened) {
      need.hidden = false;
      endTransfer(true);
      return;
    }
    session = opened;
    var loaded = session.row ? Promise.resolve(session.row) : memtofitSlot.load(session);
    return loaded.then(function (row) {
      if (row) session.row = row;
      if (!row || !row.plan) {
        var back = document.getElementById("later-home"), home = document.getElementById("home-link");
        if (back && home) back.href = home.href;
        later.hidden = false;
        endTransfer(true);
        return;
      }
      trainerNotes = asTrainerNotes(row.trainer_notes, false);
      refreshVoice();
      readPush().then(setPush);
      var server = asObject(row.log) || {};
      var local = asObject(readLocal(session.id)) || {};
      var serverRev = progressRev(server.progress_rev);
      var localRev = progressRev(local.progress_rev);
      var freshProgress = !!serverRev && serverRev !== localRev;
      clearSession = freshProgress;
      var loads = mergeLoadMaps(server.loads, local.loads);
      var days = freshProgress ? asObject(server.days) || {} : mergeMaps(server.days, local.days);
      var serverActive = asActive(server.active);
      var localActive = asActive(local.active);
      var active = serverActive;
      if (!freshProgress && localActive) {
        if (!serverActive) active = localActive;
        else if (!!localActive.idle !== !!serverActive.idle) active = localActive.idle ? localActive : serverActive;
        else if (localActive.idle && serverActive.idle) active = localActive;
        else if (!!localActive.pending !== !!serverActive.pending) active = localActive.pending ? localActive : serverActive;
        else if ((localActive.at || "") >= (serverActive.at || "")) active = localActive;
        else active = serverActive;
      }
      if (freshProgress) active = serverActive;
      state = {
        unit: unitFromAnswers(row.answers) || (server.unit === "kg" ? "kg" : "lb"),
        loads: loads,
        days: days,
        active: active,
        progress_rev: serverRev || localRev
      };
      writeLocal();
      if (!same(server.loads || {}, loads) || !same(server.days || {}, days) || !same(server.active || null, active) || progressRev(server.progress_rev) !== state.progress_rev) persist();
      /* "Continue this program" (home page) moves the dates shown here; the program itself is unchanged. */
      var extension = memtofitSlot.planExtension ? Promise.resolve(memtofitSlot.planExtension(session)).then(function (res) {
        return res && res.start ? { start: String(res.start).slice(0, 10), taps: Number(res.taps) || 0 } : null;
      }, function () { return null; }) : Promise.resolve(null);
      return Promise.all([memtofitCrypto.decryptPlan(session.name, row.plan), extension]).then(function (got) {
        var html = got[0];
        var shift = window.memtofitPlanExtend;
        if (shift && got[1]) html = shift.shiftHtml(html, got[1]);
        app.hidden = false;
        showPlan(html);
      });
    }).catch(function () {
      app.hidden = false;
      setStatus("That name didn’t open your program. Check the spelling and try again.");
      endTransfer(true);
    });
  }).catch(function () {
    need.hidden = false;
    endTransfer(true);
  });
})();
