/*
 * Product data store of the configurator.
 *
 * The whole product database is one object:
 *   { pricelist, catalog[], models[], base, dirty, updatedAt }
 *   catalog[]  every product (series, name, model id, published)
 *   models[]   configurable products: specs, steps (groups) with options, rules
 *
 *   modules[], domains[], constraints[]   shared building blocks, see modules.js
 *
 * Demo: kept in this browser (localStorage), seeded from the published data.
 * Online (Supabase): the ORIGINAL is on one computer, the administrator's. It is kept in that
 * browser (IndexedDB) and, when a folder is chosen, as a file on the disk. Other people
 * only see what was published with the Publish button.
 */
(function () {
  "use strict";
  var KEY = "configurator-db-v1";
  var LEGACY_IMPORT = "configurator-imported-v1";
  var PUB_IMAGES = {};
  /* online database (Supabase): set when the page was opened with an e-mail sign-in */
  var REMOTE = null;   /* { version, master }: master = the original is on this computer */
  var EXTRA = ["modules", "domains", "constraints", "pdf"];   /* pdf: settings of the PDF configurator (an object; [] = standard) */   /* shared building blocks (modules.js) */
  function remoteData(db) {
    var full = window.CONFIG_DATA || {}, out = {}, used = usedImages(db), files = {};
    Object.keys(full).forEach(function (k) { if (k !== "images") out[k] = full[k]; });
    Object.keys(db.imageFiles || {}).forEach(function (k) { if (used[k]) files[k] = db.imageFiles[k]; });
    out.pricelist = db.pricelist; out.catalog = db.catalog; out.models = db.models; out.imageFiles = files;
    EXTRA.forEach(function (k) { out[k] = db[k] || []; });
    out.updatedAt = db.updatedAt;
    return out;
  }   /* pictures of the published data: not copied into this browser */

  /* keys of all pictures the products point to */
  function usedImages(db) {
    var u = {};
    (db.catalog || []).forEach(function (c) { if (c.image) u[c.image] = 1; });
    (db.models || []).forEach(function (m) {
      if (m.image) u[m.image] = 1;
      m.groups.forEach(function (g) { if (g.image) u[g.image] = 1; g.options.forEach(function (o) { if (o.image) u[o.image] = 1; }); });
    });
    (db.modules || []).forEach(function (m) { if (m.image) u[m.image] = 1; m.variants.forEach(function (v) { if (v.image) u[v.image] = 1; }); });
    return u;
  }

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function norm(s) { return String(s).toLowerCase().replace(/[^a-z0-9æøå]/g, ""); }
  function hash(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }

  /* Put one model into the database: replace the same product, or add it. */
  function upsertModel(db, m) {
    var i = db.models.findIndex(function (x) { return x.id === m.id || norm(x.name) === norm(m.name); });
    if (i >= 0) { m.id = db.models[i].id; window.ConfigModules.carry(db, db.models[i], m); db.models[i] = m; } else db.models.push(m);
    var c = db.catalog.filter(function (x) { return x.model === m.id || norm(x.name) === norm(m.name); })[0];
    if (c) { c.model = m.id; c.name = m.name; c.series = m.series || c.series; delete c.status; }
    else db.catalog.push({ series: m.series || "?", name: m.name, model: m.id, published: false });
    return m;
  }

  function basis(p) {
    var x = { pricelist: p.pricelist, catalog: p.catalog, models: p.models };
    EXTRA.forEach(function (k) { x[k] = p[k] || []; });
    return clone(x);
  }
  function seed(published) {
    var db = basis(published);
    db.images = Object.assign({}, published.images || {});
    db.catalog.forEach(function (c) { if (c.published === undefined) c.published = true; });
    db.base = hash(JSON.stringify(published));
    db.dirty = false;
    /* price lists uploaded with the earlier version of the page */
    try {
      var old = JSON.parse(localStorage.getItem(LEGACY_IMPORT));
      if (old && old.models) { old.models.forEach(function (m) { upsertModel(db, m); }); db.dirty = true; }
      localStorage.removeItem(LEGACY_IMPORT);
    } catch (e) {}
    return db;
  }

  function withImages(db) {
    var images = {}, used = usedImages(db);
    Object.keys(used).forEach(function (k) { if (db.images && db.images[k]) images[k] = db.images[k]; });
    return Object.assign({}, db, { images: images });
  }

  /* ---------- storage of this browser with room for pictures (IndexedDB) ---------- */
  var Local = {
    open: function () {
      return Local.p || (Local.p = new Promise(function (ok, no) {
        var r = indexedDB.open("configurator", 1);
        r.onupgradeneeded = function () { r.result.createObjectStore("kv"); };
        r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); };
      }));
    },
    run: function (mode, fn) {
      return Local.open().then(function (d) {
        return new Promise(function (ok, no) {
          var t = d.transaction("kv", mode), q = fn(t.objectStore("kv"));
          t.oncomplete = function () { ok(q.result); }; t.onerror = t.onabort = function () { no(t.error || new Error("no room")); };
        });
      });
    },
    get: function (k) { return Local.run("readonly", function (s) { return s.get(k); }); },
    put: function (k, v) { return Local.run("readwrite", function (s) { return s.put(v, k); }); },
    del: function (k) { return Local.run("readwrite", function (s) { return s.delete(k); }); }
  };

  /* ---------- a real folder on the computer: configurator-original.json + one backup per day ---------- */
  var FILE = "configurator-original.json";
  var Folder = {
    supported: !!window.showDirectoryPicker, dir: null, state: "none", savedAt: null, error: "",
    init: function () {
      if (!window.indexedDB) return Promise.resolve();
      return Local.get("folder").then(function (h) {
        if (!h) return;
        Folder.dir = h;
        return h.queryPermission({ mode: "readwrite" }).then(function (p) { Folder.state = p === "granted" ? "ok" : "ask"; });
      }).catch(function () {});
    },
    choose: function () {
      return window.showDirectoryPicker({ id: "configurator", mode: "readwrite" }).then(function (h) { Folder.dir = h; Folder.state = "ok"; return Local.put("folder", h); });
    },
    reconnect: function () { return Folder.dir.requestPermission({ mode: "readwrite" }).then(function (p) { Folder.state = p === "granted" ? "ok" : "ask"; return p === "granted"; }); },
    forget: function () { Folder.dir = null; Folder.state = "none"; return Local.del("folder"); },
    later: function (db) { if (Folder.state !== "ok") return; clearTimeout(Folder.t); Folder.t = setTimeout(function () { Folder.write(db).catch(function () {}); }, 800); },
    write: function (db) {
      var txt = JSON.stringify(Store.exportData(db));
      function put(dir, name) { return dir.getFileHandle(name, { create: true }).then(function (f) { return f.createWritable(); }).then(function (w) { return w.write(txt).then(function () { return w.close(); }); }); }
      return put(Folder.dir, FILE)
        .then(function () { return Folder.dir.getDirectoryHandle("backups", { create: true }); })
        .then(function (b) { return put(b, new Date().toISOString().slice(0, 10) + ".json"); })
        .then(function () { Folder.savedAt = new Date(); Folder.error = ""; if (Folder.onchange) Folder.onchange(); })
        .catch(function (e) { Folder.error = e.message; if (Folder.onchange) Folder.onchange(); throw e; });
    },
    /* the original as it is in the folder, or null */
    read: function () { return Folder.dir.getFileHandle(FILE).then(function (f) { return f.getFile(); }).then(function (f) { return f.text(); }).then(JSON.parse).catch(function (e) { if (e.name === "NotFoundError") return null; throw e; }); }
  };

  var Store = {
    /* Returns { db, outdated } — outdated: published data changed since the local copy was made. */
    load: function (published) {
      var db = null;
      PUB_IMAGES = published.images || {};
      if (window.CONFIG_ONLINE && window.SB) {
        var on = window.CONFIG_ONLINE;
        REMOTE = { version: on.version, master: !!on.master };
        Store.where = on.master ? "this computer (the original)" : "the online database";
        if (on.master && on.draft) {
          db = on.draft;
          db.images = Object.assign({}, PUB_IMAGES, db.images || {});
          return { db: db, outdated: db.baseVersion !== on.version };
        }
        db = basis(published);
        db.images = Object.assign({}, published.images || {});
        db.imageFiles = Object.assign({}, (window.CONFIG_DATA && window.CONFIG_DATA.imageFiles) || {});
        db.updatedAt = window.CONFIG_DATA && window.CONFIG_DATA.updatedAt;
        db.baseVersion = on.version; db.dirty = false;
        if (on.master) Local.put(Store.draftKey(), withImages(db));
        return { db: db, outdated: false };
      }
      try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
      if (db) db.images = Object.assign({}, PUB_IMAGES, db.images || {});
      var base = hash(JSON.stringify(published));
      if (!db || !db.models) return { db: seed(published), outdated: false };
      if (db.base !== base && !db.dirty) return { db: seed(published), outdated: false };
      return { db: db, outdated: db.base !== base };
    },
    save: function (db) {
      db.updatedAt = new Date().toISOString();
      if (REMOTE && !REMOTE.master) throw new Error("The original is on another computer. Changes are made there.");
      db.dirty = true;
      Folder.later(db);
      if (REMOTE) {
        Local.put(Store.draftKey(), withImages(db)).catch(function (e) { alert("Not saved on this computer: " + e.message); });
        return;
      }
      var keep = {}, used = usedImages(db);
      Object.keys(db.images || {}).forEach(function (k) { if (used[k] && db.images[k] !== PUB_IMAGES[k]) keep[k] = db.images[k]; });
      var copy = Object.assign({}, db, { images: keep });
      try { localStorage.setItem(KEY, JSON.stringify(copy)); }
      catch (e) { throw new Error("This browser has no room for more pictures. Use smaller pictures or remove some. (" + e.name + ")"); }
    },
    reset: function (published) {
      if (REMOTE) { Local.del(Store.draftKey()).then(function () { location.reload(); }); return seed(published); }
      localStorage.removeItem(KEY);
      return seed(published);
    },
    /* the data as it would be published (for the online build) */
    exportData: function (db) {
      var out = withImages(db), x = { pricelist: db.pricelist, catalog: db.catalog, models: db.models };
      EXTRA.forEach(function (k) { x[k] = db[k] || []; });
      x.images = out.images; x.updatedAt = db.updatedAt;
      return x;
    },
    /* put a product data file (backup, or the original from another computer) in place of the products */
    restore: function (db, x) {
      if (!x || !x.catalog || !x.models) throw new Error("not a product data file");
      db.catalog = x.catalog; db.models = x.models; if (x.pricelist) db.pricelist = x.pricelist;
      EXTRA.forEach(function (k) { db[k] = x[k] || []; });
      Object.keys(x.images || {}).forEach(function (k) { if (db.images[k] !== x.images[k]) { db.images[k] = x.images[k]; if (db.imageFiles) delete db.imageFiles[k]; } });
    },
    /* ----- publish: the original on this computer → the online database ----- */
    isMaster: function () { return !REMOTE || REMOTE.master; },
    draftKey: function () { return "original:" + window.SB.url; },
    masterKey: function () { return "configurator-master:" + window.SB.url; },
    setMaster: function (on) { if (on) localStorage.setItem(Store.masterKey(), "1"); else localStorage.removeItem(Store.masterKey()); },
    newPictures: function (db) {
      var files = db.imageFiles || {};
      return Object.keys(usedImages(db)).filter(function (k) { return !files[k] && db.images && db.images[k]; });
    },
    publish: function (db, opts) {
      opts = opts || {};
      var list = Store.newPictures(db), step = opts.step || function () {}, n = 0;
      db.imageFiles = db.imageFiles || {};
      return list.reduce(function (p, k) {
        return p.then(function () {
          step("Uploading picture " + (++n) + " of " + list.length + " …");
          return fetch(db.images[k]).then(function (r) { return r.blob(); }).then(function (b) {
            var path = "img/" + k.replace(/[^A-Za-z0-9_-]/g, "-") + (b.type === "image/png" ? ".png" : ".jpg");
            return window.SB.upload(path, b).then(function () { db.imageFiles[k] = path; });
          });
        });
      }, Promise.resolve()).then(function () {
        step("Publishing products …");
        if (!opts.over) return window.SB.save(remoteData(db), db.baseVersion);
        return window.SB.load().then(function (row) { return window.SB.save(remoteData(db), row.version); });
      }).then(function (v) {
        REMOTE.version = db.baseVersion = v; db.dirty = false; db.publishedAt = new Date().toISOString();
        Folder.later(db);
        return Local.put(Store.draftKey(), withImages(db)).then(function () { return v; });
      });
    },
    upsertModel: upsertModel,
    usedImages: usedImages,
    online: function () { return !!REMOTE; },
    norm: norm,
    where: "this browser"
  };
  Store.Local = Local; Store.Folder = Folder;
  window.ConfigStore = Store;
})();
