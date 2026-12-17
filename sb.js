/*
 * Online database (Supabase) for the configurator.
 * Turned on when supabase-config.js has the project address and the public (anon / publishable) key.
 * Without it the page is the password demo (data.enc) as before.
 *
 * Uses only the Supabase web addresses (no extra library):
 *   /auth/v1      sign in, sign up, keep the session
 *   /rest/v1      table configurator_data (all products), members (accounts)
 *   /storage/v1   private bucket "configurator" (your own drawings and pictures)
 * Tables, rules and the bucket are made by supabase/001_accounts.sql and 002_configurator.sql.
 */
(function () {
  "use strict";
  var cfg = window.CONFIGURATOR_SUPABASE || {};
  if (!cfg.url || !cfg.anonKey) { window.SB = null; return; }
  var URL0 = cfg.url.replace(/\/+$/, ""), KEYA = cfg.anonKey, BUCKET = "configurator", ROW = "main";
  var SKEY = "configurator-sb-session:" + URL0;
  var session = null;
  try { session = JSON.parse(localStorage.getItem(SKEY)); } catch (e) {}

  function keep(s) { session = s; if (s) localStorage.setItem(SKEY, JSON.stringify(s)); else localStorage.removeItem(SKEY); }
  function fail(r) {
    return r.text().then(function (t) {
      var j = {}; try { j = JSON.parse(t); } catch (e) {}
      var m = j.msg || j.message || j.error_description || j.error || t || ("HTTP " + r.status);
      if (/Invalid login credentials/i.test(m)) m = "Wrong e-mail or password. First time here? Click “Create account” below.";
      if (/Email not confirmed/i.test(m)) m = "Confirm your e-mail first: open the link in the e-mail you got.";
      var e = new Error(m); e.status = r.status; throw e;
    });
  }
  function authCall(path, body) {
    return fetch(URL0 + "/auth/v1/" + path, { method: "POST", headers: { apikey: KEYA, "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.ok ? r.json() : fail(r); });
  }
  function withExpiry(s) { if (s && s.access_token && !s.expires_at) s.expires_at = Math.floor(Date.now() / 1000) + (s.expires_in || 3600); return s; }
  function token() {
    if (!session) return Promise.reject(new Error("Not signed in"));
    if (session.expires_at - 60 > Date.now() / 1000) return Promise.resolve(session.access_token);
    return authCall("token?grant_type=refresh_token", { refresh_token: session.refresh_token })
      .then(function (s) { keep(withExpiry(s)); return s.access_token; })
      .catch(function (e) { keep(null); throw new Error("Your session ended – sign in again."); });
  }
  function api(path, opts) {
    opts = opts || {};
    return token().then(function (t) {
      var h = Object.assign({ apikey: KEYA, Authorization: "Bearer " + t }, opts.headers || {});
      return fetch(URL0 + path, { method: opts.method || "GET", headers: h, body: opts.body });
    }).then(function (r) { return r.ok ? r : fail(r); });
  }
  function rest(path, opts) {
    opts = opts || {};
    var h = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
    return api("/rest/v1/" + path, { method: opts.method, headers: h, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) })
      .then(function (r) { return r.status === 204 ? null : r.text().then(function (t) { return t ? JSON.parse(t) : null; }); });
  }
  function rpc(fn, args) { return rest("rpc/" + fn, { method: "POST", body: args || {} }); }

  var SB = {
    url: URL0,
    user: function () { return session && session.user; },
    signedIn: function () { return !!session; },
    signIn: function (email, pw) { return authCall("token?grant_type=password", { email: email, password: pw }).then(function (s) { keep(withExpiry(s)); return s; }); },
    signUp: function (email, pw, meta) {
      var back = location.origin + location.pathname;
      return authCall("signup?redirect_to=" + encodeURIComponent(back), { email: email, password: pw, data: meta || {} }).then(function (s) {
        if (s && s.access_token) keep(withExpiry(s));
        return s;
      });
    },
    signOut: function () {
      var t = session && session.access_token; keep(null);
      if (t) fetch(URL0 + "/auth/v1/logout", { method: "POST", headers: { apikey: KEYA, Authorization: "Bearer " + t } }).catch(function () {});
    },
    /* my account: { status, role, name, email } */
    me: function () {
      var u = SB.user();
      return rest("members?select=*&user_id=eq." + encodeURIComponent(u.id)).then(function (rows) { return rows && rows[0] || { status: "pending", email: u.email }; });
    },
    /* products: { data, version } or null when the online database is still empty */
    load: function () {
      return rest("configurator_data?select=data,version&id=eq." + ROW).then(function (rows) { return rows && rows[0] || null; });
    },
    create: function (data) {
      return rest("configurator_data", { method: "POST", headers: { Prefer: "return=representation" }, body: { id: ROW, data: data } })
        .then(function (rows) { return rows[0].version; });
    },
    save: function (data, version) { return rpc("save_configurator_data", { p_id: ROW, p_data: data, p_version: version }); },
    /* private files */
    upload: function (path, blob) {
      return api("/storage/v1/object/" + BUCKET + "/" + path, { method: "POST", headers: { "Content-Type": blob.type || "application/octet-stream", "x-upsert": "true" }, body: blob });
    },
    download: function (path) {
      return api("/storage/v1/object/authenticated/" + BUCKET + "/" + path).then(function (r) { return r.blob(); });
    },
    remove: function (path) {
      return api("/storage/v1/object/" + BUCKET, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: [path] }) });
    },
    /* accounts (Administrator) */
    members: function () { return rest("members?select=*&order=created_at.desc"); },
    roles: function () { return rest("roles?select=id,name&order=sort"); },
    setMember: function (userId, patch) { return rest("members?user_id=eq." + encodeURIComponent(userId), { method: "PATCH", body: patch }); }
  };
  window.SB = SB;
})();
