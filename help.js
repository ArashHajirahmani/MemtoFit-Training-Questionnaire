/* Help link in page headers (docs/guide-plan.md). Adds the personal link and the way back to every
   <a class="help-link" data-help="student|trainer" data-chapter="…"> and, with data-sheet, opens the guide over the
   page in a sheet so nothing typed into the page is lost. */
(function () {
  function slotId() {
    var raw = "";
    try { raw = new URLSearchParams(location.search).get("s") || ""; } catch (e) {}
    raw = raw || String(location.hash || "").replace(/^#/, "");
    raw = raw.split(".")[0];
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw) ? raw.toLowerCase() : "";
  }

  function target(link, sheet) {
    var want = link.getAttribute("data-help");
    if (want === "auto") {
      try { want = new URLSearchParams(location.search).get("for") || "student"; } catch (e) { want = "student"; }
    }
    var aud = want === "trainer" ? "trainer" : "student";
    var url = "guide.html?for=" + aud;
    var s = aud === "student" ? slotId() : "";
    if (s) url += "&s=" + s;
    if (sheet) url += "&sheet=1";
    else url += "&next=" + encodeURIComponent(location.pathname + location.search);
    var chapter = link.getAttribute("data-chapter") ||
      (link.getAttribute("data-help") === "auto" ? (aud === "trainer" ? "start" : "safety") : "");
    return url + (chapter ? "#" + chapter : "");
  }

  var sheet = null;
  function openSheet(url) {
    if (!sheet) {
      sheet = document.createElement("dialog");
      sheet.className = "help-sheet";
      sheet.setAttribute("aria-label", "Help");
      var style = document.createElement("style");
      style.textContent = ".help-sheet{width:min(46rem,100vw);height:min(92vh,100%);max-height:100vh;max-width:100vw;" +
        "padding:0;border:0;border-radius:1rem;overflow:hidden;background:#f7f4ee}" +
        ".help-sheet::backdrop{background:rgba(24,31,23,.55)}" +
        ".help-sheet iframe{display:block;width:100%;height:100%;border:0}" +
        "@media (max-width:640px){.help-sheet{height:100%;border-radius:0;margin:0;max-height:none}}";
      document.head.appendChild(style);
      sheet.appendChild(document.createElement("iframe"));
      sheet.querySelector("iframe").title = "Help";
      document.body.appendChild(sheet);
      window.addEventListener("message", function (e) {
        if (e.origin === location.origin && e.data && e.data.type === "memtofit-help-close" && sheet.open) sheet.close();
      });
      sheet.addEventListener("click", function (e) { if (e.target === sheet) sheet.close(); });
    }
    var frame = sheet.querySelector("iframe");
    if (frame.getAttribute("src") !== url) frame.setAttribute("src", url);
    if (typeof sheet.showModal === "function") sheet.showModal(); else location.href = url;
  }

  function wire(link) {
    var sheetMode = link.hasAttribute("data-sheet");
    link.href = target(link, false);
    link.addEventListener("click", function (e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      if (sheetMode) { e.preventDefault(); openSheet(target(link, true)); return; }
      link.href = target(link, false);
    });
  }

  /* Home in student headers: the home page of this personal link (trainers on the account page: their dashboard). */
  function home(link) {
    var p;
    try { p = new URLSearchParams(location.search); } catch (e) { p = { get: function () { return ""; } }; }
    if (p.get("for") === "trainer") { link.href = "coach.html"; return; }
    var s = slotId();
    var app = /(?:^|[?&])app=1(?:&|$)/.test(location.search || "") ? "&app=1" : "";
    link.href = s ? "./?s=" + s + "&home=1" + app : "./";
  }

  function start() {
    Array.prototype.forEach.call(document.querySelectorAll("a.help-link"), wire);
    Array.prototype.forEach.call(document.querySelectorAll("a.home-link-top"), home);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
