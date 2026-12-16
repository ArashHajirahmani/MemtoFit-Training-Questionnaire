/* join.html#<token>: a trainer's one-time invite. join.html#f.<token>: a friend's one-time invite (friend-invite.js).
   The student creates (or uses) their email login and accepts; the server then makes their own link, already locked
   to that login. A trainer's invite assigns them to that trainer; a friend's invite records the friend who brought
   them and, if the friend recommended their trainer and the student keeps the box ticked, assigns that trainer.
   Only the student receives their link (after accepting); the token stays after "#", so it is never sent to a server log. */
(function () {
  var A = window.memtofitAuth;
  var raw = decodeURIComponent((location.hash || "").slice(1)).trim();
  var friend = raw.indexOf("f.") === 0;
  var token = friend ? raw.slice(2) : raw;
  var $ = function (id) { return document.getElementById(id); };
  var PICK_KEY = "memtofit-join-pick-" + token.slice(0, 12);
  /* Set when they tap Accept before they have a login: back from sign-up, the invite is accepted without a second tap. */
  var GO_KEY = "memtofit-join-go-" + token.slice(0, 12);

  function note(title, body, home) {
    $("loading").hidden = true;
    $("card").hidden = true;
    $("note").hidden = false;
    $("note-title").textContent = title;
    $("note-body").textContent = body;
    $("note-go").hidden = !home;
  }

  function normalize(v) { return String(v || "").toLowerCase().replace(/\s+/g, ""); }

  /* A just-accepted invite opens the intake form (training profile); an invite accepted earlier opens their home. */
  function open(slot, name, intake) {
    try { localStorage.setItem("memtofit-slot-" + slot, normalize(name)); } catch (e) {}
    try { sessionStorage.removeItem(PICK_KEY); sessionStorage.removeItem(GO_KEY); } catch (e) {}
    location.replace((intake ? "questionnaire.html?s=" : "./?s=") + encodeURIComponent(slot));
  }

  function wantsGo() {
    try { return sessionStorage.getItem(GO_KEY) === "1"; } catch (e) { return false; }
  }

  function words(err, sender) {
    var m = String((err && (err.message || err.msg)) || "");
    if (/login has a slot/.test(m)) return "This account already has its own MemtoFit link. Use a different email for this invite, or open your own link.";
    if (/trainer login/.test(m)) return "This is a trainer account. Use a different email for a student invite.";
    if (/invite closed/.test(m)) return "This invite was already used, cancelled or has expired. Ask " + sender + " for a new link.";
    return "Could not reach MemtoFit. Check your connection and try again.";
  }

  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) {
    note("This invite link is incomplete", "Open the full link you were sent, or ask for a new one.", true);
    return;
  }

  A.rpc("student", friend ? "friend_invite_info" : "invite_info", { p_token: token }).then(function (info) {
    if (info.slot) { open(info.slot, info.name); return; }
    var sender = friend ? (info.from || "your friend") : ((info.trainer && info.trainer.display_name) || "your coach");
    if (info.state !== "open") {
      note(info.state === "accepted" ? "This invite was already used" : "This invite has " + (info.state === "expired" ? "expired" : "been cancelled"),
        "Ask " + sender + " for a new link.", true);
      return;
    }
    var coach = info.trainer && info.trainer.display_name;
    var pick = null;
    var who = friend ? (info.from || "") : (coach || "");
    $("title").textContent = "Hi " + info.name + ", " + (who || (friend ? "a friend" : "your trainer")) + " invited you!";
    $("sub").textContent = (who ? "Join " + who + " on MemtoFit" : "Join MemtoFit") + " and take your training to the next level.";
    if (friend) {
      if (coach) pick = mountPick(info);
      setLastStep(pick);
    } else {
      setLastStep({ checked: true });
      if (info.trainer && info.trainer.slug) {
        var img = $("photo");
        img.src = "trainers/img/" + info.trainer.slug + ".jpg";
        img.onload = function () { img.hidden = false; };
      }
    }
    if (info.message) {
      $("msg-label").textContent = who ? "A message from " + who : "A message for you";
      $("msg").textContent = "\u201C" + info.message + "\u201D";
      $("msg-box").hidden = false;
    }
    $("loading").hidden = true;
    $("card").hidden = false;

    var go = $("go");
    var label = A.has("student") ? "Accept invitation" : "Accept invitation & create account";
    go.textContent = label;
    if (A.has("student")) {
      $("who").textContent = "Logged in as " + A.email("student") + ".";
      $("who").hidden = false;
      $("other").hidden = false;
    }
    function accept() {
      var next = "/join.html#" + (friend ? "f." : "") + token;
      if (!A.has("student")) {
        try { sessionStorage.setItem(GO_KEY, "1"); } catch (e) {}
        location.href = "account.html?for=student&step=signup&next=" + encodeURIComponent(next);
        return;
      }
      go.disabled = true;
      go.textContent = "Joining…";
      $("err").hidden = true;
      var call = friend
        ? A.rpc("student", "friend_invite_accept", { p_token: token, p_with_trainer: !!(pick && pick.checked) })
        : A.rpc("student", "invite_accept", { p_token: token });
      call.then(function (r) { open(r.slot, r.name, true); }, function (err) {
        if (err && (err.login || err.status === 401)) {
          A.forget("student");
          location.href = "account.html?for=student&next=" + encodeURIComponent(next);
          return;
        }
        try { sessionStorage.removeItem(GO_KEY); } catch (e) {}
        go.disabled = false;
        go.textContent = label;
        $("err").textContent = words(err, sender);
        $("err").hidden = false;
      });
    }
    go.addEventListener("click", accept);
    /* Back from creating their account after tapping Accept: finish the accept for them. */
    if (A.has("student") && wantsGo()) accept();
    $("other").addEventListener("click", function () {
      try { sessionStorage.removeItem(GO_KEY); } catch (e) {}
      A.signOut("student", "local").then(function () { location.reload(); });
    });
  }, function (err) {
    if (err && err.status >= 400 && err.status < 500) {
      note("This invite link does not work", "It may have been replaced by a newer link. Ask the person who sent it to send it again.", true);
    } else {
      note("We couldn’t load your invite", "Check your connection and try again.", false);
    }
  });

  /* The recommended trainer: ticked by default (kept across the login step); unticked greys the photo. */
  function mountPick(info) {
    var box = $("pick"), on = $("pick-on"), img = $("pick-photo");
    $("pick-name").textContent = info.trainer.display_name;
    $("pick-by").textContent = "Recommended by " + (info.from || "your friend");
    if (info.trainer.slug) {
      img.src = "trainers/img/" + info.trainer.slug + ".jpg";
      img.onload = function () { img.hidden = false; };
    }
    try { if (sessionStorage.getItem(PICK_KEY) === "0") on.checked = false; } catch (e) {}
    function sync() {
      box.classList.toggle("off", !on.checked);
      try { sessionStorage.setItem(PICK_KEY, on.checked ? "1" : "0"); } catch (e) {}
      setLastStep(on);
    }
    on.addEventListener("change", sync);
    box.hidden = false;
    sync();
    return on;
  }

  /* Step 3: a trainer invite, or a friend's invite with the trainer kept, is "your trainer"; otherwise MemtoFit. */
  function setLastStep(pick) {
    var trainer = !!(pick && pick.checked);
    $("step-last-title").textContent = trainer ? "Your trainer takes it from here" : "Get your training program";
    $("step-last-body").textContent = trainer
      ? "Your trainer reviews your profile and prepares a program around your goals."
      : "MemtoFit uses your profile to help prepare your program.";
  }
})();
