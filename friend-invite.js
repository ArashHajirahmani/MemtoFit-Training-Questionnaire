/* Student home: Invite a friend. Same flow as a trainer's invite (coach-invite.js): details → confirm → link.
   A student with an assigned trainer may recommend them (ticked by default; the photo greys out when unticked).
   The link join.html#f.<token> is one-time and carries only a random token (after "#", so it never reaches a
   server log). The friend's own link is made when they accept with their email login; the student never sees it. */
(function () {
  var S = window.memtofitSlot;
  var session = null;

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function day(iso) {
    var d = new Date(iso);
    return isNaN(d) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  function photo(t) { return t && t.slug ? "trainers/img/" + encodeURIComponent(t.slug) + ".jpg" : ""; }
  function inviteUrl(token) { return location.origin + "/join.html#f." + token; }

  var TITLE = "Give your friend\u2019s workout plan a boost!";

  /* Friendly and short on purpose: the join page explains the steps. */
  function sendText(r, url) {
    return "Hey " + r.name + ",\n" +
      (r.from || "Your friend") + " thinks we can help you take your gym program to the next level!\n\n" +
      "They\u2019ve invited you to join MemtoFit" +
      (r.trainer ? " and recommended " + r.trainer.display_name + " as a trainer" : "") + ".\n" +
      "Accept the invitation, tell us a little about yourself and your fitness goals, and we\u2019ll help you get started with the right trainer.\n" +
      "Let\u2019s get your training journey going!\n\n" + url;
  }

  function words(err) {
    var m = String((err && (err.text || err.message)) || "");
    if (/too many open invites/.test(m)) return "You already have 5 open invites. Cancel one, or wait until one is used, then try again.";
    if (/too many invites today/.test(m)) return "That is the most invites for one day. Try again tomorrow.";
    if (/name length/.test(m)) return "Use a name of up to 40 characters.";
    if (/message length/.test(m)) return "Keep the message under 500 characters.";
    if (/invite closed/.test(m)) return "This invite was already used, cancelled or expired.";
    if (err && (err.login || err.denied)) return "Open MemtoFit again from your own link, then try again.";
    return "Could not reach MemtoFit. Check your connection and try again.";
  }

  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { window.prompt("Copy:", text); });
    } else {
      window.prompt("Copy:", text);
    }
  }

  function dialog() {
    var dlg = document.getElementById("friend-dlg");
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "friend-dlg";
      dlg.className = "fi-dlg";
      dlg.setAttribute("aria-label", "Invite a friend");
      document.body.appendChild(dlg);
    }
    return dlg;
  }

  function open(again) {
    var dlg = dialog();
    var state = { name: "", message: "", recommend: true, data: null };

    function say(text) {
      var el = dlg.querySelector(".err");
      if (!el) return;
      el.hidden = !text;
      el.textContent = text || "";
    }
    function wireClose() {
      Array.prototype.forEach.call(dlg.querySelectorAll('[data-act="close"]'), function (b) {
        b.addEventListener("click", function () { dlg.close(); });
      });
    }

    function loading() {
      dlg.innerHTML = "<h2>" + TITLE + '</h2><p class="muted">One moment…</p>' +
        '<div class="acts"><button class="btn ghost" type="button" data-act="close">Close</button></div>';
      wireClose();
      S.friendInvites(session).then(function (data) {
        state.data = data || { trainer: null, invites: [] };
        step1();
      }, function (err) {
        dlg.innerHTML = "<h2>" + TITLE + '</h2><p class="err">' + esc(words(err)) + "</p>" +
          '<div class="acts"><button class="btn ghost" type="button" data-act="close">Close</button></div>';
        wireClose();
      });
    }

    function coachRow(t) {
      if (!t) return "";
      var src = photo(t);
      return '<label class="fi-coach' + (state.recommend ? "" : " off") + '">' +
        '<input type="checkbox" id="fi-rec"' + (state.recommend ? " checked" : "") + ">" +
        (src ? '<img src="' + esc(src) + '" alt="" width="48" height="48">' : "") +
        "<span>Recommend <b>" + esc(t.display_name) + "</b> as their coach</span></label>";
    }

    function listHtml(rows) {
      rows = (rows || []).filter(function (r) { return r.state === "open" || r.state === "accepted"; });
      if (!rows.length) return "";
      return '<h3>Your invites</h3><ul class="fi-list">' + rows.map(function (r) {
        var open = r.state === "open";
        return "<li><span><b>" + esc(r.name) + '</b><br><span class="muted small">' +
          (open ? "Invited " + esc(day(r.created_at)) + " · link expires " + esc(day(r.expires_at))
                : "Joined " + esc(day(r.accepted_at))) + "</span></span>" +
          (open ? '<span class="fi-acts"><button class="link" type="button" data-relink="' + esc(r.id) +
                  '">New link</button> · <button class="link" type="button" data-cancel="' + esc(r.id) +
                  '" data-name="' + esc(r.name) + '">Cancel</button></span>'
                : '<span class="fi-joined">Joined ✓</span>') + "</li>";
      }).join("") + "</ul>";
    }

    function step1() {
      var t = state.data.trainer;
      dlg.innerHTML =
        '<form method="dialog" novalidate>' +
          "<h2>" + TITLE + "</h2>" +
          '<p class="muted small">Invite a friend to MemtoFit and help them take their training to the next level.</p>' +
          '<label for="fi-name">Friend\'s name</label>' +
          '<input id="fi-name" maxlength="40" autocomplete="off" required value="' + esc(state.name) + '">' +
          '<label for="fi-msg">Personal message <span class="muted">(optional)</span></label>' +
          '<textarea id="fi-msg" maxlength="500" rows="3" placeholder="A short note from you, shown when they open the link.">' + esc(state.message) + "</textarea>" +
          coachRow(t) +
          '<p class="err" hidden></p>' +
          '<div class="acts"><button class="btn ghost" type="button" data-act="close">Cancel</button>' +
          '<button class="btn" type="submit">Continue</button></div>' +
        "</form>" + listHtml(state.data.invites);
      var rec = dlg.querySelector("#fi-rec");
      if (rec) {
        rec.addEventListener("change", function () {
          state.recommend = rec.checked;
          rec.parentNode.classList.toggle("off", !rec.checked);
        });
        var img = rec.parentNode.querySelector("img");
        if (img) img.addEventListener("error", function () { img.remove(); });
      }
      dlg.querySelector("form").addEventListener("submit", function (e) {
        e.preventDefault();
        state.name = dlg.querySelector("#fi-name").value.replace(/\s+/g, " ").trim();
        state.message = dlg.querySelector("#fi-msg").value.trim();
        if (!state.name) { say("Enter your friend's name."); return; }
        step2();
      });
      Array.prototype.forEach.call(dlg.querySelectorAll("[data-relink]"), function (b) {
        b.addEventListener("click", function () {
          b.disabled = true;
          S.friendInviteLink(session, b.dataset.relink).then(step3, function (err) { window.alert(words(err)); loading(); });
        });
      });
      Array.prototype.forEach.call(dlg.querySelectorAll("[data-cancel]"), function (b) {
        b.addEventListener("click", function () {
          if (!window.confirm("Cancel the invite for " + b.dataset.name + "? The link stops working.")) return;
          S.friendInviteCancel(session, b.dataset.cancel).then(loading, function (err) { window.alert(words(err)); loading(); });
        });
      });
      wireClose();
      setTimeout(function () { var n = dlg.querySelector("#fi-name"); if (n) n.focus(); }, 30);
    }

    function step2() {
      var t = state.data.trainer;
      var rec = !!(t && state.recommend);
      dlg.innerHTML =
        "<h2>Invite " + esc(state.name) + "?</h2>" +
        '<ul class="fi-facts">' +
          "<li>You get a link to send to " + esc(state.name) + " yourself (WhatsApp, Telegram, email…).</li>" +
          "<li>It works once and expires in 40 days.</li>" +
          (rec ? "<li>" + esc(t.display_name) + " is recommended as their coach. " + esc(state.name) +
                 " can keep or untick that when they join.</li>" : "") +
        "</ul>" +
        (state.message ? '<blockquote class="fi-msg">' + esc(state.message) + "</blockquote>" : "") +
        '<p class="err" hidden></p>' +
        '<div class="acts"><button class="btn ghost" type="button" data-act="back">Back</button>' +
        '<button class="btn" type="button" data-act="make">Create invite link</button></div>';
      dlg.querySelector('[data-act="back"]').addEventListener("click", step1);
      var make = dlg.querySelector('[data-act="make"]');
      make.addEventListener("click", function () {
        make.disabled = true;
        make.textContent = "Creating…";
        S.friendInviteCreate(session, state.name, state.message, rec).then(step3, function (err) {
          make.disabled = false;
          make.textContent = "Create invite link";
          say(words(err));
        });
      });
    }

    function step3(r) {
      var url = inviteUrl(r.token);
      var text = sendText(r, url);
      var canShare = typeof navigator.share === "function";
      dlg.innerHTML =
        "<h2>Invite link for " + esc(r.name) + "</h2>" +
        '<p class="muted small">Send this to ' + esc(r.name) + ". Only the first person who opens it and creates an account can use it.</p>" +
        '<input class="fi-link" readonly value="' + esc(url) + '" aria-label="Invite link">' +
        '<p class="small"><b>Message to send</b></p>' +
        '<pre class="fi-text">' + esc(text) + "</pre>" +
        '<div class="acts">' +
          (canShare ? '<button class="btn" type="button" data-act="share">Share…</button>' : "") +
          '<button class="btn' + (canShare ? " ghost" : "") + '" type="button" data-act="copy">Copy message</button>' +
          '<button class="btn ghost" type="button" data-act="copy-link">Copy link only</button>' +
          '<span class="muted small" id="fi-done" hidden>Copied ✓</span>' +
        "</div>" +
        '<div class="acts"><button class="btn ghost" type="button" data-act="close">Done</button></div>';
      function flash() {
        var el = dlg.querySelector("#fi-done");
        if (!el) return;
        el.hidden = false;
        setTimeout(function () { el.hidden = true; }, 2500);
      }
      if (canShare) {
        dlg.querySelector('[data-act="share"]').addEventListener("click", function () {
          navigator.share({ title: "MemtoFit invite", text: text }).catch(function () {});
        });
      }
      dlg.querySelector('[data-act="copy"]').addEventListener("click", function () { copyText(text, flash); });
      dlg.querySelector('[data-act="copy-link"]').addEventListener("click", function () { copyText(url, flash); });
      dlg.querySelector(".fi-link").addEventListener("focus", function (e) { e.target.select(); });
      wireClose();
    }

    if (again) step3(again); else loading();
    if (!dlg.open) dlg.showModal();
  }

  window.memtofitFriendInvite = {
    mount: function (s) {
      session = s;
      var tile = document.getElementById("invite-tile");
      if (!tile || !S || !S.friendInvites) return;
      tile.hidden = false;
      tile.addEventListener("click", function (e) {
        e.preventDefault();
        open();
      });
    }
  };
})();
