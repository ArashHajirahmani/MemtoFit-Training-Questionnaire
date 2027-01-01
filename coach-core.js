/* Trainer portal core: email login (auth.js), RPC, decryption, helpers.
   Trainers never receive student uuids: every student call uses an opaque handle.
   Program copies are still opened with the trainer's copy key (from load_trainer_key); photos use the
   trainer's own photo key (photo-vault.js) and need an email code every 7 days. */
(function () {
  var session = null;
  var A = window.memtofitAuth;

  function param(name) {
    try { return new URLSearchParams(location.search).get(name) || ""; } catch (e) { return ""; }
  }

  /* Admin view: ?as=<trainer slug> opens that trainer's dashboard read-only with the admin's own login.
     The database lets the admin login use only the read functions below; photos stay locked.
     This list is a second guard so the page never even tries a write. */
  var VIEW_AS = param("as");
  var AUD = VIEW_AS ? "admin" : "trainer";
  var VIEW_READS = { my_account: 1, admin_trainer_view: 1, load_trainer: 1, trainer_students: 1,
    trainer_students_activity: 1, trainer_student: 1, trainer_program: 1, trainer_network: 1, trainer_ledger: 1,
    trainer_invites: 1, trainer_settings: 1, trainer_cycle_summaries: 1, trainer_voice_list: 1 };

  function readOnlyError() {
    var err = new Error("Read-only view: nothing was saved.");
    err.readOnly = true;
    notice("Read-only view: nothing was saved.");
    return Promise.reject(err);
  }

  function rpc(name, args) {
    if (VIEW_AS && !VIEW_READS[name]) return readOnlyError();
    return A.rpc(AUD, name, args || {});
  }

  function here() { return location.pathname + location.search + location.hash; }

  function goLogin(step) {
    location.replace("account.html?for=" + AUD + "&next=" + encodeURIComponent(here()) + (step && !VIEW_AS ? "&step=" + step : ""));
    return new Promise(function () {});
  }

  var noticeTimer = null;
  function notice(text) {
    var box = document.getElementById("view-toast");
    if (!box) {
      box = document.createElement("div");
      box.id = "view-toast";
      box.className = "view-toast";
      box.setAttribute("role", "status");
      document.body.appendChild(box);
    }
    box.textContent = text;
    box.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(function () { box.hidden = true; }, 3000);
  }

  function viewBanner(name) {
    if (document.getElementById("view-banner")) return;
    var bar = document.createElement("div");
    bar.id = "view-banner";
    bar.className = "view-banner";
    bar.innerHTML = "<span>Viewing as <b></b> · read only. Nothing you do here is saved, and photos stay locked.</span>" +
      '<a href="https://admin.memtofit.com/#trainers">Back to admin</a>';
    bar.querySelector("b").textContent = name;
    document.body.insertBefore(bar, document.body.firstChild);
    document.body.classList.add("view-only");
    var out = document.getElementById("signout");
    if (out) { out.textContent = "Exit view"; out.setAttribute("data-tip", "Back to the admin panel"); }
    document.title = name + " · read only · MemtoFit";
    // Forms on these pages save through the database; in this view none may send.
    document.addEventListener("submit", function (e) { e.preventDefault(); e.stopImmediatePropagation(); readOnlyError().catch(function () {}); }, true);
  }

  function startView() {
    if (!A.has("admin")) return goLogin();
    return rpc("admin_trainer_view", { p_admin: null, p_ref: VIEW_AS }).then(function (t) {
      return rpc("load_trainer", { p_tid: t.id, p_token: "" }).then(function (profile) {
        session = { id: t.id, token: "", name: t.key, profile: profile, account: {}, view: true };
        viewBanner(t.display_name || t.slug);
        return session;
      });
    }, function (err) {
      if (err && (err.login || err.status === 401)) { A.forget("admin"); return goLogin(); }
      if (err && err.denied) { document.body.innerHTML = '<p style="padding:2rem">This login is not the MemtoFit admin, or the authenticator step is missing. <a href="account.html?for=admin&amp;next=' + encodeURIComponent(here()) + '">Admin log in</a></p>'; return new Promise(function () {}); }
      throw err;
    });
  }

  function start() {
    if (VIEW_AS) return startView();
    if (!A.has("trainer")) return goLogin();
    return rpc("my_account").then(function (acc) {
      if (!acc.trainer) return goLogin();
      var id = acc.trainer.id;
      return Promise.all([rpc("load_trainer_key", { p_tid: id }), rpc("load_trainer", { p_tid: id, p_token: "" })])
        .then(function (r) {
          session = { id: id, token: "", name: r[0], profile: r[1], account: acc };
          keyNotice(acc);
          return session;
        });
    }, function (err) {
      if (err && (err.login || err.denied || err.status === 401)) { A.forget("trainer"); return goLogin(); }
      throw err;
    });
  }

  /* Banner until the trainer has a photo key: students can only share photos with a trainer who has one. */
  function keyNotice(acc) {
    if (acc.vault || document.getElementById("key-notice")) return;
    var bar = document.createElement("div");
    bar.id = "key-notice";
    bar.className = "key-notice";
    bar.innerHTML = "<span>Set up your photo key so students can share their progress photos with you.</span>" +
      '<button type="button" class="btn">Set up photo key</button>';
    var top = document.querySelector(".topbar");
    if (top && top.parentNode) top.parentNode.insertBefore(bar, top.nextSibling);
    else document.body.insertBefore(bar, document.body.firstChild);
    bar.querySelector("button").addEventListener("click", function () {
      if (!A.isUnlocked("trainer")) { goLogin("unlock"); return; }
      window.memtofitVault.ensureKey("trainer").then(function (k) { if (k) bar.remove(); }, function () {
        bar.querySelector("span").textContent = "We couldn’t set up your photo key. Please try again.";
      });
    });
  }

  function signOut() {
    if (VIEW_AS) { location.href = "https://admin.memtofit.com/#trainers"; return; }
    A.signOut("trainer", "local").then(function () { location.reload(); });
  }

  function call(name, extra) {
    var args = { p_tid: session.id, p_token: session.token };
    for (var k in extra) args[k] = extra[k];
    return rpc(name, args);
  }

  /* Edge function trainer-voice with the trainer's login: JSON, or a FormData upload. */
  function voice(action, body) {
    if (VIEW_AS) return readOnlyError();
    var cfg = window.MEMTOFIT || {};
    return A.token("trainer").then(function (bearer) {
      if (!bearer) return goLogin();
      var form = typeof FormData !== "undefined" && body instanceof FormData;
      var headers = { apikey: cfg.key, Authorization: "Bearer " + bearer };
      if (!form) headers["Content-Type"] = "application/json";
      return fetch(String(cfg.url || "").replace(/\/$/, "") + "/functions/v1/trainer-voice?action=" + encodeURIComponent(action), {
        method: "POST", headers: headers, body: form ? body : JSON.stringify(body || {})
      }).then(function (res) {
        return res.text().then(function (text) {
          var data = {};
          try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { error: text }; }
          if (!res.ok) {
            var err = new Error(data.error || "failed");
            err.status = res.status;
            throw err;
          }
          return data;
        });
      });
    });
  }

  function decryptJSON(packed) {
    return window.memtofitCrypto.decryptPlan(session.name, packed).then(JSON.parse);
  }

  function decryptBlob(packed, mime) {
    return window.memtofitCrypto.decryptBlob(session.name, packed, mime);
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  function asDate(value) {
    if (!value) return null;
    var s = String(value);
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    var d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }

  function fmtDate(value, withYear) {
    var d = asDate(value);
    if (!d) return "";
    var out = MONTHS[d.getMonth()] + " " + d.getDate();
    if (withYear !== false) out += ", " + d.getFullYear();
    return out;
  }

  function today() { var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }

  /* "New program due" (admin decision, 2026-12-30): a published program in its last 7 days, or ended up to 14 days
     ago, while the student has not asked for a new one (status still "published"). Returns the days left (0 or less
     once ended), else null. The 5 pm email uses the same window (migration 20270103_cycle_due.sql). */
  function cycleDue(status, endOn) {
    var end = asDate(endOn);
    if (status !== "published" || !end) return null;
    var left = Math.round((end - today()) / 86400000);
    return left <= 7 && left >= -14 ? left : null;
  }
  function dueText(left, endOn) {
    return left > 0 ? "ends " + fmtDate(endOn, false) : left === 0 ? "ends today" : "ended " + fmtDate(endOn, false);
  }

  function progress(startOn, weeks, endOn) {
    var start = asDate(startOn);
    var total = Number(weeks) || 0;
    if (!start || !total) return { pct: 0, label: "No program yet", week: 0, total: 0 };
    var end = asDate(endOn) || new Date(start.getTime() + total * 7 * 86400000);
    var now = today();
    if (now < start) {
      return { pct: 0, week: 0, total: total, label: "Starts " + WEEKDAYS[start.getDay()] + " " + fmtDate(start, false) };
    }
    if (now >= end) return { pct: 100, week: total, total: total, label: "Finished · " + total + " weeks" };
    var week = Math.min(total, Math.floor((now - start) / (7 * 86400000)) + 1);
    var pct = Math.min(100, Math.max(4, Math.round(((now - start) / (end - start)) * 100)));
    return { pct: pct, week: week, total: total, label: "Week " + week + " of " + total };
  }

  var STATUS = {
    intake: ["Intake", "New intake: read it, add your notes and questions"],
    screening: ["Checking", "New intake: MemtoFit is checking it before you see it"],
    pending: ["Pending", "AI plan ready: adjust and approve before it is published"],
    changes: ["Changes requested", "Your comments were sent; waiting for the new version"],
    published: ["Published", "Program is running; no change needed"],
    review: ["Review", "First week, and the student left feedback"],
    archived: ["Archived", "Frozen for reference"],
    none: ["No program", "Nothing submitted yet"]
  };

  function badge(status) {
    var s = STATUS[status] || STATUS.none;
    return '<span class="badge st-' + esc(status || "none") + '" data-tip="' + esc(s[1]) + '">' + esc(s[0]) + "</span>";
  }

  function bar(p) {
    return '<div class="wk"><div class="wk-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' +
      p.pct + '"><span style="width:' + p.pct + '%"></span></div><small>' + esc(p.label) + "</small></div>";
  }

  function link(page, extra) {
    var q = VIEW_AS ? "?as=" + encodeURIComponent(VIEW_AS) : "?t=" + encodeURIComponent(session.id);
    for (var k in extra || {}) q += "&" + k + "=" + encodeURIComponent(extra[k]);
    return page + q;
  }

  function money(n) {
    var v = Number(n) || 0;
    return (v < 0 ? "−$" : "$") + Math.abs(v).toFixed(2) + " CAD";
  }

  /* Short hover tips: any element with data-tip="…" (one shared box, never clipped by cards). */
  (function tips() {
    var box = null, owner = null;
    function show(el) {
      var text = el.getAttribute("data-tip");
      if (!text) return;
      if (!box) { box = document.createElement("div"); box.className = "tipbox"; box.setAttribute("role", "tooltip"); document.body.appendChild(box); }
      owner = el;
      box.textContent = text;
      box.hidden = false;
      var r = el.getBoundingClientRect();
      var w = box.offsetWidth, h = box.offsetHeight;
      var left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
      var top = r.top - h - 8;
      if (top < 8) top = r.bottom + 8;
      box.style.left = left + "px";
      box.style.top = top + "px";
    }
    function hide(el) { if (box && (!el || el === owner)) { box.hidden = true; owner = null; } }
    document.addEventListener("mouseover", function (e) {
      var el = e.target.closest && e.target.closest("[data-tip]");
      if (el && el !== owner) show(el); else if (!el) hide();
    });
    document.addEventListener("focusin", function (e) { var el = e.target.closest && e.target.closest("[data-tip]"); if (el) show(el); });
    document.addEventListener("focusout", function () { hide(); });
    document.addEventListener("scroll", function () { hide(); }, true);
    document.addEventListener("click", function () { hide(); });
  })();

  window.coach = {
    start: start,
    signOut: signOut,
    call: call,
    rpc: rpc,
    voice: voice,
    goLogin: goLogin,
    decryptJSON: decryptJSON,
    decryptBlob: decryptBlob,
    param: param,
    esc: esc,
    fmtDate: fmtDate,
    asDate: asDate,
    progress: progress,
    cycleDue: cycleDue,
    dueText: dueText,
    badge: badge,
    bar: bar,
    link: link,
    money: money,
    STATUS: STATUS,
    session: function () { return session; },
    viewOnly: function () { return !!VIEW_AS; }
  };
})();
