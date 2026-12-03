/* Student view for a trainer: intake, archives, one-page program with loads,
   load-history chart, photo comparison, comments/review, voice note to the student.
   Addressed by an opaque handle (?k=); the student's uuid is never received. */
(function () {
  var C = window.coach;
  var esc = C.esc;
  var app = document.getElementById("app");
  var handle = C.param("k");
  var S = null;            // trainer_student payload
  var current = null;      // decrypted current program copy
  var archived = {};       // program id -> decrypted copy

  document.getElementById("signout").addEventListener("click", function () { C.signOut(); });

  /* ───────── helpers ───────── */

  function canon(key) {
    return String(key || "").replace(/^\d+:/, "").replace(/(^|-)db(?=-|$)/g, "$1dumbbell").replace(/--+/g, "-");
  }

  function score(v) {
    var raw = String(v == null ? "" : v).trim().toLowerCase().replace(",", ".");
    var clock = raw.match(/^(\d+):(\d{1,2})$/);
    if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
    var n = parseFloat(raw);
    return isFinite(n) ? n : null;
  }

  // All logged points for a row key (exact key, or a superset/OR key that contains it).
  function series(key) {
    var want = canon(key);
    var parts = want.split("+");
    var points = {};
    var unit = S.unit || "lb";
    Object.keys(S.loads || {}).forEach(function (k) {
      var c = canon(k);
      var cparts = c.split("+");
      var hit = c === want || cparts.indexOf(want) >= 0 || parts.indexOf(c) >= 0;
      if (!hit) return;
      var rec = S.loads[k] || {};
      if (rec.unit) unit = rec.unit;
      var days = rec.days && typeof rec.days === "object" ? rec.days : {};
      Object.keys(days).forEach(function (d) {
        var item = days[d];
        var v = item && typeof item === "object" ? item.v : item;
        var n = score(v);
        if (n == null) return;
        if (!points[d] || (item.at || "") >= (points[d].at || "")) points[d] = { date: d, v: String(v), n: n, at: item.at || "" };
      });
    });
    var list = Object.keys(points).sort().map(function (d) { return points[d]; });
    return { unit: unit, points: list };
  }

  function inWindow(points, start, end) {
    return points.filter(function (p) { return (!start || p.date >= start) && (!end || p.date < end); });
  }

  function maxOf(points) {
    var best = null;
    points.forEach(function (p) { if (!best || p.n > best.n) best = p; });
    return best;
  }

  function editable(program) {
    if (!program) return false;
    return program.status === "pending" || (program.status === "published" && S.status === "review");
  }

  function commentsFor(programId, kind, ref) {
    return S.comments.filter(function (c) {
      return (programId ? c.program_id === programId : !c.program_id) && c.target_kind === kind && c.target_ref === ref;
    });
  }

  var SCOPE = { none: "this program", student: "this student always", trainer: "all my students" };
  var STATUS_TXT = { draft: "Draft", submitted: "Sent", applied: "Applied", declined: "Declined" };

  function commentHtml(c) {
    var body = c.target_kind === "video"
      ? '<a href="' + esc(c.video_url) + '" target="_blank" rel="noopener noreferrer">' + esc(c.video_url) + "</a>" +
        (c.video_all ? " · approved for all my students" : "") + (c.body ? "<br>" + esc(c.body) : "")
      : esc(c.body);
    return '<div class="cm ' + esc(c.status) + '"><div class="h"><span class="st">' + esc(STATUS_TXT[c.status] || c.status) +
      "</span><span>learn: " + esc(SCOPE[c.learn_scope]) + "</span></div>" + body +
      (c.reason ? '<div class="small muted">Reason: ' + esc(c.reason) + "</div>" : "") +
      (c.status === "draft" ? ' <button class="x" type="button" data-del="' + esc(c.id) + '">delete draft</button>' : "") + "</div>";
  }

  function commentForm(o) {
    var video = o.kind === "video";
    return '<form class="cform" data-kind="' + esc(o.kind) + '" data-ref="' + esc(o.ref) + '" data-label="' + esc(o.label) +
      '" data-prog="' + esc(o.programId || "") + '">' +
      (video ? '<input type="url" name="url" placeholder="https://www.youtube.com/watch?v=…" required>' +
               '<div class="row"><label><input type="checkbox" name="all"> Approved method for all my students</label></div>' +
               '<textarea name="body" placeholder="Optional note"></textarea>'
             : '<textarea name="body" placeholder="' + esc(o.placeholder || "Your comment") + '" required></textarea>') +
      '<div class="row"><label data-tip="Remember this for later programs"><input type="checkbox" name="learn"> Learn this</label>' +
      '<span class="scope" hidden><label><input type="radio" name="scope" value="student" checked> this student always</label>' +
      '<label><input type="radio" name="scope" value="trainer"> all my students</label></span></div>' +
      '<div class="row"><button class="btn" type="submit" data-tip="Keep it as a draft. Nothing is sent until you submit">Save draft</button>' +
      '<button class="btn ghost" type="button" data-cancel data-tip="Close without saving">Cancel</button></div></form>';
  }

  function bindForms(root, after) {
    Array.prototype.forEach.call(root.querySelectorAll("form.cform"), function (f) {
      var learn = f.querySelector("input[name=learn]");
      var scope = f.querySelector(".scope");
      learn.addEventListener("change", function () { scope.hidden = !learn.checked; });
      f.querySelector("[data-cancel]").addEventListener("click", function () { f.remove(); });
      f.addEventListener("submit", function (e) {
        e.preventDefault();
        var btn = f.querySelector("button[type=submit]");
        btn.disabled = true;
        var payload = {
          target_kind: f.dataset.kind, target_ref: f.dataset.ref, target_label: f.dataset.label,
          program_id: f.dataset.prog || null,
          body: (f.querySelector("textarea[name=body]") || {}).value || "",
          learn_scope: learn.checked ? f.querySelector("input[name=scope]:checked").value : "none"
        };
        if (f.dataset.kind === "video") {
          payload.video_url = f.querySelector("input[name=url]").value.trim();
          payload.video_all = f.querySelector("input[name=all]").checked;
        }
        C.call("trainer_comment_put", { p_handle: handle, p_comment: payload }).then(function (row) {
          row.reason = null; row.submitted_at = null;
          S.comments.push(row);
          after();
        }, function (err) {
          btn.disabled = false;
          alert(err && err.denied ? "That could not be saved. Video links must be YouTube links, and comments need text." : "Could not reach the server.");
        });
      });
    });
    Array.prototype.forEach.call(root.querySelectorAll("[data-del]"), function (b) {
      b.addEventListener("click", function () {
        var id = b.dataset.del;
        C.call("trainer_comment_delete", { p_handle: handle, p_id: id }).then(function () {
          S.comments = S.comments.filter(function (c) { return c.id !== id; });
          after();
        });
      });
    });
  }

  function openForm(container, o, after) {
    var old = container.querySelector("form.cform");
    if (old) old.remove();
    container.insertAdjacentHTML("beforeend", commentForm(o));
    bindForms(container, after);
    var first = container.querySelector("form.cform textarea, form.cform input[type=url]");
    if (first) first.focus();
  }

  /* ───────── header + tiles ───────── */

  var TILES = [
    ["intake", "icon-intake-summary.svg", "Intake summary", "Their latest answers, with your intake input"],
    ["intakes", "icon-intake-archive.svg", "Intake archive", "Every intake they sent, newest first"],
    ["program", "icon-current-program.svg", "Current program", "This program, loads and comments"],
    ["programs", "icon-program-archive.svg", "Program archive", "Earlier programs, read-only"],
    ["photos", "icon-photos.svg", "Photos", "Progress photos: pick dates and compare"],
    ["review", "icon-review-submit.svg", "Review & submit", "Send your comments or confirm the plan"],
    ["voice", "icon-voice-note.svg", "Voice note", "Record a short message the student hears"]
  ];

  function drafts() { return S.comments.filter(function (c) { return c.status === "draft"; }); }

  function header() {
    var cur = S.current;
    var p = cur ? C.progress(cur.start_on, cur.weeks, cur.end_on) : C.progress(null, 0);
    var msg = {
      intake: "New intake. Add your input below: the AI uses it when building the program. The student never sees it.",
      pending: "The AI plan is ready. Comment on anything, then submit changes or confirm it for publishing.",
      changes: "Your comments were sent. The program comes back here as pending when the new version is ready.",
      review: "First week, and the student left feedback. You can comment and submit changes."
    }[S.status];
    var d = drafts().length;
    return '<section class="shead"><div><h1>' + esc(S.name) + " " + C.badge(S.status) + "</h1>" +
      '<p class="meta">' + (cur ? esc(cur.title) + " · " + esc(C.fmtDate(cur.start_on)) + " – " + esc(C.fmtDate(cur.end_on)) + " · " : "") +
      "with you since " + esc(C.fmtDate(S.since)) + "</p></div>" + C.bar(p) + "</section>" +
      (msg ? '<p class="callout' + (S.status === "changes" ? " info2" : "") + '">' + esc(msg) + "</p>" : "") +
      '<nav class="tiles seven" aria-label="Student sections">' + TILES.map(function (t) {
        var count = t[0] === "review" && d ? '<span class="count">' + d + "</span>" : "";
        var icon = /\.svg$/.test(t[1]) ? '<img src="' + t[1] + '" alt="">' : '<span class="glyph" aria-hidden="true">' + t[1] + "</span>";
        return '<a class="tile" data-view="' + t[0] + '" href="#' + t[0] + '" data-tip="' + esc(t[3]) + '">' + icon +
          "<span>" + esc(t[2]) + "</span>" + count + "</a>";
      }).join("") + "</nav>" + '<section class="panel" id="view"></section>';
  }

  function render() {
    app.innerHTML = header();
    route();
  }

  function route() {
    var view = (location.hash || "#program").slice(1);
    if (!TILES.some(function (t) { return t[0] === view; })) view = "program";
    Array.prototype.forEach.call(app.querySelectorAll(".tile"), function (t) { t.classList.toggle("on", t.dataset.view === view); });
    var box = document.getElementById("view");
    ({ intake: viewIntake, intakes: viewIntakes, program: viewProgram, programs: viewPrograms,
       photos: viewPhotos, review: viewReview, voice: viewVoice })[view](box);
  }

  function refresh(view) {
    return C.call("trainer_student", { p_handle: handle }).then(function (data) {
      S = data;
      if (view) location.hash = view;
      render();
    });
  }

  /* ───────── intake ───────── */

  function parseAnswers(text) {
    var sections = [];
    var cur = null;
    var field = null;
    String(text || "").replace(/\r/g, "").split("\n").forEach(function (line) {
      var h = line.match(/^##\s+(.+)/);
      if (h) { cur = { title: h[1].trim(), fields: [], limits: [] }; sections.push(cur); field = null; return; }
      if (/^#\s/.test(line)) return;
      if (!cur) return;
      var f = line.match(/^- \*\*(.+?):?\*\*:?\s*(.*)$/);
      if (f) { field = { label: f[1].replace(/:$/, "").trim(), value: f[2] }; cur.fields.push(field); return; }
      var l = line.match(/^- (.+)$/);
      if (l) { cur.limits.push(l[1].trim()); field = null; return; }
      if (field) field.value += (field.value ? "\n" : "") + line;
    });
    sections.forEach(function (s) { s.fields.forEach(function (f) { f.value = f.value.replace(/\s+$/, "").replace(/^\n+/, ""); }); });
    return sections;
  }

  function fieldMap(text) {
    var map = {};
    parseAnswers(text).forEach(function (s) { s.fields.forEach(function (f) { map[f.label] = f.value; }); });
    return map;
  }

  function realIntakes() { return S.intakes.filter(function (i) { return i.kind !== "notes-summary"; }); }

  function summaryHtml(snap, withHistory) {
    var older = withHistory ? realIntakes().filter(function (i) { return i.submitted_at < snap.submitted_at; }).slice(0, 2) : [];
    var olderMaps = older.map(function (i) { return { at: i.submitted_at, map: fieldMap(i.answers) }; });
    return '<div class="cols2">' + parseAnswers(snap.answers).map(function (s) {
      var rows = s.fields.map(function (f) {
        var value = f.value || "—";
        var hist = "";
        if (/^\s*\d/.test(f.value) && olderMaps.length) {
          var vals = [{ at: snap.submitted_at, v: f.value }].concat(olderMaps.map(function (o) { return { at: o.at, v: o.map[f.label] }; }))
            .filter(function (x) { return x.v; });
          var differs = vals.some(function (x) { return x.v !== f.value; });
          if (vals.length > 1 && differs) {
            hist = '<span class="hist">Last ' + vals.length + ": " + vals.map(function (x) {
              return "<b>" + esc(x.v) + "</b> " + esc(C.fmtDate(x.at, false));
            }).join(" ← ") + "</span>";
          }
        }
        var isArchive = value.indexOf("📦") >= 0 || value.indexOf("✏️") >= 0;
        return "<dt>" + esc(f.label) + "</dt><dd>" + (isArchive ? '<div class="archive-note">' + esc(value) + "</div>" : esc(value)) + hist + "</dd>";
      }).join("");
      var limits = s.limits.map(function (l) {
        var parts = l.split(";").map(function (x) { return x.trim(); });
        var rate = parts.length > 2 ? parts.slice(2).join("; ") : "";
        return '<div class="limit">' + esc(parts[0]) + (parts[1] ? ' <span class="muted small">· ' + esc(parts[1]) + "</span>" : "") +
          (rate ? '<span class="rate">' + esc(rate) + "</span>" : "") + "</div>";
      }).join("");
      return '<div class="sumsec"><h3>' + esc(s.title) + "</h3>" + limits + (rows ? '<dl class="kv">' + rows + "</dl>" : "") + "</div>";
    }).join("") + "</div>";
  }

  function viewIntake(box) {
    var snaps = realIntakes();
    if (!snaps.length) { box.innerHTML = '<h2>Intake summary</h2><p class="empty">No intake yet.</p>'; return; }
    var latest = snaps[0];
    var mine = S.comments.filter(function (c) { return c.target_kind === "intake"; });
    var canInput = S.status === "intake";
    var inputHtml = '<div class="sumsec" id="intake-input" style="margin-bottom:1rem"><h3>Your intake input <span class="muted" style="text-transform:none;letter-spacing:0">· the student never sees this</span></h3>' +
      (mine.length ? mine.map(commentHtml).join("") : (canInput ? "" : '<p class="muted small">No intake input for this student.</p>')) +
      (canInput ? '<div class="btnrow"><button class="btn ghost" type="button" id="add-input" data-tip="Write a note the AI uses when it builds the program">+ Add input (day split, focus, cautions…)</button>' +
        (mine.some(function (c) { return c.status === "draft"; }) ? '<button class="btn alt" type="button" id="send-input" data-tip="Send your drafts to MemtoFit. The student never sees them">Send intake input</button>' : "") + "</div>" : "") +
      "</div>";
    box.innerHTML = '<h2>Intake summary <span class="muted">· submitted ' + esc(C.fmtDate(latest.submitted_at)) + "</span></h2>" +
      inputHtml + summaryHtml(latest, true);
    var host = box.querySelector("#intake-input");
    bindForms(host, function () { viewIntake(box); });
    var add = box.querySelector("#add-input");
    if (add) add.addEventListener("click", function () {
      openForm(host, { kind: "intake", ref: "intake", label: "Intake", placeholder: "e.g. Keep Fridays light; she works a long shift." },
        function () { viewIntake(box); });
    });
    var send = box.querySelector("#send-input");
    if (send) send.addEventListener("click", function () {
      send.disabled = true;
      C.call("trainer_submit", { p_handle: handle, p_program: null, p_kind: "intake", p_note: "" })
        .then(function () { refresh("intake"); }, function () { send.disabled = false; alert("Could not send."); });
    });
  }

  function viewIntakes(box) {
    var snaps = S.intakes;
    box.innerHTML = '<h2>Intake archive <span class="muted">· ' + snaps.length + "</span></h2>" +
      (snaps.length ? '<table class="list"><thead><tr><th>Submitted</th><th>Weight</th><th>Main goal</th><th>Kind</th></tr></thead><tbody>' +
        snaps.map(function (s, i) {
          var m = fieldMap(s.answers);
          var kind = s.kind === "notes-summary" ? "Notes summary (after publish)" : s.kind === "backfill" ? "Imported" : "Student submission";
          return '<tr class="click" data-i="' + i + '"><td><b>' + esc(C.fmtDate(s.submitted_at)) + "</b></td><td>" + esc(m.Weight || "—") +
            "</td><td>" + esc(m["Main goal"] || "—") + '</td><td class="muted small">' + esc(kind) + "</td></tr>";
        }).join("") + "</tbody></table><div id=\"snap\" style=\"margin-top:1rem\"></div>" : '<p class="empty">No intakes yet.</p>');
    Array.prototype.forEach.call(box.querySelectorAll("tr.click"), function (tr) {
      tr.addEventListener("click", function () {
        var s = snaps[Number(tr.dataset.i)];
        box.querySelector("#snap").innerHTML = "<h2>Intake of " + esc(C.fmtDate(s.submitted_at)) + "</h2>" + summaryHtml(s, false);
        box.querySelector("#snap").scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  /* ───────── program ───────── */

  function loadsLine(row, prog) {
    var s = series(row.key);
    var win = inWindow(s.points, prog.start_on, prog.end_on);
    var best = maxOf(win);
    var last = win[win.length - 1];
    if (!best) return '<div class="loads">No load logged in this program</div>';
    return '<div class="loads"><span>Max this program <b>' + esc(best.v) + " " + esc(s.unit) + "</b></span>" +
      "<span>Last <b>" + esc(last.v) + " " + esc(s.unit) + "</b> · " + esc(C.fmtDate(last.date, false)) + "</span></div>";
  }

  function rowHtml(r, prog, canEdit, prefix) {
    var ref = prefix + r.key;
    var label = (prefix ? "Extras · " : "") + r.label;
    var vid = S.videos[r.key];
    var cms = ["sets_reps", "exercise", "video"].map(function (k) { return commentsFor(prog.id, k, ref).map(commentHtml).join(""); }).join("");
    return '<div class="ex" data-ref="' + esc(ref) + '" data-label="' + esc(label) + '"><div class="top">' +
      '<button class="name" type="button" data-chart="' + esc(r.key) + '" data-title="' + esc(r.label) + '" data-tip="Show every logged load for this exercise">' + esc(r.label) + "</button>" +
      '<span class="sets">' + esc(r.sets) + (r.ss ? '<span class="ss">SUPERSET</span>' : "") + "</span></div>" +
      (prefix ? "" : loadsLine(r, prog)) +
      (vid ? '<div class="vid">▶ <a href="' + esc(vid) + '" target="_blank" rel="noopener noreferrer">Your approved video</a></div>' : "") +
      cms +
      (canEdit ? '<div class="acts"><button class="chip" type="button" data-c="sets_reps" data-tip="Suggest different sets, reps or time">Sets / reps</button>' +
        '<button class="chip" type="button" data-c="exercise" data-tip="Suggest a different exercise">Exercise</button>' +
        '<button class="chip" type="button" data-c="video" data-tip="Add a YouTube link showing how to do it">Video link</button></div>' : "") + "</div>";
  }

  function programHtml(copy, prog, canEdit) {
    var notes = S.notes || {};
    var days = copy.days.map(function (d) {
      var dayRef = d.key;
      var dayLabel = "Day " + d.day + (copy.days.some(function (x) { return x.week !== 1; }) ? " · Week " + d.week : "") + " · " + d.weekday;
      var note = prog.id === (S.current && S.current.id) ? notes[d.key] : null;
      var noteText = note && typeof note === "object" ? note.v : note;
      var rows = d.rows.map(function (r) { return rowHtml(r, prog, canEdit, ""); }).join("");
      return '<article class="day" data-ref="' + esc(dayRef) + '" data-label="' + esc(dayLabel) + '"><header><div><b>' + esc(dayLabel) + "</b><span>" + esc(d.focus) + "</span></div>" +
        (canEdit ? '<button class="chip" type="button" data-c="day" data-tip="Ask for different muscle groups on this day">Muscle groups</button>' : "") + "</header>" +
        '<div class="daycm" style="padding:0 .9rem">' + commentsFor(prog.id, "day", dayRef).map(commentHtml).join("") + "</div>" +
        '<div class="rows">' + rows + "</div>" +
        (noteText ? '<div class="snote"><b>Student note</b> · ' + esc(C.fmtDate(note.at, false)) + "<br>" + esc(noteText) + "</div>" : "") +
        "</article>";
    }).join("");
    var extras = (copy.extras || []).length ? '<article class="extras card day" data-ref="extras" data-label="Rest-day extras">' +
      '<header style="background:none;color:inherit;padding:0"><div><b>Rest-day extras</b><span class="muted small">Optional work on days off</span></div>' +
      (canEdit ? '<button class="chip" type="button" data-c="day" data-tip="Comment on the rest-day extras as a whole">Comment on extras</button>' : "") + "</header>" +
      '<div class="daycm">' + commentsFor(prog.id, "day", "extras").map(commentHtml).join("") + "</div>" +
      '<div class="rows">' + copy.extras.map(function (r) { return rowHtml(r, prog, canEdit, "extras:"); }).join("") + "</div></article>" : "";
    var whole = commentsFor(prog.id, "program", "program").map(commentHtml).join("");
    return '<div class="prog-head"><div><h2>' + esc(copy.title) + '</h2><span class="muted small">' + esc(C.fmtDate(prog.start_on)) + " – " +
      esc(C.fmtDate(prog.end_on)) + " · " + esc(prog.weeks) + " weeks · " + C.badge(prog.status) + "</span></div>" +
      (canEdit ? '<button class="btn ghost" type="button" id="whole" data-tip="A note about the program as a whole">Comment on the whole program</button>' : "") + "</div>" +
      '<div id="wholecm">' + whole + "</div>" +
      '<div class="days">' + days + "</div>" + extras +
      '<p class="muted small" style="margin-top:.8rem">Click an exercise name to see every logged load across programs.</p>';
  }

  function wireProgram(box, copy, prog, canEdit, redraw) {
    Array.prototype.forEach.call(box.querySelectorAll("[data-chart]"), function (b) {
      b.addEventListener("click", function () { showChart(b.dataset.chart, b.dataset.title); });
    });
    bindForms(box, redraw);
    if (!canEdit) return;
    Array.prototype.forEach.call(box.querySelectorAll("[data-c]"), function (b) {
      b.addEventListener("click", function () {
        var kind = b.dataset.c;
        if (kind === "day") {
          var day = b.closest(".day");
          var isExtras = day.dataset.ref === "extras";
          openForm(day.querySelector(".daycm"), { kind: "day", ref: day.dataset.ref, label: day.dataset.label, programId: prog.id,
            placeholder: isExtras ? "e.g. add 10 min of mobility; drop the incline walk" : "Muscle groups for this day, e.g. move calves to Day 1" }, redraw);
          return;
        }
        var ex = b.closest(".ex");
        var ph = { sets_reps: "e.g. 3 × 12–15 instead of 4 × 8", exercise: "e.g. swap to cable fly", video: "" }[kind];
        openForm(ex, { kind: kind, ref: ex.dataset.ref, label: ex.dataset.label, programId: prog.id, placeholder: ph }, redraw);
      });
    });
    var whole = box.querySelector("#whole");
    if (whole) whole.addEventListener("click", function () {
      openForm(box.querySelector("#wholecm"), { kind: "program", ref: "program", label: "Whole program", programId: prog.id }, redraw);
    });
  }

  function viewProgram(box) {
    var prog = S.current;
    if (!prog) { box.innerHTML = '<h2>Current program</h2><p class="empty">No program yet. ' + (S.status === "intake" ? "Add your intake input first." : "") + "</p>"; return; }
    if (!prog.copy) { box.innerHTML = '<h2>Current program</h2><p class="empty">This program has not been shared with you yet.</p>'; return; }
    function draw() {
      var canEdit = editable(prog);
      box.innerHTML = programHtml(current, prog, canEdit);
      wireProgram(box, current, prog, canEdit, function () { draw(); updateCount(); });
    }
    if (current) { draw(); return; }
    box.innerHTML = '<p class="loading">Opening the program…</p>';
    C.decryptJSON(prog.copy).then(function (copy) { current = copy; draw(); },
      function () { box.innerHTML = '<p class="empty">Could not open this program copy.</p>'; });
  }

  function updateCount() {
    var t = app.querySelector('.tile[data-view="review"]');
    if (!t) return;
    var old = t.querySelector(".count");
    if (old) old.remove();
    var d = drafts().length;
    if (d) t.insertAdjacentHTML("beforeend", '<span class="count">' + d + "</span>");
  }

  function viewPrograms(box) {
    var list = S.programs;
    box.innerHTML = '<h2>Program archive <span class="muted">· ' + list.length + "</span></h2>" +
      (list.length ? '<table class="list"><thead><tr><th>Program</th><th>Dates</th><th>Weeks</th><th>Status</th></tr></thead><tbody>' +
        list.map(function (p) {
          return '<tr class="click" data-id="' + esc(p.id) + '"><td><b>' + esc(p.title) + "</b></td><td>" + esc(C.fmtDate(p.start_on)) + " – " +
            esc(C.fmtDate(p.end_on)) + "</td><td>" + esc(p.weeks) + "</td><td>" + C.badge(p.status) + "</td></tr>";
        }).join("") + '</tbody></table><div id="old" style="margin-top:1.2rem"></div>' : '<p class="empty">No programs yet.</p>');
    Array.prototype.forEach.call(box.querySelectorAll("tr.click"), function (tr) {
      tr.addEventListener("click", function () {
        var target = box.querySelector("#old");
        target.innerHTML = '<p class="loading">Opening…</p>';
        var id = tr.dataset.id;
        var got = archived[id] ? Promise.resolve(archived[id]) :
          C.call("trainer_program", { p_handle: handle, p_program: id }).then(function (row) {
            if (!row.copy) throw new Error("not shared");
            return C.decryptJSON(row.copy).then(function (copy) { archived[id] = { row: row, copy: copy }; return archived[id]; });
          });
        got.then(function (a) {
          target.innerHTML = programHtml(a.copy, a.row, false);
          wireProgram(target, a.copy, a.row, false, function () {});
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }, function () { target.innerHTML = '<p class="empty">This program was not shared with you.</p>'; });
      });
    });
  }

  /* ───────── chart (single series: load over time) ───────── */

  function showChart(key, title) {
    var s = series(key);
    var modal = document.getElementById("modal");
    document.getElementById("modal-title").textContent = title + " · load history";
    var body = document.getElementById("modal-body");
    modal.hidden = false;
    modal.querySelector(".close").onclick = function () { modal.hidden = true; };
    modal.onclick = function (e) { if (e.target === modal) modal.hidden = true; };
    if (!s.points.length) { body.innerHTML = '<p class="empty">No loads logged for this exercise yet.</p>'; return; }
    var W = 760, H = 300, L = 52, R = 18, T = 26, B = 40;
    var pts = s.points;
    var t0 = C.asDate(pts[0].date).getTime(), t1 = C.asDate(pts[pts.length - 1].date).getTime();
    var programs = S.programs.filter(function (p) { return p.start_on; });
    programs.forEach(function (p) {
      var a = C.asDate(p.start_on).getTime(), b = C.asDate(p.end_on).getTime();
      if (b >= t0 - 864e5 * 3 && a <= t1 + 864e5 * 3) { t0 = Math.min(t0, a); t1 = Math.max(t1, b); }
    });
    if (t1 === t0) { t0 -= 864e5 * 7; t1 += 864e5 * 7; }
    var vals = pts.map(function (p) { return p.n; });
    var vmin = Math.min.apply(null, vals), vmax = Math.max.apply(null, vals);
    var pad = Math.max(1, (vmax - vmin) * 0.15);
    var raw = (vmax - vmin + 2 * pad) / 4;
    var nice = [1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200].filter(function (s) { return s >= raw; })[0] || 250;
    var y0 = Math.max(0, Math.floor((vmin - pad) / nice) * nice), y1 = Math.ceil((vmax + pad) / nice) * nice;
    if (y1 === y0) y1 = y0 + nice;
    function x(t) { return L + (t - t0) / (t1 - t0) * (W - L - R); }
    function y(v) { return T + (1 - (v - y0) / (y1 - y0)) * (H - T - B); }
    var ticks = [];
    for (var tv = y0; tv <= y1 + 1e-9; tv += nice) ticks.push(tv);
    var best = maxOf(pts);
    var bands = programs.map(function (p) {
      var a = C.asDate(p.start_on).getTime(), b = C.asDate(p.end_on).getTime();
      if (b < t0 || a > t1) return "";
      var xa = Math.max(L, x(a)), xb = Math.min(W - R, x(b));
      return '<rect x="' + xa + '" y="' + T + '" width="' + Math.max(0, xb - xa) + '" height="' + (H - T - B) + '" fill="#e7eee3" opacity=".7"/>' +
        '<text x="' + (xa + 6) + '" y="' + (T - 8) + '" font-size="11" fill="#5d6b5a">' + esc(p.title) + "</text>";
    }).join("");
    var path = pts.map(function (p, i) { return (i ? "L" : "M") + x(C.asDate(p.date).getTime()).toFixed(1) + " " + y(p.n).toFixed(1); }).join(" ");
    var dots = pts.map(function (p) {
      var cx = x(C.asDate(p.date).getTime()), cy = y(p.n);
      return '<circle cx="' + cx + '" cy="' + cy + '" r="4" fill="#2C4A27" stroke="#f7f4ee" stroke-width="2"/>';
    }).join("");
    var bx = x(C.asDate(best.date).getTime()), by = y(best.n);
    var xlabels = [t0, (t0 + t1) / 2, t1].map(function (t, i) {
      return '<text x="' + x(t) + '" y="' + (H - 14) + '" font-size="11" fill="#5d6b5a" text-anchor="' + (["start", "middle", "end"][i]) + '">' +
        esc(C.fmtDate(new Date(t))) + "</text>";
    }).join("");
    body.innerHTML = '<div class="toolbar"><span class="muted small">' + pts.length + " logged sessions · best <b>" + esc(best.v) + " " + esc(s.unit) +
      '</b> on ' + esc(C.fmtDate(best.date)) + '</span><span class="sp" style="flex:1"></span><div class="seg"><button type="button" class="on" data-m="chart" data-tip="Show as a chart">Chart</button><button type="button" data-m="table" data-tip="Show as a table">Table</button></div></div>' +
      '<div class="chart" id="chartbox"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Load over time for ' + esc(title) + '">' + bands +
      ticks.map(function (v) {
        return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#e2ddd1" stroke-width="1"/>' +
          '<text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" font-size="11" fill="#5d6b5a" text-anchor="end">' + (Math.round(v * 10) / 10) + "</text>";
      }).join("") +
      '<text x="' + (L - 8) + '" y="' + (T - 8) + '" font-size="11" fill="#5d6b5a" text-anchor="end">' + esc(s.unit) + "</text>" +
      '<path d="' + path + '" fill="none" stroke="#2C4A27" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' + dots +
      '<circle cx="' + bx + '" cy="' + by + '" r="8" fill="none" stroke="#FAAF58" stroke-width="2.5"/>' +
      '<text x="' + bx + '" y="' + (by - 13) + '" font-size="12" font-weight="700" fill="#181F17" text-anchor="middle">Best ' + esc(best.v) + "</text>" +
      xlabels + '<line id="xh" y1="' + T + '" y2="' + (H - B) + '" stroke="#5d6b5a" stroke-dasharray="3 3" visibility="hidden"/>' +
      '<rect id="hit" x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (H - T - B) + '" fill="transparent"/></svg>' +
      '<div class="tip" hidden></div></div>' +
      '<div id="tablebox" hidden><table class="list"><thead><tr><th>Date</th><th>Load</th><th>Program</th></tr></thead><tbody>' +
      pts.slice().reverse().map(function (p) {
        var pr = programs.filter(function (q) { return p.date >= q.start_on && p.date < q.end_on; })[0];
        return "<tr><td>" + esc(C.fmtDate(p.date)) + "</td><td><b>" + esc(p.v) + " " + esc(s.unit) + "</b>" + (p === best ? " · best" : "") +
          '</td><td class="muted small">' + esc(pr ? pr.title : "") + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    var svg = body.querySelector("svg"), tip = body.querySelector(".tip"), xh = body.querySelector("#xh");
    body.querySelector("#hit").addEventListener("mousemove", function (e) {
      var r = svg.getBoundingClientRect();
      var sx = (e.clientX - r.left) / r.width * W;
      var near = null, dist = 1e9;
      pts.forEach(function (p) {
        var d = Math.abs(x(C.asDate(p.date).getTime()) - sx);
        if (d < dist) { dist = d; near = p; }
      });
      var px = x(C.asDate(near.date).getTime());
      xh.setAttribute("x1", px); xh.setAttribute("x2", px); xh.setAttribute("visibility", "visible");
      tip.hidden = false;
      tip.style.left = (px / W * r.width) + "px";
      tip.style.top = (y(near.n) / H * r.height) + "px";
      tip.innerHTML = "<b>" + esc(near.v) + " " + esc(s.unit) + "</b> · " + esc(C.fmtDate(near.date));
    });
    body.querySelector("#hit").addEventListener("mouseleave", function () { tip.hidden = true; xh.setAttribute("visibility", "hidden"); });
    Array.prototype.forEach.call(body.querySelectorAll(".seg button"), function (b) {
      b.addEventListener("click", function () {
        Array.prototype.forEach.call(body.querySelectorAll(".seg button"), function (o) { o.classList.toggle("on", o === b); });
        body.querySelector("#chartbox").hidden = b.dataset.m !== "chart";
        body.querySelector("#tablebox").hidden = b.dataset.m !== "table";
      });
    });
  }

  /* ───────── photos ───────── */

  var photoCache = {};
  function photoUrl(p) {
    if (!photoCache[p.id]) {
      photoCache[p.id] = C.call("trainer_photo_get", { p_handle: handle, p_photo: p.id })
        .then(function (cipher) { return C.decryptBlob(cipher, p.mime); })
        .then(function (blob) { return URL.createObjectURL(blob); });
    }
    return photoCache[p.id];
  }

  function viewPhotos(box) {
    box.innerHTML = '<p class="loading">Loading photos…</p>';
    C.call("trainer_photos", { p_handle: handle }).then(function (list) {
      if (!list.length) { box.innerHTML = '<h2>Photos</h2><p class="empty">No photos shared with you yet.</p>'; return; }
      var byDate = {};
      list.forEach(function (p) { (byDate[p.taken_on] = byDate[p.taken_on] || { weight: p.weight, tags: {} }).tags[p.tag] = p; });
      var dates = Object.keys(byDate).sort().reverse();
      var TAGS = ["front", "back", "left", "right"];
      var pos = "front";
      box.innerHTML = '<h2>Photos <span class="muted">· tick up to 3 dates, pick a position, compare</span></h2>' +
        '<table class="list gal"><thead><tr><th></th><th style="text-align:left">Date · weight</th><th>Front</th><th>Back</th><th>Left</th><th>Right</th></tr></thead><tbody>' +
        dates.map(function (d) {
          var row = byDate[d];
          return '<tr><td><input type="checkbox" data-d="' + esc(d) + '" aria-label="Select ' + esc(d) + '"></td><td class="d"><b>' + esc(C.fmtDate(d)) + "</b><br>" +
            '<span class="muted small">' + esc(row.weight || "") + "</span></td>" +
            TAGS.map(function (t) { return "<td>" + (row.tags[t] ? '<img class="thumb" data-id="' + esc(row.tags[t].id) + '" alt="' + t + " " + esc(d) + '">' : '<span class="muted">—</span>') + "</td>"; }).join("") + "</tr>";
        }).join("") + '</tbody></table><div class="compare" id="compare"></div>' +
        '<div class="dock"><div class="toolbar"><div class="seg" id="pos">' + TAGS.map(function (t) {
          return '<button type="button" data-t="' + t + '" data-tip="Compare the ' + t + ' photos"' + (t === pos ? ' class="on"' : "") + ">" +
            t.charAt(0).toUpperCase() + t.slice(1) + "</button>";
        }).join("") + '</div><button class="btn" type="button" id="cmp" disabled data-tip="Show the ticked dates side by side">Compare</button>' +
        '<span class="muted small" id="sel">0 of 3 selected</span></div></div>';
      var all = {};
      list.forEach(function (p) { all[p.id] = p; });
      Array.prototype.forEach.call(box.querySelectorAll("img.thumb"), function (img) {
        photoUrl(all[img.dataset.id]).then(function (u) { img.src = u; });
        img.addEventListener("click", function () { window.open(img.src, "_blank", "noopener"); });
      });
      var checks = box.querySelectorAll("input[data-d]");
      var cmp = box.querySelector("#cmp");
      function picked() { return Array.prototype.filter.call(checks, function (c) { return c.checked; }).map(function (c) { return c.dataset.d; }); }
      function sync() {
        var n = picked().length;
        Array.prototype.forEach.call(checks, function (c) { c.disabled = !c.checked && n >= 3; });
        cmp.disabled = n < 2;
        box.querySelector("#sel").textContent = n + " of 3 selected";
      }
      Array.prototype.forEach.call(checks, function (c) { c.addEventListener("change", sync); });
      function compare() {
        var out = box.querySelector("#compare");
        var ds = picked().sort();
        out.innerHTML = ds.map(function (d) {
          var p = byDate[d].tags[pos];
          return "<figure>" + (p ? '<img data-id="' + esc(p.id) + '" alt="' + esc(pos + " " + d) + '">' : '<p class="muted">No ' + esc(pos) + " photo</p>") +
            "<figcaption>" + esc(C.fmtDate(d)) + ' <span class="muted small">· ' + esc(byDate[d].weight || "") + "</span></figcaption></figure>";
        }).join("");
        Array.prototype.forEach.call(out.querySelectorAll("img"), function (img) {
          img.addEventListener("load", toBottom);
          photoUrl(all[img.dataset.id]).then(function (u) { img.src = u; });
        });
      }
      function toBottom() {
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" });
      }
      cmp.addEventListener("click", function () { compare(); toBottom(); });
      Array.prototype.forEach.call(box.querySelectorAll("#pos button"), function (b) {
        b.addEventListener("click", function () {
          pos = b.dataset.t;
          Array.prototype.forEach.call(box.querySelectorAll("#pos button"), function (o) { o.classList.toggle("on", o === b); });
          if (box.querySelector("#compare").innerHTML) compare();
        });
      });
    }, function () { box.innerHTML = '<p class="empty">Could not load photos.</p>'; });
  }

  /* ───────── review & submit ───────── */

  function viewReview(box) {
    var prog = S.current;
    var canEdit = editable(prog);
    var progDrafts = drafts().filter(function (c) { return prog && c.program_id === prog.id; });
    var sent = S.comments.filter(function (c) { return c.status !== "draft" && c.target_kind !== "intake"; });
    var KIND = { day: "Muscle groups", sets_reps: "Sets / reps", exercise: "Exercise", video: "Video link", program: "Whole program" };
    function list(rows) {
      return rows.map(function (c) { return '<div style="margin-bottom:.5rem"><b class="small">' + esc(KIND[c.target_kind] || c.target_kind) + " · " + esc(c.target_label) + "</b>" + commentHtml(c) + "</div>"; }).join("");
    }
    var actions = "";
    if (prog && prog.status === "pending") {
      actions = '<textarea class="big" id="note" placeholder="Optional message for MemtoFit"></textarea><div class="btnrow">' +
        '<button class="btn alt big" type="button" id="changes" data-tip="Send your drafts. MemtoFit makes a new version for you to check"' + (progDrafts.length ? "" : " disabled") + ">Submit changes (" + progDrafts.length + ")</button>" +
        '<button class="btn big" type="button" id="confirm" data-tip="Approve this plan. MemtoFit publishes it to the student"' + (prog.confirmed_at ? " disabled" : "") + ">" + (prog.confirmed_at ? "Confirmed ✓" : "Confirm plan") + "</button></div>" +
        (prog.confirmed_at ? '<p class="muted small">You confirmed this plan on ' + esc(C.fmtDate(prog.confirmed_at)) + ". MemtoFit publishes it next.</p>" : "") +
        (progDrafts.length ? '<p class="muted small">Confirming with drafts open leaves those drafts unsent.</p>' : "");
    } else if (canEdit) {
      actions = '<textarea class="big" id="note" placeholder="Optional message for MemtoFit"></textarea><div class="btnrow">' +
        '<button class="btn alt big" type="button" id="changes" data-tip="Send your drafts. MemtoFit makes a new version for you to check"' + (progDrafts.length ? "" : " disabled") + ">Submit changes (" + progDrafts.length + ")</button></div>";
    } else if (S.status === "changes") {
      actions = '<p class="callout info2">Waiting for the new version. You will see it here as pending.</p>';
    } else {
      actions = '<p class="muted">Comments open when a program is pending, or in its first week when the student leaves feedback.</p>';
    }
    box.innerHTML = '<h2>Review & submit</h2><div class="cols2"><div class="sumsec"><h3>Drafts on the current program</h3>' +
      (progDrafts.length ? list(progDrafts) : '<p class="muted small">No drafts. Add comments from Current program.</p>') + actions + "</div>" +
      '<div class="sumsec"><h3>Sent earlier</h3>' + (sent.length ? list(sent) : '<p class="muted small">Nothing sent yet.</p>') + "</div></div>";
    bindForms(box, function () { viewReview(box); updateCount(); });
    function submit(kind, btn) {
      btn.disabled = true;
      C.call("trainer_submit", { p_handle: handle, p_program: prog.id, p_kind: kind, p_note: (box.querySelector("#note") || {}).value || "" })
        .then(function () { current = null; refresh("review"); }, function () { btn.disabled = false; alert("Could not send."); });
    }
    var ch = box.querySelector("#changes");
    if (ch) ch.addEventListener("click", function () { submit("changes", ch); });
    var cf = box.querySelector("#confirm");
    if (cf) cf.addEventListener("click", function () {
      if (progDrafts.length && !confirm("You have " + progDrafts.length + " unsent draft(s). Confirm the plan anyway?")) return;
      submit("confirm", cf);
    });
  }

  /* ───────── voice note to the student ───────── */

  function viewVoice(box) {
    var LABEL = { draft: "Waiting for transcript", promoted: "Sent to the student", rejected: "Not sent" };
    box.innerHTML = '<h2>Voice note to ' + esc(S.name) + '</h2><div class="cols2"><div class="sumsec"><h3>New voice note</h3>' +
      '<p class="muted small">Up to 1 minute. MemtoFit adds an English transcript, then the student hears it in their program.</p>' +
      '<div class="btnrow"><button class="btn" type="button" id="rec" data-tip="Record up to 1 minute from your microphone">● Record</button><span class="rec" id="recstate" hidden><span class="dot"></span><span id="secs">0</span>s</span>' +
      '<label class="btn ghost" style="cursor:pointer" data-tip="Choose an audio file instead">Upload file<input type="file" id="file" accept="audio/*" hidden></label></div>' +
      '<div id="preview" style="margin-top:.8rem"></div></div>' +
      '<div class="sumsec"><h3>Earlier notes</h3>' + (S.voice.length ? '<ul class="voice-list">' + S.voice.map(function (v) {
        return "<li><b>" + esc(C.fmtDate(v.created_at)) + "</b> · " + esc(v.duration_s || "?") + "s · " + esc(LABEL[v.status] || v.status) +
          (v.transcript ? '<br><span class="muted small">“' + esc(v.transcript) + "”</span>" : "") + "</li>";
      }).join("") + "</ul>" : '<p class="muted small">None yet.</p>') + "</div></div>";
    var recBtn = box.querySelector("#rec"), state = box.querySelector("#recstate"), secs = box.querySelector("#secs");
    var preview = box.querySelector("#preview");
    var recorder = null, timer = null, started = 0;

    function ready(blob, mime, duration) {
      if (blob.size > 300000) { preview.innerHTML = '<p class="callout">That file is too large (max about 300 KB, 1 minute).</p>'; return; }
      var url = URL.createObjectURL(blob);
      preview.innerHTML = '<audio controls src="' + url + '" style="width:100%"></audio><div class="btnrow"><button class="btn alt" type="button" id="send" data-tip="MemtoFit adds an English transcript, then the student hears it">Send for transcript</button>' +
        '<span class="muted small">' + Math.round(blob.size / 1024) + " KB · " + (duration ? duration + "s" : "") + "</span></div>";
      preview.querySelector("#send").addEventListener("click", function () {
        var btn = this;
        btn.disabled = true;
        var reader = new FileReader();
        reader.onload = function () {
          var b64 = String(reader.result).split(",")[1] || "";
          C.call("trainer_voice_draft_put", { p_handle: handle, p_audio: b64, p_mime: mime, p_duration: duration || null })
            .then(function () { refresh("voice"); }, function () { btn.disabled = false; alert("Could not send this audio."); });
        };
        reader.readAsDataURL(blob);
      });
    }

    recBtn.addEventListener("click", function () {
      if (recorder && recorder.state === "recording") { recorder.stop(); return; }
      if (!navigator.mediaDevices || !window.MediaRecorder) { alert("Recording is not supported in this browser. Upload a file instead."); return; }
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        var type = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
        recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 });
        var chunks = [];
        recorder.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
        recorder.onstop = function () {
          clearInterval(timer);
          stream.getTracks().forEach(function (t) { t.stop(); });
          state.hidden = true;
          recBtn.textContent = "● Record again";
          var mime = (recorder.mimeType || "audio/webm").split(";")[0];
          ready(new Blob(chunks, { type: mime }), mime, Math.round((Date.now() - started) / 100) / 10);
        };
        recorder.start();
        started = Date.now();
        state.hidden = false;
        recBtn.textContent = "■ Stop";
        timer = setInterval(function () {
          var s = Math.floor((Date.now() - started) / 1000);
          secs.textContent = s;
          if (s >= 60) recorder.stop();
        }, 250);
      }, function () { alert("Microphone permission was not given."); });
    });

    box.querySelector("#file").addEventListener("change", function () {
      var f = this.files && this.files[0];
      if (!f) return;
      var mime = (f.type || "audio/mpeg").split(";")[0];
      var probe = document.createElement("audio");
      probe.preload = "metadata";
      probe.onloadedmetadata = function () { ready(f, mime, isFinite(probe.duration) ? Math.round(probe.duration * 10) / 10 : null); };
      probe.onerror = function () { ready(f, mime, null); };
      probe.src = URL.createObjectURL(f);
    });
  }

  /* ───────── start ───────── */

  C.start().then(function () {
    document.getElementById("home").href = C.link("coach.html");
    document.getElementById("back").href = C.link("coach.html") + "#students";
    if (!/^[0-9a-f-]{36}$/i.test(handle)) { app.innerHTML = '<p class="empty">Open a student from your list.</p>'; return; }
    return C.call("trainer_student", { p_handle: handle }).then(function (data) {
      S = data;
      if (!location.hash) location.hash = S.status === "intake" ? "intake" : S.status === "pending" || S.status === "review" ? "program" : "program";
      render();
      window.addEventListener("hashchange", route);
    }, function () { app.innerHTML = '<p class="empty">This student is not assigned to you.</p>'; });
  }, function (err) {
    if (err && err.message === "no-link") app.innerHTML = '<p class="empty">Open the trainer link you were sent.</p>';
  });
})();
