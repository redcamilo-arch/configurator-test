/*
 * Reusable modules and property rules (constraints).
 *
 *   module      a building block used by one or more products ("Axle", "Tyres", "Discs")
 *     features  its properties (width, litres, material …), each with a value type
 *     variants  the real choices; a product step that uses the module shows them as options
 *   constraint  a rule on PROPERTIES, not on single options. It works in every product that uses
 *               the modules:  [IF module.feature op value]  THEN  module.feature op value | module.feature
 *
 * A step with `module` has no options of its own: its options ARE the module's variants (same objects),
 * so a text, picture or item number changed in one place is changed everywhere.
 */
(function () {
  "use strict";
  var BASIC = [
    { id: "int", name: "Integer", type: "int", basic: true }, { id: "num", name: "Number", type: "num", basic: true },
    { id: "text", name: "Text", type: "text", basic: true }, { id: "bool", name: "Yes / no", type: "list", values: ["yes", "no"], basic: true }
  ];
  var OPS = [["=", "="], ["!=", "≠"], ["<=", "≤"], [">=", "≥"], ["<", "<"], [">", ">"]];
  function by(list, id) { return (list || []).filter(function (x) { return x.id === id; })[0]; }
  function uid(p) { return p + "-" + Math.random().toString(36).slice(2, 7); }

  function ensure(db) { ["modules", "domains", "constraints", "log"].forEach(function (k) { if (!db[k]) db[k] = []; }); return db; }
  function domain(db, id) { return by(BASIC, id) || by(db.domains, id) || BASIC[2]; }
  function module(db, id) { return by(db.modules, id); }

  /* give the steps the variants of their module */
  function link(db) {
    ensure(db);
    db.models.forEach(function (m) {
      m.groups.forEach(function (g) {
        if (!g.module) return;
        var mo = module(db, g.module);
        if (!mo) { delete g.module; delete g.not; return; }   /* module is gone: the step keeps its last options */
        g.options = mo.variants.filter(function (v) { return (g.not || []).indexOf(v.id) < 0; });
      });
    });
    return db;
  }

  function usedIn(db, modId) {
    var out = [];
    db.models.forEach(function (m) { m.groups.forEach(function (g, gi) { if (g.module === modId) out.push({ m: m, g: g, gi: gi }); }); });
    return out;
  }
  /* refs "module.feature" of a constraint */
  function split(ref) { var i = String(ref || "").indexOf("."); return i < 0 ? null : { m: ref.slice(0, i), f: ref.slice(i + 1) }; }
  function refs(c) { return [c.if && c.if.l, c.l, c.rf].map(split).filter(Boolean); }
  function refModules(c) { return refs(c).map(function (r) { return r.m; }).filter(function (x, i, a) { return a.indexOf(x) === i; }); }
  function constraintsOf(db, modId) { return (db.constraints || []).filter(function (c) { return refModules(c).indexOf(modId) >= 0; }); }
  function feature(db, ref) { var s = split(ref), mo = s && module(db, s.m); return mo && by(mo.features, s.f); }
  function complete(c) { return !!(split(c.l) && c.op && (split(c.rf) || (c.r !== undefined && c.r !== "")) && (!c.if || (split(c.if.l) && c.if.r !== undefined && c.if.r !== ""))); }

  /* true / false, or null when a value is not filled in (then the rule says nothing) */
  function compare(a, op, b) {
    if (a === undefined || a === null || a === "" || b === undefined || b === null || b === "") return null;
    var x = Number(String(a).replace(",", ".")), y = Number(String(b).replace(",", "."));
    if (isNaN(x) || isNaN(y)) { x = String(a).trim().toLowerCase(); y = String(b).trim().toLowerCase(); if (op !== "=" && op !== "!=") return null; }
    return op === "=" ? x === y : op === "!=" ? x !== y : op === "<=" ? x <= y : op === ">=" ? x >= y : op === "<" ? x < y : x > y;
  }
  /* pick: { moduleId: variant } */
  function val(pick, ref) { var s = split(ref), v = s && pick[s.m]; return v && v.values ? v.values[s.f] : undefined; }
  function breaks(c, pick) {
    if (c.if && compare(val(pick, c.if.l), c.if.op, c.if.r) !== true) return false;
    return compare(val(pick, c.l), c.op, split(c.rf) ? val(pick, c.rf) : c.r) === false;
  }

  /* all ways to take one variant of each module; lists: { moduleId: [variants] } */
  function combos(mods, lists) {
    return mods.reduce(function (acc, id) {
      var out = []; acc.forEach(function (p) { (lists[id] || []).forEach(function (v) { var q = Object.assign({}, p); q[id] = v; out.push(q); }); });
      return out;
    }, [{}]);
  }

  /* Rules broken when `o` (a variant of step g) is put together with what is chosen in the other steps.
   * chosen(group) → chosen options. Returns [{ c, others }] */
  function broken(db, m, g, o, chosen, level) {
    if (!g || !g.module) return [];
    var out = [];
    (db.constraints || []).forEach(function (c) {
      if (c.off || !complete(c) || (c.level || "block") !== level) return;
      var mods = refModules(c); if (mods.indexOf(g.module) < 0) return;
      var lists = {};
      mods.forEach(function (id) {
        lists[id] = [];
        if (id === g.module) { lists[id] = [o]; return; }
        m.groups.forEach(function (x) { if (x.module === id) lists[id] = lists[id].concat(chosen(x)); });
      });
      var bad = combos(mods, lists).filter(function (p) { return breaks(c, p); })[0];
      if (bad) out.push({ c: c, others: mods.filter(function (id) { return id !== g.module; }).map(function (id) { return bad[id]; }) });
    });
    return out;
  }
  function reason(b) {
    return b.c.message || (b.others.length ? "Does not fit with " + b.others.map(function (v) { return "“" + v.text + "”"; }).join(" and ") : "Not possible: " + (b.c.name || "rule"));
  }

  /* how much a rule blocks: { total, bad: [pick] } over all variants of its modules */
  function test(db, c) {
    if (!complete(c)) return null;
    var mods = refModules(c), lists = {}, size = 1;
    mods.forEach(function (id) { var mo = module(db, id); lists[id] = mo ? mo.variants : []; size *= lists[id].length; });
    if (size > 200000) return { total: size, bad: null, mods: mods };
    var all = combos(mods, lists);
    return { total: all.length, bad: all.filter(function (p) { return breaks(c, p); }), mods: mods };
  }

  /* make a reusable module out of a product's step (option ids stay, so old rules keep working) */
  function fromStep(db, m, g) {
    ensure(db);
    var id = window.PriceListImporter ? window.PriceListImporter.slug(g.title.replace(/\(.*?\)/g, "")) : uid("module");
    id = id.replace(/\./g, "-") || "module";
    var base = id, n = 2; while (module(db, id)) id = base + "-" + n++;
    var taken = {}; db.modules.forEach(function (x) { x.variants.forEach(function (v) { taken[v.id] = 1; }); });
    g.options.forEach(function (o) {
      if (taken[o.id]) { var nu = uid(id); (m.rules || []).forEach(function (r) { ["a", "b", "if"].forEach(function (k) { if (r[k] === o.id) r[k] = nu; }); if (r.then) r.then = r.then.map(function (t) { return t === o.id ? nu : t; }); }); o.id = nu; }
      o.values = o.values || {};
    });
    var mo = { id: id, name: g.title, titleDa: g.titleDa, description: "", features: [], variants: g.options };
    db.modules.push(mo); g.module = id; delete g.not;
    link(db);
    return mo;
  }

  /* the same product uploaded again: keep ids, pictures, values, module links and rules of the old one */
  function carry(db, old, m) {
    function n(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9æøå]/g, ""); }
    m.groups.forEach(function (g) {
      var og = old.groups.filter(function (x) { return n(x.title) === n(g.title) || (g.titleDa && n(x.titleDa) === n(g.titleDa)); })[0]; if (!og) return;
      g.id = og.id;
      var mo = og.module && module(db, og.module), from = mo ? mo.variants : og.options, seen = [];
      g.options = g.options.map(function (o) {
        var p = from.filter(function (x) { return seen.indexOf(x) < 0 && (n(x.text) === n(o.text) || (o.textDa && n(x.textDa) === n(o.textDa))); })[0];
        if (!p) { o.id = uid(og.id); if (mo) { o.values = {}; mo.variants.push(o); } return o; }
        seen.push(p);
        ["text", "textDa", "items", "price", "markets", "note"].forEach(function (k) { if (o[k] !== undefined) p[k] = o[k]; });
        return p;
      });
      if (mo) { g.module = mo.id; g.not = mo.variants.filter(function (v) { return g.options.indexOf(v) < 0; }).map(function (v) { return v.id; }); if (!g.not.length) delete g.not; }
    });
    if (!(m.rules || []).length) {
      var ids = {}; m.groups.forEach(function (g) { g.options.forEach(function (o) { ids[o.id] = 1; }); });
      m.rules = (old.rules || []).filter(function (r) { return [r.a, r.b, r.if].concat(r.then || []).filter(Boolean).every(function (x) { return ids[x]; }); });
    }
  }

  window.ConfigModules = {
    breaks: breaks, combos: combos,
    carry: carry,
    BASIC: BASIC, OPS: OPS, uid: uid, ensure: ensure, domain: domain, module: module, link: link, usedIn: usedIn, split: split, refs: refs,
    refModules: refModules, constraintsOf: constraintsOf, feature: feature, complete: complete, compare: compare, broken: broken, reason: reason, test: test, fromStep: fromStep
  };
})();
