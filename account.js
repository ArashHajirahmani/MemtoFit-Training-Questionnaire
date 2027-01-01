/* account.html: log in, create a login (email code), forgot password (email code), unlock photos (email code,
   7 days), connect a login to a student link or trainer slot, and the admin's authenticator step.
   Query: ?for=student|trainer|admin  &s=<student link id>  &step=unlock|signup|recover  &next=/same-site/path */
(function () {
  var A = window.memtofitAuth;
  var params = new URLSearchParams(location.search);
  var AUD = { student: 1, trainer: 1, admin: 1 }[params.get("for")] ? params.get("for") : "student";
  var SLOT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.get("s") || "")
    ? params.get("s").toLowerCase() : "";
  var STEP = params.get("step") || "";
  var flow = { email: "", type: "", back: "login" };
  var siteKey = String((window.MEMTOFIT || {}).turnstile || "");

  function $(sel, root) { return (root || document).querySelector(sel); }
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function next() {
    var n = params.get("next") || "";
    if (/^\/(?!\/)[^\s\\]*$/.test(n)) return n;
    if (AUD === "trainer") return "coach.html";
    if (AUD === "student" && SLOT) return "./?s=" + SLOT;
    return "";
  }

  function show(name) {
    all("section[data-screen]").forEach(function (s) { s.hidden = s.getAttribute("data-screen") !== name; });
    all('[data-t="email"]').forEach(function (b) { b.textContent = flow.email || A.email(AUD); });
    var sec = $('section[data-screen="' + name + '"]');
    var err = sec && $(".err", sec);
    if (err) err.hidden = true;
    var first = sec && $("input", sec);
    if (first) setTimeout(function () { first.focus(); }, 30);
    return sec;
  }

  function say(sec, text) {
    var err = $(".err", sec);
    err.hidden = !text;
    err.textContent = text || "";
  }

  function words(err) {
    var m = String((err && err.message) || "");
    if (err && err.captcha) return "The safety check did not pass. Please try again.";
    var wait = m.match(/after (\d+) seconds?/i);
    if (wait) return "Please wait " + wait[1] + " seconds, then try again.";
    if (/email rate limit/i.test(m)) return "We sent many emails just now. Please try again in a few minutes.";
    if (err && err.status === 429) return "Too many tries. Please wait a few minutes and try again.";
    if (/invalid login credentials/i.test(m)) return "Wrong email or password.";
    if (/email not confirmed/i.test(m)) return "Please check your email for the 6-digit code first.";
    if (/expired|invalid/i.test(m) && /token|otp|code/i.test(m)) return "That code is wrong or has expired.";
    if (/password/i.test(m) && /(short|weak|characters|pwned|leak)/i.test(m)) return "Please choose a longer or less common password.";
    if (/signups? not allowed|user not found/i.test(m)) return "No account with that email.";
    if (err && err.status >= 500) return "The server had a problem. Please try again.";
    if (err && err.name === "TypeError") return "Could not reach the server. Check your connection.";
    return m || "Something went wrong. Please try again, or get in touch if it keeps happening.";
  }

  /* ───────── Turnstile (only on this page) ───────── */

  var tsWaiters = null;
  function turnstile(cb) {
    if (window.turnstile) return cb(window.turnstile);
    if (tsWaiters) { tsWaiters.push(cb); return; }
    tsWaiters = [cb];
    window.memtofitTs = function () { var w = tsWaiters; tsWaiters = []; w.forEach(function (f) { f(window.turnstile); }); };
    var s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=memtofitTs";
    s.async = true;
    s.onerror = function () { var w = tsWaiters; tsWaiters = null; w.forEach(function (f) { f(null); }); };
    document.head.appendChild(s);
  }

  /* A fresh one-time token for this form, or "" when no site key is set. */
  function human(sec) {
    if (!siteKey) return Promise.resolve("");
    var box = $(".ts", sec);
    return new Promise(function (resolve, reject) {
      turnstile(function (ts) {
        if (!ts) return reject(new Error("The safety check could not load. Please try again."));
        if (box.dataset.w) { try { ts.remove(box.dataset.w); } catch (e) {} }
        box.textContent = "";
        box.dataset.w = ts.render(box, {
          sitekey: siteKey, action: "login", appearance: "interaction-only", theme: "light", size: "flexible", retry: "never",
          callback: function (token) { resolve(token); },
          "error-callback": function () { reject(Object.assign(new Error("x"), { captcha: true })); return true; },
          "timeout-callback": function () { reject(Object.assign(new Error("x"), { captcha: true })); }
        });
      });
    });
  }

  /* ───────── form helper ───────── */

  function onSubmit(name, fn) {
    var sec = $('section[data-screen="' + name + '"]');
    var form = $("form", sec);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = $("button[type=submit]", form);
      var label = btn.textContent;
      btn.disabled = true;
      btn.textContent = btn.getAttribute("data-busy") || "Please wait…";  /* say what is happening, not only grey out */
      say(sec, "");
      Promise.resolve().then(function () { return fn(form, sec); }).then(function () {
        btn.disabled = false;
        btn.textContent = label;
      }, function (err) {
        btn.disabled = false;
        btn.textContent = label;
        say(sec, words(err));
      });
    });
  }

  function val(form, name) { return String(form.elements[name].value || "").trim(); }
  function newPassword(form) {
    var p = form.elements.password.value, q = form.elements.password2.value;
    if (p.length < 8) throw new Error("Use at least 8 characters.");
    if (p !== q) throw new Error("The two passwords are not the same.");
    return p;
  }
  function emailOf(form) {
    var e = val(form, "email").toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error("Please type a valid email.");
    return e;
  }

  /* ───────── after a session exists ───────── */

  function nameFor(slot) {
    try { return localStorage.getItem("memtofit-slot-" + slot) || ""; } catch (e) { return ""; }
  }
  function sha256(text) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return (b < 16 ? "0" : "") + b.toString(16); }).join("");
    });
  }
  function normalize(v) { return String(v || "").toLowerCase().replace(/\s+/g, ""); }

  function message(title, body) {
    var sec = show("msg");
    $('[data-t="msg-title"]', sec).textContent = title;
    $('[data-t="msg-body"]', sec).textContent = body;
  }

  function leave() {
    var n = next();
    if (n) { location.replace(n); return true; }
    return false;
  }

  function claimSlot(name) {
    return sha256(normalize(name)).then(function (token) {
      return A.rpc("student", "claim_slot", { p_id: SLOT, p_token: token });
    }).then(function () {
      try { localStorage.setItem("memtofit-slot-" + SLOT, normalize(name)); } catch (e) {}
    }, function (err) {
      var m = String(err.message || "");
      if (/slot has a login/.test(m)) throw new Error("This link already has an account. Log in with the email used for it.");
      if (/login has a slot/.test(m)) throw new Error("This email already belongs to another MemtoFit link.");
      if (/invite email/.test(m)) throw new Error("Please use the email MemtoFit has on file for you.");
      if (err.tooMany) throw new Error("Too many wrong names. This link is paused for 15 minutes.");
      if (err.denied) throw new Error("That name does not open this link.");
      throw err;
    });
  }

  function afterLogin() {
    return A.rpc(AUD, "my_account", {}).then(function (acc) {
      flow.email = acc.email;
      if (AUD === "admin") return adminStep(acc);
      if (AUD === "trainer") {
        if (acc.trainer) return finish(acc);
        return A.rpc("trainer", "claim_trainer", {}).then(function () { return A.rpc("trainer", "my_account", {}); })
          .then(finish, function () {
            message("Not a trainer account yet", "MemtoFit has not invited " + acc.email + " as a trainer. Ask MemtoFit to invite this email, then log in again.");
          });
      }
      if (acc.slot) {
        if (SLOT && acc.slot.id !== SLOT) {
          message("Different link", "This account belongs to another MemtoFit link. Sign out to use this one.");
          return;
        }
        try { localStorage.setItem("memtofit-slot-" + acc.slot.id, normalize(acc.slot.name)); } catch (e) {}
        return finish(acc);
      }
      if (!SLOT) {
        if (leave()) return;   // e.g. back to join.html to accept a trainer's invite
        message("Open your link first", "Open the personal link MemtoFit sent you, then create your account from the photos part of the form.");
        return;
      }
      var saved = nameFor(SLOT);
      if (!saved) { show("name"); return; }
      return claimSlot(saved).then(function () { return A.rpc("student", "my_account", {}); }).then(finish, function (err) {
        message("Could not connect this account", words(err));
      });
    }, function (err) {
      if (err.login) { A.forget(AUD); show("login"); return; }
      throw err;
    });
  }

  function finish(acc) {
    if (STEP === "unlock" && !A.isUnlocked(AUD)) return showUnlock();
    var changed = flow.passwordChanged;  /* stay here once so the person sees it worked */
    flow.passwordChanged = false;
    if (!changed && leave()) return;
    var sec = show("done");
    var note = $('[data-t="done-msg"]', sec);
    note.textContent = changed ? "Your password has been changed." : "";
    note.hidden = !changed;
    var until = A.unlockedUntil(AUD);
    $('[data-t="lock"]', sec).textContent = until * 1000 > Date.now()
      ? "Photos unlocked on this device until " + new Date(until * 1000).toLocaleString() + "."
      : "Photos are locked on this device. They unlock with an email code.";
    $('[data-t="export"]', sec).hidden = !(AUD === "trainer" && params.get("export") === "1");
    var cont = $('[data-act="continue"]', sec);
    var target = AUD === "trainer" ? "coach.html" : acc && acc.slot ? "./?s=" + acc.slot.id : "";
    cont.hidden = !target;
    cont.onclick = function () { location.href = target; };
  }

  function adminStep(acc) {
    if (!acc.admin) {
      message("Not the admin account", "This account is not the MemtoFit admin. Sign out and use the admin email.");
      return;
    }
    if (acc.admin_session) {
      // Read-only trainer view (coach.html?as=<slug>) goes straight back; anything else shows the admin screen.
      if (/^\/coach(-student)?\.html\?as=/.test(params.get("next") || "") && leave()) return;
      show("admin");
      return;
    }
    return A.user("admin").then(function (user) {
      var factors = (user.factors || []).filter(function (f) { return f.factor_type === "totp"; });
      var ready = factors.filter(function (f) { return f.status === "verified"; })[0];
      var sec = show("totp");
      if (ready) {
        flow.factor = ready.id;
        $('[data-t="totp-setup"]', sec).hidden = true;
        $('[data-t="totp-ask"]', sec).hidden = false;
        return;
      }
      var stale = factors.filter(function (f) { return f.status !== "verified"; });
      return Promise.all(stale.map(function (f) { return A.unenroll("admin", f.id).catch(function () {}); }))
        .then(function () { return A.enrollTotp("admin"); })
        .then(function (f) {
          flow.factor = f.id;
          $('[data-t="totp-setup"]', sec).hidden = false;
          $('[data-t="totp-ask"]', sec).hidden = true;
          var qr = f.totp.qr_code || "";
          $('[data-t="qr"]', sec).src = qr.trim().charAt(0) === "<" ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(qr) : qr;
          $('[data-t="secret"]', sec).textContent = f.totp.secret;
        });
    });
  }

  /* The code screen, right after an email went out. "Send a new code" waits a minute (the server's own limit). */
  var RESEND_WAIT = 60, resendTimer = null;
  var MAYBE = {
    signup: 'If this email already has a MemtoFit account, no code is sent. <a href="#" data-go="login">Log in instead</a>, or use Forgot password? there.',
    recover: "If this email has a MemtoFit account, a code is on its way."
  };
  function codeSent() {
    var sec = show("code");
    $('[data-t="sent"]', sec).hidden = true;
    var maybe = $('[data-t="maybe"]', sec);
    maybe.innerHTML = MAYBE[flow.back] || "";
    maybe.hidden = !MAYBE[flow.back];
    resendIn(RESEND_WAIT);
    return sec;
  }
  function resendIn(seconds) {
    var btn = $('[data-act="resend"]');
    var left = seconds;
    clearInterval(resendTimer);
    function tick() {
      if (left <= 0) {
        clearInterval(resendTimer);
        btn.disabled = false;
        btn.textContent = "Send a new code";
        return;
      }
      btn.disabled = true;
      btn.textContent = "Send a new code in " + left + " s";
      left -= 1;
    }
    tick();
    resendTimer = setInterval(tick, 1000);
  }
  function sendAgain(sec) {
    var email = flow.email;
    return human(sec).then(function (t) {
      if (flow.type === "recovery") return A.recover(email, t);
      if (flow.back === "unlock") return A.sendCode(email, t);
      return A.resendSignup(email, t);
    });
  }

  function showUnlock() {
    flow.email = A.email(AUD);
    show("unlock");
  }

  /* ───────── screens ───────── */

  onSubmit("login", function (form, sec) {
    var email = emailOf(form);
    return human(sec).then(function (t) { return A.signIn(AUD, email, form.elements.password.value, t); })
      .then(function () { form.reset(); return afterLogin(); }, function (err) {
        if (/email not confirmed/i.test(String(err.message))) {
          flow.email = email; flow.type = "email"; flow.back = "login";
          return human(sec).then(function (t) { return A.resendSignup(email, t); }).then(function () { codeSent(); });
        }
        throw err;
      });
  });

  onSubmit("signup", function (form, sec) {
    var email = emailOf(form);
    var pass = newPassword(form);
    return human(sec).then(function (t) { return A.signUp(email, pass, t); }).then(function (data) {
      /* An email that already has a login gets no code, and the page must not say so:
         that would let anyone check whether a person uses MemtoFit. Same screen either way. */
      if (data && data.access_token) {          // email check off on the server: signed in already
        A.forget(AUD);
        return A.signIn(AUD, email, pass, "").then(afterLogin);
      }
      flow.email = email; flow.type = "email"; flow.back = "signup";
      form.reset();
      codeSent();
    });
  });

  onSubmit("code", function (form) {
    var code = val(form, "code");
    if (!/^\d{6,10}$/.test(code.replace(/\D/g, ""))) throw new Error("Type the 6-digit code from the email.");
    var tryVerify = A.verify(AUD, flow.email, code, flow.type);
    if (flow.type === "email" && flow.back === "signup") {
      tryVerify = tryVerify.catch(function () { return A.verify(AUD, flow.email, code, "signup"); });
    }
    return tryVerify.then(function () {
      form.reset();
      if (flow.type === "recovery") { show("newpass"); return; }
      return afterLogin();
    });
  });

  onSubmit("recover", function (form, sec) {
    var email = emailOf(form);
    return human(sec).then(function (t) { return A.recover(email, t); }).then(function () {
      flow.email = email; flow.type = "recovery"; flow.back = "recover";
      form.reset();
      codeSent();
    });
  });

  onSubmit("newpass", function (form) {
    var pass = newPassword(form);
    return A.setPassword(AUD, pass).then(function () { return A.signOut(AUD, "others"); }).then(function () {
      form.reset();
      flow.passwordChanged = true;
      return afterLogin();
    });
  });

  onSubmit("unlock", function (form, sec) {
    var email = A.email(AUD);
    return human(sec).then(function (t) { return A.sendCode(email, t); }).then(function () {
      flow.email = email; flow.type = "email"; flow.back = "unlock";
      codeSent();
    });
  });

  onSubmit("name", function (form) {
    var name = val(form, "name");
    if (!name) throw new Error("Type your name.");
    return claimSlot(name).then(function () { return A.rpc("student", "my_account", {}); }).then(finish);
  });

  onSubmit("totp", function (form) {
    return A.verifyTotp("admin", flow.factor, val(form, "code")).then(function () {
      form.reset();
      return afterLogin();
    });
  });

  document.addEventListener("click", function (e) {
    var go = e.target.closest("[data-go]");
    if (go) {
      e.preventDefault();
      var to = go.getAttribute("data-go");
      var typed = $("#li-email").value;
      show(to === "back" ? flow.back : to);
      if (to === "login" && !typed && flow.email) $("#li-email").value = flow.email;
      if (to === "recover" && typed && !$("#rc-email").value) $("#rc-email").value = typed;
      return;
    }
    var act = e.target.closest("[data-act]");
    if (!act) return;
    var what = act.getAttribute("data-act");
    if (what === "resend") {
      var sec = act.closest("section");
      act.disabled = true;
      act.textContent = "Sending…";
      say(sec, "");
      $('[data-t="sent"]', sec).hidden = true;
      sendAgain(sec).then(function () {
        $('[data-t="sent"]', sec).hidden = false;
        resendIn(RESEND_WAIT);
      }, function (err) {
        var wait = String((err && err.message) || "").match(/after (\d+) seconds?/i);
        if (wait) resendIn(Number(wait[1]));
        else { clearInterval(resendTimer); act.disabled = false; act.textContent = "Send a new code"; }
        say(sec, words(err));
      });
      return;
    }
    if (what === "signout" || what === "signout-all") {
      A.signOut(AUD, what === "signout-all" ? "global" : "local").then(function () { location.reload(); });
    } else if (what === "password") {
      show("newpass");
    } else if (what === "export") {
      var line = A.exportLine(AUD);
      var box = act.closest("section");
      (navigator.clipboard ? navigator.clipboard.writeText(line) : Promise.reject()).then(function () {
        A.forget(AUD);
        $('[data-t="exported"]', box).hidden = false;
        act.disabled = true;
      }, function () { window.prompt("Copy this line, then paste it into admin_auth.py:", line); A.forget(AUD); });
    }
  });

  /* ───────── start ───────── */

  function wording() {
    var why = $('[data-t="login-why"]');
    if (AUD === "trainer") { $('[data-t="login-title"]').textContent = "Trainer log in"; why.textContent = "Log in with the email MemtoFit invited."; }
    else if (AUD === "admin") { $('[data-t="login-title"]').textContent = "Admin log in"; why.textContent = "Email, password, then your authenticator code."; }
    else why.textContent = SLOT ? "An account adds an extra layer of privacy to your photos. Only you and your trainer can see them." : "";
    all("[data-only]").forEach(function (el) {
      el.hidden = el.getAttribute("data-only").split(" ").indexOf(AUD) === -1;
    });
    if (AUD === "trainer") document.title = "MemtoFit · Trainer log in";
    if (AUD === "admin") document.title = "MemtoFit · Admin log in";
  }

  function start() {
    if (!window.crypto || !window.crypto.subtle || !window.fetch) {
      $("#fatal").hidden = false;
      $("#fatal").textContent = "This browser is too old to log in to MemtoFit. Please update it or use another browser.";
      return;
    }
    wording();
    if (!A.has(AUD)) {
      show(STEP === "signup" && AUD !== "admin" ? "signup" : STEP === "recover" ? "recover" : "login");
      return;
    }
    afterLogin().catch(function (err) {
      if (err && (err.status === 401 || err.status === 403)) { A.forget(AUD); show("login"); return; }
      message("Could not load your account", words(err));
    });
  }

  start();
})();
