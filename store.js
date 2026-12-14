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
      try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
      var base = hash(JSON.stringify(published));
      if (!db || !db.models) return { db: seed(published), outdated: false };
      if (db.base !== base && !db.dirty) return { db: seed(published), outdated: false };
      return { db: db, outdated: db.base !== base };
    },
    save: function (db) {
      db.dirty = true;
      db.updatedAt = new Date().toISOString();
      localStorage.setItem(KEY, JSON.stringify(db));
    },
    reset: function (published) {
      localStorage.removeItem(KEY);
      return seed(published);
    },
    /* the data as it would be published (for the online build) */
    exportData: function (db) {
      return { pricelist: db.pricelist, catalog: db.catalog, models: db.models };
    },
    upsertModel: upsertModel,
    norm: norm,
    where: "this browser"
  };
  window.ConfigStore = Store;
})();
