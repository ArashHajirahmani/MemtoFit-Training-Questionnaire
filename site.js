// Public site (landing, How it works, Pricing): the "Get in touch" form and the Log in dialog.
// Needs config.js. The form works like "Let's Train Together" on a trainer's profile, but the message is not tied to
// a trainer: it goes to submit_site_lead and reaches Memtoria (trainer_admin.py leads). Cloudflare Turnstile loads
// only when Send is pressed, and only if build_trainers.py stamped a site key into the form.
(function () {
  var opened = Date.now();

  // ---- Log in ----
  // MemtoFit has no password: a personal link plus the name typed once opens it, and the device remembers that name.
  // The dialog lists the people remembered on this device; otherwise it explains how to get in.
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  function remembered() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i) || "";
        var m = key.match(/^memtofit-(slot|trainer)-(.+)$/);
        if (!m || !UUID.test(m[2])) continue;
        var name = String(localStorage.getItem(key) || "").trim();
        if (!name) continue;
        out.push({
          name: name.charAt(0).toUpperCase() + name.slice(1),
          trainer: m[1] === "trainer",
          href: m[1] === "trainer" ? "coach.html?t=" + m[2] : "./?s=" + m[2]
        });
      }
    } catch (err) {}
    return out.sort(function (a, b) { return a.trainer - b.trainer || a.name.localeCompare(b.name); });
  }
  function esc(text) {
    return String(text).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function contactHref() {
    return document.getElementById("contact") ? "#contact" : "./#contact";
  }
  function openLogin(e) {
    var dlg = document.getElementById("login");
    if (!dlg || typeof dlg.showModal !== "function") return;
    e.preventDefault();
    var people = remembered();
    var list = people.length
      ? '<p>Continue on this device as:</p><ul class="known">' + people.map(function (p) {
          return '<li><a href="' + esc(p.href) + '"><span>' + esc(p.name) + "</span>" +
            (p.trainer ? "<small>Trainer</small>" : "") + "</a></li>";
        }).join("") + "</ul>"
      : "";
    dlg.innerHTML = '<h2 id="login-title">Log in</h2>' + list +
      "<p>There is no password. Open the personal link we sent you by message, on this device, and type your name once.</p>" +
      "<p>Lost your link? Get in touch and we’ll send it again.</p>" +
      '<div class="acts"><button type="button" class="close">Close</button><a href="' + contactHref() + '" class="to-contact">Get in touch</a></div>';
    dlg.querySelector(".close").addEventListener("click", function () { dlg.close(); });
    dlg.querySelector(".to-contact").addEventListener("click", function () { dlg.close(); });
    dlg.addEventListener("click", function (ev) { if (ev.target === dlg) dlg.close(); });
    dlg.showModal();
  }
  var loginLinks = document.querySelectorAll("[data-login]");
  for (var i = 0; i < loginLinks.length; i++) loginLinks[i].addEventListener("click", openLogin);

  // ---- Get in touch ----
  var form = document.getElementById("site-lead");
  if (!form) return;
  var msg = form.querySelector(".msg");
  var btn = form.querySelector("button");
  var box = form.querySelector(".cf");
  var siteKey = form.dataset.turnstile || "";
  var widget = null;
  var run = 0;
  var waiting = [];
  function say(kind, text) {
    msg.hidden = false;
    msg.className = kind ? "msg " + kind : "msg";
    msg.textContent = text;
  }
  function fail(text) {
    run++;
    btn.disabled = false;
    box.classList.remove("on");
    say("err", text);
  }
  function dropWidget() {
    if (widget !== null && window.turnstile) window.turnstile.remove(widget);
    widget = null;
    box.textContent = "";
  }
  function loadTurnstile(done) {
    if (window.turnstile) return done(window.turnstile);
    waiting.push(done);
    if (waiting.length > 1) return;
    function finish(ts) {
      var list = waiting;
      waiting = [];
      list.forEach(function (fn) { fn(ts); });
    }
    window.memtofitTurnstile = function () { finish(window.turnstile); };
    var s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=memtofitTurnstile";
    s.onerror = function () { s.remove(); finish(null); };
    document.head.appendChild(s);
  }
  function check(done) {
    if (!siteKey) return done("");
    var mine = ++run;
    loadTurnstile(function (ts) {
      if (mine !== run) return;
      if (!ts) return fail("The safety check could not load. Please try again in a moment.");
      dropWidget();
      widget = ts.render(box, {
        sitekey: siteKey,
        action: "site_lead",
        appearance: "interaction-only",
        theme: "light",
        size: "flexible",
        retry: "never",
        callback: function (token) {
          if (mine !== run) return;
          box.classList.remove("on");
          done(token);
        },
        "before-interactive-callback": function () {
          if (mine !== run) return;
          box.classList.add("on");
          say("", "Please confirm you are human to send your message.");
        },
        "error-callback": function () {
          if (mine === run) fail("The safety check did not pass. Please press Send again.");
          return true;
        },
        "timeout-callback": function () {
          if (mine === run) fail("The safety check timed out. Please press Send again.");
        }
      });
    });
  }
  function send(text, token) {
    var cfg = window.MEMTOFIT || {};
    var body = { p_message: text, p_hp: form.website.value, p_ms: Date.now() - opened };
    if (token) body.p_token = token;
    say("", "Sending…");
    fetch(String(cfg.url || "").replace(/\/$/, "") + "/rest/v1/rpc/submit_site_lead", {
      method: "POST",
      headers: { apikey: cfg.key, Authorization: "Bearer " + cfg.key, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (res) {
      if (!res.ok) throw new Error(String(res.status));
      dropWidget();
      form.message.value = "";
      form.message.disabled = true;
      btn.disabled = true;
      say("ok", "Thank you. We’ll contact you soon.");
    }).catch(function () {
      fail("That did not send. Please try again in a moment.");
    });
  }
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var text = form.message.value.trim();
    if (text.length < 8) { say("err", "Please add a way to reach you."); return; }
    btn.disabled = true;
    say("", "Sending…");
    check(function (token) { send(text, token); });
  });
})();
