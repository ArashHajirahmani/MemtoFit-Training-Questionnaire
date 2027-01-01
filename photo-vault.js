/* MemtoFit photo vault. All photo encryption lives in this one file (its fingerprint is pinned by
   checks/check_photo_vault.py; agents must not edit it, and any change needs the admin's review).

   - Each photo: a new random AES-256-GCM key; the photo is encrypted in the browser before upload.
   - Each person (student or trainer): an RSA-OAEP-3072 key pair made in their browser. A photo's key is
     locked once for the student and once for each trainer the student allowed.
   - The private key stays in this browser (IndexedDB, not exportable). Its backup on the server is locked
     with a Recovery Code: 128 random bits shown once, never sent anywhere and never emailed.
   The server, the admin and AI agents only ever hold locked data. Only the browser's built-in WebCrypto is used. */
(function () {
  var subtle = window.crypto && window.crypto.subtle;
  var B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  var INFO = new TextEncoder().encode("memtofit-vault-v1");
  var RSA = { name: "RSA-OAEP", modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" };
  var cache = {};

  /* ───────── bytes ───────── */

  function b64(bytes) {
    var arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var bin = "";
    for (var i = 0; i < arr.length; i += 0x8000) bin += String.fromCharCode.apply(null, arr.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function unb64(str) {
    var bin = atob(str);
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }
  function join() {
    var total = 0, i;
    for (i = 0; i < arguments.length; i++) total += arguments[i].length;
    var out = new Uint8Array(total), at = 0;
    for (i = 0; i < arguments.length; i++) { out.set(arguments[i], at); at += arguments[i].length; }
    return out;
  }
  function hex(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return (b < 16 ? "0" : "") + b.toString(16); }).join("");
  }
  function random(n) { return window.crypto.getRandomValues(new Uint8Array(n)); }

  /* ───────── Recovery Code: 128 bits as 26 Crockford base32 characters ───────── */

  function encodeCode(bytes) {
    var bits = "", out = "";
    for (var i = 0; i < bytes.length; i++) bits += ("00000000" + bytes[i].toString(2)).slice(-8);
    bits = "00" + bits;                                   // 130 bits → 26 characters
    for (var j = 0; j < bits.length; j += 5) out += B32[parseInt(bits.slice(j, j + 5), 2)];
    return out.match(/.{1,4}/g).join("-");
  }
  function decodeCode(text) {
    var clean = String(text || "").toUpperCase().replace(/[^0-9A-Z]/g, "")
      .replace(/O/g, "0").replace(/[IL]/g, "1");
    if (clean.length !== 26) return null;
    var bits = "";
    for (var i = 0; i < clean.length; i++) {
      var v = B32.indexOf(clean[i]);
      if (v < 0) return null;
      bits += ("00000" + v.toString(2)).slice(-5);
    }
    if (bits.slice(0, 2) !== "00") return null;
    bits = bits.slice(2);
    var out = new Uint8Array(16);
    for (var k = 0; k < 16; k++) out[k] = parseInt(bits.slice(k * 8, k * 8 + 8), 2);
    return out;
  }

  function codeKey(codeBytes, salt, usage) {
    return subtle.importKey("raw", codeBytes, "HKDF", false, ["deriveKey"]).then(function (ikm) {
      return subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: salt, info: INFO }, ikm,
        { name: "AES-GCM", length: 256 }, false, [usage]);
    });
  }

  /* ───────── key pair ───────── */

  function fingerprint(spkiB64) {
    return subtle.digest("SHA-256", unb64(spkiB64)).then(hex);
  }

  /* A new key pair + Recovery Code. Returns what the server stores and what this browser keeps. */
  function makeKeys() {
    var code = random(16);
    var salt = random(16), iv = random(12);
    return subtle.generateKey(RSA, true, ["encrypt", "decrypt"]).then(function (pair) {
      return Promise.all([subtle.exportKey("spki", pair.publicKey), subtle.exportKey("pkcs8", pair.privateKey)]);
    }).then(function (parts) {
      var spki = b64(parts[0]);
      return codeKey(code, salt, "encrypt").then(function (k) {
        return subtle.encrypt({ name: "AES-GCM", iv: iv }, k, parts[1]);
      }).then(function (locked) {
        return Promise.all([fingerprint(spki), importPrivate(new Uint8Array(parts[1]))]).then(function (r) {
          return {
            code: encodeCode(code),
            publicKey: spki,
            fingerprint: r[0],
            backup: b64(join(salt, iv, new Uint8Array(locked))),
            privateKey: r[1]
          };
        });
      });
    });
  }

  function importPrivate(pkcs8) {
    return subtle.importKey("pkcs8", pkcs8, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]);
  }
  function importPublic(spkiB64) {
    return subtle.importKey("spki", unb64(spkiB64), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
  }

  /* Open the server backup with a Recovery Code and check it belongs to the stored public key. */
  function openBackup(backupB64, codeText, publicKeyB64) {
    var code = decodeCode(codeText);
    if (!code) return Promise.reject(new Error("That does not look like a Recovery Code."));
    var raw = unb64(backupB64);
    var salt = raw.slice(0, 16), iv = raw.slice(16, 28), body = raw.slice(28);
    return codeKey(code, salt, "decrypt").then(function (k) {
      return subtle.decrypt({ name: "AES-GCM", iv: iv }, k, body);
    }).then(function (pkcs8) {
      return subtle.importKey("pkcs8", pkcs8, { name: "RSA-OAEP", hash: "SHA-256" }, true, ["decrypt"]).then(function (full) {
        return subtle.exportKey("jwk", full);
      }).then(function (jwk) {
        var pub = { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RSA-OAEP-256", ext: true };
        return subtle.importKey("jwk", pub, { name: "RSA-OAEP", hash: "SHA-256" }, true, ["encrypt"]);
      }).then(function (pubKey) {
        return subtle.exportKey("spki", pubKey);
      }).then(function (spki) {
        if (b64(spki) !== publicKeyB64) throw new Error("mismatch");
        return importPrivate(new Uint8Array(pkcs8));
      });
    }).catch(function (err) {
      if (err && err.message === "That does not look like a Recovery Code.") throw err;
      throw new Error("That Recovery Code does not open this photo key.");
    });
  }

  /* ───────── this browser's key store ───────── */

  function db() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open("memtofit-vault", 1);
      req.onupgradeneeded = function () { req.result.createObjectStore("keys", { keyPath: "uid" }); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function idb(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction("keys", mode);
        var req = fn(tx.objectStore("keys"));
        tx.oncomplete = function () { resolve(req && req.result); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function localGet(uid) { return idb("readonly", function (s) { return s.get(uid); }); }
  function localPut(rec) { return idb("readwrite", function (s) { return s.put(rec); }); }
  function localDrop(uid) { return idb("readwrite", function (s) { return s.delete(uid); }); }

  /* ───────── photos ───────── */

  /* readers: [{ uid, publicKey (spki base64) }]. Returns { cipher, keys: { uid: lockedPhotoKey } }. */
  function lockPhoto(blob, readers) {
    var iv = random(12);
    return Promise.all([blob.arrayBuffer(), subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"])])
      .then(function (r) {
        return Promise.all([subtle.encrypt({ name: "AES-GCM", iv: iv }, r[1], r[0]), subtle.exportKey("raw", r[1])]);
      }).then(function (r) {
        var cipher = b64(join(iv, new Uint8Array(r[0])));
        return lockFor(new Uint8Array(r[1]), readers).then(function (keys) { return { cipher: cipher, keys: keys }; });
      });
  }

  function lockFor(rawKey, readers) {
    var keys = {};
    return Promise.all(readers.map(function (rd) {
      return importPublic(rd.publicKey).then(function (pub) {
        return subtle.encrypt({ name: "RSA-OAEP" }, pub, rawKey);
      }).then(function (locked) { keys[rd.uid] = b64(locked); });
    })).then(function () { return keys; });
  }

  function photoKey(privateKey, wrapped) {
    return subtle.decrypt({ name: "RSA-OAEP" }, privateKey, unb64(wrapped));
  }

  /* Lock an existing photo's key for another reader (the student allowing a trainer). */
  function relock(privateKey, wrapped, publicKey) {
    return photoKey(privateKey, wrapped).then(function (raw) {
      return importPublic(publicKey).then(function (pub) { return subtle.encrypt({ name: "RSA-OAEP" }, pub, raw); });
    }).then(b64);
  }

  function openPhoto(privateKey, wrapped, cipherB64, mime) {
    var raw = unb64(cipherB64);
    return photoKey(privateKey, wrapped).then(function (k) {
      return subtle.importKey("raw", k, "AES-GCM", false, ["decrypt"]);
    }).then(function (k) {
      return subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, k, raw.slice(12));
    }).then(function (plain) { return new Blob([plain], { type: mime || "image/jpeg" }); });
  }

  /* ───────── dialogs ───────── */

  var styled = false;
  function style() {
    if (styled) return;
    styled = true;
    var s = document.createElement("style");
    s.textContent = [
      ".vault-back{position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;padding:1rem;background:rgba(24,31,23,.55)}",
      ".vault-box{width:min(27rem,100%);max-height:92vh;overflow:auto;background:#f7f4ee;color:#181F17;border-radius:.8rem;padding:1.2rem 1.1rem;font:400 .98rem/1.45 system-ui,sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.25)}",
      ".vault-box h2{margin:0 0 .6rem;font:700 1.15rem/1.3 system-ui,sans-serif}",
      ".vault-box p{margin:.45rem 0}",
      ".vault-box .code{display:block;margin:.8rem 0;padding:.75rem;border:2px dashed #2C4A27;border-radius:.55rem;background:#fffdf8;font:700 1.12rem/1.5 ui-monospace,monospace;letter-spacing:.04em;text-align:center;word-break:break-all;user-select:all}",
      ".vault-box input{width:100%;box-sizing:border-box;min-height:2.7rem;margin:.4rem 0;padding:.6rem .7rem;border:1.5px solid #c9c4b8;border-radius:.55rem;background:#fffdf8;font:inherit}",
      ".vault-box .row{display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.8rem}",
      ".vault-box button{flex:1 1 auto;min-height:2.6rem;padding:.5rem .8rem;border:0;border-radius:.65rem;background:#2C4A27;color:#F2F2F2;font:600 .93rem/1 system-ui,sans-serif;cursor:pointer}",
      ".vault-box button.alt{background:#e8e3d8;color:#181F17}",
      ".vault-box button.warn{background:#b42318}",
      ".vault-box button:disabled{opacity:.55;cursor:default}",
      ".vault-box .err{color:#b42318;font-weight:600}",
      ".vault-box .small{font-size:.85rem;color:#4b5249}",
      ".vault-box .fp{font:600 .85rem/1.4 ui-monospace,monospace;color:#2C4A27}"
    ].join("");
    document.head.appendChild(s);
  }

  function dialog(html) {
    style();
    var back = document.createElement("div");
    back.className = "vault-back";
    back.innerHTML = '<div class="vault-box" role="dialog" aria-modal="true">' + html + "</div>";
    document.body.appendChild(back);
    return { el: back.firstChild, close: function () { back.remove(); } };
  }

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function shortFp(fp) { return String(fp || "").slice(0, 16).toUpperCase().match(/.{1,4}/g).join(" "); }

  /* Show a new Recovery Code; resolves once the person proves they saved it (types the last 2 characters). */
  function showCode(code) {
    return new Promise(function (resolve) {
      var d = dialog(
        "<h2>Save your Recovery Code</h2>" +
        "<p>Your photos are locked on this device. This code opens them on a new phone or after clearing your browser.</p>" +
        '<span class="code">' + esc(code) + "</span>" +
        "<p><b>Save it now</b> in your password manager, as a screenshot, or on paper. We cannot show it again, and nobody at MemtoFit can recover it for you.</p>" +
        '<div class="row"><button type="button" class="alt" data-a="copy">Copy</button></div>' +
        '<p class="small">To continue, type the last 2 characters of the code.</p>' +
        '<input type="text" autocomplete="off" maxlength="2" aria-label="Last 2 characters">' +
        '<p class="err" hidden></p><div class="row"><button type="button" data-a="ok">I saved it</button></div>');
      var input = d.el.querySelector("input");
      var err = d.el.querySelector(".err");
      d.el.addEventListener("click", function (e) {
        var a = e.target.getAttribute("data-a");
        if (a === "copy") {
          (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject()).then(function () {
            e.target.textContent = "Copied";
          }, function () { e.target.textContent = "Select the code and copy it"; });
        } else if (a === "ok") {
          var want = code.replace(/-/g, "").slice(-2);
          if (input.value.toUpperCase().replace(/[^0-9A-Z]/g, "") !== want) {
            err.hidden = false;
            err.textContent = "That does not match the end of the code.";
            input.focus();
            return;
          }
          d.close();
          resolve();
        }
      });
    });
  }

  /* Ask for the Recovery Code. Resolves to the opened private key, or "new" if the person starts a new key. */
  function askCode(server) {
    return new Promise(function (resolve) {
      var d = dialog(
        "<h2>Enter your Recovery Code</h2>" +
        "<p>This device does not have your photo key yet. Type the Recovery Code you saved when you first set up photos.</p>" +
        '<input type="text" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX" aria-label="Recovery Code">' +
        '<p class="err" hidden></p>' +
        '<div class="row"><button type="button" data-a="open">Open my photos</button></div>' +
        '<p class="small" style="margin-top:1rem">Lost it? You can start a new photo key. <b>Your older photos stay locked for good</b>; new photos work.</p>' +
        '<div class="row"><button type="button" class="alt" data-a="new">Start a new photo key</button><button type="button" class="alt" data-a="later">Not now</button></div>');
      var input = d.el.querySelector("input");
      var err = d.el.querySelector(".err");
      input.focus();
      d.el.addEventListener("click", function (e) {
        var a = e.target.getAttribute("data-a");
        if (a === "open") {
          e.target.disabled = true;
          openBackup(server.backup, input.value, server.public_key).then(function (pk) {
            d.close();
            resolve(pk);
          }, function (x) {
            e.target.disabled = false;
            err.hidden = false;
            err.textContent = x.message;
          });
        } else if (a === "new") {
          if (!window.confirm("Start a new photo key? Photos you uploaded before can no longer be opened by you. This cannot be undone.")) return;
          d.close();
          resolve("new");
        } else if (a === "later") {
          d.close();
          resolve(null);
        }
      });
    });
  }

  /* ───────── the flow pages use ───────── */

  /* Make sure this device holds the person's photo key. Resolves { uid, publicKey, fingerprint, privateKey }
     or null if the person chose "Not now". Needs an unlocked session (email code in the last 7 days). */
  function ensureKey(aud) {
    var auth = window.memtofitAuth;
    var uid = auth.userId(aud);
    if (!uid) return Promise.reject(new Error("login required"));
    if (cache[uid]) return Promise.resolve(cache[uid]);
    return Promise.all([auth.rpc(aud, "vault_key_get", {}), localGet(uid).catch(function () { return null; })]).then(function (r) {
      var server = r[0], local = r[1];
      if (server && local && local.fingerprint === server.fingerprint) {
        cache[uid] = { uid: uid, publicKey: local.publicKey, fingerprint: local.fingerprint, privateKey: local.privateKey };
        return cache[uid];
      }
      if (!server) return setUp(aud, uid, false);
      return askCode(server).then(function (pk) {
        if (pk === "new") return setUp(aud, uid, true);
        if (!pk) return null;
        var rec = { uid: uid, publicKey: server.public_key, fingerprint: server.fingerprint, privateKey: pk };
        return localPut(rec).then(function () { cache[uid] = rec; return rec; });
      });
    });
  }

  function setUp(aud, uid, replace) {
    return makeKeys().then(function (k) {
      return showCode(k.code).then(function () {
        return window.memtofitAuth.rpc(aud, "vault_key_put",
          { p_public: k.publicKey, p_fingerprint: k.fingerprint, p_backup: k.backup, p_replace: !!replace });
      }).then(function () {
        var rec = { uid: uid, publicKey: k.publicKey, fingerprint: k.fingerprint, privateKey: k.privateKey };
        return localPut(rec).then(function () { cache[uid] = rec; return rec; });
      });
    });
  }

  /* Trainer key pin on this device: warn if the assigned trainer's key changes after the student allowed it. */
  function pinKey(uid) { return "memtofit-vault-pin-" + uid; }
  function pinned(uid, trainerUid) {
    try { return (JSON.parse(localStorage.getItem(pinKey(uid)) || "{}"))[trainerUid] || ""; } catch (e) { return ""; }
  }
  function pin(uid, trainerUid, fp) {
    try {
      var all = JSON.parse(localStorage.getItem(pinKey(uid)) || "{}");
      all[trainerUid] = fp;
      localStorage.setItem(pinKey(uid), JSON.stringify(all));
    } catch (e) {}
  }

  /* Ask the student to allow their trainer. Resolves true (allowed) or false. */
  function askAllow(trainer, before) {
    return new Promise(function (resolve) {
      var changed = before && before !== trainer.fingerprint;
      var d = dialog(
        "<h2>Allow " + esc(trainer.display_name || "your trainer") + " to see your photos?</h2>" +
        (changed
          ? '<p class="err">' + esc(trainer.display_name || "Your trainer") + "’s photo key has changed since you last allowed them. Only allow this if they told you they set up a new key.</p>"
          : "<p>" + esc(trainer.display_name || "Your trainer") + " is now your trainer. Your progress photos will open only for you and them.</p>") +
        '<p class="small">Trainer key: <span class="fp">' + esc(shortFp(trainer.fingerprint)) + "</span></p>" +
        '<div class="row"><button type="button" data-a="yes">Allow</button><button type="button" class="alt" data-a="no">Not now</button></div>');
      d.el.addEventListener("click", function (e) {
        var a = e.target.getAttribute("data-a");
        if (a === "yes" || a === "no") { d.close(); resolve(a === "yes"); }
      });
    });
  }

  /* Student: share photo keys with the approved trainer. state = vault_my_photos() result. */
  function syncTrainer(state, me) {
    var tr = state && state.trainer;
    if (!tr || !tr.has_key || !tr.user_id || !state.unlocked) return Promise.resolve(state);
    var before = pinned(me.uid, tr.user_id);
    var needAsk = !tr.approved || (before && before !== tr.fingerprint);
    /* A new approval (or a changed trainer key) shares every photo again for the key in use now. */
    var missing = (state.photos || []).filter(function (p) { return p.wrapped && (needAsk || !p.trainer_has_key); });
    if (!needAsk && !missing.length) { pin(me.uid, tr.user_id, tr.fingerprint); return Promise.resolve(state); }
    var ask = needAsk ? askAllow(tr, before) : Promise.resolve(true);
    return ask.then(function (yes) {
      if (!yes) return state;
      var keys = {};
      return Promise.all(missing.map(function (p) {
        /* A photo from an older, replaced key cannot be opened any more: skip it. */
        return relock(me.privateKey, p.wrapped, tr.public_key).then(function (w) { keys[p.id] = w; }, function () {});
      })).then(function () {
        return window.memtofitAuth.rpc("student", "vault_share", { p_fingerprint: tr.fingerprint, p_keys: keys });
      }).then(function (next) { pin(me.uid, tr.user_id, tr.fingerprint); return next; });
    });
  }

  /* Readers for a new photo: the student, plus the trainer if allowed for the key in use now. */
  function readers(state, me) {
    var list = [{ uid: me.uid, publicKey: me.publicKey }];
    var tr = state && state.trainer;
    if (tr && tr.approved && tr.has_key && tr.user_id && tr.public_key) {
      var before = pinned(me.uid, tr.user_id);
      if (!before || before === tr.fingerprint) list.push({ uid: tr.user_id, publicKey: tr.public_key });
    }
    return list;
  }

  window.memtofitVault = {
    supported: !!(subtle && window.indexedDB),
    ensureKey: ensureKey,
    lockPhoto: lockPhoto,
    openPhoto: openPhoto,
    syncTrainer: syncTrainer,
    readers: readers,
    forgetDevice: function (uid) { delete cache[uid]; return localDrop(uid); },
    shortFingerprint: shortFp,
    /* for tests only */
    _test: { encodeCode: encodeCode, decodeCode: decodeCode, makeKeys: makeKeys, openBackup: openBackup,
             relock: relock, fingerprint: fingerprint }
  };
})();
