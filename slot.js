(function () {
  /* Signed-in students send their login (auth.js); everyone else sends the public key, as before. */
  function bearer() {
    var auth = window.memtofitAuth;
    return auth ? auth.token("student").catch(function () { return null; }) : Promise.resolve(null);
  }

  function rpc(name, args) {
    return bearer().then(function (token) { return send(name, args, token); });
  }

  function send(name, args, token) {
    var base = String(window.MEMTOFIT.url || "").replace(/\/$/, "");
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 45000);
    return fetch(base + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: {
        apikey: window.MEMTOFIT.key,
        Authorization: "Bearer " + (token || window.MEMTOFIT.key),
        "Content-Type": "application/json"
      },
      body: JSON.stringify(args),
      signal: ctrl.signal
    }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) {
        return res.text().then(function (text) {
          var err = new Error("request failed");
          err.status = res.status;
          err.text = text;
          err.denied = text.indexOf("not allowed") !== -1 || (res.status === 403 && !text.trim());
          err.login = text.indexOf("login required") !== -1;
          err.tooMany = text.indexOf("too many tries") !== -1;
          throw err;
        });
      }
      if (res.status === 204) return null;
      return res.text().then(function (text) {
        if (!text) return null;
        return JSON.parse(text);
      });
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  window.memtofitSlot = {
    load: function (session) {
      return rpc("load_slot", { p_id: session.id, p_token: session.token });
    },
    saveAnswers: function (session, name, answers) {
      return rpc("save_answers", {
        p_id: session.id,
        p_token: session.token,
        p_name: name,
        p_answers: answers
      });
    },
    saveLog: function (session, log) {
      return rpc("save_log", {
        p_id: session.id,
        p_token: session.token,
        p_log: log
      });
    },
    savePlan: function (session, plan) {
      return rpc("save_plan", {
        p_id: session.id,
        p_token: session.token,
        p_plan: plan
      });
    },
    saveFollowup: function (session, followup) {
      return rpc("save_followup", {
        p_id: session.id,
        p_token: session.token,
        p_followup: followup
      });
    },
    resetPlanProgress: function (session) {
      return rpc("reset_plan_progress", {
        p_id: session.id,
        p_token: session.token
      });
    },
    photoUploadUrl: function (session, tag) {
      return rpc("photo_upload_url", {
        p_id: session.id,
        p_token: session.token,
        p_tag: tag
      });
    },
    photoDownloadUrl: function (session, tag) {
      return rpc("photo_download_url", {
        p_id: session.id,
        p_token: session.token,
        p_tag: tag
      });
    },
    photoPut: function (session, tag, cipher) {
      return rpc("photo_put", {
        p_id: session.id,
        p_token: session.token,
        p_tag: tag,
        p_cipher: cipher
      });
    },
    photoGet: function (session, tag) {
      return rpc("photo_get", {
        p_id: session.id,
        p_token: session.token,
        p_tag: tag
      });
    },
    photoCommit: function (session, tag, path) {
      return rpc("photo_commit", {
        p_id: session.id,
        p_token: session.token,
        p_tag: tag,
        p_path: path
      });
    },
    photoDelete: function (session, tag) {
      return rpc("photo_delete", {
        p_id: session.id,
        p_token: session.token,
        p_tag: tag
      });
    },
    /* Request newer than the last delivered program, and its stage (order-status.js). */
    orderStatus: function (session) {
      return rpc("student_order_status", { p_id: session.id, p_token: session.token });
    },
    trainerNotes: function (session) {
      return rpc("student_trainer_notes", { p_id: session.id, p_token: session.token });
    },
    markNotes: function (session, ids, what) {
      return rpc("student_note_mark", { p_id: session.id, p_token: session.token, p_notes: ids, p_what: what });
    },
    pushSubscribe: function (session, endpoint, p256dh, auth, ua) {
      return rpc("student_push_subscribe", {
        p_id: session.id, p_token: session.token, p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_ua: ua || null
      });
    },
    pushUnsubscribe: function (session, endpoint) {
      return rpc("student_push_unsubscribe", { p_id: session.id, p_token: session.token, p_endpoint: endpoint });
    },
    /* "Continue this program" (plan-extend.js): how many two-week moves this program has, and one more. */
    planExtension: function (session) {
      return rpc("student_plan_extension", { p_id: session.id, p_token: session.token });
    },
    planExtend: function (session, start) {
      return rpc("student_plan_extend", { p_id: session.id, p_token: session.token, p_start: start });
    },
    /* Invite a friend (friend-invite.js): the student's trainer, their invites, and new / relink / cancel. */
    friendInvites: function (session) {
      return rpc("student_friend_invites", { p_id: session.id, p_token: session.token });
    },
    friendInviteCreate: function (session, name, message, recommend) {
      return rpc("student_friend_invite_create", {
        p_id: session.id, p_token: session.token, p_name: name, p_message: message || null, p_recommend: !!recommend
      });
    },
    friendInviteLink: function (session, invite) {
      return rpc("student_friend_invite_link", { p_id: session.id, p_token: session.token, p_invite: invite });
    },
    friendInviteCancel: function (session, invite) {
      return rpc("student_friend_invite_cancel", { p_id: session.id, p_token: session.token, p_invite: invite });
    },
    lockPhotos: function (session) {
      return rpc("lock_slot_photos", {
        p_id: session.id,
        p_token: session.token
      });
    }
  };
})();
