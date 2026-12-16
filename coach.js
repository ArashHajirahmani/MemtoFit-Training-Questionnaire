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
        tile("network", "icon-student-network.svg", "Student network", "Who joined through whom", 0, "Students who came through you or your students") +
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

  var ACTION = { intake: "Add your notes for the program", pending: "Review and approve", review: "Review student feedback" };

  var ORDER = { review: 0, intake: 1, pending: 2, changes: 3, published: 4, archived: 5, none: 6 };
  var COLS = [
    { key: "name", label: "Name", tip: "Sort by name" },
    { key: "progress", label: "Program progress", tip: "Sort by how far into the program they are" },
    { key: "status", label: "Status", tip: "Sort by status: what needs you first" },
    { key: "activity", label: "Last activity", tip: "Sort by their latest intake or note" }
  ];
  var sortBy = { key: "status", dir: 1 };

  // Workout notes on a published program after week 1 need extra attention (docs/trainer-voice-plan.md D12).
  function attention(r) { var a = r.act; return !!(a && a.log && a.log.notes > 0 && a.week1_passed); }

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
    if (!a) return '<span class="muted">—</span>';
    var n = (a.log && a.log.notes) || 0;
    if (n) out.push('<span class="tag ' + (a.week1_passed ? "hot" : "warn") + '">' + n + " note" + (n > 1 ? "s" : "") +
      (a.week1_passed ? " · after week 1" : "") + "</span>");
    if (a.notes_new) out.push('<span class="tag hot">' + a.notes_new + " new student note" + (a.notes_new > 1 ? "s" : "") + "</span>");
    if (a.voice_editing) out.push('<span class="tag">' + a.voice_editing + " voice to send</span>");
    if (a.comment_drafts) out.push('<span class="tag">' + a.comment_drafts + " unsent comment" + (a.comment_drafts > 1 ? "s" : "") + "</span>");
    if (a.voice_unread) out.push('<span class="tag soft">' + a.voice_unread + " voice not seen yet</span>");
    return out.join(" ") || '<span class="muted">—</span>';
  }

  function sortValue(r, key) {
    if (key === "name") return String(r.name || "").toLowerCase();
    if (key === "status") return attention(r) ? 0.5 : ORDER[r.status] == null ? 9 : ORDER[r.status];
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
              "<td><b>" + esc(r.name) + "</b>" + (r.title ? '<br><span class="muted small">' + esc(r.title) + "</span>" : "") + "</td>" +
              "<td>" + C.bar(p) + "</td>" +
              "<td>" + C.badge(r.status) + "</td>" +
              '<td class="muted small">' + esc(C.fmtDate(r.last_activity)) + "</td>" +
              '<td class="opt">' + spark(r.act && r.act.log && r.act.log.weeks) + "</td>" +
              "<td>" + openTags(r) + "</td>" +
              '<td class="hint-act">' + esc(attention(r) ? "Read the notes" : ACTION[r.status] || "Open") + " →</td></tr>";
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

  function network(box) {
    once("network", function () { return C.call("trainer_network", {}); }).then(function (net) {
      var nodes = net.nodes || [];
      var kids = {};
      nodes.forEach(function (n) { (kids[n.parent || "root"] = kids[n.parent || "root"] || []).push(n); });
      var brought = nodes.filter(function (n) { return n.relation === "brought"; }).length;
      var active = nodes.filter(function (n) { return n.active; }).length;
      var full = nodes.filter(function (n) { return n.credit === "full"; }).length;
      var half = nodes.filter(function (n) { return n.credit === "half"; }).length;
      function li(n) {
        var sub = n.relation === "brought" ? "brought by you" : n.relation === "assigned" ? "assigned to you" : "friend";
        var coach = n.coach_is_you ? "trains with you" : n.coach ? "trains with " + n.coach : "no trainer yet";
        var dot = n.credit === "full" || n.credit === "half"
          ? '<img class="cdot" src="icon-credit-' + n.credit + '.svg" alt="' + (n.credit === "full" ? "Full" : "Half") + ' credit" title="' + (n.credit === "full" ? "Full" : "Half") + ' credit">' : "";
        var children = kids[n.id] || [];
        return '<li><span class="node' + (n.active ? "" : " off") + '">' + dot + esc(n.name) +
          "<small>" + esc(sub) + " · " + esc(coach) + "</small></span>" +
          (children.length ? "<ul>" + children.map(li).join("") + "</ul>" : "") + "</li>";
      }
      var top = kids.root || [];
      box.innerHTML = '<h2>Student network <span class="muted">· your referral code <b>' + esc(profile.ref_code || "—") + "</b></span></h2>" +
        '<div class="stats"><div class="stat"><b>' + brought + '</b><span>brought by you</span></div>' +
        '<div class="stat"><b>' + active + "</b><span>active of " + nodes.length + "</span></div>" +
        '<div class="stat"><b>' + full + '</b><span>full-credit links</span></div>' +
        '<div class="stat"><b>' + half + "</b><span>half-credit links</span></div></div>" +
        '<div class="legend"><span><span class="sw"></span>Active</span><span><span class="sw off"></span>Inactive</span>' +
        '<span><img class="cdot" src="icon-credit-full.svg" alt="">Full credit</span><span><img class="cdot" src="icon-credit-half.svg" alt="">Half credit</span><span>No circle = no credit</span><span>Your referral credit per program they buy</span></div>' +
        (top.length ? '<div class="tree card"><ul><li><span class="node root">' + esc(net.root) +
          "<small>you</small></span><ul>" + top.map(li).join("") + "</ul></li></ul></div>"
          : '<p class="empty">No referrals yet. Share your referral code: <b>' + esc(profile.ref_code || "") + "</b>.</p>") +
        '<p class="muted small">Active or inactive only shows retention. It never changes credit.</p>';
    }, fail(box));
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
