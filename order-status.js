/* Program order status (home page, "Your program is on its way.").
   One read-only call, student_order_status, says whether the student has a request newer than their last delivered
   program and how far the new program has got. The home page routing reads .pending; the tracker under the tiles
   draws the steps. Any failure counts as "nothing pending", so the page never breaks on it. */
(function () {
  var NOT_PENDING = { pending: false };
  var cache = {};

  var REQUEST = { key: "submitted", label: "Request submitted" };
  var REVIEW = { key: "review", label: "Trainer review" };
  var QUESTIONS = { key: "questions", label: "Additional questions", sub: "(if needed)" };
  var PREPARATION = { key: "preparation", label: "Program preparation" };
  var APPROVAL = { key: "approval", label: "Trainer approval" };
  var READY = { key: "ready", label: "Program ready" };

  function get(session) {
    if (!session || !session.id) return Promise.resolve(NOT_PENDING);
    if (cache[session.id]) return cache[session.id];
    var slot = typeof window !== "undefined" ? window.memtofitSlot : null;
    var call;
    try {
      call = slot && slot.orderStatus ? Promise.resolve(slot.orderStatus(session)) : Promise.resolve(NOT_PENDING);
    } catch (err) {
      call = Promise.resolve(NOT_PENDING);
    }
    cache[session.id] = call.then(function (status) {
      return status && typeof status === "object" && status.pending === true ? status : NOT_PENDING;
    }, function () {
      return NOT_PENDING;
    });
    return cache[session.id];
  }

  /* The steps to draw, or null when nothing is pending. Each step: { key, label, sub, state, ahead }, state one of
     done / now / next / skip; ahead marks a skipped step not reached yet. Everyone sees all six steps: without a
     trainer, Trainer review and Trainer approval are crossed out; with a trainer, Trainer review is crossed out when
     MemtoFit moved the request on without it (status.review_skipped). questionsOpen: the student has unanswered check-in
     questions (slots.followup). */
  function steps(status, questionsOpen) {
    if (!status || status.pending !== true) return null;
    var list = [REQUEST, REVIEW, QUESTIONS, PREPARATION, APPROVAL, READY];
    var keys = list.map(function (s) { return s.key; });
    var trainer = !!status.trainer;
    var stage = status.stage;
    // screening: MemtoFit is checking the new request (personal details, questions) before anyone else sees it.
    var screening = stage === "screening";
    if (keys.indexOf(stage) === -1 || stage === "submitted") stage = "preparation";
    if (!trainer && (stage === "review" || stage === "approval")) stage = "preparation";
    if (questionsOpen) stage = "questions";
    var at = screening && !questionsOpen ? 0 : keys.indexOf(stage);
    return list.map(function (s, i) {
      var state = i < at ? "done" : i === at ? "now" : "next";
      if (!trainer && (s.key === "review" || s.key === "approval")) state = "skip";
      if (trainer && status.review_skipped && s.key === "review" && state !== "now") state = "skip";
      if (s.key === "questions" && i < at && status.questions !== "answered") state = "skip";
      return { key: s.key, label: s.label, sub: s.sub || "", state: state, ahead: state === "skip" && i > at };
    });
  }

  /* links (optional): { submitted, questions, ready } → URL. A step becomes a link only when it has one and it is not
     crossed out; Additional questions only once questions exist (open now, or asked earlier this request). */
  function linkFor(s, status, questionsOpen, links) {
    if (!links || !links[s.key] || s.state === "skip") return "";
    if (s.key === "questions" && !questionsOpen && (!status || !status.questions || status.questions === "none")) return "";
    return links[s.key];
  }

  function render(box, status, questionsOpen, links) {
    if (!box) return;
    var list = steps(status, questionsOpen);
    var ol = box.querySelector("ol");
    if (!list || !ol) { box.hidden = true; return; }
    while (ol.firstChild) ol.removeChild(ol.firstChild);
    ol.style.setProperty("--n", String(list.length));
    list.forEach(function (s) {
      var li = document.createElement("li");
      if (s.state !== "next") li.className = s.state + (s.ahead ? " ahead" : "");
      if (s.state === "now") li.setAttribute("aria-current", "step");
      var dot = document.createElement("span");
      dot.className = "c";
      dot.setAttribute("aria-hidden", "true");
      var href = linkFor(s, status, questionsOpen, links);
      var text = document.createElement(href ? "a" : "span");
      if (href) text.href = href;
      text.textContent = s.label;
      if (s.sub) {
        var small = document.createElement("small");
        small.textContent = s.sub;
        text.appendChild(small);
      }
      li.appendChild(dot);
      li.appendChild(text);
      ol.appendChild(li);
    });
    box.hidden = false;
  }

  /* Drop the cached answer so the next get() asks again (the training profile calls it right after a submit). */
  function forget(session) {
    if (session && session.id) delete cache[session.id];
  }

  var api = { get: get, steps: steps, render: render, forget: forget, linkFor: linkFor };
  if (typeof window !== "undefined") window.memtofitOrderStatus = api;
})();
