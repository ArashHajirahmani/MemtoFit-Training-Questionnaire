// The one contact form of the site: "Get in touch" (landing, How it works, Pricing) and "Let's Train Together"
// (trainer profiles). Needs config.js. Each form carries:
//   data-lead       the trainer's slug on a profile, empty on the site pages
//   data-turnstile  the Cloudflare Turnstile site key (public; stamped by build_trainers.py)
//   data-thanks     optional thank-you line
// A link with data-plan (the Pricing page's Select buttons) puts "Plan: <name>" on the message's first line,
// keeps whatever was already typed, and moves to the form.
// Messages go to submit_lead (supabase/migrations/20261213_lead_email.sql) and reach Memtoria only
// (trainer_admin.py leads, and an email to each admin), never a trainer. Site pages also send their path.
// Cloudflare's script is fetched on the first Send, never on page load;
// most people pass without seeing anything, and a checkbox appears above Send only when Cloudflare wants one.
(function () {
  var PLAN = /^Plan: [^\n]*\n?/;
  var opened = Date.now();
  var waiting = [];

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

  function setup(form) {
    var msg = form.querySelector(".msg");
    var btn = form.querySelector("button[type=submit]");
    var box = form.querySelector(".cf");
    var siteKey = form.dataset.turnstile || "";
    var widget = null;
    var run = 0;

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
    // Tokens are single-use: every press of Send renders a fresh widget and drops the last one.
    function dropWidget() {
      if (widget !== null && window.turnstile) window.turnstile.remove(widget);
      widget = null;
      box.textContent = "";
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
          action: "lead",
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
            if (mine === run) fail("We couldn’t complete the safety check. Please send your message again.");
            return true;
          },
          "timeout-callback": function () {
            if (mine === run) fail("The safety check took too long. Please send your message again.");
          }
        });
      });
    }
    function send(text, token) {
      var cfg = window.MEMTOFIT || {};
      var body = { p_message: text, p_hp: form.website.value, p_ms: Date.now() - opened };
      if (form.dataset.lead) body.p_slug = form.dataset.lead;
      else body.p_page = location.pathname;  // names the page in the admin's email
      if (token) body.p_token = token;
      say("", "Sending…");
      fetch(String(cfg.url || "").replace(/\/$/, "") + "/rest/v1/rpc/submit_lead", {
        method: "POST",
        headers: { apikey: cfg.key, Authorization: "Bearer " + cfg.key, "Content-Type": "application/json" },
        body: JSON.stringify(body)
      }).then(function (res) {
        if (res.ok) {
          dropWidget();
          form.message.value = "";
          form.message.disabled = true;
          btn.disabled = true;
          say("ok", form.dataset.thanks || "Thank you. Your message was sent, and we’ll get back to you soon.");
          return;
        }
        return res.json().catch(function () { return {}; }).then(function (err) {
          dropWidget();
          var why = String((err && err.message) || "");
          if (why === "check failed") fail("We couldn’t complete the safety check. Please send your message again.");
          else if (why === "busy") fail("We’re receiving many messages right now. Please try again in a few minutes.");
          else fail("Your message wasn’t sent. Please try again. Your text is still here.");
        });
      }, function () {
        dropWidget();
        fail("Your message wasn’t sent. Please try again. Your text is still here.");
      });
    }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var text = form.message.value.trim();
      if (text.replace(PLAN, "").trim().length < 8) { say("err", "Please include a phone number, email address or another way to contact you."); return; }
      btn.disabled = true;
      say("", "Sending…");
      check(function (token) { send(text, token); });
    });
  }

  var forms = document.querySelectorAll("form[data-lead]");
  for (var i = 0; i < forms.length; i++) setup(forms[i]);

  document.addEventListener("click", function (e) {
    var link = e.target.closest && e.target.closest("a[data-plan]");
    if (!link) return;
    var form = document.getElementById("site-lead");
    if (!form || form.message.disabled) return;  // after Send, just follow the link
    e.preventDefault();
    var rest = form.message.value.replace(PLAN, "");
    form.message.value = "Plan: " + link.dataset.plan + "\n" + rest;
    var tiers = document.querySelectorAll(".tier");
    for (var j = 0; j < tiers.length; j++) tiers[j].classList.toggle("picked", tiers[j].contains(link));
    var picks = document.querySelectorAll(".tier .pick");
    for (var k = 0; k < picks.length; k++) {
      var on = picks[k].closest(".tier").classList.contains("picked");
      picks[k].textContent = on ? "Selected" : "Select";
      picks[k].setAttribute("aria-label", (on ? "Selected: " : "Select ") + picks[k].dataset.plan.replace(/ \(.*$/, ""));
    }
    var msg = form.querySelector(".msg");
    if (msg) msg.hidden = true;
    document.getElementById("contact").scrollIntoView({ behavior: "smooth", block: "start" });
    if (history.replaceState) history.replaceState(null, "", "#contact");
    form.message.focus({ preventScroll: true });
    var end = form.message.value.length;
    form.message.setSelectionRange(end, end);
  });
})();
