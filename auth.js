/* MemtoFit logins: Supabase Auth over plain fetch (no outside library).
   One session per audience on this device: "student", "trainer", "admin".
   Email codes, not links: sign-up check, unlocking photos (7 days) and password reset all use a 6-digit code. */
(function () {
  var AUDIENCES = { student: 1, trainer: 1, admin: 1 };
  var UNLOCK_SECONDS = 7 * 86400;
  var CODE_METHODS = { otp: 1, magiclink: 1, "email/signup": 1, recovery: 1 };
  var inflight = {};

  function cfg() { return window.MEMTOFIT || {}; }
  function base() { return String(cfg().url || "").replace(/\/$/, ""); }
  function storeKey(aud) {
    if (!AUDIENCES[aud]) throw new Error("bad audience");
    return "memtofit-auth-" + aud;
  }
  function now() { return Math.floor(Date.now() / 1000); }

  function read(aud) {
    try {
      var raw = localStorage.getItem(storeKey(aud));
      var s = raw ? JSON.parse(raw) : null;
      return s && s.access_token && s.refresh_token ? s : null;
    } catch (e) { return null; }
  }
  function write(aud, s) { try { localStorage.setItem(storeKey(aud), JSON.stringify(s)); } catch (e) {} }
  function clear(aud) { try { localStorage.removeItem(storeKey(aud)); } catch (e) {} }

  function claims(token) {
    try {
      var part = String(token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      while (part.length % 4) part += "=";
      return JSON.parse(decodeURIComponent(Array.prototype.map.call(atob(part), function (c) {
        return "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2);
      }).join("")));
    } catch (e) { return {}; }
  }

  function fail(status, body) {
    var err = new Error((body && (body.msg || body.error_description || body.message || body.error)) || "request failed");
    err.status = status;
    err.code = (body && (body.error_code || body.code || body.error)) || "";
    var text = JSON.stringify(body || {});
    err.denied = text.indexOf("not allowed") !== -1;
    err.login = text.indexOf("login required") !== -1;
    err.tooMany = text.indexOf("too many tries") !== -1;
    err.codeRequired = text.indexOf("code required") !== -1;
    err.captcha = /captcha/i.test(text);
    return err;
  }

  function call(path, method, body, bearer) {
    var headers = { apikey: cfg().key, "Content-Type": "application/json" };
    if (bearer) headers.Authorization = "Bearer " + bearer;
    return fetch(base() + "/auth/v1" + path, {
      method: method || "POST",
      headers: headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = { msg: text }; }
        if (!res.ok) throw fail(res.status, data);
        return data;
      });
    });
  }

  function keep(aud, data) {
    if (!data || !data.access_token) throw fail(500, { msg: "no session" });
    var s = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: data.expires_at || now() + (data.expires_in || 3600),
      user: { id: data.user && data.user.id, email: data.user && data.user.email }
    };
    write(aud, s);
    return s;
  }

  function captcha(token) {
    return token ? { captcha_token: token } : undefined;
  }

  function refresh(aud) {
    var s = read(aud);
    if (!s) return Promise.resolve(null);
    if (!inflight[aud]) {
      inflight[aud] = call("/token?grant_type=refresh_token", "POST", { refresh_token: s.refresh_token })
        .then(function (data) { return keep(aud, data); }, function (err) {
          if (err.status === 400 || err.status === 401 || err.status === 403) clear(aud);
          throw err;
        })
        .then(function (fresh) { delete inflight[aud]; return fresh; },
              function (err) { delete inflight[aud]; throw err; });
    }
    return inflight[aud];
  }

  /* A valid access token for this audience, refreshed when close to expiry, or null when signed out. */
  function token(aud) {
    var s = read(aud);
    if (!s) return Promise.resolve(null);
    if (s.expires_at - 60 > now()) return Promise.resolve(s.access_token);
    return refresh(aud).then(function (fresh) { return fresh ? fresh.access_token : null; }, function () {
      return read(aud) ? read(aud).access_token : null;
    });
  }

  function unlockedUntil(aud) {
    var s = read(aud);
    if (!s) return 0;
    var amr = claims(s.access_token).amr;
    var at = 0;
    if (Array.isArray(amr)) {
      amr.forEach(function (m) {
        if (m && CODE_METHODS[m.method] && Number(m.timestamp) > at) at = Number(m.timestamp);
      });
    }
    return at ? at + UNLOCK_SECONDS : 0;
  }

  function rpc(aud, name, args) {
    return token(aud).then(function (bearer) {
      var ctrl = new AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, 60000);
      return fetch(base() + "/rest/v1/rpc/" + name, {
        method: "POST",
        headers: {
          apikey: cfg().key,
          Authorization: "Bearer " + (bearer || cfg().key),
          "Content-Type": "application/json"
        },
        body: JSON.stringify(args || {}),
        signal: ctrl.signal
      }).then(function (res) {
        clearTimeout(timer);
        return res.text().then(function (text) {
          if (!res.ok) {
            var body;
            try { body = JSON.parse(text); } catch (e) { body = { msg: text }; }
            throw fail(res.status, body);
          }
          return text ? JSON.parse(text) : null;
        });
      }, function (err) { clearTimeout(timer); throw err; });
    });
  }

  window.memtofitAuth = {
    UNLOCK_SECONDS: UNLOCK_SECONDS,
    session: read,
    has: function (aud) { return !!read(aud); },
    email: function (aud) { var s = read(aud); return s && s.user ? s.user.email || "" : ""; },
    userId: function (aud) { var s = read(aud); return s && s.user ? s.user.id || "" : ""; },
    claims: function (aud) { var s = read(aud); return s ? claims(s.access_token) : {}; },
    token: token,
    rpc: rpc,
    unlockedUntil: unlockedUntil,
    isUnlocked: function (aud) { return unlockedUntil(aud) > now(); },

    /* New login. With "confirm email" on, no session yet: the person types the code from the email next. */
    signUp: function (email, password, captchaToken) {
      return call("/signup", "POST", { email: email, password: password, gotrue_meta_security: captcha(captchaToken) });
    },
    signIn: function (aud, email, password, captchaToken) {
      return call("/token?grant_type=password", "POST",
        { email: email, password: password, gotrue_meta_security: captcha(captchaToken) })
        .then(function (data) { return keep(aud, data); });
    },
    /* Email a sign-in code to an existing login (unlock photos). */
    sendCode: function (email, captchaToken) {
      return call("/otp", "POST", { email: email, create_user: false, gotrue_meta_security: captcha(captchaToken) });
    },
    /* type: "email" (sign-in code or sign-up check), "signup" (older servers), "recovery" (forgot password). */
    verify: function (aud, email, code, type) {
      return call("/verify", "POST", { type: type, email: email, token: String(code).replace(/\D/g, "") })
        .then(function (data) { return keep(aud, data); });
    },
    resendSignup: function (email, captchaToken) {
      return call("/resend", "POST", { type: "signup", email: email, gotrue_meta_security: captcha(captchaToken) });
    },
    recover: function (email, captchaToken) {
      return call("/recover", "POST", { email: email, gotrue_meta_security: captcha(captchaToken) });
    },
    setPassword: function (aud, password) {
      return token(aud).then(function (bearer) { return call("/user", "PUT", { password: password }, bearer); });
    },
    user: function (aud) {
      return token(aud).then(function (bearer) { return call("/user", "GET", undefined, bearer); });
    },
    /* scope: "local" (this device), "others", "global" (every device). */
    signOut: function (aud, scope) {
      return token(aud).then(function (bearer) {
        if (!bearer) return null;
        return call("/logout?scope=" + (scope || "local"), "POST", undefined, bearer).catch(function () { return null; });
      }).then(function (r) {
        if (!scope || scope === "local" || scope === "global") clear(aud);
        return r;
      });
    },
    forget: clear,

    /* Authenticator app (admin). */
    enrollTotp: function (aud) {
      return token(aud).then(function (bearer) {
        return call("/factors", "POST", { factor_type: "totp", friendly_name: "MemtoFit admin " + new Date().toISOString().slice(0, 10) }, bearer);
      });
    },
    unenroll: function (aud, factorId) {
      return token(aud).then(function (bearer) { return call("/factors/" + factorId, "DELETE", undefined, bearer); });
    },
    verifyTotp: function (aud, factorId, code) {
      return token(aud).then(function (bearer) {
        return call("/factors/" + factorId + "/challenge", "POST", {}, bearer).then(function (ch) {
          return call("/factors/" + factorId + "/verify", "POST",
            { challenge_id: ch.id, code: String(code).replace(/\D/g, "") }, bearer);
        });
      }).then(function (data) { return keep(aud, data); });
    },
    /* For the admin's terminal: the session as one pasteable line (the admin pastes it with admin_auth.py import). */
    exportLine: function (aud) {
      var s = read(aud);
      return s ? "memtofit-session:" + btoa(JSON.stringify({ refresh_token: s.refresh_token, email: s.user.email })) : "";
    }
  };
})();
