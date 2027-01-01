(function () {
  var printBtn = document.getElementById("print-btn");
  var submitBtn = document.getElementById("submit-btn");

  function radioOn(name) {
    return !!document.querySelector('input[type="radio"][name="' + name + '"]:checked');
  }

  function sessions() {
    var el = document.querySelector('input[name="nper"]:checked');
    return el && el.value ? parseInt(el.value, 10) : 0;
  }

  function dayCount() {
    return document.querySelectorAll('input[name="day"]:checked').length;
  }

  function setErr(card, msg) {
    if (!card) return;
    var p = card.querySelector(".err");
    if (msg) {
      card.classList.add("invalid");
      if (p) p.textContent = msg;
    } else {
      card.classList.remove("invalid");
      if (p) p.textContent = "";
    }
  }

  var revealed = false;

  /* Main goal × Nutrition phase (goal-fit.js): an option that contradicts the other answer is greyed out with a
     short reason. A restored answer that already holds an impossible pair is not changed silently: the nutrition
     choice is cleared, one line says why, and the student picks again before they can submit. */
  var FIT = window.MemtoFitGoalFit;
  var nutCleared = "";

  function choiceText(input) {
    var span = input.closest ? input.closest("label") && input.closest("label").querySelector("span") : null;
    if (!span) return "";
    var node = span.cloneNode(true);
    var smalls = node.querySelectorAll("small");
    for (var i = 0; i < smalls.length; i++) smalls[i].remove();
    return node.textContent.replace(/\s+/g, " ").trim();
  }

  function checkedText(name) {
    var el = document.querySelector('input[type="radio"][name="' + name + '"]:checked');
    return el ? choiceText(el) : "";
  }

  function markOff(input, text) {
    var label = input.closest && input.closest("label");
    if (!label) return;
    var span = label.querySelector("span");
    var note = span && span.querySelector("small.off-why");
    input.disabled = !!text;
    label.classList.toggle("off", !!text);
    if (text) label.setAttribute("title", text);
    else label.removeAttribute("title");
    if (!span) return;
    if (text && !note) {
      note = document.createElement("small");
      note.className = "off-why";
      span.appendChild(note);
    }
    if (note) {
      if (text) note.textContent = text;
      else note.remove();
    }
  }

  function applyFit() {
    if (!FIT) return;
    var goal = checkedText("goal");
    var phase = checkedText("nut");
    if (FIT.GOALS.indexOf(goal) >= 0 && FIT.PHASES.indexOf(phase) >= 0 && !FIT.fits(goal, phase)) {
      var nutOn = document.querySelector('input[type="radio"][name="nut"]:checked');
      if (nutOn) nutOn.checked = false;
      nutCleared = "Your earlier nutrition phase (" + phase + ") doesn’t fit " + goal + ". Please pick it again.";
      phase = "";
    }
    if (phase) nutCleared = "";
    var i, t;
    var nuts = document.querySelectorAll('input[type="radio"][name="nut"]');
    for (i = 0; i < nuts.length; i++) {
      t = choiceText(nuts[i]);
      markOff(nuts[i], FIT.PHASES.indexOf(t) >= 0 && FIT.GOALS.indexOf(goal) >= 0 ? FIT.offText(goal, goal, t) : "");
    }
    var goals = document.querySelectorAll('input[type="radio"][name="goal"]');
    for (i = 0; i < goals.length; i++) {
      t = choiceText(goals[i]);
      markOff(goals[i], FIT.GOALS.indexOf(t) >= 0 && FIT.PHASES.indexOf(phase) >= 0 ? FIT.offText(phase, t, phase) : "");
    }
  }

  function check(show) {
    var ok = true;
    var first = null;

    function need(card, pass, msg) {
      if (pass) {
        setErr(card, "");
        return;
      }
      ok = false;
      if (show) setErr(card, msg);
      else setErr(card, "");
      if (!first) first = card;
    }

    need(
      document.querySelector('[data-req="name"]'),
      !!(document.getElementById("name") && document.getElementById("name").value.trim()),
      "Name is needed."
    );
    need(document.querySelector('[data-req="sex"]'), radioOn("sex"), "Choose one.");
    need(document.querySelector('[data-req="goal"]'), radioOn("goal"), "Choose one.");
    var nutCard = document.querySelector('[data-req="nut"]');
    if (nutCleared && !radioOn("nut")) {
      ok = false;
      setErr(nutCard, nutCleared);
      if (!first) first = nutCard;
    } else {
      setErr(nutCard, "");
    }
    need(document.querySelector('[data-req="nper"]'), radioOn("nper"), "Choose one.");

    var n = sessions();
    var d = dayCount();
    var daysCard = document.querySelector('[data-req="days"]');
    if (d === 0) need(daysCard, false, "Mark every day you can train.");
    else if (n && d < n) need(daysCard, false, "Pick at least as many days as sessions.");
    else need(daysCard, true, "");

    var m = document.querySelectorAll('input[name="muscle"]:checked').length;
    var mCard = document.querySelector('[data-req="muscles"]');
    if (m > 2) {
      ok = false;
      setErr(mCard, "Pick up to 2.");
      if (!first) first = mCard;
    } else {
      setErr(mCard, "");
    }

    need(document.querySelector('[data-req="mins"]'), radioOn("mins"), "Choose one.");
    need(document.querySelector('[data-req="gym"]'), radioOn("gym"), "Choose one.");
    need(document.querySelector('[data-req="wunit"]'), radioOn("wunit"), "Choose pounds or metric.");

    var limList = document.getElementById("lim-list");
    var limOk = true;
    if (limList) {
      var blocks = limList.querySelectorAll(".lim");
      for (var i = 0; i < blocks.length; i++) {
        var fields = blocks[i].querySelectorAll("input, select");
        var what = fields[0] && fields[0].value.trim();
        var level = fields[2] && fields[2].value.trim();
        var side = fields[1] && fields[1].value.trim();
        if (fields[2]) fields[2].required = !!what;
        if (what && !/^[1-4](?:\s|$)/.test(level)) limOk = false;
        if (!what && (side || level)) limOk = false;
      }
    }
    need(limList && limList.closest(".card"), limOk, "Enter each injury or limitation and choose a level from 1 to 4.");

    var flag = ok ? "false" : "true";
    if (printBtn) printBtn.setAttribute("aria-disabled", flag);
    if (submitBtn) submitBtn.setAttribute("aria-disabled", flag);

    return { ok: ok, first: first };
  }

  function blockIfInvalid(e) {
    revealed = true;
    var r = check(true);
    if (r.ok) return true;
    if (e) e.preventDefault();
    if (r.first) r.first.scrollIntoView({ behavior: "smooth", block: "center" });
    return false;
  }

  window.memtofitReady = function () {
    return blockIfInvalid();
  };

  // "Let my trainer decide" and the named muscles exclude each other.
  function keepMuscleChoiceExclusive(target) {
    if (!target || !target.checked) return;
    var group, i;
    if (target.name === "muscle-auto") {
      group = document.querySelectorAll('input[name="muscle"]:checked');
      for (i = 0; i < group.length; i++) group[i].checked = false;
    } else if (target.name === "muscle") {
      var auto = document.querySelector('input[name="muscle-auto"]');
      if (auto) auto.checked = false;
    }
  }

  var main = document.querySelector("main.wrap");
  if (main) {
    main.addEventListener("change", function (e) {
      keepMuscleChoiceExclusive(e && e.target);
      applyFit();
      revealed = true;
      check(true);
    });
    main.addEventListener("input", function () {
      revealed = true;
      check(true);
    });
  }

  if (printBtn) {
    printBtn.addEventListener("click", function (e) {
      if (blockIfInvalid(e)) window.print();
    });
  }

  applyFit();
  check(false);
})();
