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
  var noteReads = null;    // day key -> when this trainer last saw that student note (null: backend has no read marks)
  var noteMarked = {};     // day keys already marked as seen on this visit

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
    if (!program || C.viewOnly()) return false;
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
          alert(err && err.denied ? "We couldn’t save this comment. Use a YouTube link and add comment text, then try again." : "We couldn’t connect. Your draft is still here. Check your connection and try again.");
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
    ["intake", "icon-intake-summary.svg", "Intake summary", "Their latest answers, with your notes"],
    ["intakes", "icon-intake-archive.svg", "Intake archive", "Every intake they sent, newest first"],
    ["program", "icon-current-program.svg", "Current program", "This program, loads and comments"],
    ["programs", "icon-program-archive.svg", "Program archive", "Earlier programs, read-only"],
    ["photos", "icon-photos.svg", "Photos", "Progress photos: pick dates and compare"],
    ["review", "icon-review-submit.svg", "Review & submit", "Send your comments or approve the program"],
    ["voice", "icon-voice-note.svg", "Voice notes", "Voice notes the student hears, with an English transcript you check"]
  ];

  function drafts() { return S.comments.filter(function (c) { return c.status === "draft"; }); }

  function header() {
    var cur = S.current;
    var p = cur ? C.progress(cur.start_on, cur.weeks, cur.end_on) : C.progress(null, 0);
    var msg = {
      intake: S.screening ? "New intake. MemtoFit is checking it first; you can review it once it’s ready."
        : S.intake_open && nextCycle() ? "New cycle. In Intake summary, read how the last cycle went, steer the next program (split, focus, what to avoid), then send it to MemtoFit. The student never sees your choices."
        : S.intake_open ? "New intake. Read it, add your notes and questions in Intake summary, then send them to MemtoFit. The student never sees your notes."
        : S.intake_moved_on ? "MemtoFit went ahead with this request without your intake review. The program is being prepared, and you will still approve it before the student sees it."
        : "Your intake review was sent. MemtoFit checks the questions and prepares the program.",
      pending: "The AI plan is ready. Comment on anything, then submit changes or approve it for publishing.",
      changes: "Your comments were sent. MemtoFit applies them and publishes the new version for the student. It shows here when it\u2019s published.",
      review: "First week, and the student left feedback. You can comment and submit changes."
    }[S.status];
    var d = drafts().length;
    // Workout notes on a published program after week 1: extra attention (plan D12).
    var open = Object.keys(S.notes || {}).filter(function (k) {
      var n = S.notes[k];
      return String(n && typeof n === "object" ? n.v || "" : n || "").trim();
    }).length;
    var start = cur && cur.start_on ? C.asDate(cur.start_on) : null;
    var afterWeek1 = cur && cur.status === "published" && start && (Date.now() - start.getTime()) / 86400000 >= 7;
    var attention = open && afterWeek1 ? '<p class="callout attn"><b>' + open + " workout note" + (open > 1 ? "s" : "") +
      "</b> after the first week need" + (open > 1 ? "" : "s") + ' your attention. <a href="#program">Read them in Current program</a>, ' +
      'and <a href="#voice">reply with a voice note</a> if they need you.</p>' : "";
    var left = cur ? C.cycleDue(S.status, cur.end_on) : null;
    var dueBox = left == null ? "" : '<p class="callout attn"><b>New program due.</b> ' + esc(S.name) + "’s program " +
      esc(C.dueText(left, cur.end_on)) + ". Check in with them: " +
      '<a href="#voice">send a voice note</a> about how the cycle went and ask them to tap <b>Request a new program</b> on their home page. ' +
      "MemtoFit does not send them a reminder; this one is yours.</p>";
    return '<section class="shead"><div><h1>' + esc(S.name) + " " + C.badge(S.status) + "</h1>" +
      '<p class="meta">' + (cur ? esc(cur.title) + " · " + esc(C.fmtDate(cur.start_on)) + " – " + esc(C.fmtDate(cur.end_on)) + " · " : "") +
      "with you since " + esc(C.fmtDate(S.since)) + "</p></div>" + C.bar(p) + "</section>" +
      (msg ? '<p class="callout' + (S.status === "changes" ? " info2" : "") + '">' + esc(msg) + "</p>" : "") + attention + dueBox +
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

  /* Intake review (plan docs/intake-questions-plan.md): MemtoFit screens a new intake first (personal details
     removed, questions proposed), then the trainer reads it, adds notes, keeps/rewords/removes optional questions,
     adds their own and sends everything to MemtoFit, which approves the questions before the student sees them. */
  var QKIND = { text: "Written answer", rating: "1–4 rating buttons" };

  function questionHtml(q, open) {
    var src = q.mine ? "Your question" : q.source === "ai" ? "AI suggestion" : "MemtoFit";
    var state = q.status === "sent" ? (q.answer ? "Answered" : "Sent to the student")
      : q.status === "removed" ? "Removed" : q.status === "draft" ? "Draft" : open ? "Will be sent" : "Waiting for MemtoFit";
    var editable = open && !q.required && q.status !== "sent" && q.status !== "removed";
    return '<div class="cm q-' + esc(q.status) + (q.status === "draft" ? " draft" : "") + '" data-q="' + esc(q.id) + '">' +
      '<div class="h"><span class="st">' + esc(state) + "</span><span>" + esc(src) +
      (q.required ? ' · <b data-tip="A safety question MemtoFit needs before building the program. It can’t be changed or removed">required</b>' : "") +
      (q.reworded ? " · reworded" : "") + " · " + esc(QKIND[q.kind] || q.kind) + "</span></div>" +
      (q.status === "removed" ? "<s>" + esc(q.prompt) + "</s>" : esc(q.prompt)) +
      (q.reason && q.source !== "trainer" ? '<div class="small muted">Why: ' + esc(q.reason) + "</div>" : "") +
      (q.effect ? '<div class="small muted" data-tip="Only MemtoFit reads this, with the student’s answer. The student never sees it">How this affects the program: ' +
        esc(q.effect) + "</div>" : "") +
      (q.answer ? '<div class="small"><b>Answer:</b> ' + esc(q.answer) + "</div>" : "") +
      (editable ? ' <button class="x" type="button" data-qedit="' + esc(q.id) + '">edit</button> <button class="x" type="button" data-qdel="' +
        esc(q.id) + '">' + (q.status === "draft" ? "delete" : "remove") + "</button>" : "") +
      (open && q.status === "removed" ? ' <button class="x" type="button" data-qback="' + esc(q.id) + '">bring back</button>' : "") +
      "</div>";
  }

  function questionForm(q) {
    return '<form class="qform cform"' + (q ? ' data-id="' + esc(q.id) + '"' : "") + '>' +
      '<textarea name="prompt" maxlength="1000" required placeholder="e.g. What do you usually eat on training days?">' + esc(q ? q.prompt : "") + "</textarea>" +
      '<div class="row"><label><input type="radio" name="kind" value="text"' + (!q || q.kind !== "rating" ? " checked" : "") + "> Written answer</label>" +
      '<label data-tip="The student picks 1, 2, 3 or 4 (like the injury ratings on the intake form)"><input type="radio" name="kind" value="rating"' +
      (q && q.kind === "rating" ? " checked" : "") + "> 1–4 rating</label></div>" +
      '<label class="small" style="display:block;margin:.4rem 0 .2rem"><b>How this affects the program</b> <span class="muted">(optional · only MemtoFit sees this, not the student)</span></label>' +
      '<textarea name="effect" maxlength="500" rows="2" placeholder="e.g. If yes, add one short CrossFit-style finisher a week. If no, keep conditioning out.">' +
      esc(q && q.effect ? q.effect : "") + "</textarea>" +
      '<div class="row"><button class="btn" type="submit">Save</button><button class="btn ghost" type="button" data-cancel>Cancel</button></div></form>';
  }

  /* Next cycle (plan docs/next-cycle-steering-plan.md): the first program is built by the AI from the student's
     answers. When a new intake follows an earlier program, the trainer reads a short summary of the last cycle and
     steers the next one with a few fixed choices. They are intake comments (target_ref "steer:…"), so the AI reads
     them like any trainer input: safety, injuries, equipment and session time still win. */
  var STEER_SPLIT = [
    ["", "Let MemtoFit decide", "The AI picks the split from the student’s days per week, goals and feedback"],
    ["Keep the current split", "Keep the current split", "Same day structure as the last program. Exercises and volume still progress"],
    ["Full body", "Full body", "Every session trains the whole body. Suits 2–3 days a week, or when recovery between days was poor"],
    ["Upper / lower", "Upper / lower", "Upper-body and lower-body days take turns. Suits 4 days a week best"],
    ["Push / pull / legs", "Push / pull / legs", "Pushing, pulling and leg days. Suits 3 or 6 days a week best"]
  ];
  var STEER = [
    { ref: "steer:split", label: "Split" }, { ref: "steer:split_note", label: "Split details" },
    { ref: "steer:focus", label: "Main focus" },
    { ref: "steer:avoid", label: "Avoid or watch" }, { ref: "steer:note", label: "Anything else" }
  ];
  var cycleCache = {};

  function isSteer(c) { return c.target_kind === "intake" && /^steer:/.test(c.target_ref || ""); }
  function nextCycle() {
    return (S.programs || []).some(function (p) { return p.status === "published" || p.status === "archived"; });
  }

  function steerDraft(ref) {
    return S.comments.filter(function (c) { return isSteer(c) && c.target_ref === ref && c.status === "draft"; })[0];
  }

  function steerValue(ref) { var c = steerDraft(ref); return c ? c.body : ""; }

  function radios(name, list, cur) {
    return '<div class="steer-opts" role="radiogroup">' + list.map(function (o) {
      return '<label class="steer-opt" data-tip="' + esc(o[2]) + '"><input type="radio" name="' + name + '" value="' + esc(o[0]) + '"' +
        (o[0] === cur ? " checked" : "") + "> " + esc(o[1]) + "</label>";
    }).join("") + "</div>";
  }

  function cycleSummaryHtml() {
    var c = cycleCache[handle];
    if (c === undefined) return '<p class="muted small">Loading the summary of the last cycle…</p>';
    if (!c || !c.length) return '<p class="muted small">MemtoFit hasn’t added a summary of the last cycle for this intake.</p>';
    return '<div class="cycle-sum"><div class="small muted">Written by MemtoFit · ' + esc(C.fmtDate(c[0].updated_at)) + "</div>" +
      esc(c[0].body).replace(/\n/g, "<br>") + "</div>";
  }

  function steerHtml(open) {
    var head = '<h3>Next cycle: steer the new program <span class="muted" style="text-transform:none;letter-spacing:0">· only MemtoFit sees this, never the student</span></h3>' +
      '<p class="small">The AI builds the next program from the student’s answers, their feedback and your choices here. ' +
      'Safety, injuries, equipment and session time always come first. If a choice doesn’t fit, MemtoFit tells you why.</p>' +
      '<div class="steer-sec"><b data-tip="What happened in the last program: what changed after the student’s notes, how loads moved, what is still open">Last cycle in short</b>' +
      '<div class="cycle-slot">' + cycleSummaryHtml() + "</div></div>";
    if (!open) {
      var sent = S.comments.filter(isSteer);
      return '<div class="sumsec steer" id="steer" style="margin-bottom:1rem">' + head +
        (sent.length ? sent.map(function (c) {
          return '<div class="cm ' + esc(c.status) + '"><div class="h"><span class="st">' + esc(STATUS_TXT[c.status] || c.status) +
            "</span><span>" + esc(c.target_label) + "</span></div>" + esc(c.body) +
            (c.reason ? '<div class="small muted">Reason: ' + esc(c.reason) + "</div>" : "") + "</div>";
        }).join("") : '<p class="muted small">You left every choice to MemtoFit.</p>') + "</div>";
    }
    return '<div class="sumsec steer" id="steer" style="margin-bottom:1rem">' + head +
      '<form class="steer-form">' +
      '<div class="steer-sec"><b data-tip="How the training days are divided. Days per week and session length stay as the student set them">Split</b>' +
      radios("split", STEER_SPLIT, steerValue("steer:split")) +
      '<input type="text" name="split_note" aria-label="Split details" maxlength="200" data-tip="Optional. Add detail to the split you picked, or describe your own" ' +
      'placeholder="Optional detail, e.g. full body Mon and Fri, upper / lower in between" value="' + esc(steerValue("steer:split_note")) + '"></div>' +
      '<div class="steer-sec"><label><b data-tip="What the next program should lean towards, in your words. Examples: strength on squat and bench · more glute and shoulder work · fat loss with short conditioning finishers · better posture and core. The student’s own goal stays in view">Main focus</b>' +
      '<input type="text" name="focus" aria-label="Main focus" maxlength="200" placeholder="e.g. strength on squat and bench; more glute and shoulder work" value="' + esc(steerValue("steer:focus")) + '"></label>' +
      '<div class="small muted">Leave it empty to keep the student’s own main goal.</div></div>' +
      '<div class="steer-sec"><label><b data-tip="An exercise, movement or body part to leave out or treat with care. Injuries the student rated are always handled already">Avoid or watch</b>' +
      '<input type="text" name="avoid" aria-label="Avoid or watch" maxlength="200" placeholder="e.g. no barbell back squat this cycle" value="' + esc(steerValue("steer:avoid")) + '"></label></div>' +
      '<div class="steer-sec"><label><b data-tip="A short note for the AI, e.g. what you saw in the student’s feedback. Up to 500 characters">Anything else</b>' +
      '<textarea name="note" aria-label="Anything else" maxlength="500" placeholder="e.g. Recovery between push and pull days was poor; she prefers shorter sessions.">' + esc(steerValue("steer:note")) + "</textarea></label></div>" +
      '<div class="row"><button class="btn" type="submit" data-tip="Keep your choices as a draft. Nothing is sent until you press Send to MemtoFit">Save choices</button>' +
      '<span class="muted small steer-saved" aria-live="polite"></span></div></form></div>';
  }

  function steerWanted(f) {
    var pick = function (n) { var r = f.querySelector("input[name=" + n + "]:checked"); return r ? r.value : ""; };
    return {
      "steer:split": pick("split"),
      "steer:split_note": f.querySelector("input[name=split_note]").value.trim(),
      "steer:focus": f.querySelector("input[name=focus]").value.trim(),
      "steer:avoid": f.querySelector("input[name=avoid]").value.trim(),
      "steer:note": f.querySelector("textarea[name=note]").value.trim()
    };
  }

  // Save the steering form as intake comment drafts: one per field, deleted when set back to "Let MemtoFit decide"/empty.
  function saveSteer(f) {
    var want = steerWanted(f);
    return STEER.reduce(function (chain, s) {
      return chain.then(function () {
        var old = steerDraft(s.ref), body = want[s.ref];
        if (old && old.body === body) return;
        if (!body) {
          if (!old) return;
          return C.call("trainer_comment_delete", { p_handle: handle, p_id: old.id }).then(function () {
            S.comments = S.comments.filter(function (c) { return c.id !== old.id; });
          });
        }
        var payload = { target_kind: "intake", target_ref: s.ref, target_label: s.label, body: body, learn_scope: "none" };
        if (old) payload.id = old.id;
        return C.call("trainer_comment_put", { p_handle: handle, p_comment: payload }).then(function (row) {
          row.reason = null; row.submitted_at = null;
          S.comments = S.comments.filter(function (c) { return c.id !== row.id; }).concat([row]);
        });
      });
    }, Promise.resolve());
  }

  function bindSteer(box) {
    var f = box.querySelector("form.steer-form");
    if (!f) return;
    var msg = f.querySelector(".steer-saved");
    f.addEventListener("input", function () { msg.textContent = "Not saved yet"; });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = f.querySelector("button[type=submit]");
      btn.disabled = true;
      saveSteer(f).then(function () { btn.disabled = false; msg.textContent = "Saved as a draft"; },
        function () { btn.disabled = false; msg.textContent = ""; alert("We couldn’t save your choices. Check your connection and try again."); });
    });
  }

  function loadCycle(box) {
    if (cycleCache[handle] !== undefined) return;
    C.call("trainer_cycle_summaries", { p_handle: handle }).then(function (rows) { cycleCache[handle] = rows || []; },
      function () { cycleCache[handle] = null; }).then(function () {
      var host = box.querySelector("#steer .cycle-slot");
      if (host) host.innerHTML = cycleSummaryHtml();
    });
  }

  /* "Let my trainer decide" (admin decision 2026-12-26): the training profile lets the student leave Main goal,
     Nutrition phase and Priority muscles to their trainer. For each one the student left, the trainer's intake review
     shows a required pick with the same options the student had, plus an optional note to fill any gap. They are
     intake comment drafts (target_ref "pick:goal", "pick:nutrition", "pick:muscles", "pick:note"), on the first
     program and every later one. Send to MemtoFit (and trainer_submit) refuses while a required pick is missing.
     Goal and nutrition follow the same fit table as the student's form (goal-fit.js). */
  var FIT = window.MemtoFitGoalFit;
  var DECIDE = /^\s*(Let my trainer decide|Not sure)\b/;
  var PICK_GOALS = [
    ["Build muscle", "Add muscle size. Needs enough food and hard sets"],
    ["Strength", "Lift heavier. Fewer reps, more rest"],
    ["Fat loss", "Keep muscle while losing fat. Food does most of the fat loss"],
    ["Build muscle and lose fat", "Do both slowly. Eat roughly enough to keep weight stable"],
    ["General fitness", "Feel better, move well, and stay consistent"]
  ];
  var PICK_PHASES = [
    ["Bulk", "Eat a little more than you burn. Fits building muscle best"],
    ["Cut", "Eat a little less than you burn. Fits fat loss best"],
    ["Maintain", "Eat roughly what you burn"]
  ];
  var PICK_MUSCLES = ["Chest", "Back", "Shoulders", "Arms", "Legs", "Glutes", "Core", "Calves", "Posture / upper back"];
  var PICKS = [
    { ref: "pick:goal", field: "Main goal", label: "Main goal (trainer’s pick)" },
    { ref: "pick:nutrition", field: "Nutrition phase", label: "Nutrition phase (trainer’s pick)" },
    { ref: "pick:muscles", field: "Muscles you want to prioritize", label: "Priority muscles (trainer’s pick)" },
    { ref: "pick:note", label: "Notes to fill any gap" }
  ];

  function isPick(c) { return c.target_kind === "intake" && /^pick:/.test(c.target_ref || ""); }
  function pickDraft(ref) {
    return S.comments.filter(function (c) { return isPick(c) && c.target_ref === ref && c.status === "draft"; })[0];
  }
  function pickValue(ref) { var c = pickDraft(ref); return c ? c.body : ""; }

  // Which picks this intake leaves to the trainer, and the student's own answers to the other two.
  function picksFor(snap) {
    var m = fieldMap(snap && snap.answers);
    var need = PICKS.filter(function (p) { return p.field && DECIDE.test(m[p.field] || ""); }).map(function (p) { return p.ref; });
    return { need: need, since: snap && snap.submitted_at, goal: DECIDE.test(m["Main goal"] || "") ? "" : (m["Main goal"] || ""),
      phase: DECIDE.test(m["Nutrition phase"] || "") ? "" : (m["Nutrition phase"] || "") };
  }

  function pickOk(ref, body) {
    if (ref === "pick:goal") return FIT.GOALS.indexOf(body) >= 0;
    if (ref === "pick:nutrition") return FIT.PHASES.indexOf(body) >= 0;
    if (ref === "pick:muscles") {
      if (body === "None") return true;
      var parts = body ? body.split(", ") : [];
      return parts.length >= 1 && parts.length <= 2 && parts.every(function (x) { return PICK_MUSCLES.indexOf(x) >= 0; });
    }
    return true;
  }

  function pickChips(type, name, list, cur) {
    return '<div class="steer-opts" role="' + (type === "radio" ? "radiogroup" : "group") + '">' + list.map(function (o) {
      var val = o[0], on = type === "radio" ? val === cur : cur.split(", ").indexOf(val) >= 0;
      return '<label class="steer-opt" data-tip="' + esc(o[1]) + '"><input type="' + type + '" name="' + name + '" value="' + esc(val) + '"' +
        (on ? " checked" : "") + "> " + esc(o[2] || val) + "</label>";
    }).join("") + "</div>";
  }

  var REQ = ' <span class="req-tag" data-tip="The student chose “Let my trainer decide”. You need to pick this before you send your review">required</span>';

  function picksHtml(info, open) {
    if (!info.need.length) return "";
    var head = '<h3>The student left these to you <span class="muted" style="text-transform:none;letter-spacing:0">· only MemtoFit sees this, never the student</span></h3>' +
      '<p class="small">On these questions the student chose “Let my trainer decide”. Pick each one before you send your review. ' +
      "Safety, injuries, equipment and session time always come first. If a pick doesn’t fit, MemtoFit tells you why.</p>";
    if (!open) {
      var sent = S.comments.filter(function (c) {   // this intake's picks only, not an earlier cycle's
        return isPick(c) && c.status !== "draft" && (!c.submitted_at || !info.since || c.submitted_at >= info.since);
      });
      return '<div class="sumsec steer picks" id="picks" style="margin-bottom:1rem">' + head +
        (sent.length ? sent.map(function (c) {
          return '<div class="cm ' + esc(c.status) + '"><div class="h"><span class="st">' + esc(STATUS_TXT[c.status] || c.status) +
            "</span><span>" + esc(c.target_label) + "</span></div>" + esc(c.body) +
            (c.reason ? '<div class="small muted">Reason: ' + esc(c.reason) + "</div>" : "") + "</div>";
        }).join("") : '<p class="muted small">No picks were sent for this intake.</p>') + "</div>";
    }
    var html = '<div class="sumsec steer picks" id="picks" style="margin-bottom:1rem">' + head + '<form class="pick-form">';
    if (info.need.indexOf("pick:goal") >= 0) {
      html += '<div class="steer-sec" data-pick="pick:goal"><b data-tip="What the program aims for. Strength, fat loss and general fitness are looked over by MemtoFit before the program is built">Main goal' + REQ + "</b>" +
        pickChips("radio", "pick_goal", PICK_GOALS, pickValue("pick:goal")) +
        (info.phase ? '<div class="small muted">The student’s nutrition phase: ' + esc(info.phase) + "</div>" : "") + "</div>";
    }
    if (info.need.indexOf("pick:nutrition") >= 0) {
      html += '<div class="steer-sec" data-pick="pick:nutrition"><b data-tip="How the student should eat this cycle. It doesn’t change the program; MemtoFit records it with the goal">Nutrition phase' + REQ + "</b>" +
        pickChips("radio", "pick_nut", PICK_PHASES, pickValue("pick:nutrition")) +
        (info.goal ? '<div class="small muted">The student’s main goal: ' + esc(info.goal) + "</div>" : "") + "</div>";
    }
    if (info.need.indexOf("pick:muscles") >= 0) {
      html += '<div class="steer-sec" data-pick="pick:muscles"><b data-tip="Up to 2 muscle groups get extra sets. The others are still trained enough to maintain">Priority muscles' + REQ + "</b>" +
        pickChips("checkbox", "pick_muscle", PICK_MUSCLES.map(function (m) { return [m, "Extra sets for " + m.toLowerCase()]; })
          .concat([["None", "No priority muscles: every muscle is trained enough to maintain", "None, keep it balanced"]]), pickValue("pick:muscles")) +
        '<div class="small muted">Pick up to 2, or None.</div></div>';
    }
    html += '<div class="steer-sec"><label><b data-tip="Optional. Anything the student’s answers leave open, e.g. why you picked this goal, or a target weight. Up to 500 characters">Additional notes</b>' +
      '<textarea name="pick_note" aria-label="Additional notes" maxlength="500" placeholder="Optional, e.g. Wants to drop about 4 kg before summer, so a cut for now.">' +
      esc(pickValue("pick:note")) + "</textarea></label></div>" +
      '<p class="callout attn pick-err" role="alert" hidden></p>' +
      '<div class="row"><button class="btn" type="submit" data-tip="Keep your picks as a draft. Nothing is sent until you press Send to MemtoFit">Save picks</button>' +
      '<span class="muted small pick-saved" aria-live="polite"></span></div></form></div>';
    return html;
  }

  function pickWanted(f) {
    var one = function (n) { var r = f.querySelector("input[name=" + n + "]:checked"); return r ? r.value : ""; };
    var muscles = Array.prototype.map.call(f.querySelectorAll("input[name=pick_muscle]:checked"), function (x) { return x.value; });
    var muscleOrder = PICK_MUSCLES.concat(["None"]);
    muscles.sort(function (a, b) { return muscleOrder.indexOf(a) - muscleOrder.indexOf(b); });
    return {
      "pick:goal": one("pick_goal"),
      "pick:nutrition": one("pick_nut"),
      "pick:muscles": muscles.join(", "),
      "pick:note": (f.querySelector("textarea[name=pick_note]") || { value: "" }).value.trim()
    };
  }

  // Missing required picks, by their question name.
  function picksMissing(info, f) {
    var want = f ? pickWanted(f) : null;
    return info.need.filter(function (ref) {
      var body = want ? want[ref] : pickValue(ref);
      return !body || !pickOk(ref, body);
    }).map(function (ref) { return { "pick:goal": "Main goal", "pick:nutrition": "Nutrition phase", "pick:muscles": "Priority muscles" }[ref]; });
  }

  // Live rules: goal and nutrition only offer pairs that fit; None and named muscles exclude each other, 2 at most.
  function pickFit(f, info, changed) {
    var goal = info.goal, phase = info.phase;
    var g = f.querySelector("input[name=pick_goal]:checked"), n = f.querySelector("input[name=pick_nut]:checked");
    if (g) goal = g.value;
    if (n) phase = n.value;
    function mark(name, offFor) {
      Array.prototype.forEach.call(f.querySelectorAll("input[name=" + name + "]"), function (x) {
        var text = offFor(x.value);
        var lab = x.closest("label");
        if (text && x.checked) x.checked = false;
        x.disabled = !!text;
        lab.classList.toggle("off", !!text);
        if (!lab.dataset.tipOn) lab.dataset.tipOn = lab.getAttribute("data-tip") || "";
        lab.setAttribute("data-tip", text || lab.dataset.tipOn);
      });
    }
    mark("pick_nut", function (v) { return FIT.GOALS.indexOf(goal) >= 0 ? FIT.offText(goal, goal, v) : ""; });
    mark("pick_goal", function (v) { return FIT.PHASES.indexOf(phase) >= 0 ? FIT.offText(phase, v, phase) : ""; });
    var boxes = f.querySelectorAll("input[name=pick_muscle]");
    if (changed && changed.name === "pick_muscle" && changed.checked) {
      Array.prototype.forEach.call(boxes, function (x) {
        if (x !== changed && (changed.value === "None" ? x.value !== "None" : x.value === "None")) x.checked = false;
      });
    }
    var named = Array.prototype.filter.call(boxes, function (x) { return x.checked && x.value !== "None"; }).length;
    Array.prototype.forEach.call(boxes, function (x) {
      var full = !x.checked && x.value !== "None" && named >= 2;
      x.disabled = full;
      x.closest("label").classList.toggle("off", full);
    });
  }

  function savePicks(f) {
    var want = pickWanted(f);
    return PICKS.reduce(function (chain, s) {
      return chain.then(function () {
        var old = pickDraft(s.ref), body = want[s.ref];
        if (old && old.body === body) return;
        if (!body) {
          if (!old) return;
          return C.call("trainer_comment_delete", { p_handle: handle, p_id: old.id }).then(function () {
            S.comments = S.comments.filter(function (c) { return c.id !== old.id; });
          });
        }
        var payload = { target_kind: "intake", target_ref: s.ref, target_label: s.label, body: body, learn_scope: "none" };
        if (old) payload.id = old.id;
        return C.call("trainer_comment_put", { p_handle: handle, p_comment: payload }).then(function (row) {
          row.reason = null; row.submitted_at = null;
          S.comments = S.comments.filter(function (c) { return c.id !== row.id; }).concat([row]);
        });
      });
    }, Promise.resolve());
  }

  function showPickErr(f, missing) {
    var err = f.querySelector(".pick-err");
    Array.prototype.forEach.call(f.querySelectorAll("[data-pick]"), function (sec) {
      var name = { "pick:goal": "Main goal", "pick:nutrition": "Nutrition phase", "pick:muscles": "Priority muscles" }[sec.dataset.pick];
      sec.classList.toggle("missing", missing.indexOf(name) >= 0);
    });
    err.hidden = !missing.length;
    err.textContent = missing.length ? "Pick " + missing.join(", ") + " before you send. The student left " +
      (missing.length === 1 ? "it" : "them") + " to you." : "";
  }

  function bindPicks(box, info) {
    var f = box.querySelector("form.pick-form");
    if (!f) return;
    var msg = f.querySelector(".pick-saved");
    pickFit(f, info);
    f.addEventListener("change", function (e) {
      pickFit(f, info, e.target);
      msg.textContent = "Not saved yet";
      if (!f.querySelector(".pick-err").hidden) showPickErr(f, picksMissing(info, f));
    });
    f.addEventListener("input", function () { msg.textContent = "Not saved yet"; });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = f.querySelector("button[type=submit]");
      btn.disabled = true;
      savePicks(f).then(function () { btn.disabled = false; msg.textContent = "Saved as a draft"; },
        function () { btn.disabled = false; msg.textContent = ""; alert("We couldn’t save your picks. Check your connection and try again."); });
    });
  }

  function viewIntake(box) {
    var snaps = realIntakes();
    if (S.screening && S.status === "intake") {
      box.innerHTML = "<h2>Intake summary</h2>" +
        '<p class="callout info2">A new intake arrived. MemtoFit is checking it first: personal details are removed and any questions for the student are prepared. ' +
        "You can read it, add your notes and ask your own questions as soon as it’s ready.</p>" +
        (snaps.length ? '<p class="muted small">Their earlier intakes are in the <a href="#intakes">Intake archive</a>.</p>' : "");
      return;
    }
    if (!snaps.length) { box.innerHTML = '<h2>Intake summary</h2><p class="empty">This student hasn’t submitted a training profile yet.</p>'; return; }
    var latest = snaps[0];
    var mine = S.comments.filter(function (c) { return c.target_kind === "intake" && !isSteer(c) && !isPick(c); });
    var open = !!S.intake_open && !C.viewOnly();   // admin read-only view: no notes, questions or steering
    var qs = S.questions || [];
    var later = nextCycle();
    // Next cycle: the steering box comes first; the free notes box stays below it for anything else before the draft.
    var inputHtml = '<div class="sumsec" id="intake-input" style="margin-bottom:1rem"><h3>' +
      (later ? "Additional notes before the draft" : "Your notes for this student") +
      ' <span class="muted" style="text-transform:none;letter-spacing:0">· only MemtoFit sees this, never the student</span></h3>' +
      (later ? '<p class="small muted">Anything the steering box doesn’t cover. The AI reads these before it drafts the program.</p>'
        : '<p class="small muted">The first program is built by the AI from the student’s answers. From the next cycle you can steer the split and focus.</p>') +
      (mine.length ? mine.map(commentHtml).join("") : (open ? "" : '<p class="muted small">No notes for this student.</p>')) +
      (open ? '<div class="btnrow"><button class="btn ghost" type="button" id="add-input" data-tip="A note the AI reads before it drafts the program, e.g. a caution or the student’s schedule">+ Add a note (cautions, schedule…)</button></div>' : "") +
      "</div>";
    if (later) inputHtml = steerHtml(open) + inputHtml;
    var picks = picksFor(latest);
    inputHtml = picksHtml(picks, open) + inputHtml;
    var qHtml = '<div class="sumsec" id="intake-questions" style="margin-bottom:1rem"><h3>Questions for the student <span class="muted" style="text-transform:none;letter-spacing:0">· MemtoFit checks them before the student sees them</span></h3>' +
      (qs.length ? qs.map(function (q) { return questionHtml(q, open); }).join("")
        : '<p class="muted small">' + (open ? "MemtoFit has no questions for this intake. Add one if you need to know more (diet, goals, schedule…)." : "No questions for this intake.") + "</p>") +
      (open ? '<div class="btnrow"><button class="btn ghost" type="button" id="add-question" data-tip="Ask the student something before the program is built">+ Add a question</button></div>' : "") +
      "</div>";
    var sendHtml = open ? '<div class="btnrow" style="margin:0 0 1rem"><button class="btn alt" type="button" id="send-input" data-tip="Send your notes and questions to MemtoFit. The student never sees your notes">Send to MemtoFit</button>' +
      '<span class="muted small">Nothing to add? Send it anyway, so MemtoFit knows you’ve reviewed this intake.</span></div>' : "";
    box.innerHTML = '<h2>Intake summary <span class="muted">· submitted ' + esc(C.fmtDate(latest.submitted_at)) + "</span></h2>" +
      inputHtml + qHtml + sendHtml + summaryHtml(latest, true);
    var host = box.querySelector("#intake-input");
    var again = function () { viewIntake(box); };
    if (host) bindForms(host, again);
    if (later) { bindSteer(box); loadCycle(box); }
    bindPicks(box, picks);
    var add = box.querySelector("#add-input");
    if (add) add.addEventListener("click", function () {
      openForm(host, { kind: "intake", ref: "intake", label: "Intake", placeholder: "e.g. Keep Fridays light; she works a long shift." }, again);
    });
    bindQuestions(box.querySelector("#intake-questions"), again);
    var send = box.querySelector("#send-input");
    if (send) send.addEventListener("click", function () {
      var steerForm = box.querySelector("form.steer-form");
      var pickForm = box.querySelector("form.pick-form");
      if (pickForm) {
        var missing = picksMissing(picks, pickForm);
        showPickErr(pickForm, missing);
        if (missing.length) { pickForm.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      }
      send.disabled = true;
      (steerForm ? saveSteer(steerForm) : Promise.resolve()).then(function () {
        return pickForm ? savePicks(pickForm) : null;
      }).then(function () {
        var drafts = mine.filter(function (c) { return c.status === "draft"; }).length;
        var choices = S.comments.filter(function (c) { return isSteer(c) && c.status === "draft"; }).length;
        var asks = qs.filter(function (q) { return q.status !== "removed" && q.status !== "sent"; }).length;
        var parts = [];
        if (picks.need.length) parts.push(picks.need.length + " pick" + (picks.need.length === 1 ? "" : "s"));
        if (later) parts.push(choices ? choices + " steering choice" + (choices === 1 ? "" : "s") : "no steering choices (MemtoFit decides)");
        parts.push(drafts + " note" + (drafts === 1 ? "" : "s"));
        parts.push(asks + " question" + (asks === 1 ? "" : "s"));
        if (!confirm("Send to MemtoFit: " + parts.join(", ") +
          ". You can’t change them after this. MemtoFit checks the questions before the student sees them.")) { send.disabled = false; return; }
        return C.call("trainer_submit", { p_handle: handle, p_program: null, p_kind: "intake", p_note: "" })
          .then(function () { refresh("intake"); });
      }).catch(function (err) {
        send.disabled = false;
        if (err && /picks missing/.test(err.message || "")) {
          if (pickForm) showPickErr(pickForm, picksMissing(picks, pickForm));
          alert("Pick every question the student left to you, then send again.");
          return;
        }
        alert("Your review wasn’t sent. Please check your connection and try again.");
      });
    });
  }

  function bindQuestions(host, after) {
    if (!host) return;
    function openQ(q) {
      var old = host.querySelector("form.qform");
      if (old) old.remove();
      host.insertAdjacentHTML("beforeend", questionForm(q));
      var f = host.querySelector("form.qform");
      f.querySelector("[data-cancel]").addEventListener("click", function () { f.remove(); });
      f.addEventListener("submit", function (e) {
        e.preventDefault();
        var btn = f.querySelector("button[type=submit]");
        btn.disabled = true;
        var payload = { prompt: f.querySelector("textarea[name=prompt]").value, kind: f.querySelector("input[name=kind]:checked").value,
                        effect: f.querySelector("textarea[name=effect]").value };
        if (f.dataset.id) payload.id = f.dataset.id;
        C.call("trainer_question_put", { p_handle: handle, p_q: payload }).then(function (row) {
          S.questions = (S.questions || []).filter(function (x) { return x.id !== row.id; }).concat([row])
            .sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; });
          after();
        }, function () {
          btn.disabled = false;
          alert("We couldn’t save this question. Check your connection and try again.");
        });
      });
      f.querySelector("textarea[name=prompt]").focus();
    }
    var addQ = host.querySelector("#add-question");
    if (addQ) addQ.addEventListener("click", function () { openQ(null); });
    function find(id) { return (S.questions || []).filter(function (x) { return x.id === id; })[0]; }
    Array.prototype.forEach.call(host.querySelectorAll("[data-qedit]"), function (b) {
      b.addEventListener("click", function () { openQ(find(b.dataset.qedit)); });
    });
    function removeQ(id, restore) {
      C.call("trainer_question_remove", { p_handle: handle, p_id: id, p_restore: restore }).then(function (row) {
        S.questions = (S.questions || []).filter(function (x) { return x.id !== id; });
        if (row) S.questions.push(row);
        S.questions.sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; });
        after();
      }, function () { alert("That didn’t work. Check your connection and try again."); });
    }
    Array.prototype.forEach.call(host.querySelectorAll("[data-qdel]"), function (b) {
      b.addEventListener("click", function () { removeQ(b.dataset.qdel, false); });
    });
    Array.prototype.forEach.call(host.querySelectorAll("[data-qback]"), function (b) {
      b.addEventListener("click", function () { removeQ(b.dataset.qback, true); });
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
    if (!best) return '<div class="loads">No weights or times have been logged for this program yet.</div>';
    return '<div class="loads"><span>Max this program <b>' + esc(best.v) + " " + esc(s.unit) + "</b></span>" +
      "<span>Last <b>" + esc(last.v) + " " + esc(s.unit) + "</b> · " + esc(C.fmtDate(last.date, false)) + "</span></div>";
  }

  /* AI review notes (docs/trainer-review-notes.md): the "i" marks on a pending draft, in the trainer's language. */
  var REVIEW_WORDS = {
    en: { row: "Why the AI chose this", program: "About this draft", refs: "Sources" },
    fa: { row: "\u0686\u0631\u0627 \u0627\u06cc\u0646 \u0627\u0646\u062a\u062e\u0627\u0628", program: "\u062f\u0631\u0628\u0627\u0631\u0647\u0654 \u0627\u06cc\u0646 \u067e\u06cc\u0634\u200c\u0646\u0648\u06cc\u0633", refs: "\u0645\u0646\u0627\u0628\u0639" }
  };

  function reviewNote(copy, dayKey, rowKey) {
    var rv = copy && copy.review;
    if (!rv) return null;
    return (rv.day_rows && rv.day_rows[dayKey + "/" + rowKey]) || (rv.rows && rv.rows[rowKey]) || null;
  }

  function reviewInfo(copy, note, kind) {
    if (!note || !note.text) return "";
    var lang = copy.review.lang === "fa" ? "fa" : "en";
    var w = REVIEW_WORDS[lang];
    var title = kind === "program" ? w.program : w.row;
    var refs = (note.refs || []).map(function (r) { return "<li>" + esc(r.title) + "</li>"; }).join("");
    return '<button type="button" class="rinfo" aria-label="' + esc(title) + '" aria-expanded="false" data-tip="' + esc(title) + '">' +
      '<span aria-hidden="true">i</span></button>' +
      '<span class="rinfo-src" hidden lang="' + lang + '" dir="' + (lang === "fa" ? "rtl" : "ltr") + '"><b>' + esc(title) + "</b>" +
      "<p>" + esc(note.text).replace(/\n+/g, "<br>") + "</p>" +
      (refs ? '<div class="rinfo-refs">' + esc(w.refs) + "</div><ul>" + refs + "</ul>" : "") + "</span>";
  }

  var reviewPop = null, reviewOpen = null;
  function closeReviewPop() {
    if (!reviewPop) return;
    reviewPop.hidden = true;
    if (reviewOpen) reviewOpen.setAttribute("aria-expanded", "false");
    reviewOpen = null;
  }
  function openReviewPop(btn) {
    if (!reviewPop) {
      reviewPop = document.createElement("div");
      reviewPop.className = "rinfo-pop";
      reviewPop.hidden = true;
      document.body.appendChild(reviewPop);
      document.addEventListener("click", function (e) { if (!reviewPop.hidden && !reviewPop.contains(e.target)) closeReviewPop(); });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeReviewPop(); });
      window.addEventListener("scroll", function (e) { if (e.target !== reviewPop) closeReviewPop(); }, true);
    }
    if (reviewOpen === btn) { closeReviewPop(); return; }
    closeReviewPop();
    var src = btn.nextElementSibling;
    if (!src) return;
    reviewPop.innerHTML = src.innerHTML;
    reviewPop.setAttribute("lang", src.getAttribute("lang"));
    reviewPop.setAttribute("dir", src.getAttribute("dir"));
    reviewPop.hidden = false;
    reviewOpen = btn;
    btn.setAttribute("aria-expanded", "true");
    var rect = btn.getBoundingClientRect(), width = reviewPop.offsetWidth, height = reviewPop.offsetHeight;
    var left = Math.max(10, Math.min(rect.left, window.innerWidth - width - 10));
    var top = rect.bottom + 8;
    if (top + height > window.innerHeight - 10) top = Math.max(10, rect.top - height - 8);
    reviewPop.style.left = left + "px";
    reviewPop.style.top = top + "px";
  }

  /* A sets/reps or exercise comment belongs to this row on this day ("<day key>:<exercise>"), so it does not show on,
     or get applied to, the same exercise on other days; the learn scope decides whether it goes further. A video link
     stays exercise-wide. Comments from before day refs (plain "<exercise>") show once, on the first day with it. */
  function rowHtml(r, prog, canEdit, prefix, info, day) {
    var ref = day ? day.key + ":" + r.key : prefix + r.key;
    var vref = prefix + r.key;
    var label = (prefix ? "Extras · " : day ? day.label + " · " : "") + r.label;
    var vid = S.videos[r.key];
    var cms = ["sets_reps", "exercise", "video"].map(function (k) {
      var list = commentsFor(prog.id, k, k === "video" ? vref : ref);
      if (day && day.first && k !== "video") list = commentsFor(prog.id, k, vref).concat(list);
      return list.map(commentHtml).join("");
    }).join("");
    return '<div class="ex' + (info ? " flagged" : "") + '" data-ref="' + esc(ref) + '" data-vref="' + esc(vref) + '" data-label="' + esc(label) + '"><div class="top"><span class="nm">' +
      '<button class="name" type="button" data-chart="' + esc(r.key) + '" data-title="' + esc(r.label) + '" data-tip="Show every logged load for this exercise">' + esc(r.label) + "</button>" + (info || "") + "</span>" +
      '<span class="sets">' + esc(r.sets) + (r.ss ? '<span class="ss">SUPERSET</span>' : "") + "</span></div>" +
      (prefix ? "" : loadsLine(r, prog)) +
      (vid ? '<div class="vid">▶ <a href="' + esc(vid) + '" target="_blank" rel="noopener noreferrer">Your approved video</a></div>' : "") +
      cms +
      (canEdit ? '<div class="acts"><button class="chip" type="button" data-c="sets_reps" data-tip="Suggest different sets, reps or time">Sets / reps</button>' +
        '<button class="chip" type="button" data-c="exercise" data-tip="Suggest a different exercise">Exercise</button>' +
        '<button class="chip" type="button" data-c="video" data-tip="Add a YouTube link showing how to do it">Video link</button></div>' : "") + "</div>";
  }

  /* Student day notes: "Unread" (orange edge) until this trainer has seen the note's latest text. */
  function noteAt(note) {
    var t = note && typeof note === "object" && note.at ? Date.parse(note.at) : NaN;
    return isNaN(t) ? null : t;
  }

  function noteIsNew(key, note) {
    if (!noteReads) return false;
    var seen = noteReads[key] ? Date.parse(noteReads[key]) : NaN;
    if (isNaN(seen)) return true;
    var at = noteAt(note);
    return at != null && at > seen;
  }

  function loadNoteReads() {
    if (C.viewOnly()) { noteReads = null; return Promise.resolve(); }   // reading the marks would also be a write
    return C.call("trainer_notes_seen", { p_handle: handle, p_keys: [] }).then(function (res) {
      noteReads = res && res.reads && typeof res.reads === "object" ? res.reads : {};
    }, function () { noteReads = null; });
  }

  // Marks the unread notes now on screen as seen (once per visit); they keep the Unread mark until the page reloads.
  function markNotesSeen(copy, prog) {
    if (!noteReads || !S || !S.current || prog.id !== S.current.id) return;
    var notes = S.notes || {}, keys = [];
    (copy.days || []).forEach(function (d) {
      var note = notes[d.key];
      var text = note && typeof note === "object" ? note.v : note;
      if (String(text == null ? "" : text).trim() && noteIsNew(d.key, note) && !noteMarked[d.key]) keys.push(d.key);
    });
    if (!keys.length) return;
    keys.forEach(function (k) { noteMarked[k] = 1; });
    C.call("trainer_notes_seen", { p_handle: handle, p_keys: keys }).catch(function () {
      keys.forEach(function (k) { delete noteMarked[k]; });
    });
  }

  function programHtml(copy, prog, canEdit) {
    var notes = S.notes || {}, seen = {};
    var days = copy.days.map(function (d) {
      var dayRef = d.key;
      var dayLabel = "Day " + d.day + (copy.days.some(function (x) { return x.week !== 1; }) ? " · Week " + d.week : "") + " · " + d.weekday;
      var note = prog.id === (S.current && S.current.id) ? notes[d.key] : null;
      var noteText = note && typeof note === "object" ? note.v : note;
      var rows = d.rows.map(function (r) {
        var first = !seen[r.key];
        seen[r.key] = 1;
        return rowHtml(r, prog, canEdit, "", reviewInfo(copy, reviewNote(copy, d.key, r.key)), { key: d.key, label: "Day " + d.day, first: first });
      }).join("");
      return '<article class="day" data-ref="' + esc(dayRef) + '" data-label="' + esc(dayLabel) + '"><header><div><b>' + esc(dayLabel) + "</b><span>" + esc(d.focus) + "</span></div>" +
        (canEdit ? '<button class="chip" type="button" data-c="day" data-tip="Ask for different muscle groups on this day">Muscle groups</button>' : "") + "</header>" +
        '<div class="daycm" style="padding:0 .9rem">' + commentsFor(prog.id, "day", dayRef).map(commentHtml).join("") + "</div>" +
        '<div class="rows">' + rows + "</div>" +
        (noteText ? (noteIsNew(d.key, note) ? '<div class="snote unread"><b>Student note</b> · ' + esc(C.fmtDate(note.at, false)) +
          ' · <span class="unread-word">Unread</span>' : '<div class="snote"><b>Student note</b> · ' + esc(C.fmtDate(note.at, false))) +
          "<br>" + esc(noteText) + "</div>" : "") +
        "</article>";
    }).join("");
    var extras = (copy.extras || []).length ? '<article class="extras card day" data-ref="extras" data-label="Rest-day extras">' +
      '<header style="background:none;color:inherit;padding:0"><div><b>Rest-day extras</b><span class="muted small">Optional work on days off</span></div>' +
      (canEdit ? '<button class="chip" type="button" data-c="day" data-tip="Comment on the rest-day extras as a whole">Comment on extras</button>' : "") + "</header>" +
      '<div class="daycm">' + commentsFor(prog.id, "day", "extras").map(commentHtml).join("") + "</div>" +
      '<div class="rows">' + copy.extras.map(function (r) { return rowHtml(r, prog, canEdit, "extras:", reviewInfo(copy, reviewNote(copy, "extras", r.key))); }).join("") + "</div></article>" : "";
    var whole = commentsFor(prog.id, "program", "program").map(commentHtml).join("");
    var progInfo = copy.review ? reviewInfo(copy, copy.review.program, "program") : "";
    return '<div class="prog-head"><div><h2>' + esc(copy.title) + progInfo + '</h2><span class="muted small">' + esc(C.fmtDate(prog.start_on)) + " – " +
      esc(C.fmtDate(prog.end_on)) + " · " + esc(prog.weeks) + " weeks · " + C.badge(prog.status) + "</span></div>" +
      (canEdit ? '<button class="btn ghost" type="button" id="whole" data-tip="A note about the program as a whole">Comment on the whole program</button>' : "") + "</div>" +
      '<div id="wholecm">' + whole + "</div>" +
      '<div class="days">' + days + "</div>" + extras +
      '<p class="muted small" style="margin-top:.8rem">Click an exercise name to see every logged load across programs.</p>';
  }

  function wireProgram(box, copy, prog, canEdit, redraw) {
    Array.prototype.forEach.call(box.querySelectorAll(".rinfo"), function (b) {
      b.addEventListener("click", function (e) { e.stopPropagation(); openReviewPop(b); });
    });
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
        openForm(ex, { kind: kind, ref: kind === "video" ? ex.dataset.vref : ex.dataset.ref, label: ex.dataset.label, programId: prog.id, placeholder: ph }, redraw);
      });
    });
    var whole = box.querySelector("#whole");
    if (whole) whole.addEventListener("click", function () {
      openForm(box.querySelector("#wholecm"), { kind: "program", ref: "program", label: "Whole program", programId: prog.id }, redraw);
    });
  }

  function viewProgram(box) {
    var prog = S.current;
    if (!prog) { box.innerHTML = '<h2>Current program</h2><p class="empty">No program yet. ' + (S.status === "intake" ? "Add your notes first." : "") + "</p>"; return; }
    if (!prog.copy) { box.innerHTML = '<h2>Current program</h2><p class="empty">This program has not been shared with you yet.</p>'; return; }
    function draw() {
      var canEdit = editable(prog);
      box.innerHTML = programHtml(current, prog, canEdit);
      wireProgram(box, current, prog, canEdit, function () { draw(); updateCount(); });
      // Shortcut to the drafts' send button, which lives on Review & submit; redrawn after every saved comment.
      var d = drafts().filter(function (c) { return c.program_id === prog.id; }).length;
      if (canEdit && d) box.insertAdjacentHTML("beforeend", '<div class="btnrow"><a class="btn alt big" href="#review" ' +
        'style="text-decoration:none" data-tip="Send your drafts or approve the program">Review &amp; submit (' + d + ")</a></div>");
      markNotesSeen(current, prog);
    }
    if (current) { draw(); return; }
    box.innerHTML = '<p class="loading">Opening the program…</p>';
    C.decryptJSON(prog.copy).then(function (copy) { current = copy; draw(); },
      function () { box.innerHTML = '<p class="empty">We couldn’t open this program. Please try again. If the problem continues, contact MemtoFit.</p>'; });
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
  var photoKey = null;
  function photoUrl(p) {
    if (!photoCache[p.id]) {
      photoCache[p.id] = C.rpc("trainer_vault_photo", { p_handle: handle, p_photo: p.id })
        .then(function (cipher) { return window.memtofitVault.openPhoto(photoKey.privateKey, p.wrapped, cipher, p.mime); })
        .then(function (blob) { return URL.createObjectURL(blob); });
    }
    return photoCache[p.id];
  }

  function photoGate(box, res) {
    var head = "<h2>Photos</h2>";
    if (!res.has_key) {
      box.innerHTML = head + '<p class="empty">Set up your photo key first. Students can share photos only with a trainer who has one.</p>' +
        '<p><button class="btn" type="button" id="setkey">Set up photo key</button></p>';
      box.querySelector("#setkey").addEventListener("click", function () {
        if (!window.memtofitAuth.isUnlocked("trainer")) { C.goLogin("unlock"); return; }
        window.memtofitVault.ensureKey("trainer").then(function () { viewPhotos(box); });
      });
      return Promise.resolve(null);
    }
    if (!res.approved) {
      box.innerHTML = head + '<p class="empty">No progress photos have been shared with you yet. The student can allow access the next time they open MemtoFit.</p>';
      return Promise.resolve(null);
    }
    if (!res.unlocked) {
      box.innerHTML = head + '<p class="empty">🔒 Photos are locked. Unlock them with a code we email you; they then stay unlocked on this device for 7 days.</p>' +
        '<p><button class="btn" type="button" id="unlock">Unlock photos</button></p>';
      box.querySelector("#unlock").addEventListener("click", function () { C.goLogin("unlock"); });
      return Promise.resolve(null);
    }
    return window.memtofitVault.ensureKey("trainer").then(function (k) {
      if (!k) {
        box.innerHTML = head + '<p class="empty">Your photo key is not on this device. Open Photos again and enter your Recovery Code.</p>';
        return null;
      }
      photoKey = k;
      return res.photos;
    });
  }

  function viewPhotos(box) {
    if (C.viewOnly()) {
      box.innerHTML = '<h2>Photos</h2><p class="empty">Progress photos stay locked in the admin view. Only the student and the trainer they allowed can open them.</p>';
      return;
    }
    box.innerHTML = '<p class="loading">Loading photos…</p>';
    C.rpc("trainer_vault_photos", { p_handle: handle }).then(function (res) {
      return photoGate(box, res).then(function (list) { if (list) drawPhotos(box, list); });
    }).catch(function () { box.innerHTML = '<p class="empty">Could not load photos.</p>'; });
  }

  function drawPhotos(box, list) {
    {
      if (!list.length) { box.innerHTML = '<h2>Photos</h2><p class="empty">No progress photos have been shared with you yet.</p>'; return; }
      var byDate = {};
      list.forEach(function (p) { var row = byDate[p.taken_on] = byDate[p.taken_on] || { weight: p.weight, tags: {} }; if (!row.tags[p.tag]) row.tags[p.tag] = p; });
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
    }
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
        '<button class="btn alt big" type="button" id="changes" data-tip="Send your drafts. MemtoFit applies your comments and publishes the program"' + (progDrafts.length ? "" : " disabled") + ">Submit changes (" + progDrafts.length + ")</button>" +
        '<button class="btn big" type="button" id="confirm" data-tip="Approve this program. MemtoFit will publish it for the student"' + (prog.confirmed_at ? " disabled" : "") + ">" + (prog.confirmed_at ? "Approved ✓" : "Approve program") + "</button></div>" +
        (prog.confirmed_at ? '<p class="muted small">You approved this program on ' + esc(C.fmtDate(prog.confirmed_at)) + ". MemtoFit will publish it next.</p>" : "") +
        (progDrafts.length ? '<p class="muted small">If you approve this program now, your unsent drafts will remain unsent.</p>' : "");
    } else if (canEdit) {
      actions = '<textarea class="big" id="note" placeholder="Optional message for MemtoFit"></textarea><div class="btnrow">' +
        '<button class="btn alt big" type="button" id="changes" data-tip="Send your drafts. MemtoFit applies your comments and publishes the program"' + (progDrafts.length ? "" : " disabled") + ">Submit changes (" + progDrafts.length + ")</button></div>";
    } else if (S.status === "changes") {
      actions = '<p class="callout info2">MemtoFit is applying your comments. The new version is published for the student and shows here when it\u2019s ready.</p>';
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
        .then(function () { current = null; refresh("review"); }, function () { btn.disabled = false; alert("That wasn’t sent. Please check your connection and try again."); });
    }
    var ch = box.querySelector("#changes");
    if (ch) ch.addEventListener("click", function () { submit("changes", ch); });
    var cf = box.querySelector("#confirm");
    if (cf) cf.addEventListener("click", function () {
      if (progDrafts.length && !confirm("You have " + progDrafts.length + (progDrafts.length === 1 ? " unsent draft" : " unsent drafts") + ". Approve this program without sending them?")) return;
      submit("confirm", cf);
    });
  }

  /* ───────── voice notes to the student ───────── */

  var VOICE_LANGS = [["fa", "Farsi"], ["en", "English"], ["hi", "Hindi"], ["pa", "Punjabi"], ["auto", "Other"]];
  var VOICE_MAX = 600;                       // 10 minutes
  var VOICE_BYTES = 8 * 1024 * 1024;
  var VOICE_EXT = { "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/m4a": "m4a",
    "audio/mpeg": "mp3", "audio/aac": "aac", "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav" };
  var VOICE_BY_EXT = { webm: "audio/webm", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", m4a: "audio/mp4", mp4: "audio/mp4",
    mp3: "audio/mpeg", aac: "audio/aac", wav: "audio/wav" };
  var AI_MSG = {
    pending: "Writing the English transcript… usually under a minute. If you type your own text meanwhile, yours is kept.",
    busy: "The free AI allowance is busy right now. Type or paste your English text, or try again later.",
    "daily-limit": "Today's free AI transcripts are used up. Type or paste your English text, or try again tomorrow.",
    "note-limit": "This note already had 3 AI tries. Type or paste your English text.",
    "not-configured": "Automatic transcripts are not set up yet. Type or paste your English text.",
    timeout: "The AI took too long. Try again, or type or paste your English text.",
    "audio-type": "The AI could not read this audio type. Type or paste your English text.",
    "no-speech": "The AI heard no speech in this recording. Check it, or type your text.",
    "audio-missing": "The audio file is missing. Delete this note and record it again."
  };
  var voiceNotes = [];
  var voicePoll = null, voicePolls = 0;
  var voiceUrls = {};                        // id -> { url, download, at }
  // The English text a trainer types saves by itself, without Send or a button. Until the server has it, it is
  // also kept in memory and on this device (localStorage), so leaving the page or losing the connection never loses it.
  var VOICE_LOCAL = "memtofit-voice-text-";
  var voiceTyped = {};                       // id -> text in the box, once the trainer typed in it
  var voiceSave = {};                        // id -> { timer, busy, again, failed, fails }
  var voiceHeld = null;                      // a recording that is not uploaded yet: { blob, mime, duration, quiet }
  var voiceLive = false;                     // recording right now
  var voiceHooked = false;

  function noteById(id) { return voiceNotes.filter(function (x) { return x.id === id; })[0] || null; }

  function readLocal(id) {
    try {
      var r = JSON.parse(localStorage.getItem(VOICE_LOCAL + id) || "null");
      return r && typeof r.t === "string" ? r : null;
    } catch (e) { return null; }
  }
  function keepLocal(id, text) {
    try { localStorage.setItem(VOICE_LOCAL + id, JSON.stringify({ t: text, at: Date.now() })); } catch (e) {}
  }
  function dropLocal(id) {
    try { localStorage.removeItem(VOICE_LOCAL + id); } catch (e) {}
  }
  // A backup this old belongs to a note that was sent or deleted long ago.
  function pruneLocal() {
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(VOICE_LOCAL) !== 0) continue;
        var r = readLocal(k.slice(VOICE_LOCAL.length));
        if (!r || Date.now() - (Number(r.at) || 0) > 30 * 864e5) localStorage.removeItem(k);
      }
    } catch (e) {}
  }

  function forget(id) {
    if (voiceSave[id]) clearTimeout(voiceSave[id].timer);
    delete voiceSave[id];
    delete voiceTyped[id];
    dropLocal(id);
  }

  function sameText(a, b) { return String(a || "").trim() === String(b || "").trim(); }

  // What the box shows: the trainer's own typing wins, unless they emptied it and the AI has since written text.
  function boxText(n) {
    var typed = voiceTyped[n.id];
    if (typed != null && (typed.trim() || !String(n.transcript || "").trim())) return typed;
    return n.transcript || "";
  }

  function unsaved(id) {
    var n = noteById(id);
    return voiceTyped[id] != null && !!n && n.status === "editing" && !sameText(voiceTyped[id], n.transcript);
  }

  function paintSaved(id) {
    var el = document.querySelector('.vnote[data-id="' + id + '"] .vsaved');
    if (!el) return;
    var st = voiceSave[id] || {}, n = noteById(id);
    el.textContent = st.busy ? " · saving…"
      : st.failed && st.fails >= 5 ? " · not saved: kept on this device, it saves when you come back"
      : st.failed ? " · not saved yet, trying again (kept on this device)"
      : unsaved(id) ? " · not saved yet"
      : n && String(n.transcript || "").trim() ? " · saved" : "";
  }

  function queueSave(id, ms) {
    var st = voiceSave[id] || (voiceSave[id] = {});
    clearTimeout(st.timer);
    st.timer = setTimeout(function () { saveText(id); }, ms);
    paintSaved(id);
  }

  function saveText(id) {
    var st = voiceSave[id] || (voiceSave[id] = {});
    clearTimeout(st.timer);
    st.timer = null;
    var text = voiceTyped[id], n = noteById(id);
    if (text == null || !n || n.status !== "editing") return Promise.resolve();
    if (st.busy) { st.again = true; return st.busy; }
    if (sameText(text, n.transcript)) { st.failed = false; dropLocal(id); paintSaved(id); return Promise.resolve(); }
    st.busy = C.call("trainer_voice_save", { p_id: id, p_text: text }).then(function (row) {
      var cur = noteById(id);
      if (cur && row) { cur.transcript = row.transcript; cur.transcript_source = row.transcript_source; cur.updated_at = row.updated_at; }
      st.failed = false;
      st.fails = 0;
      if (voiceTyped[id] === text) dropLocal(id);
    }, function () {
      st.failed = true;
      st.fails = (st.fails || 0) + 1;
      if (st.fails < 5) st.timer = setTimeout(function () { saveText(id); }, 6000);
    }).then(function () {
      st.busy = null;
      if (st.again) { st.again = false; if (voiceTyped[id] !== text) return saveText(id); }
      paintSaved(id);
    });
    paintSaved(id);
    return st.busy;
  }

  function saveAll() {
    Object.keys(voiceTyped).forEach(function (id) { if (unsaved(id)) saveText(id); });
  }

  // Save on leaving the view or the page. Only a recording that was never uploaded asks before leaving:
  // typed text is already kept on this device.
  function hookLeave() {
    if (voiceHooked) return;
    voiceHooked = true;
    window.addEventListener("hashchange", saveAll);
    window.addEventListener("pagehide", saveAll);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") saveAll(); });
    window.addEventListener("beforeunload", function (e) {
      saveAll();
      if (!voiceHeld && !voiceLive) return;
      e.preventDefault();
      e.returnValue = "";
    });
  }

  function fmtLen(s) {
    s = Math.round(Number(s) || 0);
    return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2);
  }

  function voiceMime(raw, name) {
    var m = String(raw || "").split(";")[0].trim().toLowerCase();
    if (m === "audio/x-wav" || m === "audio/wave") m = "audio/wav";
    if (VOICE_EXT[m]) return m;
    var ext = String(name || "").split(".").pop().toLowerCase();
    return VOICE_BY_EXT[ext] || "";
  }

  function aiMessage(n) {
    if (n.ai_status === "pending") return AI_MSG.pending;
    if (n.ai_status === "limited" || n.ai_status === "failed") {
      return AI_MSG[n.ai_error] || "The automatic transcript did not work. Try again, or type or paste your English text.";
    }
    return "";
  }

  // Exercise names from the current program, sent to the AI as hints only.
  function hintNames() {
    var prog = S.current;
    var got = current ? Promise.resolve(current)
      : prog && prog.copy ? C.decryptJSON(prog.copy).then(function (c) { current = c; return c; }) : Promise.resolve(null);
    return got.then(function (copy) {
      if (!copy) return [];
      var seen = {}, out = [];
      (copy.days || []).concat([{ rows: copy.extras || [] }]).forEach(function (d) {
        (d.rows || []).forEach(function (r) {
          var name = String(r.label || "").trim();
          if (name && !seen[name.toLowerCase()]) { seen[name.toLowerCase()] = 1; out.push(name.slice(0, 60)); }
        });
      });
      return out.slice(0, 80);
    }, function () { return []; });
  }

  function loadVoice() {
    return C.call("trainer_voice_list", { p_handle: handle }).then(function (rows) {
      voiceNotes = Array.isArray(rows) ? rows : [];
      voiceNotes.forEach(function (n) {
        if (n.status !== "editing") { if (voiceTyped[n.id] != null || readLocal(n.id)) forget(n.id); return; }
        if (voiceTyped[n.id] != null) return;
        // Text typed on this device that never reached the server comes back and saves now, unless the
        // trainer has since written newer text (on another device).
        var r = C.viewOnly() ? null : readLocal(n.id);
        if (!r) return;
        var newer = (n.transcript_source === "trainer" || n.transcript_source === "edited") &&
          Date.parse(n.updated_at || 0) > Number(r.at || 0);
        if (!r.t.trim() || sameText(r.t, n.transcript) || newer) { dropLocal(n.id); return; }
        voiceTyped[n.id] = r.t;
        queueSave(n.id, 500);
      });
      return voiceNotes;
    });
  }

  function voiceUrl(id) {
    var hit = voiceUrls[id];
    if (hit && Date.now() - hit.at < 600000) return Promise.resolve(hit);
    return C.voice("audio-url", { id: id }).then(function (r) {
      voiceUrls[id] = { url: r.url, download: r.download, at: Date.now() };
      return voiceUrls[id];
    });
  }

  function noteState(n) {
    if (n.status === "promoted") {
      return '<span class="badge st-published">Sent ' + esc(C.fmtDate(n.sent_at, false)) + "</span> " +
        (n.heard_at ? '<span class="tag soft">Played</span>' : n.read_at ? '<span class="tag soft">Seen, not played yet</span>'
          : '<span class="tag soft">Not seen yet</span>');
    }
    if (n.status === "draft") return '<span class="badge st-pending">Waiting for MemtoFit</span>';
    if (n.ai_status === "pending") return '<span class="badge st-intake">Transcribing…</span>';
    if (!boxText(n).trim()) return '<span class="badge st-pending">Add the English text</span>';
    return '<span class="badge st-pending">Check and send</span>';
  }

  function noteHtml(n) {
    var lang = (VOICE_LANGS.filter(function (l) { return l[0] === n.spoken_lang; })[0] || [0, ""])[1];
    var head = '<header><div><b>' + esc(C.fmtDate(n.created_at)) + "</b> · " + esc(fmtLen(n.duration_s)) +
      (lang ? " · " + esc(lang) : "") + "</div><div>" + noteState(n) + "</div></header>";
    var media = '<div class="btnrow"><button class="btn ghost" type="button" data-a="play">▶ Play</button>' +
      '<button class="btn ghost" type="button" data-a="download">Download</button></div><div class="vplayer"></div>';
    if (n.status !== "editing") {
      return '<article class="vnote sent" data-id="' + esc(n.id) + '">' + head +
        '<p class="vtext">' + esc(n.transcript || "") + "</p>" + media + "</article>";
    }
    var msg = aiMessage(n);
    var canAi = n.ai_status !== "pending" && (n.ai_runs || 0) < 3;
    var byAi = n.transcript_source === "ai" && voiceTyped[n.id] == null;
    return '<article class="vnote" data-id="' + esc(n.id) + '">' + head +
      (msg ? '<p class="callout' + (n.ai_status === "pending" ? " info2" : "") + '">' + esc(msg) + "</p>" : "") +
      '<label class="small muted" for="t-' + esc(n.id) + '">English text ' + esc(S.name) + ' will read' +
        (byAi ? " · written by AI: check it against your recording, it can mishear or add words" : "") +
        "</label>" +
      '<textarea id="t-' + esc(n.id) + '" class="vedit" rows="7" maxlength="12000" dir="auto" placeholder="' +
        (n.ai_status === "pending" ? "The transcript appears here… or type your own" : "Type or paste the English text. It saves as you type.") +
        '">' + esc(boxText(n)) + "</textarea>" +
      '<div class="vmeta small muted"><span class="vcount"></span><span class="vsaved"></span></div>' +
      (n.original_text ? '<details class="vorig"><summary>What the AI heard' + (n.language ? " (" + esc(n.language) + ")" : "") +
        '</summary><p dir="auto">' + esc(n.original_text) + "</p></details>" : "") +
      media +
      '<div class="btnrow"><button class="btn alt" type="button" data-a="send" data-tip="' + esc(S.name) + ' gets the voice and this English text, and a notification">Send to student</button>' +
      (canAi ? '<button class="btn ghost" type="button" data-a="retry" data-tip="The AI writes an English text from the recording">' +
        (n.ai_runs ? "Try AI again" : "Ask the AI to write it") + "</button>" : "") +
      '<button class="btn ghost danger" type="button" data-a="delete">Delete</button></div>' +
      '<p class="muted small vlater">Your text saves as you type. Send it whenever you are ready; it stays here until then.</p></article>';
  }

  function drawNotes(box) {
    var list = box.querySelector("#vnotes");
    if (!list) return;
    // A redraw (the AI finished, or a poll) must not take the cursor away from a trainer who is typing.
    var act = document.activeElement, focus = null;
    if (act && act.classList && act.classList.contains("vedit") && list.contains(act)) {
      focus = { id: act.id, a: act.selectionStart, b: act.selectionEnd, top: act.scrollTop };
    }
    var waiting = voiceNotes.filter(function (n) { return n.status === "editing"; });
    var sent = voiceNotes.filter(function (n) { return n.status !== "editing"; });
    list.innerHTML = (waiting.length ? "<h3>To check and send</h3>" + waiting.map(noteHtml).join("") : "") +
      "<h3>Sent</h3>" + (sent.length ? sent.map(noteHtml).join("") : '<p class="muted small">None yet.</p>');
    Array.prototype.forEach.call(list.querySelectorAll(".vnote"), function (card) { wireNote(box, card); });
    if (focus) {
      var ta = document.getElementById(focus.id);
      if (ta) {
        try { ta.focus({ preventScroll: true }); ta.setSelectionRange(focus.a, focus.b); } catch (e) {}
        ta.scrollTop = focus.top;
      }
    }
    schedulePoll(box);
  }

  // While the AI works, check every 4 s (up to 3 minutes); redraw only when something changed.
  function schedulePoll(box) {
    clearTimeout(voicePoll);
    var list = box.querySelector("#vnotes");
    if (!list || voicePolls >= 45 ||
        !voiceNotes.some(function (n) { return n.ai_status === "pending" && n.status === "editing"; })) return;
    voicePoll = setTimeout(function () {
      voicePolls++;
      if (!document.body.contains(list)) return;
      var before = JSON.stringify(voiceNotes);
      loadVoice().then(function () {
        if (JSON.stringify(voiceNotes) !== before) drawNotes(box); else schedulePoll(box);
      }, function () { schedulePoll(box); });
    }, 4000);
  }

  function wireNote(box, card) {
    var id = card.dataset.id;
    var ta = card.querySelector("textarea.vedit");
    function busy(btn, on, text) {
      Array.prototype.forEach.call(card.querySelectorAll("button"), function (b) { b.disabled = on; });
      if (btn && text) btn.textContent = text;
    }
    function reload() { voicePolls = 0; return loadVoice().then(function () { drawNotes(box); }); }
    if (ta) {
      var count = card.querySelector(".vcount");
      var upd = function () { count.textContent = ta.value.length + " / 12000"; };
      ta.addEventListener("input", function () {
        voiceTyped[id] = ta.value;
        keepLocal(id, ta.value);
        upd();
        queueSave(id, 1200);
        var n = noteById(id), state = card.querySelector("header > div:last-child");
        if (n && state) state.innerHTML = noteState(n);
      });
      ta.addEventListener("blur", function () { if (unsaved(id)) saveText(id); });
      upd();
      paintSaved(id);
    }
    Array.prototype.forEach.call(card.querySelectorAll("button[data-a]"), function (btn) {
      btn.addEventListener("click", function () {
        var a = btn.dataset.a, label = btn.textContent;
        if (a === "play") {
          var holder = card.querySelector(".vplayer");
          busy(btn, true);
          voiceUrl(id).then(function (u) {
            busy(btn, false);
            holder.innerHTML = '<audio controls preload="auto" style="width:100%"></audio>';
            var au = holder.querySelector("audio");
            au.src = u.url;
            au.play().catch(function () {});
          }, function () { busy(btn, false); alert("Could not open this audio."); });
        } else if (a === "download") {
          busy(btn, true);
          voiceUrl(id).then(function (u) {
            busy(btn, false);
            var link = document.createElement("a");
            link.href = u.download;
            link.rel = "noopener";
            document.body.appendChild(link);
            link.click();
            link.remove();
          }, function () { busy(btn, false); alert("Could not download this audio."); });
        } else if (a === "retry") {
          if (ta.value.trim() && !confirm("Replace the text in the box with an AI transcript? Your text stays if the AI fails, " +
              "and anything you type while it works is kept.")) return;
          busy(btn, true, "Asking…");
          // Save the box first, so a failed AI run leaves the trainer's latest text.
          saveText(id).then(function () { return C.voice("retry", { id: id }); }).then(function () { forget(id); return reload(); }, function (err) {
            busy(btn, false, label);
            alert(err && err.message === "busy" ? "The AI is still working on this note." : "Could not start the AI.");
          });
        } else if (a === "send") {
          var text = ta.value;
          if (!text.trim()) { alert("Add the English text first: type it, paste it, or ask the AI."); ta.focus(); return; }
          if (!confirm("Send this voice note and the English text to " + S.name + "? They get a notification.")) return;
          busy(btn, true, "Sending…");
          if (voiceSave[id]) clearTimeout(voiceSave[id].timer);
          C.voice("send", { id: id, text: text }).then(function () { forget(id); return reload(); }, function () {
            busy(btn, false, label);
            alert("Your voice note wasn’t sent. Your text is kept. Please try again.");
          });
        } else if (a === "delete") {
          if (!confirm("Delete this voice note and its text? It was never sent.")) return;
          busy(btn, true, "Deleting…");
          C.voice("delete", { id: id }).then(function () { forget(id); return reload(); }, function () {
            busy(btn, false, label);
            alert("Could not delete this note.");
          });
        }
      });
    });
  }

  function viewVoiceReadOnly(box) {
    box.innerHTML = "<h2>Voice notes to " + esc(S.name) + "</h2>" +
      '<p class="muted small">Read-only view: transcripts only. Recordings play only for the trainer and the student.</p>' +
      '<div class="vnotes" id="vnotes"><p class="loading">Loading notes…</p></div>';
    loadVoice().then(function () {
      drawNotes(box);
      Array.prototype.forEach.call(box.querySelectorAll("#vnotes textarea"), function (t) { t.readOnly = true; });
    }, function () {
      box.querySelector("#vnotes").innerHTML = '<p class="empty">Could not load the voice notes.</p>';
    });
  }

  function viewVoice(box) {
    if (C.viewOnly()) { viewVoiceReadOnly(box); return; }
    clearTimeout(voicePoll);
    voicePolls = 0;
    hookLeave();
    pruneLocal();
    var lang = "fa";
    try { lang = localStorage.getItem("memtofit-voice-lang") || localStorage.getItem("memtofit-trainer-lang") || "fa"; } catch (e) {}
    box.innerHTML = "<h2>Voice notes to " + esc(S.name) + "</h2>" +
      '<div class="sumsec vnew"><h3>New voice note</h3>' +
      '<p class="muted small">Up to 10 minutes, in your own language. After recording, let MemtoFit write the English transcript, ' +
        "or write your own. The text saves as you type, so you can come back and send it later. " + esc(S.name) +
        " hears your voice and reads the English. Numbers and exercise names come through best when said clearly.</p>" +
      '<div class="btnrow"><label class="vlang small">I am speaking <select id="vlang">' + VOICE_LANGS.map(function (l) {
        return '<option value="' + l[0] + '"' + (l[0] === lang ? " selected" : "") + ">" + l[1] + "</option>";
      }).join("") + "</select></label>" +
      '<button class="btn" type="button" id="rec" data-tip="Record up to 10 minutes from your microphone">● Record</button>' +
      '<span class="rec" id="recstate" hidden><span class="dot"></span><span id="secs">0:00</span> / 10:00' +
        '<span class="vlevel" title="Microphone level"><i id="vlevel"></i></span></span>' +
      '<label class="btn ghost" style="cursor:pointer" data-tip="Choose an audio file instead (up to 10 minutes)">Upload file' +
        '<input type="file" id="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm,.aac" hidden></label></div>' +
      '<div id="preview" style="margin-top:.8rem"></div></div>' +
      '<div class="vnotes" id="vnotes"><p class="loading">Loading your notes…</p></div>';
    var recBtn = box.querySelector("#rec"), state = box.querySelector("#recstate"), secs = box.querySelector("#secs");
    var preview = box.querySelector("#preview"), langSel = box.querySelector("#vlang"), level = box.querySelector("#vlevel");
    var recorder = null, timer = null, started = 0, meter = null;

    // Live level and loudest moment; a recording that never got above a whisper is flagged before upload,
    // because the AI can invent a whole note from silence.
    function startMeter(stream) {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      try {
        var ctx = new Ctx(), an = ctx.createAnalyser(), buf = new Float32Array(1024), m = { ctx: ctx, peak: 0, raf: 0 };
        an.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(an);
        (function tick() {
          an.getFloatTimeDomainData(buf);
          var sum = 0;
          for (var i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          var rms = Math.sqrt(sum / buf.length);
          if (rms > m.peak) m.peak = rms;
          if (level) level.style.width = Math.min(100, Math.round(rms * 400)) + "%";
          m.raf = requestAnimationFrame(tick);
        })();
        return m;
      } catch (e) { return null; }
    }
    function stopMeter() {
      if (!meter) return null;
      cancelAnimationFrame(meter.raf);
      try { meter.ctx.close(); } catch (e) {}
      var peak = meter.peak;
      meter = null;
      return peak;
    }

    langSel.addEventListener("change", function () {
      try { localStorage.setItem("memtofit-voice-lang", langSel.value); } catch (e) {}
    });

    function ready(blob, mime, duration, quiet) {
      if (!mime) { preview.innerHTML = '<p class="callout">This audio type is not supported. Use MP3, M4A, WAV, OGG or WebM.</p>'; return; }
      if (blob.size > VOICE_BYTES) { preview.innerHTML = '<p class="callout">That file is too large. Choose an audio file under 8 MB (up to 10 minutes).</p>'; return; }
      if (duration && duration > VOICE_MAX + 5) { preview.innerHTML = '<p class="callout">That recording is longer than 10 minutes.</p>'; return; }
      voiceHeld = { blob: blob, mime: mime, duration: duration, quiet: quiet };
      var url = URL.createObjectURL(blob);
      var ext = VOICE_EXT[mime] || "webm";
      preview.innerHTML = (quiet ? '<p class="callout">Almost no sound was picked up. Check your microphone, listen back, ' +
          "and record again if it is silent.</p>" : "") +
        '<audio controls src="' + url + '" style="width:100%"></audio>' +
        '<p class="muted small vchoose">Not uploaded yet. Let the AI write the English, or write it yourself: ' +
          "the text box opens below and saves as you type.</p>" +
        '<div class="btnrow"><button class="btn alt" type="button" data-up="ai" data-tip="The AI writes the English text; you check it">' +
          (quiet ? "Transcribe anyway" : "Upload and transcribe") + "</button>" +
        '<button class="btn" type="button" data-up="self" data-tip="No AI: you type or paste the English text">Upload, I’ll write it</button>' +
        '<a class="btn ghost" href="' + url + '" download="voice-note.' + ext + '">Download</a>' +
        '<button class="btn ghost" type="button" id="discard">Discard</button>' +
        '<span class="muted small">' + Math.round(blob.size / 1024) + " KB" + (duration ? " · " + fmtLen(duration) : "") + "</span></div>";
      preview.querySelector("#discard").addEventListener("click", function () {
        if (!confirm("Discard this recording? It was not uploaded.")) return;
        voiceHeld = null;
        preview.innerHTML = "";
      });
      Array.prototype.forEach.call(preview.querySelectorAll("button[data-up]"), function (btn) {
        btn.addEventListener("click", function () {
          var useAi = btn.dataset.up === "ai", label = btn.textContent;
          var all = preview.querySelectorAll("button");
          Array.prototype.forEach.call(all, function (b) { b.disabled = true; });
          btn.textContent = "Uploading…";
          hintNames().then(function (hints) {
            var form = new FormData();
            form.append("file", new File([blob], "voice." + ext, { type: mime }));
            form.append("handle", handle);
            form.append("lang", langSel.value);
            if (duration) form.append("duration", String(duration));
            form.append("hints", JSON.stringify(hints));
            if (!useAi) form.append("ai", "0");
            return C.voice("upload", form);
          }).then(function (r) {
            voiceHeld = null;
            preview.innerHTML = "";
            voicePolls = 0;
            return loadVoice().then(function () {
              drawNotes(box);
              var ta = r && r.id && document.getElementById("t-" + r.id);
              if (ta && !useAi) { ta.scrollIntoView({ block: "center", behavior: "smooth" }); ta.focus({ preventScroll: true }); }
            });
          }, function (err) {
            Array.prototype.forEach.call(all, function (b) { b.disabled = false; });
            btn.textContent = label;
            alert(err && err.message === "too-many" ? "You have too many unsent notes. Send or delete some first." : "Could not upload this audio.");
          });
        });
      });
    }

    recBtn.addEventListener("click", function () {
      if (recorder && recorder.state === "recording") { recorder.stop(); return; }
      if (!navigator.mediaDevices || !window.MediaRecorder) { alert("Recording is not supported in this browser. Upload a file instead."); return; }
      navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
        .then(function (stream) {
          var types = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
          var type = types.filter(function (t) { return MediaRecorder.isTypeSupported(t); })[0] || "";
          recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : { audioBitsPerSecond: 32000 });
          var chunks = [];
          recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
          recorder.onstop = function () {
            voiceLive = false;
            clearInterval(timer);
            var peak = stopMeter();
            stream.getTracks().forEach(function (t) { t.stop(); });
            state.hidden = true;
            recBtn.textContent = "● Record again";
            var mime = voiceMime(recorder.mimeType || type || "audio/webm");
            ready(new Blob(chunks, { type: mime }), mime, Math.round((Date.now() - started) / 100) / 10, peak !== null && peak < 0.01);
          };
          meter = startMeter(stream);
          voiceLive = true;
          recorder.start(1000);
          started = Date.now();
          state.hidden = false;
          preview.innerHTML = "";
          recBtn.textContent = "■ Stop";
          timer = setInterval(function () {
            var s = Math.floor((Date.now() - started) / 1000);
            secs.textContent = fmtLen(s);
            if (s >= VOICE_MAX && recorder.state === "recording") recorder.stop();
          }, 250);
        }, function () { alert("Microphone permission was not given."); });
    });

    box.querySelector("#file").addEventListener("change", function () {
      var f = this.files && this.files[0];
      if (!f) return;
      var mime = voiceMime(f.type, f.name);
      var probe = document.createElement("audio");
      probe.preload = "metadata";
      probe.onloadedmetadata = function () { ready(f, mime, isFinite(probe.duration) ? Math.round(probe.duration * 10) / 10 : null); };
      probe.onerror = function () { ready(f, mime, null); };
      probe.src = URL.createObjectURL(f);
    });

    // Leaving this view mid-recording stops it; the recording then waits here, not uploaded, until the trainer is back.
    function onLeave() {
      window.removeEventListener("hashchange", onLeave);
      if (recorder && recorder.state === "recording") recorder.stop();
    }
    window.addEventListener("hashchange", onLeave);
    if (voiceHeld) {
      recBtn.textContent = "● Record again";
      ready(voiceHeld.blob, voiceHeld.mime, voiceHeld.duration, voiceHeld.quiet);
    }

    loadVoice().then(function () { drawNotes(box); }, function () {
      box.querySelector("#vnotes").innerHTML = '<p class="empty">Could not load your voice notes.</p>';
    });
  }

  /* ───────── start ───────── */

  C.start().then(function () {
    document.getElementById("home").href = C.link("coach.html");
    document.getElementById("back").href = C.link("coach.html") + "#students";
    if (!/^[0-9a-f-]{36}$/i.test(handle)) { app.innerHTML = '<p class="empty">Open a student from your list.</p>'; return; }
    return Promise.all([C.call("trainer_student", { p_handle: handle }), loadNoteReads()]).then(function (r) {
      S = r[0];
      if (!location.hash) location.hash = S.status === "intake" ? "intake" : S.status === "pending" || S.status === "review" ? "program" : "program";
      render();
      window.addEventListener("hashchange", route);
    }, function () { app.innerHTML = '<p class="empty">You don’t have access to this student. Contact MemtoFit if you think this is a mistake.</p>'; });
  }, function (err) {
    if (err && err.message === "no-link") app.innerHTML = '<p class="empty">Open the trainer link you were sent.</p>';
  });
})();
