/* Trainer settings (docs/trainer-digest-plan.md): language, time zone, daily email.
   Language is only a default: the help guide opens in it and the voice note's "I am speaking" starts on it, until the
   trainer picks something else there. Time zone sets when the 5 pm daily email arrives. */
(function () {
  var C = window.coach;
  var LANG_KEY = "memtofit-trainer-lang";
  var current = null;

  function remember(lang) {
    try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}
  }

  function open() {
    var dlg = document.getElementById("settings-dlg");
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "settings-dlg";
      dlg.className = "invite";
      document.body.appendChild(dlg);
    }
    var s = current || { lang: "en", tz: "Asia/Tehran", daily_email: true };
    function opt(v, label, cur) { return '<option value="' + v + '"' + (v === cur ? " selected" : "") + ">" + label + "</option>"; }
    dlg.innerHTML =
      '<form method="dialog" novalidate>' +
        "<h2>Settings</h2>" +
        '<label for="set-lang">Language</label>' +
        '<select id="set-lang">' + opt("en", "English", s.lang) + opt("fa", "فارسی (Farsi)", s.lang) + "</select>" +
        '<p class="muted small">Opens the help guide in this language and starts voice notes on it.</p>' +
        '<label for="set-tz">Time zone</label>' +
        '<select id="set-tz">' + opt("Asia/Tehran", "Tehran", s.tz) + opt("America/Toronto", "Toronto", s.tz) + "</select>" +
        '<label class="chk"><input type="checkbox" id="set-daily"' + (s.daily_email ? " checked" : "") + "> " +
          "Daily email at 5 pm when students need me</label>" +
        '<p class="err" hidden></p>' +
        '<div class="acts"><button class="btn ghost" type="button" data-act="close">Cancel</button>' +
        '<button class="btn" type="submit">Save</button></div>' +
      "</form>";
    dlg.querySelector('[data-act="close"]').addEventListener("click", function () { dlg.close(); });
    dlg.querySelector("form").addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = dlg.querySelector('button[type="submit"]');
      btn.disabled = true;
      C.call("trainer_settings_set", {
        p_lang: dlg.querySelector("#set-lang").value,
        p_tz: dlg.querySelector("#set-tz").value,
        p_daily: dlg.querySelector("#set-daily").checked
      }).then(function (r) {
        current = r;
        remember(r.lang);
        dlg.close();
      }, function () {
        btn.disabled = false;
        var err = dlg.querySelector(".err");
        err.hidden = false;
        err.textContent = "We couldn’t save. Please try again.";
      });
    });
    if (!dlg.open) dlg.showModal();
  }

  function init() {
    var out = document.getElementById("signout");
    if (out && !document.getElementById("settings-btn")) {
      var b = document.createElement("button");
      b.className = "link";
      b.type = "button";
      b.id = "settings-btn";
      b.textContent = "Settings";
      b.setAttribute("data-tip", "Language, time zone and daily email");
      b.addEventListener("click", open);
      out.parentNode.insertBefore(b, out);
    }
    C.call("trainer_settings", {}).then(function (r) {
      current = r;
      if (!C.viewOnly()) remember(r.lang);   // the admin's read-only view must not change this device's default
    }, function () {});
  }

  window.coachSettings = { init: init };
})();
