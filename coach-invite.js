/* Trainer dashboard extras: install the trainer app, share the public profile, and invite a student.
   An invite link is one-time and carries only a random token (after "#", so it never reaches a server log).
   The student's own link is made when they accept with their email login, and the trainer never sees it. */
(function () {
  var C = window.coach;
  var esc = C.esc;
  var deferred = null;   // Chrome / Edge / Android install prompt

  function standalone() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
  }
  function ios() {
    var ua = navigator.userAgent || "";
    return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  }

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferred = e;
    showInstall();
  });
  window.addEventListener("appinstalled", function () {
    deferred = null;
    var b = document.getElementById("install-app");
    if (b) b.hidden = true;
  });
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js?v=5").catch(function () {}); });
  }

  function showInstall() {
    var b = document.getElementById("install-app");
    if (b) b.hidden = standalone() || !(deferred || ios());
  }

  function installClick() {
    var tip = document.getElementById("install-tip");
    if (deferred) {
      deferred.prompt();
      deferred.userChoice.then(function (c) {
        if (c && c.outcome === "accepted") document.getElementById("install-app").hidden = true;
        deferred = null;
      });
      return;
    }
    if (tip) tip.hidden = !tip.hidden;
  }

  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { window.prompt("Copy:", text); });
    } else {
      window.prompt("Copy:", text);
    }
  }

  function flash(id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.hidden = false;
    setTimeout(function () { el.hidden = true; }, 2500);
  }

  /* The dashboard band: Share my profile (Copy my profile URL where sharing is not available), Invite a student,
     and Install app under the balance. */
  function mount(profile, profileUrl) {
    var share = document.getElementById("copy-url");
    var canShare = typeof navigator.share === "function";
    if (share) {
      if (canShare) {
        share.textContent = "Share my profile";
        share.setAttribute("data-tip", "Send your public profile to someone");
      }
      share.addEventListener("click", function () {
        if (canShare) {
          navigator.share({ title: profile.display_name + " · MemtoFit", url: profileUrl }).catch(function (err) {
            if (err && err.name === "AbortError") return;
            copyText(profileUrl, function () { flash("copy-done"); });
          });
          return;
        }
        copyText(profileUrl, function () { flash("copy-done"); });
      });
    }
    var invite = document.getElementById("invite-btn");
    if (invite) invite.addEventListener("click", function () { openInvite(profile); });
    var install = document.getElementById("install-app");
    if (install) install.addEventListener("click", installClick);
    showInstall();
  }

  function installHtml() {
    return '<button class="install" type="button" id="install-app" hidden data-tip="Add the trainer dashboard to your phone or computer">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg><span>Install app</span></button>' +
      '<p class="install-tip" id="install-tip" hidden>On iPhone or iPad: tap <b>Share</b> <span aria-hidden="true">⎋</span>, then <b>Add to Home Screen</b>.</p>';
  }

  function inviteUrl(token) {
    return location.origin + "/join.html#" + token;
  }

  /* Friendly and short on purpose: the join page explains the steps. */
  function sendText(profile, name, url) {
    return "Hi " + name + ",\n" +
      "I\u2019d love to help you improve your gym training and reach your fitness goals!\n\n" +
      "Join me on MemtoFit. Accept the invitation and tell us a little about yourself, your experience, and your goals.\n\n" +
      "I\u2019ll review your profile and work with you to build a training program that fits your needs.\n\n" + url;
  }

  /* Invite dialog: details → confirm → link. */
  function openInvite(profile, again) {
    var dlg = document.getElementById("invite-dlg");
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "invite-dlg";
      dlg.className = "invite";
      document.body.appendChild(dlg);
    }
    var state = { name: "", message: "" };

    function step1() {
      dlg.innerHTML =
        '<form method="dialog" novalidate>' +
          "<h2>Invite a student</h2>" +
          '<p class="muted small">They get a one-time link, create their own account, and then show up under My students.</p>' +
          '<label for="inv-name">Student\'s name</label>' +
          '<input id="inv-name" maxlength="40" autocomplete="off" required value="' + esc(state.name) + '">' +
          '<label for="inv-msg">Message to them <span class="muted">(optional)</span></label>' +
          '<textarea id="inv-msg" maxlength="500" rows="3" placeholder="A short note from you, shown when they open the link.">' + esc(state.message) + "</textarea>" +
          '<p class="err" hidden></p>' +
          '<div class="acts"><button class="btn ghost" type="button" data-act="close">Cancel</button>' +
          '<button class="btn" type="submit">Continue</button></div>' +
        "</form>";
      var form = dlg.querySelector("form");
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        state.name = dlg.querySelector("#inv-name").value.replace(/\s+/g, " ").trim();
        state.message = dlg.querySelector("#inv-msg").value.trim();
        if (!state.name) { say("Enter the student's name."); return; }
        step2();
      });
      wireClose();
      setTimeout(function () { dlg.querySelector("#inv-name").focus(); }, 30);
    }

    function step2() {
      dlg.innerHTML =
        "<h2>Invite " + esc(state.name) + "?</h2>" +
        '<ul class="inv-facts">' +
          "<li>You get a link to send to " + esc(state.name) + " yourself (WhatsApp, Telegram, email…).</li>" +
          "<li>It works once and expires in 40 days.</li>" +
          "<li>" + esc(state.name) + " is assigned to you as soon as they open it and tap Get started.</li>" +
        "</ul>" +
        (state.message ? '<blockquote class="inv-msg">' + esc(state.message) + "</blockquote>" : "") +
        '<p class="err" hidden></p>' +
        '<div class="acts"><button class="btn ghost" type="button" data-act="back">Back</button>' +
        '<button class="btn" type="button" data-act="make">Create invite link</button></div>';
      dlg.querySelector('[data-act="back"]').addEventListener("click", step1);
      var make = dlg.querySelector('[data-act="make"]');
      make.addEventListener("click", function () {
        make.disabled = true;
        make.textContent = "Creating…";
        C.call("trainer_invite_create", { p_name: state.name, p_message: state.message || null }).then(function (r) {
          step3(r.name, r.token);
          if (window.coachInvitesChanged) window.coachInvitesChanged();
        }, function (err) {
          make.disabled = false;
          make.textContent = "Create invite link";
          say(words(err));
        });
      });
    }

    function step3(name, token) {
      var url = inviteUrl(token);
      var text = sendText(profile, name, url);
      var canShare = typeof navigator.share === "function";
      dlg.innerHTML =
        "<h2>Invite link for " + esc(name) + "</h2>" +
        '<p class="muted small">Send this to ' + esc(name) + '. Only the first person who opens it and creates an account can use it.</p>' +
        '<input class="inv-link" readonly value="' + esc(url) + '" aria-label="Invite link">' +
        '<p class="small"><b>Message to send</b></p>' +
        '<pre class="inv-text">' + esc(text) + "</pre>" +
        '<div class="acts">' +
          (canShare ? '<button class="btn" type="button" data-act="share">Share…</button>' : "") +
          '<button class="btn' + (canShare ? " ghost" : "") + '" type="button" data-act="copy">Copy message</button>' +
          '<button class="btn ghost" type="button" data-act="copy-link">Copy link only</button>' +
          '<span class="muted small" id="inv-done" hidden>Copied ✓</span>' +
        "</div>" +
        '<div class="acts end"><button class="btn ghost" type="button" data-act="close">Done</button></div>';
      if (canShare) {
        dlg.querySelector('[data-act="share"]').addEventListener("click", function () {
          navigator.share({ title: "MemtoFit invite", text: text }).catch(function () {});
        });
      }
      dlg.querySelector('[data-act="copy"]').addEventListener("click", function () { copyText(text, function () { flash("inv-done"); }); });
      dlg.querySelector('[data-act="copy-link"]').addEventListener("click", function () { copyText(url, function () { flash("inv-done"); }); });
      dlg.querySelector(".inv-link").addEventListener("focus", function (e) { e.target.select(); });
      wireClose();
    }

    function say(text) {
      var err = dlg.querySelector(".err");
      if (!err) return;
      err.hidden = !text;
      err.textContent = text || "";
    }

    function wireClose() {
      Array.prototype.forEach.call(dlg.querySelectorAll('[data-act="close"]'), function (b) {
        b.addEventListener("click", function () { dlg.close(); });
      });
    }

    if (again) step3(again.name, again.token); else step1();
    if (!dlg.open) dlg.showModal();
  }

  function words(err) {
    var m = String((err && (err.message || err.msg)) || "");
    if (/too many open invites/.test(m)) return "You already have 5 open invites. Cancel one, or wait until one is used, then try again.";
    if (/too many invites today/.test(m)) return "That is the most invites for one day. Try again tomorrow.";
    if (/name length/.test(m)) return "Use a name of up to 40 characters.";
    if (/message length/.test(m)) return "Keep the message under 500 characters.";
    if (/invite closed/.test(m)) return "This invite was already used, cancelled or expired.";
    return "Could not reach the server. Try again.";
  }

  /* Open invites under My students: a new link (the old one stops working) or cancel. */
  function invitesBlock(profile) {
    var el = document.createElement("div");
    el.className = "invites";
    function load() {
      C.call("trainer_invites", {}).then(function (rows) {
        var open = (rows || []).filter(function (r) { return r.state === "open"; });
        if (!open.length) { el.innerHTML = ""; return; }
        el.innerHTML = '<h3>Invited <span class="muted">· ' + open.length + "</span></h3>" +
          '<table class="list"><tbody>' + open.map(function (r) {
            return "<tr><td><b>" + esc(r.name) + '</b><br><span class="muted small">Invited ' + esc(C.fmtDate(r.created_at)) +
              " · link expires " + esc(C.fmtDate(r.expires_at)) + "</span></td>" +
              '<td><span class="badge st-invited" data-tip="Waiting for them to open the link and create an account">Invited</span></td>' +
              '<td class="inv-acts"><button class="link" type="button" data-relink="' + esc(r.id) + '" data-name="' + esc(r.name) +
              '" data-tip="Make a new link; the old one stops working">New link</button> · ' +
              '<button class="link" type="button" data-cancel="' + esc(r.id) + '" data-name="' + esc(r.name) + '">Cancel</button></td></tr>';
          }).join("") + "</tbody></table>";
        Array.prototype.forEach.call(el.querySelectorAll("[data-relink]"), function (b) {
          b.addEventListener("click", function () {
            C.call("trainer_invite_link", { p_id: b.dataset.relink }).then(function (r) {
              openInvite(profile, { name: r.name, token: r.token });
            }, function (err) { window.alert(words(err)); load(); });
          });
        });
        Array.prototype.forEach.call(el.querySelectorAll("[data-cancel]"), function (b) {
          b.addEventListener("click", function () {
            if (!window.confirm("Cancel the invite for " + b.dataset.name + "? The link stops working.")) return;
            C.call("trainer_invite_cancel", { p_id: b.dataset.cancel }).then(load, function (err) { window.alert(words(err)); load(); });
          });
        });
      }, function () { el.innerHTML = ""; });
    }
    window.coachInvitesChanged = load;
    load();
    return el;
  }

  window.coachExtras = { mount: mount, installHtml: installHtml, invitesBlock: invitesBlock };
})();
