/* join.html#<token>: a trainer's invite. join.html#f.<token>: a friend's invite (friend-invite.js).
   No sign-up: Get started makes the person's own named link (invite_start / friend_invite_start) and opens the form.
   A trainer's invite assigns that trainer; a friend's invite records who brought them and, if the friend recommended
   their trainer and the box stays ticked, assigns that trainer.
   The invite link stays their way back on any device until they create an account; from then on it asks them to log in.
   The token stays after "#" (or in this tab's sessionStorage across the log-in page), so it never reaches a server log. */
(function () {
  var A = window.memtofitAuth;
  var KEEP = "memtofit-join-token";
  var raw = decodeURIComponent((location.hash || "").slice(1)).trim();
  if (raw) {
    try { sessionStorage.setItem(KEEP, raw); } catch (e) {}
  } else {
    try { raw = sessionStorage.getItem(KEEP) || ""; } catch (e) {}
  }
  var friend = raw.indexOf("f.") === 0;
  var token = friend ? raw.slice(2) : raw;
  var $ = function (id) { return document.getElementById(id); };
  var PICK_KEY = "memtofit-join-pick-" + token.slice(0, 12);

  function note(title, body, button, href) {
    $("loading").hidden = true;
    $("card").hidden = true;
    $("note").hidden = false;
    $("note-title").textContent = title;
    $("note-body").textContent = body || "";
    $("note-body").hidden = !body;
    var go = $("note-go");
    go.hidden = !button;
    if (button) { go.textContent = button; go.href = href || "./"; }
  }

  function normalize(v) { return String(v || "").toLowerCase().replace(/\s+/g, ""); }

  /* Their named link: remember the name for it (as the name gate does), then the form, or home once submitted. */
  function open(slot, name, submitted) {
    try { localStorage.setItem("memtofit-slot-" + slot, normalize(name)); } catch (e) {}
    try { sessionStorage.removeItem(PICK_KEY); } catch (e) {}
    location.replace((submitted === false ? "questionnaire.html?s=" : "./?s=") + encodeURIComponent(slot));
  }

  function start(withTrainer) {
    return friend
      ? A.rpc("student", "friend_invite_start", { p_token: token, p_with_trainer: !!withTrainer })
      : A.rpc("student", "invite_start", { p_token: token });
  }

  function words(err, sender) {
    var m = String((err && (err.message || err.msg)) || "");
    if (/trainer login/.test(m)) return "You’re logged in as a trainer here. Open this link in another browser.";
    if (/invite closed/.test(m)) return "This invite can’t be used any more. Ask " + sender + " for a new link.";
    return "Couldn’t reach MemtoFit. Check your connection and try again.";
  }

  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) {
    note("This invite link is incomplete", "Open the full link you were sent, or ask for a new one.", "Open MemtoFit");
    return;
  }

  A.rpc("student", friend ? "friend_invite_info" : "invite_info", { p_token: token }).then(function (info) {
    if (info.slot) { open(info.slot, info.name); return; }   // their own account's link
    var coach = info.trainer && info.trainer.display_name;
    var sender = friend ? (info.from || "your friend") : (coach || "your trainer");

    if (info.state === "accepted") {        // started before: straight back in, or log in once they have an account
      start(false).then(function (r) {
        if (r.login) {
          note("Welcome back, " + info.name, "", "Log in", "account.html?for=student&next=" + encodeURIComponent("/join.html"));
          return;
        }
        open(r.slot, r.name, r.submitted);
      }, function (err) {
        note("This invite can’t be opened", words(err, sender), "Open MemtoFit");
      });
      return;
    }
    if (info.state !== "open") {
      note("This invite has " + (info.state === "expired" ? "expired" : "been cancelled"), "Ask " + sender + " for a new link.", "Open MemtoFit");
      return;
    }

    var pick = null;
    var who = friend ? (info.from || "") : (coach || "");
    $("title").textContent = "Hi " + info.name + ", " + (who || (friend ? "a friend" : "your trainer")) + " invited you!";
    $("sub").textContent = (who ? "Join " + who + " on MemtoFit" : "Join MemtoFit") + " and take your training to the next level.";
    if (friend) {
      if (coach) pick = mountPick(info);
      $("more-link").textContent = coach ? "See other trainers" : "See our trainers";
      $("more").hidden = false;
    } else if (info.trainer && info.trainer.slug) {
      var img = $("photo");
      img.src = "trainers/img/" + info.trainer.slug + ".jpg";
      img.onload = function () { img.hidden = false; };
    }
    if (info.message) {
      $("msg").textContent = "“" + info.message + "”";
      $("msg-by").textContent = who;
      $("msg-by").hidden = !who;
      $("msg-box").hidden = false;
    }
    $("loading").hidden = true;
    $("card").hidden = false;

    var go = $("go");
    go.addEventListener("click", function () {
      go.disabled = true;
      go.textContent = "One moment…";
      $("err").hidden = true;
      start(pick && pick.checked).then(function (r) {
        if (r.login) { location.reload(); return; }
        open(r.slot, r.name, r.submitted);
      }, function (err) {
        go.disabled = false;
        go.textContent = "Get started";
        $("err").textContent = words(err, sender);
        $("err").hidden = false;
      });
    });
  }, function (err) {
    if (err && err.status >= 400 && err.status < 500) {
      note("This invite link doesn’t work", "It may have been replaced by a newer link. Ask the person who sent it to send it again.", "Open MemtoFit");
    } else {
      note("We couldn’t load your invite", "Check your connection and try again.");
    }
  });

  /* The recommended trainer: ticked by default; unticked greys the photo. */
  function mountPick(info) {
    var box = $("pick"), on = $("pick-on"), img = $("pick-photo");
    $("pick-name").textContent = info.trainer.display_name;
    if (info.trainer.slug) {
      img.src = "trainers/img/" + info.trainer.slug + ".jpg";
      img.onload = function () { img.hidden = false; };
    }
    try { if (sessionStorage.getItem(PICK_KEY) === "0") on.checked = false; } catch (e) {}
    function sync() {
      box.classList.toggle("off", !on.checked);
      try { sessionStorage.setItem(PICK_KEY, on.checked ? "1" : "0"); } catch (e) {}
    }
    on.addEventListener("change", sync);
    box.hidden = false;
    sync();
    return on;
  }
})();
