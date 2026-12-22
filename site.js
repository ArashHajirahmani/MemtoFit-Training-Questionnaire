// Public site (landing, How it works, Pricing, trainer profiles t/<slug>.html): the Log in dialog. Paths start at /
// so they work from t/ too. The "Get in touch" form is lead.js.
(function () {

  // ---- Log in ----
  // Students who created a login log in with email and password (account.html). Everyone else opens their personal
  // link and types their name once; the device remembers that name. The dialog lists the people remembered on this
  // device, offers the email login, and explains the link.
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  function remembered() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i) || "";
        var m = key.match(/^memtofit-(slot|trainer)-(.+)$/);
        if (!m || !UUID.test(m[2])) continue;
        var name = String(localStorage.getItem(key) || "").trim();
        if (!name) continue;
        out.push({
          name: name.charAt(0).toUpperCase() + name.slice(1),
          trainer: m[1] === "trainer",
          href: m[1] === "trainer" ? "/coach.html?t=" + m[2] : "/?s=" + m[2]
        });
      }
    } catch (err) {}
    return out.sort(function (a, b) { return a.trainer - b.trainer || a.name.localeCompare(b.name); });
  }
  function esc(text) {
    return String(text).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function contactHref() {
    return document.getElementById("contact") ? "#contact" : "/#contact";
  }
  function openLogin(e) {
    var dlg = document.getElementById("login");
    if (!dlg || typeof dlg.showModal !== "function") return;
    e.preventDefault();
    var people = remembered();
    var list = people.length
      ? '<p>Continue on this device as:</p><ul class="known">' + people.map(function (p) {
          return '<li><a href="' + esc(p.href) + '"><span>' + esc(p.name) + "</span>" +
            (p.trainer ? "<small>Trainer</small>" : "") + "</a></li>";
        }).join("") + "</ul>"
      : "";
    dlg.innerHTML = '<h2 id="login-title">Log in</h2>' + list +
      "<p>Already have an account? Log in with your email and password.</p>" +
      "<p>No account yet? Open your personal link on this device and enter your name. " +
      "You can create an account there for an extra layer of privacy.</p>" +
      "<p>Lost your link? Get in touch and we’ll send it again.</p>" +
      '<div class="acts"><button type="button" class="close">Close</button>' +
      '<button type="button" class="to-contact">Get in touch</button>' +
      '<a href="/account.html?for=student">Log in with email</a></div>';
    dlg.querySelector(".close").addEventListener("click", function () { dlg.close(); });
    dlg.querySelector(".to-contact").addEventListener("click", function () {
      dlg.close();
      location.href = contactHref();
    });
    dlg.addEventListener("click", function (ev) { if (ev.target === dlg) dlg.close(); });
    dlg.showModal();
  }
  var loginLinks = document.querySelectorAll("[data-login]");
  for (var i = 0; i < loginLinks.length; i++) loginLinks[i].addEventListener("click", openLogin);
})();
