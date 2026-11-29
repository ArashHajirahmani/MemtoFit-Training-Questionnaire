var memtofitInstall = (function () {
  var INSTALL_LABEL = "Install MemtoFit";
  var INSTALL_NOTE = "Add MemtoFit to your phone's home screen for quick access to your workout program.";
  var deferred = null;
  var held = false;
  var buttonBound = false;
  var workerReady = null;
  var onInstalled = [];
  var hideDay2 = false;

  function slotId(value) {
    var id = String(value || "").trim().toLowerCase();
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) ? id : "";
  }

  function matches(query) {
    try {
      return !!(window.matchMedia && window.matchMedia(query).matches);
    } catch (err) {
      return false;
    }
  }

  function markInstalled() {
    try { localStorage.setItem("memtofit-installed", "1"); } catch (err) {}
  }

  function rememberedInstall() {
    try { return localStorage.getItem("memtofit-installed") === "1"; } catch (err) { return false; }
  }

  function runningAsApp() {
    var marked = false;
    try { marked = document.documentElement.classList.contains("memtofit-app"); } catch (err) {}
    try { if (/(?:^|[?&])app=1(?:&|$)/.test(location.search || "")) marked = true; } catch (err) {}
    try { if (sessionStorage.getItem("memtofit-app") === "1") marked = true; } catch (err) {}
    var media = matches("(display-mode: standalone)") || matches("(display-mode: fullscreen)") || matches("(display-mode: minimal-ui)");
    var ios = false;
    var fromAndroid = false;
    try { ios = navigator.standalone === true; } catch (err) {}
    try { fromAndroid = document.referrer.indexOf("android-app://") === 0; } catch (err) {}
    if (marked || media || ios || fromAndroid) {
      try {
        document.documentElement.classList.add("memtofit-app");
        sessionStorage.setItem("memtofit-app", "1");
      } catch (err) {}
      markInstalled();
      return true;
    }
    return rememberedInstall();
  }

  function applies(id) {
    return Promise.resolve(!!slotId(id));
  }

  function waitForControl() {
    if (!("serviceWorker" in navigator)) return Promise.resolve();
    if (navigator.serviceWorker.controller) return Promise.resolve();
    return new Promise(function (resolve) {
      var timer = setTimeout(resolve, 1500);
      navigator.serviceWorker.addEventListener("controllerchange", function () {
        clearTimeout(timer);
        resolve();
      }, { once: true });
    });
  }

  function attachManifest(id) {
    var href = "manifest.webmanifest?s=" + encodeURIComponent(id);
    var link = document.querySelector('link[rel="manifest"]');
    if (link && link.getAttribute("href") === href) return Promise.resolve();
    if (!link) {
      link = document.createElement("link");
      link.rel = "manifest";
      document.head.appendChild(link);
    }
    return new Promise(function (resolve) {
      var timer = setTimeout(resolve, 700);
      function done() {
        clearTimeout(timer);
        setTimeout(resolve, 100);
      }
      link.addEventListener("load", done, { once: true });
      link.addEventListener("error", done, { once: true });
      link.setAttribute("href", href);
    });
  }

  function ensureWorker(id) {
    if (!("serviceWorker" in navigator)) return Promise.resolve();
    if (workerReady) return workerReady;
    var control = waitForControl();
    workerReady = navigator.serviceWorker.register("sw.js?v=2").then(function () {
      return control;
    }).then(function () {
      if (!navigator.serviceWorker.controller) return;
      return attachManifest(id);
    }).catch(function (err) {
      workerReady = null;
      throw err;
    });
    return workerReady;
  }

  function relatedInstalled() {
    if (runningAsApp()) return Promise.resolve(true);
    if (typeof navigator.getInstalledRelatedApps !== "function") return Promise.resolve(false);
    return navigator.getInstalledRelatedApps().then(function (apps) {
      return (apps || []).some(function (app) { return app && app.platform === "webapp"; });
    }).catch(function () { return false; });
  }

  function gate(id) {
    if (runningAsApp()) return Promise.resolve("installed");
    return applies(id).then(function (yes) {
      if (!yes) return "skip";
      return ensureWorker(id).catch(function () {}).then(relatedInstalled).then(function (done) {
        return done ? "installed" : "offer";
      });
    });
  }

  function helpText() {
    var ua = navigator.userAgent || "";
    if (/Telegram|FBAN|FBAV|Instagram/i.test(ua)) {
      return "Open this page in Chrome or Safari, then tap Install MemtoFit.";
    }
    var ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (ios) return "Tap the Share button, then Add to Home Screen.";
    return "Open the browser menu and choose Install app.";
  }

  function showNote() {
    var note = document.getElementById("install-note");
    if (!note) return;
    note.hidden = false;
    note.textContent = INSTALL_NOTE;
  }

  function showHelp() {
    var text = helpText();
    var extra = document.getElementById("install-help");
    if (extra) {
      extra.hidden = false;
      extra.textContent = text;
    }
    var help = document.querySelector("#install-card .help");
    if (help) {
      help.hidden = false;
      help.textContent = text;
    }
  }

  function openInstall() {
    held = true;
    if (deferred) {
      var pending = deferred;
      deferred = null;
      pending.prompt();
      pending.userChoice.catch(function () {});
      return;
    }
    showHelp();
  }

  function showButton() {
    if (runningAsApp()) return;
    var link = document.getElementById("install-link");
    if (!link) return;
    link.hidden = false;
    showNote();
    if (buttonBound) return;
    buttonBound = true;
    link.addEventListener("click", function (event) {
      event.preventDefault();
      openInstall();
    });
  }

  function pause(ms) {
    return new Promise(function (resolve) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        resolve(held);
      }, ms);
      whenInstalled(function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(false);
      });
    });
  }

  function whenInstalled(fn) {
    onInstalled.push(fn);
  }

  function hideOffers() {
    var link = document.getElementById("install-link");
    if (link) link.hidden = true;
    var note = document.getElementById("install-note");
    if (note) note.hidden = true;
    var extra = document.getElementById("install-help");
    if (extra) extra.hidden = true;
    var card = document.getElementById("install-card");
    if (card) card.remove();
  }

  function cardStyles() {
    if (document.getElementById("install-card-style")) return;
    var style = document.createElement("style");
    style.id = "install-card-style";
    style.textContent = [
      "#install-card{position:fixed;z-index:30;left:0.9rem;right:0.9rem;bottom:calc(0.9rem + env(safe-area-inset-bottom,0px));max-width:28rem;margin:0 auto;padding:1rem 1rem 0.85rem;background:#f7f4ee;color:#181F17;border-radius:0.8rem;box-shadow:0 0.6rem 1.6rem rgba(24,31,23,0.28);font:17px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif}",
      "#install-card .install-lead{margin:0 0 0.8rem}",
      "#install-card button{display:block;width:100%;min-height:2.75rem;margin:0 0 0.45rem;border:0;border-radius:0.7rem;background:#2C4A27;color:#F2F2F2;font:600 1rem/1 system-ui,sans-serif}",
      "#install-card .install-later{background:transparent;color:#2C4A27}",
      "#install-card .help{margin:0.15rem 0 0;color:#4a5a48;font-size:0.92rem}",
      "@media (display-mode: standalone),(display-mode: fullscreen),(display-mode: minimal-ui){#install-card{display:none!important}}"
    ].join("");
    document.head.appendChild(style);
  }

  function showCard() {
    if (runningAsApp() || hideDay2 || document.getElementById("install-card")) return;
    cardStyles();
    var card = document.createElement("div");
    card.id = "install-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", INSTALL_LABEL);
    var go = document.createElement("button");
    go.type = "button";
    go.className = "install-go";
    go.textContent = INSTALL_LABEL;
    var lead = document.createElement("p");
    lead.className = "install-lead";
    lead.textContent = INSTALL_NOTE;
    var later = document.createElement("button");
    later.type = "button";
    later.className = "install-later";
    later.textContent = "Not now";
    var help = document.createElement("p");
    help.className = "help";
    help.hidden = true;
    card.appendChild(go);
    card.appendChild(lead);
    card.appendChild(later);
    card.appendChild(help);
    document.body.appendChild(card);
    go.addEventListener("click", openInstall);
    later.addEventListener("click", function () {
      hideDay2 = true;
      card.remove();
    });
  }

  function onDay(day) {
    if (runningAsApp()) return;
    if (day !== 1) {
      hideDay2 = false;
      return;
    }
    if (!hideDay2) showCard();
  }

  function watchProgram() {
    var frame = document.getElementById("plan-frame");
    var id = slotId(new URLSearchParams(location.search).get("s"));
    if (!frame || !id || runningAsApp()) return;
    var ready = false;
    var blocked = true;
    var queuedDay = null;
    window.addEventListener("message", function (event) {
      if (event.source !== frame.contentWindow) return;
      var msg = event.data || {};
      if (msg.type !== "memtofit-place" || typeof msg.day !== "number") return;
      if (!ready) {
        queuedDay = msg.day;
        return;
      }
      if (!blocked) onDay(msg.day);
    });
    gate(id).then(function (mode) {
      blocked = mode !== "offer";
      ready = true;
      if (!blocked && queuedDay !== null) onDay(queuedDay);
    });
  }

  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferred = event;
  });

  window.addEventListener("appinstalled", function () {
    markInstalled();
    deferred = null;
    hideOffers();
    var waiting = onInstalled.splice(0);
    waiting.forEach(function (fn) { fn(); });
  });

  var earlyId = slotId(new URLSearchParams(location.search).get("s"));
  if (earlyId && !runningAsApp()) {
    applies(earlyId).then(function (yes) {
      if (yes) ensureWorker(earlyId).catch(function () {});
    });
  }
  if (document.getElementById("plan-frame")) watchProgram();

  return {
    applies: applies,
    runningAsApp: runningAsApp,
    gate: gate,
    showButton: showButton,
    pause: pause,
    whenInstalled: whenInstalled
  };
})();
