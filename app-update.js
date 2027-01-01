/* Update notice: tells an open page (most often the installed app, which can stay
   open in the background for days) that a newer version of the site is live, and
   offers a one-tap reload. It never reloads by itself, so nothing typed is lost.

   Student pages (everything except the trainer pages) show it only when the admin
   asks: update.json's "student" number changes (python3 site_update.py students, then
   deploy). An ordinary deploy never shows it to students. Trainer pages (coach*.html)
   keep the automatic check: their own HTML changed since they opened, or a new
   service worker took over. Checks run when the page comes back to the front and
   every 15 minutes while it is visible. */
(function () {
  if (window.memtofitUpdate) return;
  var CHECK_EVERY = 15 * 60 * 1000;
  var MIN_GAP = 60 * 1000;
  var baseline = null;
  var lastCheck = 0;
  var checking = false;
  var shown = false;
  var dismissed = false;
  var hadController = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  var TRAINER = /\/coach(-student)?\.html$/.test(location.pathname);
  var message = "A new version of MemtoFit is ready.";

  function hash(text) {
    var h = 5381;
    for (var i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
    return String(h >>> 0) + ":" + text.length;
  }

  function nc() { return "?nc=" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  // Students: the admin's release number. A missing or unreadable file never shows the notice.
  function releaseSignature() {
    return fetch("/update.json" + nc(), { cache: "no-store", credentials: "same-origin" }).then(function (r) {
      if (!r.ok) throw new Error("status " + r.status);
      return r.json();
    }).then(function (j) {
      if (!j || j.student == null) throw new Error("no release");
      if (typeof j.student_message === "string" && j.student_message.trim()) message = j.student_message.trim().slice(0, 140);
      return "release:" + String(j.student);
    });
  }

  function pageSignature() {
    if (!TRAINER) return releaseSignature();
    var url = location.pathname + nc();
    return fetch(url, { cache: "no-store", credentials: "same-origin" }).then(function (r) {
      if (!r.ok) throw new Error("status " + r.status);
      return r.text();
    }).then(function (text) {
      // Only the parts a deploy changes: drop whitespace differences.
      return hash(text.replace(/\s+/g, " ").trim());
    });
  }

  function styles() {
    if (document.getElementById("mtf-update-style")) return;
    var s = document.createElement("style");
    s.id = "mtf-update-style";
    s.textContent =
      ".mtf-update{position:fixed;left:12px;right:12px;margin:0 auto;max-width:440px;bottom:calc(16px + env(safe-area-inset-bottom,0px));transform:translateY(24px);" +
      "z-index:2147483000;display:flex;align-items:center;gap:12px;box-sizing:border-box;" +
      "padding:10px 10px 10px 16px;border-radius:14px;background:#2C4A27;color:#fff;" +
      "box-shadow:0 8px 28px rgba(0,0,0,.28);font:500 15px/1.35 Inter,ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;" +
      "opacity:0;transition:opacity .2s ease,transform .2s ease}" +
      ".mtf-update.on{opacity:1;transform:none}" +
      ".mtf-update span{flex:1 1 auto;min-width:0;margin:0;color:inherit}" +
      ".mtf-update button{font:inherit;border:0;cursor:pointer;border-radius:10px;width:auto;min-width:0;height:auto;margin:0;flex:0 0 auto;box-shadow:none;text-transform:none;letter-spacing:normal}" +
      ".mtf-update .mtf-go{background:#FAAF58;color:#181F17;font-weight:600;padding:8px 14px;white-space:nowrap}" +
      ".mtf-update .mtf-x{background:transparent;color:#fff;opacity:.75;padding:6px 8px;font-size:20px;line-height:1}" +
      "@media print{.mtf-update{display:none}}";
    document.head.appendChild(s);
  }

  function show() {
    if (shown || dismissed || !document.body) return;
    shown = true;
    styles();
    var bar = document.createElement("div");
    bar.className = "mtf-update";
    bar.setAttribute("role", "status");
    bar.setAttribute("aria-live", "polite");
    var text = document.createElement("span");
    text.textContent = message;
    bar.innerHTML = '<button type="button" class="mtf-go">Update</button>' +
      '<button type="button" class="mtf-x" aria-label="Not now">×</button>';
    bar.insertBefore(text, bar.firstChild);
    bar.querySelector(".mtf-go").addEventListener("click", function () {
      bar.querySelector(".mtf-go").disabled = true;
      location.reload();
    });
    bar.querySelector(".mtf-x").addEventListener("click", function () {
      dismissed = true;
      bar.classList.remove("on");
      setTimeout(function () { if (bar.parentNode) bar.parentNode.removeChild(bar); }, 250);
    });
    document.body.appendChild(bar);
    requestAnimationFrame(function () { requestAnimationFrame(function () { bar.classList.add("on"); }); });
  }

  function checkWorker() {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.getRegistration().then(function (reg) {
      if (reg) return reg.update();
    }).catch(function () {});
  }

  function check(force) {
    if (shown || dismissed || checking) return;
    if (!navigator.onLine) return;
    var now = Date.now();
    if (!force && now - lastCheck < MIN_GAP) return;
    lastCheck = now;
    checking = true;
    checkWorker();
    pageSignature().then(function (sig) {
      if (baseline === null) baseline = sig;
      else if (sig !== baseline) show();
    }).catch(function () {}).then(function () { checking = false; });
  }

  // Trainer pages: a new service worker that takes over an already controlled page means a new deploy.
  if (TRAINER && "serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (hadController) show();
      hadController = true;
    });
  }

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") check(false);
  });
  window.addEventListener("pageshow", function (e) { if (e.persisted) check(false); });
  window.addEventListener("online", function () { check(false); });
  setInterval(function () { if (document.visibilityState === "visible") check(false); }, CHECK_EVERY);

  // The first read sets the baseline: soon after load, so it matches what this page opened with.
  if (document.readyState === "complete") check(true);
  else window.addEventListener("load", function () { check(true); });

  window.memtofitUpdate = { check: function () { check(true); }, show: show };
})();
