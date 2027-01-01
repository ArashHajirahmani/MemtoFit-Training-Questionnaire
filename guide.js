/* Help guide (docs/guide-plan.md). The text and screenshots are AES-GCM encrypted files in guide/; the key comes from
   guide_key, which opens for a valid personal link (gate.js), a student account, or a trainer account. Nothing here
   touches photos or the program. */
(function () {
  var P = new URLSearchParams(location.search);
  var AUD = P.get("for") === "trainer" ? "trainer" : "student";
  var SHEET = P.get("sheet") === "1";
  var LANG_KEY = "memtofit-guide-lang";
  var KEY_STORE = "memtofit-guide-keys";
  var main = document.getElementById("g-main");
  var zoom = document.getElementById("g-zoom");
  var CFG = window.MEMTOFIT || {};
  var A = window.memtofitAuth;

  var UI = {
    en: {
      help: "Help", back: "Back", loading: "Loading…", contents: "All topics", goal: "What it’s for", why: "Why it matters", example: "Example", next: "Next", prev: "Previous",
      fail: "Could not open the help guide. Check your connection and try again.", again: "Try again",
      soon: "The help guide is coming soon.",
      link: "This page needs your personal link. Open it from your MemtoFit home page.",
      locked: "Log in to see the whole trainer guide.", login: "Log in", students: "See what your students see",
      trainers: "Trainer guide"
    },
    fa: {
      help: "راهنما", back: "بازگشت", loading: "در حال باز شدن…", contents: "همه‌ی بخش‌ها", goal: "برای چیست", why: "چرا مهم است", example: "مثال", next: "بعدی", prev: "قبلی",
      fail: "راهنما باز نشد. اتصال اینترنتتان را بررسی کنید و دوباره تلاش کنید.",
      soon: "راهنما به‌زودی آماده می‌شود.", again: "دوباره امتحان کنید",
      link: "برای دسترسی به این صفحه، باید از لینک شخصی خودتان استفاده کنید. آن را از صفحه‌ی اصلی MemtoFit باز کنید.",
      locked: "برای دیدن همه‌ی راهنمای مربی وارد حساب خود شوید.", login: "ورود", students: "ببینید شاگردانتان چه می‌بینند",
      trainers: "راهنمای مربی"
    }
  };

  /* ───────── language ───────── */
  function firstLang() {
    try { var saved = localStorage.getItem(LANG_KEY); if (saved === "fa" || saved === "en") return saved; } catch (e) {}
    try { var mine = localStorage.getItem("memtofit-trainer-lang"); if (AUD === "trainer" && (mine === "fa" || mine === "en")) return mine; } catch (e) {}
    var list = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || "en"];
    return /^fa\b/i.test(String(list[0] || "")) ? "fa" : "en";
  }
  var lang = P.get("lang") === "fa" || P.get("lang") === "en" ? P.get("lang") : firstLang();
  if (AUD === "student") lang = "en";   /* the student guide is English only (admin decision 2026-12-16) */

  function t(key) { return (UI[lang] || UI.en)[key] || UI.en[key] || key; }
  function digits(value) {
    var s = String(value);
    return lang === "fa" ? s.replace(/[0-9]/g, function (d) { return "۰۱۲۳۴۵۶۷۸۹".charAt(+d); }) : s;
  }
  function applyLang() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
    Array.prototype.forEach.call(document.querySelectorAll("[data-t]"), function (el) { el.textContent = t(el.getAttribute("data-t")); });
    Array.prototype.forEach.call(document.querySelectorAll(".g-lang button"), function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-lang") === lang ? "true" : "false");
    });
    var switcher = document.querySelector(".g-lang");
    if (switcher) switcher.hidden = AUD === "student";
    document.title = "MemtoFit · " + t("help");
  }

  /* ───────── top bar ───────── */
  function safeNext(raw) {
    raw = String(raw || "");
    return /^\/(?!\/)[^\s]*$/.test(raw) ? raw : "";
  }
  var next = safeNext(P.get("next"));
  if (SHEET) {
    document.documentElement.classList.add("in-sheet");
    var close = document.getElementById("g-close");
    close.hidden = false;
    close.addEventListener("click", function () { parent.postMessage({ type: "memtofit-help-close" }, location.origin); });
  } else if (next) {
    var back = document.getElementById("g-back");
    back.href = next;
    back.hidden = false;
  }
  document.getElementById("g-brand").addEventListener("click", function (e) { e.preventDefault(); go(""); });
  Array.prototype.forEach.call(document.querySelectorAll(".g-lang button"), function (b) {
    b.addEventListener("click", function () {
      var want = b.getAttribute("data-lang");
      if (want === lang) return;
      lang = want;
      try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}
      applyLang();
      load();
    });
  });
  zoom.addEventListener("click", function () { zoom.hidden = true; zoom.querySelector("img").removeAttribute("src"); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !zoom.hidden) zoom.click(); });

  /* ───────── crypto ───────── */
  function b64bytes(b64) {
    var bin = atob(b64), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  var cryptoKeys = {};
  function cryptoKey(aud, keys) {
    var entry = keys[aud];
    if (!entry) return Promise.reject(new Error("no key"));
    var id = aud + ":" + entry.v;
    if (!cryptoKeys[id]) {
      cryptoKeys[id] = crypto.subtle.importKey("raw", b64bytes(entry.k), "AES-GCM", false, ["decrypt"]);
    }
    return cryptoKeys[id];
  }
  function decrypt(buf, key) {
    var u = new Uint8Array(buf);
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, key, u.slice(12));
  }
  function fetchBytes(path) {
    return fetch(path).then(function (res) {
      if (!res.ok) throw new Error("http " + res.status);
      return res.arrayBuffer();
    });
  }

  /* ───────── keys ───────── */
  function storedKeys() {
    try { return JSON.parse(localStorage.getItem(KEY_STORE) || "{}") || {}; } catch (e) { return {}; }
  }
  function storeKeys(keys) { try { localStorage.setItem(KEY_STORE, JSON.stringify(keys)); } catch (e) {} }

  function call(name, args, bearer) {
    return fetch(String(CFG.url).replace(/\/$/, "") + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: { apikey: CFG.key, Authorization: "Bearer " + (bearer || CFG.key), "Content-Type": "application/json" },
      body: JSON.stringify(args)
    }).then(function (res) {
      return res.text().then(function (text) {
        var body = null;
        try { body = text ? JSON.parse(text) : null; } catch (e) {}
        if (!res.ok) { var err = new Error("rpc " + res.status); err.status = res.status; throw err; }
        return body;
      });
    });
  }
  function pick(res) {
    var list = res && Array.isArray(res.keys) ? res.keys : [];
    return list.length ? { v: list[0].v, k: list[0].k } : null;
  }
  function token(aud) { return A && A.has(aud) ? A.token(aud).catch(function () { return null; }) : Promise.resolve(null); }

  function studentKeys() {
    return token("student").then(function (bearer) {
      var tried = bearer ? call("guide_key", { p_aud: "student" }, bearer).catch(function () { return null; }) : Promise.resolve(null);
      return tried.then(function (res) {
        if (pick(res)) return { student: pick(res) };
        return token("trainer").then(function (tb) {
          if (!tb) return null;
          return call("guide_key", { p_aud: "student" }, tb).then(function (r) { return pick(r) ? { student: pick(r) } : null; },
            function () { return null; });
        });
      }).then(function (got) {
        if (got) return got;
        if (!window.memtofitGate) throw new Error("no gate");
        return window.memtofitGate.start().then(function (session) {
          if (!session) { var e = new Error("no link"); e.noLink = true; throw e; }
          return token("student").then(function (b2) {
            return call("guide_key", { p_aud: "student", p_id: session.id, p_token: session.token }, b2);
          }).then(function (r) {
            if (!pick(r)) throw new Error("no key");
            return { student: pick(r) };
          });
        });
      });
    });
  }

  function trainerKeys() {
    if (!A || !A.has("trainer")) return Promise.resolve(null);
    return Promise.all([
      A.rpc("trainer", "guide_key", { p_aud: "trainer" }),
      A.rpc("trainer", "guide_key", { p_aud: "student" })
    ]).then(function (both) {
      return pick(both[0]) ? { trainer: pick(both[0]), student: pick(both[1]) } : null;
    }, function () { return null; });
  }

  function keysFor(manifest, fresh) {
    var have = storedKeys();
    var want = AUD === "trainer" ? ["trainer", "student"] : ["student"];
    var ok = !fresh && want.every(function (a) { return have[a] && have[a].v === (manifest.v || {})[a]; });
    if (ok) return Promise.resolve(have);
    var getting = AUD === "trainer" ? trainerKeys() : studentKeys();
    return getting.then(function (got) {
      if (!got) return null;
      Object.keys(got).forEach(function (a) { if (got[a]) have[a] = got[a]; });
      storeKeys(have);
      return have;
    });
  }

  /* ───────── content ───────── */
  var manifest = null, keys = null, book = null, publicBook = false;
  var images = {};

  function imageUrl(img) {
    if (!img) return Promise.reject(new Error("no image"));
    if (img.p) return Promise.resolve(img.p);
    if (!images[img.f]) {
      images[img.f] = Promise.all([fetchBytes("guide/" + img.f), cryptoKey(img.k, keys)]).then(function (both) {
        return decrypt(both[0], both[1]);
      }).then(function (plain) {
        return URL.createObjectURL(new Blob([plain], { type: "image/webp" }));
      });
    }
    return images[img.f];
  }

  var seen = typeof IntersectionObserver === "function" ? new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      seen.unobserve(entry.target);
      fill(entry.target);
    });
  }, { rootMargin: "400px 0px" }) : null;

  function fill(el) {
    var img = el._img;
    imageUrl(img).then(function (url) {
      var tag = document.createElement("img");
      tag.alt = el.getAttribute("data-alt") || "";
      tag.src = url;
      if (img.w && img.h) { tag.width = img.w; tag.height = img.h; }
      var ph = el.querySelector(".ph");
      if (ph) ph.replaceWith(tag); else el.insertBefore(tag, el.firstChild);
    }).catch(function () {});
  }
  function lazy(el, img) {
    el._img = img;
    if (seen) seen.observe(el); else fill(el);
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  /* [[Button name]] is a label as it appears on screen (English, left to right). **x** is bold. */
  function rich(s) {
    return esc(s).replace(/\[\[([^\]]+)\]\]/g, '<bdi class="ui" dir="ltr">$1</bdi>')
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  }

  function chapters() {
    var out = [];
    (book.parts || []).forEach(function (part) { (part.chapters || []).forEach(function (c) { out.push(c); }); });
    return out;
  }

  function go(id) {
    if (("#" + id) === location.hash || (!id && !location.hash)) { render(); return; }
    location.hash = id ? "#" + id : "";
    if (!id && history.replaceState) { history.replaceState(null, "", location.pathname + location.search); render(); }
  }
  window.addEventListener("hashchange", render);

  function shotBox(img, marks, alt) {
    var box = document.createElement("div");
    box.className = "g-shot" + (img && img.phone ? " phone" : "");
    box.setAttribute("data-alt", alt || "");
    var ph = document.createElement("div");
    ph.className = "ph";
    if (img && img.w && img.h) ph.style.aspectRatio = img.w + " / " + img.h;
    else ph.style.aspectRatio = "9 / 16";
    box.appendChild(ph);
    (marks || []).forEach(function (m) {
      var dot = document.createElement("span");
      dot.className = "g-mark";
      dot.style.left = m.x + "%";
      dot.style.top = m.y + "%";
      dot.textContent = digits(m.n);
      box.appendChild(dot);
    });
    box.addEventListener("click", function () {
      imageUrl(img).then(function (url) { zoom.querySelector("img").src = url; zoom.hidden = false; });
    });
    if (img) lazy(box, img);
    return box;
  }

  function renderHome() {
    var html = '<section class="g-hello"><h1>' + rich(book.title) + "</h1><p>" + rich(book.intro || "") + "</p></section>";
    main.innerHTML = html;
    (book.parts || []).forEach(function (part) {
      if (part.title) {
        var h = document.createElement("h2");
        h.className = "g-part";
        h.innerHTML = rich(part.title);
        main.appendChild(h);
      }
      var grid = document.createElement("div");
      grid.className = "g-grid";
      (part.chapters || []).forEach(function (c) {
        var a = document.createElement("a");
        a.className = "g-tile";
        a.href = "#" + c.id;
        var th = document.createElement("div");
        th.className = "th";
        a.appendChild(th);
        var label = document.createElement("span");
        label.innerHTML = rich(c.title) + (c.summary ? "<small>" + rich(c.summary) + "</small>" : "");
        a.appendChild(label);
        var first = (c.cards || []).filter(function (card) { return card.img; })[0];
        if (first) {
          th._img = first.img;
          if (seen) seen.observe(th); else fill(th);
        }
        grid.appendChild(a);
      });
      main.appendChild(grid);
    });
    if (AUD === "trainer" && !publicBook) {
      var p = document.createElement("p");
      p.style.marginTop = "1.4rem";
      p.innerHTML = '<a href="guide.html?for=student' + (lang ? "&lang=" + lang : "") + '">' + esc(t("students")) + " →</a>";
      main.appendChild(p);
    }
    lockNote();
  }

  function lockNote() {
    if (!publicBook) return;
    var box = document.createElement("div");
    box.className = "g-lock";
    var nextUrl = "/guide.html?for=trainer";
    box.innerHTML = "<p>" + esc(t("locked")) + '</p><a class="btn" href="account.html?for=trainer&next=' +
      encodeURIComponent(nextUrl) + '">' + esc(t("login")) + "</a>";
    main.appendChild(box);
  }

  function renderChapter(c) {
    var list = chapters();
    var i = list.indexOf(c);
    main.innerHTML = "";
    var wrap = document.createElement("article");
    wrap.className = "g-chap";
    wrap.innerHTML = '<a class="g-crumb" href="#">' + (lang === "fa" ? "→ " : "← ") + esc(t("contents")) + "</a>" +
      "<h1>" + rich(c.title) + "</h1>" + (c.lead ? '<p class="lead">' + rich(c.lead) + "</p>" : "") +
      (c.goal ? '<p class="g-goal"><b>' + esc(t("goal")) + "</b> " + rich(c.goal) + "</p>" : "");
    wrap.querySelector(".g-crumb").addEventListener("click", function (e) { e.preventDefault(); go(""); });
    (c.cards || []).forEach(function (card) {
      var sec = document.createElement("section");
      sec.className = "g-card";
      if (card.head) {
        var h = document.createElement("h2");
        h.innerHTML = rich(card.head);
        sec.appendChild(h);
      }
      if (card.img) sec.appendChild(shotBox(card.img, card.marks, card.head));
      if (card.lines && card.lines.length) {
        var ol = document.createElement("ol");
        ol.className = "g-steps";
        var marked = (card.marks || []).length;
        card.lines.forEach(function (line, n) {
          var li = document.createElement("li");
          if (n >= marked && marked) li.className = "tip";
          li.innerHTML = '<span class="n">' + (!card.img ? "•" : n < marked || !marked ? digits(n + 1) : "✓") + "</span><span>" + rich(line) + "</span>";
          ol.appendChild(li);
        });
        sec.appendChild(ol);
      }
      if (card.why) {
        var why = document.createElement("div");
        why.className = "g-why";
        why.innerHTML = "<b>" + esc(t("why")) + "</b><p>" + rich(card.why) + "</p>";
        sec.appendChild(why);
      }
      if (card.example && card.example.length) {
        var ex = document.createElement("div");
        ex.className = "g-example";
        ex.innerHTML = "<b>" + esc(t("example")) + "</b>" + card.example.map(function (line) {
          return "<p>" + rich(line) + "</p>";
        }).join("");
        sec.appendChild(ex);
      }
      if (card.note) {
        var note = document.createElement("p");
        note.className = "note";
        note.innerHTML = rich(card.note);
        sec.appendChild(note);
      }
      wrap.appendChild(sec);
    });
    var pager = document.createElement("nav");
    pager.className = "g-pager";
    if (i > 0) pager.innerHTML += '<a class="prev" href="#' + esc(list[i - 1].id) + '"><small>' + esc(t("prev")) + "</small>" + rich(list[i - 1].title) + "</a>";
    if (i >= 0 && i < list.length - 1) pager.innerHTML += '<a class="next" href="#' + esc(list[i + 1].id) + '"><small>' + esc(t("next")) + "</small>" + rich(list[i + 1].title) + "</a>";
    wrap.appendChild(pager);
    main.appendChild(wrap);
    if (publicBook) lockNote();
  }

  function render() {
    if (!book) return;
    var id = decodeURIComponent(location.hash.replace(/^#/, ""));
    var found = chapters().filter(function (c) { return c.id === id; })[0];
    if (found) renderChapter(found); else renderHome();
    window.scrollTo(0, 0);
  }

  function message(text, retry) {
    main.innerHTML = '<p class="g-msg">' + esc(text) + "</p>";
    if (retry) {
      var p = document.createElement("p");
      p.className = "g-msg";
      var b = document.createElement("button");
      b.className = "btn";
      b.type = "button";
      b.textContent = t("again");
      b.addEventListener("click", function () { load(true); });
      p.appendChild(b);
      main.appendChild(p);
    }
  }

  function openBook(fresh) {
    return keysFor(manifest, fresh).then(function (got) {
      keys = got;
      if (!keys) {
        if (AUD !== "trainer") throw new Error("no key");
        var pub = (manifest.files || {})["public." + lang] || (manifest.files || {})["public.en"];
        if (!pub) throw new Error("no public part");
        publicBook = true;
        return fetch("guide/" + pub).then(function (res) { return res.json(); });
      }
      publicBook = false;
      var file = (manifest.files || {})[AUD + "." + lang] || (manifest.files || {})[AUD + ".en"];
      return Promise.all([fetchBytes("guide/" + file), cryptoKey(AUD, keys)]).then(function (both) {
        return decrypt(both[0], both[1]);
      }).then(function (plain) { return JSON.parse(new TextDecoder().decode(plain)); });
    });
  }

  function load(fresh) {
    /* Local draft preview only (guide_build.py --draft writes guide/preview/, never published): plain books. */
    var draft = window.MEMTOFIT_GUIDE_DRAFT;
    if (draft && draft[AUD]) { book = draft[AUD][lang] || draft[AUD].en; publicBook = false; render(); return; }
    message(t("loading"));
    images = {};
    var getManifest = manifest && !fresh ? Promise.resolve(manifest)
      : fetch("guide/manifest.json?nc=" + Date.now(), { cache: "no-store" }).then(function (res) {
          if (res.status === 404) { var e = new Error("soon"); e.soon = true; throw e; }
          return res.json();
        });
    getManifest.then(function (m) {
      manifest = m;
      var files = m.files || {};
      if (!files[AUD + ".en"] && !files[AUD + "." + lang]) { var e = new Error("soon"); e.soon = true; throw e; }   /* this guide is not published yet */
      return openBook(fresh).catch(function (err) {
        if (fresh || (err && err.noLink)) throw err;
        cryptoKeys = {};
        try { localStorage.removeItem(KEY_STORE); } catch (e) {}
        return openBook(true);
      });
    }).then(function (b) {
      book = b;
      render();
    }).catch(function (err) {
      if (err && err.soon) { message(t("soon"), false); return; }
      message(err && err.noLink ? t("link") : t("fail"), !(err && err.noLink));
    });
  }

  applyLang();
  load(false);
})();
