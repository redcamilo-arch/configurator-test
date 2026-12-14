/*
 * Product data store of the configurator.
 *
 * The whole product database is one object:
 *   { pricelist, catalog[], models[], base, dirty, updatedAt }
 *   catalog[]  every product (series, name, model id, published)
 *   models[]   configurable products: specs, steps (groups) with options, rules
 *
 * Today the database is kept in this browser (localStorage), seeded from the
 * published data (data/pricelist-2026.js locally, data.enc online).
 * Later the same load/save calls go to the online database (Supabase), so every
 * user sees the same products — the rest of the app does not change.
 */
(function () {
  "use strict";
  var KEY = "configurator-db-v1";
  var LEGACY_IMPORT = "configurator-imported-v1";
  var PUB_IMAGES = {};
  /* online database (Supabase): set when the page was opened with an e-mail sign-in */
  var REMOTE = null;   /* { version, queue } */
  function remoteData(db) {
    var full = window.CONFIG_DATA || {}, out = {}, used = usedImages(db), files = {};
    Object.keys(full).forEach(function (k) { if (k !== "images") out[k] = full[k]; });
    Object.keys(db.imageFiles || {}).forEach(function (k) { if (used[k]) files[k] = db.imageFiles[k]; });
    out.pricelist = db.pricelist; out.catalog = db.catalog; out.models = db.models; out.imageFiles = files;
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
    return u;
  }

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function norm(s) { return String(s).toLowerCase().replace(/[^a-z0-9æøå]/g, ""); }
  function hash(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }

  /* Put one model into the database: replace the same product, or add it. */
  function upsertModel(db, m) {
    var i = db.models.findIndex(function (x) { return x.id === m.id || norm(x.name) === norm(m.name); });
    if (i >= 0) { m.id = db.models[i].id; db.models[i] = m; } else db.models.push(m);
    var c = db.catalog.filter(function (x) { return x.model === m.id || norm(x.name) === norm(m.name); })[0];
    if (c) { c.model = m.id; c.name = m.name; c.series = m.series || c.series; delete c.status; }
    else db.catalog.push({ series: m.series || "?", name: m.name, model: m.id, published: false });
    return m;
  }

  function seed(published) {
    var db = clone({ pricelist: published.pricelist, catalog: published.catalog, models: published.models });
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

  var Store = {
    /* Returns { db, outdated } — outdated: published data changed since the local copy was made. */
    load: function (published) {
      var db = null;
      PUB_IMAGES = published.images || {};
      if (window.CONFIG_ONLINE && window.SB) {
        REMOTE = { version: window.CONFIG_ONLINE.version, queue: Promise.resolve() };
        Store.where = "the online database (Supabase)";
        db = clone({ pricelist: published.pricelist, catalog: published.catalog, models: published.models });
        db.images = Object.assign({}, published.images || {});
        db.imageFiles = Object.assign({}, (window.CONFIG_DATA && window.CONFIG_DATA.imageFiles) || {});
        db.updatedAt = window.CONFIG_DATA && window.CONFIG_DATA.updatedAt;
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
      if (REMOTE) {
        var data = remoteData(db);
        Store.saving = true;
        REMOTE.queue = REMOTE.queue.then(function () { return window.SB.save(data, REMOTE.version); })
          .then(function (v) { REMOTE.version = v; Store.saving = false; })
          .catch(function (e) { Store.saving = false; alert("Not saved in the online database: " + e.message); });
        return;
      }
      db.dirty = true;
      var keep = {}, used = usedImages(db);
      Object.keys(db.images || {}).forEach(function (k) { if (used[k] && db.images[k] !== PUB_IMAGES[k]) keep[k] = db.images[k]; });
      var copy = Object.assign({}, db, { images: keep });
      try { localStorage.setItem(KEY, JSON.stringify(copy)); }
      catch (e) { throw new Error("This browser has no room for more pictures. Use smaller pictures or remove some. (" + e.name + ")"); }
    },
    reset: function (published) {
      if (REMOTE) { location.reload(); return published; }
      localStorage.removeItem(KEY);
      return seed(published);
    },
    /* the data as it would be published (for the online build) */
    exportData: function (db) {
      var used = usedImages(db), images = {};
      Object.keys(used).forEach(function (k) { if (db.images && db.images[k]) images[k] = db.images[k]; });
      return { pricelist: db.pricelist, catalog: db.catalog, models: db.models, images: images };
    },
    upsertModel: upsertModel,
    usedImages: usedImages,
    online: function () { return !!REMOTE; },
    norm: norm,
    where: "this browser"
  };
  window.ConfigStore = Store;
})();
