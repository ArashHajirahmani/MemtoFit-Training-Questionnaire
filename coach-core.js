/* Trainer portal core: sign-in (trainer uuid + name), RPC, decryption, helpers.
   Trainers never receive student uuids: every student call uses an opaque handle. */
(function () {
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var session = null;

  function rpc(name, args) {
    var base = String(window.MEMTOFIT.url || "").replace(/\/$/, "");
    return fetch(base + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: {
        apikey: window.MEMTOFIT.key,
        Authorization: "Bearer " + window.MEMTOFIT.key,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(args)
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (text) {
          var err = new Error("request failed");
          err.status = res.status;
          err.denied = text.indexOf("not allowed") !== -1;
          throw err;
        });
      }
      if (res.status === 204) return null;
      return res.text().then(function (text) { return text ? JSON.parse(text) : null; });
    });
  }

  function param(name) {
    try { return new URLSearchParams(location.search).get(name) || ""; } catch (e) { return ""; }
  }

  function trainerId() {
    var raw = String(param("t")).trim();
    return UUID.test(raw) ? raw.toLowerCase() : "";
  }

  function normalize(value) { return String(value || "").toLowerCase().replace(/\s+/g, ""); }

  function sha256(text) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return (b < 16 ? "0" : "") + b.toString(16);
      }).join("");
    });
  }

  function storeKey(id) { return "memtofit-trainer-" + id; }

  function overlay(message) {
    var el = document.getElementById("coach-gate");
    if (!el) {
      el = document.createElement("div");
      el.id = "coach-gate";
      el.innerHTML = '<form><p class="q">Trainer sign-in</p><p class="hint">Type the name for this trainer link.</p>' +
        '<p class="err" hidden></p><input type="text" autocomplete="name" aria-label="Trainer name">' +
        '<button type="submit">Continue</button></form>';
      document.body.appendChild(el);
    }
    var err = el.querySelector(".err");
    err.hidden = !message;
    err.textContent = message || "";
    el.hidden = false;
    return el;
  }

  function tryOpen(id, name) {
    return sha256(name).then(function (token) {
      return rpc("load_trainer", { p_tid: id, p_token: token }).then(function (profile) {
        try { localStorage.setItem(storeKey(id), name); } catch (e) {}
        session = { id: id, token: token, name: name, profile: profile };
        return session;
      });
    });
  }

  function prompt(id, message) {
    var el = overlay(message);
    var form = el.querySelector("form");
    var input = el.querySelector("input");
    var button = el.querySelector("button");
    input.value = "";
    input.focus();
    return new Promise(function (resolve) {
      function onSubmit(e) {
        e.preventDefault();
        var name = normalize(input.value);
        if (!name) return;
        button.disabled = true;
        tryOpen(id, name).then(function (s) {
          form.removeEventListener("submit", onSubmit);
          el.hidden = true;
          button.disabled = false;
          resolve(s);
        }, function (err) {
          button.disabled = false;
          var box = el.querySelector(".err");
          box.hidden = false;
          box.textContent = err && err.denied ? "That name does not open this trainer link." : "Could not reach the server. Try again.";
          input.focus();
        });
      }
      form.addEventListener("submit", onSubmit);
    });
  }

  function start() {
    var id = trainerId();
    if (!id) return Promise.reject(new Error("no-link"));
    var saved = "";
    try { saved = localStorage.getItem(storeKey(id)) || ""; } catch (e) {}
    if (!saved) return prompt(id, "");
    return tryOpen(id, saved).catch(function (err) {
      try { localStorage.removeItem(storeKey(id)); } catch (e) {}
      return prompt(id, err && err.denied ? "That name does not open this trainer link." : "Could not reach the server. Try again.");
    });
  }

  function signOut() {
    if (session) { try { localStorage.removeItem(storeKey(session.id)); } catch (e) {} }
    location.reload();
  }

  function call(name, extra) {
    var args = { p_tid: session.id, p_token: session.token };
    for (var k in extra) args[k] = extra[k];
    return rpc(name, args);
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
    intake: ["Intake", "Waiting for the student's and your input"],
    pending: ["Pending", "AI plan ready: adjust and confirm before it is published"],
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
    var q = "?t=" + encodeURIComponent(session.id);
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
    decryptJSON: decryptJSON,
    decryptBlob: decryptBlob,
    param: param,
    esc: esc,
    fmtDate: fmtDate,
    asDate: asDate,
    progress: progress,
    badge: badge,
    bar: bar,
    link: link,
    money: money,
    STATUS: STATUS,
    session: function () { return session; }
  };
})();
