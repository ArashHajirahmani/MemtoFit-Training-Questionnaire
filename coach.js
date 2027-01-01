/* Trainer dashboard: header band, tiles, and the students / network / history / standards views. */
(function () {
  var C = window.coach;
  var esc = C.esc;
  var app = document.getElementById("app");
  var profile = null;
  var photoBySlug = {};
  var cache = {};

  document.getElementById("signout").addEventListener("click", function () { C.signOut(); });

  function loadPhotos() {
    return fetch("trainers/trainers.json", { cache: "no-cache" }).then(function (r) { return r.json(); })
      .then(function (data) {
        (data.trainers || []).forEach(function (t) {
          photoBySlug[t.slug] = { src: "trainers/" + (t.avatar || t.photo), focus: t.avatar ? "50% 50%" : (t.photo_focus || "50% 25%") };
        });
      }).catch(function () {});
  }

  function wallet(p) {
    var w = p.wallet;
    if (!w || !w.label) return '<div class="balance">' + window.coachExtras.installHtml() + "</div>";
    var notes = (w.notes || []).map(function (n) {
      var link = n.link && /^https:\/\//.test(n.link)
        ? '<a href="' + esc(n.link) + '" target="_blank" rel="noopener noreferrer">' + esc(n.link_text || n.link) + "</a>" : "";
      return esc(n.text || "") + link;
    }).join("<br>");
    return '<div class="balance"><div class="lbl">' + esc(w.label) + "</div>" +
      '<div class="amt">' + esc(C.money(w.balance_cad)) +
        (notes ? ' <span class="info"><button type="button" aria-label="About payouts" aria-expanded="false" data-tip="About payouts">!</button>' +
          '<span class="pop" hidden>' + notes + "</span></span>" : "") + "</div>" +
      '<div class="credits">' + p.students + (p.students === 1 ? " student" : " students") + " · " +
        (p.plans_issued || 0) + (p.plans_issued === 1 ? " plan issued" : " plans issued") + "</div>" +
      window.coachExtras.installHtml() + "</div>";
  }

  function shell() {
    var p = profile;
    var counts = p.status_counts || {};
    var action = (counts.intake || 0) + (counts.pending || 0) + (counts.review || 0);
    var photo = photoBySlug[p.slug] || { src: "trainers/img/" + p.slug + ".jpg", focus: "50% 25%" };
    var profileUrl = location.origin + "/t/" + encodeURIComponent(p.slug) + ".html";
    app.innerHTML =
      '<section class="band">' +
        '<a class="me-link" href="' + esc(profileUrl) + '" target="_blank" rel="noopener" data-tip="Open your public profile">' +
          '<img class="me" src="' + esc(photo.src) + '" alt="Your public profile" style="object-position:' + esc(photo.focus) + '"></a>' +
        '<div><h1>Hi, ' + esc(p.display_name) + "</h1>" +
          '<p class="sub"><button class="copy" type="button" id="copy-url" data-tip="Copy the link to share with students">Copy my profile URL</button>' +
          ' <span class="muted small" id="copy-done" hidden>Copied ✓</span></p>' +
          '<p class="sub"><button class="copy" type="button" id="invite-btn" data-tip="Send a new student a one-time link to join you">+ Invite a student</button></p></div>' +
        wallet(p) +
      "</section>" +
      '<nav class="tiles" aria-label="Dashboard">' +
        tile("students", "icon-students.svg", "My students", p.students + " assigned", action, "Everyone assigned to you, with what needs your attention") +
        tile("network", "icon-student-network.svg", "Student network", "Who joined through whom", 0, "Your students and everyone who joined through you or them") +
        tile("history", "icon-coaching-history.svg", "Coaching history", "Programs & credits", 0, "Programs you coached and what you earned") +
        tile("standards", "icon-my-standards.svg", "My standards", (p.standards.length + p.videos.length) + " saved", 0, "Rules and videos you asked to apply to all your students") +
      "</nav>" +
      '<section class="panel" id="view"></section>';
    window.coachExtras.mount(p, profileUrl);   // Share my profile / Copy my profile URL, Invite a student, Install app
    var info = app.querySelector(".info");
    if (!info) return;
    var btn = info.querySelector("button");
    var pop = info.querySelector(".pop");
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      pop.hidden = !pop.hidden;
      btn.setAttribute("aria-expanded", String(!pop.hidden));
    });
    document.addEventListener("click", function () { pop.hidden = true; btn.setAttribute("aria-expanded", "false"); });
  }

  function tile(view, icon, title, sub, count, tip) {
    return '<a class="tile" data-view="' + view + '" href="#' + view + '" data-tip="' + esc(tip) + '"><img src="' + icon + '" alt="">' +
      "<span>" + esc(title) + "</span><small>" + esc(sub) + "</small>" +
      (count ? '<span class="count" title="Needs your attention">' + count + "</span>" : "") + "</a>";
  }

  function route() {
    var view = (location.hash || "#students").slice(1);
    if (["students", "network", "history", "standards"].indexOf(view) < 0) view = "students";
    Array.prototype.forEach.call(app.querySelectorAll(".tile"), function (t) {
      t.classList.toggle("on", t.dataset.view === view);
    });
    var box = document.getElementById("view");
    box.innerHTML = '<p class="loading">Loading…</p>';
    ({ students: students, network: network, history: history, standards: standards })[view](box);
  }

  function once(name, fn) {
    if (!cache[name]) cache[name] = fn();
    return cache[name];
  }

  var ACTION = { intake: "Add your notes and questions", screening: "Being checked", pending: "Review and approve", review: "Review student feedback" };

  var ORDER = { review: 0, intake: 1, pending: 2, changes: 3, screening: 3.5, published: 4, archived: 5, none: 6 };
  var COLS = [
    { key: "name", label: "Name", tip: "Sort by name" },
    { key: "progress", label: "Program progress", tip: "Sort by how far into the program they are" },
    { key: "status", label: "Status", tip: "Sort by status: what needs you first" },
    { key: "activity", label: "Last activity", tip: "Sort by their latest intake or note" }
  ];
  var sortBy = { key: "status", dir: 1 };

  // Workout notes on a published program after week 1 need extra attention (docs/trainer-voice-plan.md D12).
  function attention(r) { var a = r.act; return !!(a && a.log && a.log.notes > 0 && a.week1_passed); }
  // Last week of the program (or just ended) and no new request yet: time for the next program.
  function due(r) { return C.cycleDue(shown(r), r.end_on); }

  function spark(weeks) {
    weeks = Array.isArray(weeks) ? weeks : [];
    if (!weeks.length) return '<span class="muted">—</span>';
    var max = Math.max.apply(null, weeks.concat([3]));
    return '<span class="spark" data-tip="Training days per week, last 6 weeks (oldest first): ' + esc(weeks.join(", ")) + '">' +
      weeks.map(function (n) { return '<i class="' + (n ? "" : "z") + '" style="height:' + Math.max(2, Math.round(n / max * 22)) + 'px"></i>'; }).join("") +
      "</span>";
  }

  function openTags(r) {
    var a = r.act, out = [];
    var left = due(r);
    if (left != null) out.push('<span class="tag hot" data-tip="Time for the next program: check in with a voice note">New program due · ' +
      esc(C.dueText(left, r.end_on)) + "</span>");
    if (!a) return out.join(" ") || '<span class="muted">—</span>';
    var n = (a.log && a.log.notes) || 0;
    if (n) out.push('<span class="tag ' + (a.week1_passed ? "hot" : "warn") + '">' + n + " note" + (n > 1 ? "s" : "") +
      (a.week1_passed ? " · after week 1" : "") + "</span>");
    if (a.voice_editing) out.push('<span class="tag">' + a.voice_editing + " voice to send</span>");
    if (a.comment_drafts) out.push('<span class="tag">' + a.comment_drafts + " unsent comment" + (a.comment_drafts > 1 ? "s" : "") + "</span>");
    if (a.voice_unread) out.push('<span class="tag soft">' + a.voice_unread + " voice not seen yet</span>");
    return out.join(" ") || '<span class="muted">—</span>';
  }

  // Student day notes this trainer has not read yet: an orange dot before the name and "· 2 unread" after it.
  function unreadMark(r, dot) {
    var n = (r.act && r.act.notes_new) || 0;
    if (!n) return "";
    var tip = n + " student note" + (n > 1 ? "s" : "") + " you have not read yet";
    return dot ? '<span class="udot" data-tip="' + esc(tip) + '" aria-hidden="true"></span>'
               : ' <span class="muted small" data-tip="' + esc(tip) + '">· ' + n + " unread</span>";
  }

  // A new intake MemtoFit has not released yet shows as "Checking" (plan docs/intake-questions-plan.md).
  function shown(r) { return r.screening && r.status === "intake" ? "screening" : r.status; }

  function sortValue(r, key) {
    if (key === "name") return String(r.name || "").toLowerCase();
    if (key === "status") return attention(r) ? 0.5 : due(r) != null ? 0.8 : ORDER[shown(r)] == null ? 9 : ORDER[shown(r)];
    if (key === "activity") return r.last_activity || "";
    var p = C.progress(r.start_on, r.weeks, r.end_on);
    return r.start_on ? (p.pct || 0) + (C.asDate(r.start_on) > new Date() ? -1 : 0) : -2;
  }

  function students(box) {
    once("students", function () {
      return Promise.all([C.call("trainer_students", {}),
                          C.call("trainer_students_activity", {}).then(null, function () { return []; })])
        .then(function (r) {
          var act = {};
          (r[1] || []).forEach(function (a) { act[a.handle] = a; });
          return (r[0] || []).map(function (row) { row.act = act[row.handle] || null; return row; });
        });
    }).then(function (rows) {
      var invites = window.coachExtras.invitesBlock(profile);   // open invites (names only, never a student link)
      if (!rows.length) {
        box.innerHTML = '<h2>My students</h2><p class="empty">No students are assigned to you yet.</p>';
        box.appendChild(invites);
        return;
      }
      function draw() {
        var list = rows.slice().sort(function (a, b) {
          var x = sortValue(a, sortBy.key), y = sortValue(b, sortBy.key);
          if (x < y) return -sortBy.dir;
          if (x > y) return sortBy.dir;
          return String(a.name).localeCompare(String(b.name));
        });
        box.innerHTML = '<h2>My students <span class="muted">· ' + rows.length + "</span></h2>" +
          '<table class="list"><thead><tr>' + COLS.map(function (c) {
            var on = sortBy.key === c.key;
            return '<th aria-sort="' + (on ? (sortBy.dir > 0 ? "ascending" : "descending") : "none") + '"><button class="sort' + (on ? " on" : "") +
              '" type="button" data-sort="' + c.key + '" data-tip="' + esc(c.tip) + '">' + esc(c.label) +
              '<span class="arr" aria-hidden="true">' + (on ? (sortBy.dir > 0 ? "▲" : "▼") : "↕") + "</span></button></th>";
          }).join("") + '<th class="opt">6 weeks</th><th>Open</th><th></th></tr></thead><tbody>' +
          list.map(function (r) {
            var p = C.progress(r.start_on, r.weeks, r.end_on);
            return '<tr class="click" data-k="' + esc(r.handle) + '" tabindex="0">' +
              "<td>" + unreadMark(r, true) + "<b>" + esc(r.name) + "</b>" + unreadMark(r, false) + (r.title ? '<br><span class="muted small">' + esc(r.title) + "</span>" : "") + "</td>" +
              "<td>" + C.bar(p) + "</td>" +
              "<td>" + C.badge(shown(r)) + "</td>" +
              '<td class="muted small">' + esc(C.fmtDate(r.last_activity)) + "</td>" +
              '<td class="opt">' + spark(r.act && r.act.log && r.act.log.weeks) + "</td>" +
              "<td>" + openTags(r) + "</td>" +
              '<td class="hint-act">' + esc(attention(r) ? "Read the notes" : due(r) != null ? "Send a voice note" : ACTION[shown(r)] || "Open") + " →</td></tr>";
          }).join("") + "</tbody></table>";
        box.appendChild(invites);
        Array.prototype.forEach.call(box.querySelectorAll("button[data-sort]"), function (b) {
          b.addEventListener("click", function () {
            var key = b.dataset.sort;
            sortBy = { key: key, dir: sortBy.key === key ? -sortBy.dir : (key === "activity" || key === "progress" ? -1 : 1) };
            draw();
          });
        });
        Array.prototype.forEach.call(box.querySelectorAll("tr.click"), function (tr) {
          function go() { location.href = C.link("coach-student.html", { k: tr.dataset.k }); }
          tr.addEventListener("click", go);
          tr.addEventListener("keydown", function (e) { if (e.key === "Enter") go(); });
        });
      }
      draw();
    }, fail(box));
  }

  /* Credit comes from the server (trainer_network, plan §7 chain rule), as "How credit works" explains it:
     Full down the chain of students you invited, Half down the chain of students assigned to you, only while
     they train with you. Who joined with you decides the chain; a later move doesn't cut it. */
  function creditOf(n) {
    return n.credit === "full" || n.credit === "half" ? n.credit : "";
  }

  function creditDot(kind) {
    if (!kind) return '<span class="nodot" role="img" aria-label="No credit" title="No credit"></span>';
    var label = (kind === "full" ? "Full" : "Half") + " credit";
    return '<img class="cdot" src="icon-credit-' + kind + '.svg" alt="' + label + '" title="' + label + '">';
  }

  /* The one key for both trees: the student network and the "How credit works" sample. */
  function creditLegend(more) {
    return '<div class="legend"><span>' + creditDot("full") + "Full</span><span>" + creditDot("half") + "Half</span>" +
      "<span>" + creditDot("") + 'No credit</span><span><span class="ln-dot"></span>Trains with another trainer</span>' +
      (more || "") + "</div>";
  }

  function network(box) {
    once("network", function () { return C.call("trainer_network", {}); }).then(function (net) {
      var nodes = net.nodes || [];
      var kids = {};
      nodes.forEach(function (n) { (kids[n.parent || "root"] = kids[n.parent || "root"] || []).push(n); });
      nodes.forEach(function (n) { n.cr = creditOf(n); });
      var full = nodes.filter(function (n) { return n.cr === "full"; }).length;
      var half = nodes.filter(function (n) { return n.cr === "half"; }).length;
      var active = nodes.filter(function (n) { return n.active; }).length;
      // A node is its credit circle and name; a dotted line leads to anyone who trains with another trainer.
      // Friends below them who joined with you stay in your chain (solid line, with their credit).
      // First level: everyone you invited or who is assigned to you, each joined straight up to the wide "You" box.
      function li(n) {
        var children = kids[n.id] || [];
        return "<li" + (n.coach_is_you ? "" : ' class="away"') + '><span class="node' + (n.active ? "" : " off") + '">' +
          creditDot(n.cr) + esc(n.name) + "</span>" +
          (children.length ? "<ul>" + children.map(li).join("") + "</ul>" : "") + "</li>";
      }
      var top = kids.root || [];
      box.innerHTML =
        '<div class="net-head"><h2>Student network</h2>' +
          '<button class="btn ghost how" type="button" id="credit-how"><img src="icon-credit-half.svg" alt="">How credit works</button></div>' +
        '<p class="muted net-lead">Everyone assigned to you, and everyone who joined through you or your students.</p>' +
        (top.length
          ? '<div class="stats">' +
              '<div class="stat"><b>' + creditDot("full") + full + "</b><span>Full credit</span></div>" +
              '<div class="stat"><b>' + creditDot("half") + half + "</b><span>Half credit</span></div>" +
              '<div class="stat"><b>' + active + " <small>of " + nodes.length + "</small></b><span>training now</span></div></div>" +
            creditLegend('<span><span class="sw off"></span>Not training now</span>') +
            '<div class="tree card"><ul><li><span class="node root"><span class="you">You</span></span><ul class="lvl1">' +
              top.map(li).join("") + "</ul></li></ul></div>"
          : '<p class="empty">No students yet. Use <b>Invite a student</b> at the top of this page. ' +
              "Friends your students invite show up here too.</p>");
      box.querySelector("#credit-how").addEventListener("click", openCreditHelp);
      var tree = box.querySelector(".tree");
      if (tree) tree.scrollLeft = (tree.scrollWidth - tree.clientWidth) / 2;   // wide trees open centred on "you"
    }, fail(box));
  }

  /* "How credit works" popup: a sample referral tree and the four rules. */
  var creditDialog = null;

  function openCreditHelp() {
    if (!creditDialog) {
      creditDialog = document.createElement("dialog");
      creditDialog.className = "credit-help";
      creditDialog.setAttribute("aria-labelledby", "credit-help-title");
      creditDialog.innerHTML = creditHelpHtml();
      document.body.appendChild(creditDialog);
      creditDialog.querySelector(".close").addEventListener("click", function () { creditDialog.close(); });
      creditDialog.addEventListener("click", function (e) { if (e.target === creditDialog) creditDialog.close(); });
    }
    creditDialog.showModal();
  }

  function creditHelpHtml() {
    function ln(d, dotted) { return '<path class="ln' + (dotted ? " dot" : "") + '" d="' + d + '"/>'; }
    function tx(x, y, s, cls, mid) {
      return '<text x="' + x + '" y="' + y + '" dominant-baseline="central"' + (cls ? ' class="' + cls + '"' : "") +
        (mid ? ' text-anchor="middle"' : "") + ">" + s + "</text>";
    }
    function dot(kind, x, y) {
      if (kind === "full") return '<circle cx="' + x + '" cy="' + y + '" r="13" fill="#FAAF58"/>';
      if (kind === "half") {
        return '<path d="M' + x + " " + (y - 14) + 'a14 14 0 0 0 0 28Z" fill="#FAAF58"/>' +
          '<path d="M' + x + " " + (y - 14) + 'a14 14 0 0 1 0 28Z" fill="#2C4A27"/>';
      }
      return '<circle class="none" cx="' + x + '" cy="' + y + '" r="12"/>';
    }
    function pill(x, y) { return '<rect class="pill" x="' + (x - 50) + '" y="' + y + '" width="100" height="22" rx="11"/>' + tx(x, y + 11, "Other trainer", "s", true); }
    function head(x, y, s) { return '<rect class="hd" x="' + (x - 70) + '" y="' + y + '" width="140" height="34" rx="9"/>' + tx(x, y + 17, s, "h", true); }
    function root(x) { return '<circle class="you" cx="' + x + '" cy="50" r="20"/>' + tx(x, 50, "You", "w", true); }
    // Each branch is drawn at its desktop place, moved by (dx, dy).
    function invited(dx, dy) {
      function X(x) { return x + dx; }
      function Y(y) { return y + dy; }
      return head(X(170), Y(106), "You invited") +
        ln("M" + X(170) + " " + Y(140) + "V" + Y(223)) + dot("full", X(170), Y(236)) + tx(X(189), Y(236), "Your invite") +
        ln("M" + X(170) + " " + Y(249) + "V" + Y(270) + "H" + X(95) + "V" + Y(343)) +
        ln("M" + X(170) + " " + Y(270) + "H" + X(250) + "V" + Y(292), true) + pill(X(250), Y(292)) +
        ln("M" + X(250) + " " + Y(314) + "V" + Y(344), true) +
        dot("full", X(95), Y(356)) + tx(X(114), Y(356), "Friend") + dot("", X(250), Y(356)) + tx(X(269), Y(356), "Left your chain") +
        ln("M" + X(95) + " " + Y(369) + "V" + Y(453)) + dot("full", X(95), Y(466)) + tx(X(114), Y(466), "And so on") +
        ln("M" + X(250) + " " + Y(368) + "V" + Y(454), true) + dot("", X(250), Y(466)) + tx(X(269), Y(466), "Their friends too");
    }
    function assigned(dx, dy) {
      function X(x) { return x + dx; }
      function Y(y) { return y + dy; }
      return head(X(500), Y(106), "Assigned") +
        ln("M" + X(500) + " " + Y(140) + "V" + Y(158) + "H" + X(430) + "V" + Y(224)) +
        ln("M" + X(500) + " " + Y(158) + "H" + X(570) + "V" + Y(224)) +
        dot("", X(430), Y(236)) + tx(X(449), Y(236), "Assigned") + dot("", X(570), Y(236)) + tx(X(589), Y(236), "Assigned") +
        ln("M" + X(430) + " " + Y(248) + "V" + Y(342)) + dot("half", X(430), Y(356)) + tx(X(449), Y(356), "Friend") +
        ln("M" + X(430) + " " + Y(370) + "V" + Y(452)) + dot("half", X(430), Y(466)) + tx(X(449), Y(466), "And so on");
    }
    var title = "<title>Sample referral tree: You invited and Assigned</title>";
    var svg =
      '<svg class="wide" viewBox="0 20 680 470" role="img">' + title +
        ln("M340 70V88H170V106") + ln("M340 88H500V106") + root(340) + invited(0, 0) + assigned(0, 0) + "</svg>" +
      '<svg class="narrow" viewBox="0 20 360 885" role="img">' + title +   // phones: the two branches stacked
        ln("M120 70V106") + ln("M120 88H20V537H50") + root(120) + invited(-50, 0) + assigned(-380, 414) + "</svg>";
    return '<div class="in"><header><h2 id="credit-help-title">How credit works</h2>' +
        '<button class="close" type="button" aria-label="Close">×</button></header>' +
      creditLegend() +
      '<div class="cx-fig">' + svg + "</div>" +
      "<h3>How credits work</h3>" +
      '<ul class="rules">' +
        "<li><b>You invited:</b> Full for them and every friend down their chain, while they train with you.</li>" +
        "<li><b>Assigned:</b> no credit for them, but Half for every friend down their chain who trains with you.</li>" +
        "<li>A friend who picks another trainer when they join leaves your chain, and so do the friends they bring. " +
          "If someone moves later, the friends who joined with you stay in your chain.</li>" +
        "<li>A program counts after it passes its first-week review. Full = 10%, Half = 5%. " +
          "MemtoFit checks unusual cases by hand.</li>" +
      "</ul></div>";
  }

  var KIND = { program: "Program finished", bonus: "Bonus", referral: "Referral credit", payout: "Payout", fee: "Transfer fee", adjustment: "Adjustment" };

  function history(box) {
    once("ledger", function () { return C.call("trainer_ledger", {}); }).then(function (data) {
      var rows = data.entries || [];
      box.innerHTML = "<h2>Coaching history <span class=\"muted\">· balance " + esc(C.money(data.balance_cad)) + "</span></h2>" +
        (rows.length ? '<table class="list"><thead><tr><th>Date</th><th>Type</th><th>Student / program</th><th>Note</th><th style="text-align:right">Amount</th></tr></thead><tbody>' +
          rows.map(function (e) {
            var amount = e.amount_cad != null ? C.money(e.amount_cad)
              : e.credit ? (e.credit === "full" ? "Full credit" : "Half credit") : "—";
            return "<tr><td>" + esc(C.fmtDate(e.occurred_on)) + "</td><td><b>" + esc(KIND[e.kind] || e.kind) + "</b></td>" +
              "<td>" + esc(e.student || "") + (e.program ? ' <span class="muted small">· ' + esc(e.program) + "</span>" : "") + "</td>" +
              '<td class="muted small">' + esc(e.note) + '</td><td style="text-align:right"><b>' + esc(amount) + "</b></td></tr>";
          }).join("") + "</tbody></table>" : '<p class="empty">No coaching activity to show yet.</p>') +
        '<p class="muted small">A program counts after it passes its first-week review. Credit is shown as Full or Half.</p>';
    }, fail(box));
  }

  function standards(box) {
    var p = profile;
    var scopeKind = { day: "Day split", sets_reps: "Sets & reps", exercise: "Exercise choice", program: "Program", intake: "Intake", video: "Video" };
    box.innerHTML = "<h2>My standards</h2><div class=\"cols2\">" +
      '<div class="sumsec"><h3>Learned for all my students</h3>' +
        (p.standards.length ? p.standards.map(function (s) {
          return '<div class="cm"><div class="h"><span>' + esc(scopeKind[s.kind] || s.kind) + (s.label ? " · " + esc(s.label) : "") +
            "</span><span>" + (s.learned ? "learned" : "waiting to be learned") + "</span></div>" + esc(s.body) + "</div>";
        }).join("") : '<p class="muted">Tick Learn this, then choose all my students, on a comment to save it here.</p>') + "</div>" +
      '<div class="sumsec"><h3>Approved videos</h3>' +
        (p.videos.length ? "<ul>" + p.videos.map(function (v) {
          return "<li><b>" + esc(v.label || v.key) + '</b> — <a href="' + esc(v.url) + '" target="_blank" rel="noopener noreferrer">' + esc(v.url) + "</a></li>";
        }).join("") + "</ul>" : '<p class="muted">No approved video links yet.</p>') + "</div></div>";
  }

  function fail(box) {
    return function () {
      box.innerHTML = '<p class="empty">We couldn’t load this section. Please try again.</p>' +
        '<button class="btn alt" type="button" onclick="location.reload()">Try again</button>';
    };
  }

  C.start().then(function (s) {
    profile = s.profile;
    document.getElementById("home").href = C.link("coach.html");
    if (window.coachSettings) window.coachSettings.init();
    return loadPhotos();
  }).then(function () {
    shell();
    window.addEventListener("hashchange", route);
    route();
  }, function (err) {
    if (err && err.message === "no-link") {
      app.innerHTML = '<p class="empty">Open the trainer link you were sent.</p>';
    }
  });
})();
