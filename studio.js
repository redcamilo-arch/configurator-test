/*
 * Administration: side menu, product modeling (modules, constraints, compatibility matrix,
 * value lists, parts, assemblies), publish and history. Uses modules.js for the logic.
 */
window.ConfigStudio = function (H) {
  "use strict";
  var esc = H.esc, app = H.app, CM = window.ConfigModules, ST = window.ConfigStore;
  var ui = { sel: {}, q: {}, fold: {}, sort: {} };
  function db() { return CM.ensure(H.db()); }
  function $(id) { return document.getElementById(id); }
  function all(sel, fn) { app.querySelectorAll(sel).forEach(fn); }
  function n(x) { return x.length; }
  function saved() { return '<div class="savedline"><span id="saved" class="saved"></span></div>'; }
  function when(t) { return t ? new Date(t).toLocaleString("da-DK", { dateStyle: "short", timeStyle: "short" }) : ""; }
  function keepScroll(fn) { var y = window.scrollY, t = app.querySelector(".tw.vt"), x = t ? t.scrollLeft : 0; fn(); window.scrollTo(0, y); t = app.querySelector(".tw.vt"); if (t) t.scrollLeft = x; }
  function partList() {
    var d = db(), map = {};
    function add(no, where, href) { var p = map[no] = map[no] || { no: no, uses: [] }; if (!p.uses.some(function (u) { return u.where === where; })) p.uses.push({ where: where, href: href }); }
    d.modules.forEach(function (m) { m.variants.forEach(function (v) { (v.items || []).forEach(function (i) { add(i.no, "◆ " + m.name + ": " + v.text, "#/admin/module/" + m.id); }); }); });
    d.models.forEach(function (m) { m.groups.forEach(function (g) { if (!g.module) g.options.forEach(function (o) { (o.items || []).forEach(function (i) { add(i.no, m.name + " › " + g.title + ": " + o.text, "#/admin/edit/" + m.id); }); }); }); });
    return Object.keys(map).sort().map(function (k) { return map[k]; });
  }

  /* ---------- side menu ---------- */
  function side(p) {
    var el = $("side");
    document.body.classList.toggle("admin", !!p);
    el.hidden = !p; if (!p) { el.innerHTML = ""; return; }
    var d = db(), cur = p[0] === "admin" ? p[1] || "products" : p[0];
    cur = { edit: "products", map: "products", module: "modules", backup: "publish" }[cur] || cur;
    function a(key, href, label, cnt, hot) { return '<a href="' + href + '" class="' + (cur === key ? "on" : "") + '">' + label + (cnt !== undefined ? '<span class="n' + (hot ? " hot" : "") + '"' + (key === "publish" ? ' id="pubBadge"' : "") + ">" + cnt + "</span>" : "") + "</a>"; }
    var nAsm = 0, B = H.asmBooks(); Object.keys(B).forEach(function (k) { nAsm += Object.keys(B[k]).length; });
    el.innerHTML = '<div class="q"><input id="sideQ" placeholder="Search…" autocomplete="off"><div id="sideRes"></div></div>' +
      "<h4>Product modeling</h4>" + a("products", "#/admin", "Products", n(d.catalog)) + a("modules", "#/admin/modules", "Modules", n(d.modules)) +
      a("constraints", "#/admin/constraints", "Constraints", n(d.constraints)) + a("matrix", "#/admin/matrix", "Compatibility matrix") + a("domains", "#/admin/domains", "Value lists", n(d.domains)) +
      "<h4>Master data</h4>" + a("parts", "#/admin/parts", "Item numbers", n(partList())) + a("assemblies", "#/admin/assemblies", "Assemblies", nAsm) +
      a("import", "#/import", "Upload price list") + a("data", "#/data", "Price list data") +
      "<h4>Release</h4>" + a("publish", "#/admin/publish", "Publish", d.dirty && ST.isMaster() ? "changes" : "", d.dirty) + a("history", "#/admin/history", "History") +
      "<h4>PDF</h4>" + a("pdf", "#/admin/pdf", "PDF configurator") + a("pdfdesign", "#/admin/pdfdesign", "PDF designer") + a("pdfinteractive", "#/admin/pdfinteractive", "Interactive PDF") +
      (H.online() ? a("accounts", "#/admin/accounts", "Accounts") : "");
    badge();
    var q = $("sideQ"), box = $("sideRes");
    q.oninput = function () {
      var t = q.value.trim().toLowerCase(), out = [];
      function hit(label, small, href) { if (out.length < 40 && (label + " " + small).toLowerCase().indexOf(t) >= 0) out.push('<a href="' + href + '">' + esc(label) + "<small>" + esc(small) + "</small></a>"); }
      if (t.length > 1) {
        d.catalog.forEach(function (c) { hit(c.name, "Product · series " + c.series, c.model ? "#/admin/edit/" + c.model : "#/admin"); });
        d.modules.forEach(function (m) {
          hit(m.name, "Module · " + m.variants.length + " variants", "#/admin/module/" + m.id);
          m.variants.forEach(function (v) { hit(v.text, m.name + " · " + H.itemsToText(v.items), "#/admin/module/" + m.id); });
        });
        d.models.forEach(function (m) { m.groups.forEach(function (g) { if (!g.module) g.options.forEach(function (o) { hit(o.text, m.name + " · " + H.itemsToText(o.items), "#/admin/edit/" + m.id); }); }); });
        d.constraints.forEach(function (c) { hit(c.name || "Rule", "Constraint · " + (c.message || ""), "#/admin/constraints"); });
      }
      box.className = t.length > 1 ? "res" : ""; box.innerHTML = t.length > 1 ? out.join("") || '<a>Nothing found</a>' : "";
    };
    q.onkeydown = function (e) { if (e.key === "Escape") { q.value = ""; q.oninput(); } if (e.key === "Enter") { var f = box.querySelector("a[href]"); if (f) location.hash = f.getAttribute("href"); } };
  }
  function badge() {
    var b = $("pubBadge"); if (!b) return;
    var on = db().dirty && ST.isMaster(); b.textContent = on ? "changes" : ""; b.style.display = on ? "" : "none"; b.classList.toggle("hot", !!on);
  }

  /* ---------- modules ---------- */
  function viewModules() {
    var d = db(), loose = [];
    d.models.forEach(function (m) { m.groups.forEach(function (g) { if (!g.module) loose.push({ m: m, g: g }); }); });
    var h = '<div class="phead"><h1><span class="ic">◆</span>Modules</h1></div>' + saved() +
      '<p class="lead">A module is a building block, for example <i>Axle</i> or <i>Tyres</i>. Its variants become the options of every product that uses it: change it once, and it changes everywhere.</p>' +
      '<div class="admbar"><input id="mNew" placeholder="New module, e.g. Axle"><button class="btn" id="mAdd">+ Add module</button>' +
      (loose.length ? '<button class="btn secondary" id="mAll">Make modules of the ' + loose.length + " steps that have none</button>" : "") + "</div>";
    h += '<div class="panel"><table class="mt"><thead><tr><th>Name</th><th>Description</th><th>Features</th><th>Variants</th><th>Constraints</th><th>Where used</th><th></th></tr></thead><tbody>' +
      d.modules.map(function (m, i) {
        return '<tr><td class="link"><a href="#/admin/module/' + esc(m.id) + '">' + esc(m.name) + "</a></td><td>" + esc(m.description) + "</td><td>" + m.features.length + "</td><td>" + m.variants.length + "</td><td>" + CM.constraintsOf(d, m.id).length + "</td><td>" +
          (CM.usedIn(d, m.id).map(function (u) { return esc(u.m.name); }).join(", ") || '<span class="tag">not used</span>') + '</td><td class="acts"><button class="ib" data-mup="' + i + '" title="Move up">↑</button></td></tr>';
      }).join("") + "</tbody></table>" + (d.modules.length ? "" : '<div class="empty">No modules yet.</div>') + "</div>";
    app.innerHTML = h;
    all("[data-mup]", function (b) { b.onclick = function () { if (H.move(d.modules, +b.getAttribute("data-mup"), -1)) { H.changed("Order saved"); viewModules(); } }; });
    $("mAdd").onclick = function () {
      var t = $("mNew").value.trim(); if (!t) return $("mNew").focus();
      var id = H.slug(t).replace(/\./g, "-") || CM.uid("module"), base = id, k = 2; while (CM.module(d, id)) id = base + "-" + k++;
      d.modules.push({ id: id, name: t, description: "", features: [], variants: [] });
      H.changed("Module “" + t + "” added"); location.hash = "#/admin/module/" + id;
    };
    if ($("mAll")) $("mAll").onclick = function () { loose.forEach(function (x) { CM.fromStep(d, x.m, x.g); }); H.changed(loose.length + " modules made"); viewModules(); };
  }

  function domSelect(d, val, attr) {
    return "<select " + attr + ">" + CM.BASIC.concat(d.domains).map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === val ? " selected" : "") + ">" + esc(x.name) + (x.basic ? "" : " (list)") + "</option>"; }).join("") + '<option value="+">+ New value list …</option></select>';
  }
  function valInput(d, f, val, attr, ph) {
    var dm = CM.domain(d, f && f.domain);
    if (dm.type === "list") {
      var vs = (dm.values || []).slice(); if (val !== undefined && val !== "" && vs.map(String).indexOf(String(val)) < 0) vs.push(val);
      return "<select " + attr + '><option value="">' + (ph || "—") + "</option>" + vs.map(function (v) { return "<option" + (String(v) === String(val) ? " selected" : "") + ">" + esc(v) + "</option>"; }).join("") + "</select>";
    }
    return "<input " + attr + (dm.type === "text" ? "" : ' type="number" step="' + (dm.type === "int" ? 1 : "any") + '"') + ' value="' + esc(val === undefined ? "" : val) + '" placeholder="' + (ph || "—") + '">';
  }
  function readVal(d, f, v) { var dm = CM.domain(d, f && f.domain); return v === "" ? "" : dm.type === "int" || dm.type === "num" ? +v : v; }
  function newDomain(d) { var t = prompt("Name of the new value list, e.g. Colour:"); if (!t) return null; var v = prompt("Values, separated by comma:", ""); var x = { id: CM.uid("list"), name: t, type: "list", values: splitVals(v) }; d.domains.push(x); return x.id; }
  function splitVals(v) { return String(v || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean); }

  var MT = [["structure", "Structure"], ["constraints", "Constraints"], ["used", "Where used"], ["translations", "Price list texts"], ["settings", "Settings"], ["history", "History"]];
  function viewModule(id, tab) {
    var d = db(), m = CM.module(d, id); tab = tab || "structure";
    if (!m) { app.innerHTML = '<div class="empty">Module not found. <a href="#/admin/modules">Back</a></div>'; return; }
    var base = "#/admin/module/" + id + "/";
    var h = '<div class="crumbs"><a href="#/admin/modules">Modules</a> › ' + esc(m.name) + "</div>" +
      '<div class="phead"><h1><span class="ic">◆</span>Module – ' + esc(m.name) + '</h1><div class="tools"><a class="tool" href="' + base + 'used"><i>▦</i>Where used</a><button class="tool" id="mCopy"><i>⧉</i>Copy</button><button class="tool" id="mDel"><i>🗑</i>Delete</button><a class="tool" href="' + base + 'history"><i>⟲</i>History</a></div></div>' + saved() +
      '<div class="ptabs">' + MT.map(function (t) { return '<a href="' + base + t[0] + '" class="' + (t[0] === tab ? "on" : "") + '">' + t[1] + "</a>"; }).join("") + "</div><div id=\"mBody\"></div>";
    app.innerHTML = h;
    $("mCopy").onclick = function () {
      var t = prompt("Name of the copy:", m.name + " (copy)"); if (!t) return;
      var c = JSON.parse(JSON.stringify(m)); c.id = CM.uid(H.slug(t).replace(/\./g, "-")); c.name = t; c.variants.forEach(function (v) { v.id = CM.uid(c.id); });
      d.modules.push(c); H.changed("Module copied"); location.hash = "#/admin/module/" + c.id;
    };
    $("mDel").onclick = function () {
      var u = CM.usedIn(d, id), cs = CM.constraintsOf(d, id);
      if (u.length) { alert("This module is used by " + u.map(function (x) { return x.m.name; }).join(", ") + ". Remove the step there first."); return; }
      if (!confirm("Delete the module “" + m.name + "” with " + m.variants.length + " variants" + (cs.length ? " and " + cs.length + " constraint(s) that use it" : "") + "?")) return;
      d.modules.splice(d.modules.indexOf(m), 1); d.constraints = d.constraints.filter(function (c) { return cs.indexOf(c) < 0; });
      H.changed("Module deleted"); location.hash = "#/admin/modules";
    };
    var B = $("mBody");
    if (tab === "structure") structure(d, m, B);
    else if (tab === "constraints") rules(d, B, m);
    else if (tab === "history") historyList(d, B, "module/" + id);
    else if (tab === "used") {
      var u = CM.usedIn(d, id);
      B.innerHTML = '<div class="panel"><div class="ph"><h2>Products <span class="cnt">' + u.length + '</span></h2></div><table class="mt"><thead><tr><th>Product</th><th>Step</th><th>Variants shown</th></tr></thead><tbody>' + u.map(function (x) {
        return '<tr><td class="link"><a href="#/admin/edit/' + esc(x.m.id) + '">' + esc(x.m.name) + "</a></td><td>" + (x.gi + 1) + ". " + esc(x.g.title) + "</td><td>" + x.g.options.length + " of " + m.variants.length + "</td></tr>";
      }).join("") + "</tbody></table>" + (u.length ? "" : '<div class="empty">No product uses this module yet. Open a product and choose “or use a module …” under the steps.</div>') + "</div>";
    } else if (tab === "translations") {
      B.innerHTML = '<div class="panel"><table class="mt wide"><thead><tr><th>Text for the customer</th><th>Price list text (Danish)</th><th>Note</th></tr></thead><tbody>' + m.variants.map(function (v, i) {
        return "<tr>" + ["text", "textDa", "note"].map(function (f) { return '<td><input data-i="' + i + '" data-f="' + f + '" value="' + esc(v[f] || "") + '"></td>'; }).join("") + "</tr>";
      }).join("") + "</tbody></table></div>";
      all("#mBody [data-i]", function (el) { el.onchange = function () { var v = m.variants[+el.getAttribute("data-i")], f = el.getAttribute("data-f"), t = el.value.trim(); if (t) v[f] = t; else if (f !== "text") delete v[f]; H.changed("Text saved"); }; });
    } else {
      B.innerHTML = '<div class="panel"><div class="form2" style="padding:0"><label>Name<input data-s="name" value="' + esc(m.name) + '"></label><label class="full">Description<textarea rows="3" data-s="description">' + esc(m.description || "") + '</textarea></label></div><p class="muted" style="font-size:13px">Id (used in constraints): <span class="mono">' + esc(m.id) + "</span></p></div>";
      all("[data-s]", function (el) { el.onchange = function () { var v = el.value.trim(), f = el.getAttribute("data-s"); if (f === "name" && !v) return; m[f] = v; H.changed("Settings saved"); viewModule(id, tab); }; });
    }
  }

  function structure(d, m, B) {
    function again() { keepScroll(function () { viewModule(m.id, "structure"); }); }
    var kF = "f:" + m.id, kV = "v:" + m.id, sF = ui.sel[kF] = ui.sel[kF] || {}, sV = ui.sel[kV] = ui.sel[kV] || {};
    function bar(k, sel, acts, right) {
      return '<div class="bar"><select data-act="' + k + '"><option value="">Actions …</option>' + acts.map(function (a) { return '<option value="' + a[0] + '">' + a[1] + "</option>"; }).join("") + '</select><span data-cnt="' + k + '">' + Object.keys(sel).length + ' row(s) selected</span><input type="search" data-q="' + k + '" placeholder="Search" value="' + esc(ui.q[k] || "") + '"><div class="r">' + right + "</div></div>";
    }
    function head(k, icon, title, cnt) { return '<div class="ph"><button class="fold" data-fold="' + k + '">' + (ui.fold[k] ? "▶" : "▼") + "</button><h2>" + icon + title + ' <span class="cnt">' + cnt + "</span></h2></div>"; }
    /* features */
    var h = '<div class="panel">' + head(kF, "", "Features", m.features.length);
    if (!ui.fold[kF]) {
      h += bar(kF, sF, [["del", "Delete selected"]], '<a class="btn sm secondary" href="#/admin/domains">Edit value lists</a><button class="btn sm" id="fAdd">Add feature</button>');
      h += '<div class="tw"><table class="mt"><thead><tr><th class="ck"><input type="checkbox" data-all="' + kF + '"></th><th>Name</th><th>Description</th><th>Type of value</th><th></th></tr></thead><tbody>' + m.features.map(function (f, i) {
        return '<tr data-row="' + kF + '" data-txt="' + esc((f.id + " " + f.name).toLowerCase()) + '" class="' + (sF[f.id] ? "sel" : "") + '"><td class="ck"><input type="checkbox" data-ck="' + kF + '" data-id="' + esc(f.id) + '"' + (sF[f.id] ? " checked" : "") + '></td><td class="mono">' + esc(f.id) + '</td><td><input data-fi="' + i + '" value="' + esc(f.name) + '"></td><td>' + domSelect(d, f.domain, 'data-fd="' + i + '"') + '</td><td class="acts"><button class="ib" data-fu="' + i + '" title="Move up">↑</button></td></tr>';
      }).join("") + "</tbody></table></div>" + (m.features.length ? "" : '<div class="empty" style="padding:20px">No features yet. Features are the properties that rules can compare: width, litres, material …</div>');
    }
    h += "</div>";
    /* variants */
    var so = ui.sort[kV], rows = m.variants.map(function (v, i) { return { v: v, i: i }; });
    if (so) rows.sort(function (a, b) {
      function g(x) { return so.f === "#t" ? x.v.text : (x.v.values || {})[so.f]; }
      var x = g(a), y = g(b); if (x === undefined || x === "") return 1; if (y === undefined || y === "") return -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * so.d;
    });
    function th(f, t) { return '<th class="s" data-sort="' + esc(f) + '">' + esc(t) + (so && so.f === f ? (so.d > 0 ? " ▲" : " ▼") : "") + "</th>"; }
    h += '<div class="panel">' + head(kV, "", "Module variants", m.variants.length);
    if (!ui.fold[kV]) {
      h += bar(kV, sV, [["active", "Set status: Active"], ["draft", "Set status: Draft"], ["old", "Set status: Phased out"], ["copy", "Copy selected"], ["del", "Delete selected"]],
        (so ? '<button class="btn sm secondary" id="vKeep" title="Show the options in this order to the customer">Keep this order</button>' : "") +
        '<button class="btn sm secondary" id="vXls" title="Download as Excel">⬇ Excel</button><label class="btn sm secondary" title="Upload the edited Excel">⬆ Excel<input type="file" id="vXup" accept=".xlsx,.xls,.csv" hidden></label><button class="btn sm" id="vAdd">Add variant</button>');
      h += '<div class="tw vt"><table class="mt"><thead><tr><th class="ck"><input type="checkbox" data-all="' + kV + '"></th><th>Picture</th>' + th("#t", "Description") + "<th>Status</th>" +
        m.features.map(function (f) { return th(f.id, f.name); }).join("") + "<th>Item numbers</th><th>Market</th><th></th></tr></thead><tbody>" + rows.map(function (r) {
          var v = r.v, i = r.i, vals = v.values || {};
          return '<tr data-row="' + kV + '" data-txt="' + esc((v.text + " " + H.itemsToText(v.items) + " " + Object.keys(vals).map(function (k) { return vals[k]; }).join(" ")).toLowerCase()) + '" class="' + (sV[v.id] ? "sel " : "") + (v.status === "old" ? "st-old" : "") + '"><td class="ck"><input type="checkbox" data-ck="' + kV + '" data-id="' + esc(v.id) + '"' + (sV[v.id] ? " checked" : "") + "></td>" +
            "<td>" + H.thumb(v.image, 'data-vpic="' + i + '"', v.image ? "Change picture" : "Add picture") + '</td><td class="wide"><input data-vt="' + i + '" value="' + esc(v.text) + '"></td>' +
            '<td><select data-vs="' + i + '" style="min-width:104px">' + [["active", "Active"], ["draft", "Draft"], ["old", "Phased out"]].map(function (s) { return '<option value="' + s[0] + '"' + ((v.status || "active") === s[0] ? " selected" : "") + ">" + s[1] + "</option>"; }).join("") + "</select></td>" +
            m.features.map(function (f) { return "<td>" + valInput(d, f, vals[f.id], 'data-vv="' + i + '" data-f="' + esc(f.id) + '"') + "</td>"; }).join("") +
            '<td><input class="mono" style="min-width:190px" data-vn="' + i + '" value="' + esc(H.itemsToText(v.items)) + '"></td><td><select data-vm="' + i + '"><option value="">All</option><option value="NON_EU"' + (v.markets && v.markets.join() === "NON_EU" ? " selected" : "") + '>Outside EU</option><option value="EU"' + (v.markets && v.markets.join() === "EU" ? " selected" : "") + '>EU</option></select></td><td class="acts">' + H.picBtns(v.image, "vp", i) + "</td></tr>";
        }).join("") + "</tbody></table></div>" + (m.variants.length ? "" : '<div class="empty" style="padding:20px">No variants yet.</div>');
    }
    B.innerHTML = h + "</div>";

    all("[data-fold]", function (b) { b.onclick = function () { var k = b.getAttribute("data-fold"); ui.fold[k] = !ui.fold[k]; again(); }; });
    function filter(k) { var q = (ui.q[k] || "").toLowerCase(); all('[data-row="' + k + '"]', function (r) { r.style.display = r.getAttribute("data-txt").indexOf(q) >= 0 ? "" : "none"; }); }
    all("[data-q]", function (el) { var k = el.getAttribute("data-q"); filter(k); el.oninput = function () { ui.q[k] = el.value.trim(); filter(k); }; });
    function count(k) { all('[data-cnt="' + k + '"]', function (e) { e.textContent = Object.keys(ui.sel[k]).length + " row(s) selected"; }); }
    function mark(c, on) { var k = c.getAttribute("data-ck"), id = c.getAttribute("data-id"); c.checked = on; if (on) ui.sel[k][id] = 1; else delete ui.sel[k][id]; c.closest("tr").classList.toggle("sel", on); }
    all("[data-ck]", function (c) { c.onchange = function () { mark(c, c.checked); count(c.getAttribute("data-ck")); }; });
    all("[data-all]", function (a) { a.onchange = function () { var k = a.getAttribute("data-all"); all('[data-ck="' + k + '"]', function (c) { if (c.closest("tr").style.display !== "none") mark(c, a.checked); }); count(k); }; });
    all("[data-act]", function (s) {
      if (s.tagName !== "SELECT") return;
      s.onchange = function () {
        var act = s.value, k = s.getAttribute("data-act"), ids = Object.keys(ui.sel[k]); s.value = "";
        if (!ids.length) { alert("Select one or more rows first."); return; }
        if (k === kF) {
          var dep = d.constraints.filter(function (c) { return CM.refs(c).some(function (r) { return r.m === m.id && ids.indexOf(r.f) >= 0; }); });
          if (dep.length) { alert("Used by the constraint(s): " + dep.map(function (c) { return c.name; }).join(", ") + ". Change them first."); return; }
          if (!confirm("Delete " + ids.length + " feature(s) and their values?")) return;
          m.features = m.features.filter(function (f) { return ids.indexOf(f.id) < 0; });
          m.variants.forEach(function (v) { ids.forEach(function (x) { if (v.values) delete v.values[x]; }); });
          H.changed(ids.length + " feature(s) deleted");
        } else {
          var picked = m.variants.filter(function (v) { return ids.indexOf(v.id) >= 0; });
          if (act === "del") {
            if (!confirm("Delete " + ids.length + " variant(s) in every product that uses this module?")) return;
            m.variants = m.variants.filter(function (v) { return ids.indexOf(v.id) < 0; });
            CM.usedIn(d, m.id).forEach(function (u) { u.m.rules = (u.m.rules || []).filter(function (r) { return ![r.a, r.b, r.if].concat(r.then || []).some(function (x) { return ids.indexOf(x) >= 0; }); }); });
            H.changed(ids.length + " variant(s) deleted");
          } else if (act === "copy") {
            picked.forEach(function (v) { var c = JSON.parse(JSON.stringify(v)); c.id = CM.uid(m.id); c.text += " (copy)"; c.status = "draft"; m.variants.splice(m.variants.indexOf(v) + 1, 0, c); });
            H.changed(ids.length + " variant(s) copied");
          } else { picked.forEach(function (v) { if (act === "active") delete v.status; else v.status = act; }); H.changed("Status changed for " + ids.length + " variant(s)"); }
        }
        ui.sel[k] = {}; again();
      };
    });
    if ($("fAdd")) $("fAdd").onclick = function () {
      var t = prompt("Name of the feature, e.g. Working width [m]:"); if (!t || !t.trim()) return;
      var id = H.slug(t).replace(/[^a-z0-9]+/gi, "_").replace(/^_+|_+$/g, "").toLowerCase() || CM.uid("f").replace("-", "_"), b = id, k = 2; while (m.features.some(function (f) { return f.id === id; })) id = b + "_" + k++;
      m.features.push({ id: id, name: t.trim(), domain: /\[|\d/.test(t) ? "int" : "text" }); H.changed("Feature added"); again();
    };
    all("[data-fi]", function (el) { el.onchange = function () { if (el.value.trim()) { m.features[+el.getAttribute("data-fi")].name = el.value.trim(); H.changed("Feature saved"); again(); } }; });
    all("[data-fd]", function (el) { el.onchange = function () { var f = m.features[+el.getAttribute("data-fd")], v = el.value === "+" ? newDomain(d) : el.value; if (v) { f.domain = v; H.changed("Feature saved"); } again(); }; });
    all("[data-fu]", function (b) { b.onclick = function () { if (H.move(m.features, +b.getAttribute("data-fu"), -1)) { H.changed("Order saved"); again(); } }; });
    all("[data-sort]", function (t) { t.onclick = function () { var f = t.getAttribute("data-sort"); ui.sort[kV] = so && so.f === f ? (so.d > 0 ? { f: f, d: -1 } : null) : { f: f, d: 1 }; again(); }; });
    if ($("vKeep")) $("vKeep").onclick = function () { m.variants = rows.map(function (r) { return r.v; }); ui.sort[kV] = null; H.changed("Order saved"); again(); };
    if ($("vAdd")) $("vAdd").onclick = function () {
      m.variants.push({ id: CM.uid(m.id), text: "New variant", items: [], values: {}, status: "draft" }); ui.sort[kV] = null; ui.q[kV] = ""; H.changed("Variant added"); again();
      var l = app.querySelectorAll("[data-vt]"); l = l[l.length - 1]; l.focus(); l.select();
    };
    function V(el, a) { return m.variants[+el.getAttribute(a)]; }
    all("[data-vt]", function (el) { el.onchange = function () { if (el.value.trim()) { V(el, "data-vt").text = el.value.trim(); H.changed("Variant saved"); } }; });
    all("[data-vs]", function (el) { el.onchange = function () { var v = V(el, "data-vs"); if (el.value === "active") delete v.status; else v.status = el.value; H.changed("Variant saved"); again(); }; });
    all("[data-vv]", function (el) { el.onchange = function () { var v = V(el, "data-vv"), id = el.getAttribute("data-f"), f = m.features.filter(function (x) { return x.id === id; })[0], x = readVal(d, f, el.value.trim()); v.values = v.values || {}; if (x === "") delete v.values[id]; else v.values[id] = x; H.changed("Variant saved"); }; });
    all("[data-vn]", function (el) { el.onchange = function () { V(el, "data-vn").items = H.textToItems(el.value); H.changed("Variant saved"); }; });
    all("[data-vm]", function (el) { el.onchange = function () { var v = V(el, "data-vm"); if (el.value) v.markets = [el.value]; else delete v.markets; H.changed("Variant saved"); }; });
    function up(v) { H.pickImage(function (k) { v.image = k; H.changed("Picture saved"); again(); }); }
    all("[data-vpic]", function (b) { b.onclick = function () { up(V(b, "data-vpic")); }; });
    all("[data-vp][data-act]", function (b) {
      b.onclick = function () {
        var v = V(b, "data-vp"), act = b.getAttribute("data-act");
        if (act === "down") H.downloadPic(v.image, v.text); else if (act === "up") up(v);
        else if (confirm("Remove the picture of “" + v.text + "”?")) { delete v.image; H.changed("Picture removed"); again(); }
      };
    });
    if ($("vXls")) $("vXls").onclick = function () { excelOut(m).catch(function (e) { alert(e.message); }); };
    if ($("vXup")) $("vXup").onchange = function (e) { if (e.target.files[0]) excelIn(d, m, e.target.files[0]).then(function (t) { if (t) { H.changed(t); again(); } }).catch(function (x) { alert("Could not read the file: " + x.message); }); };
  }

  /* ---------- variants to and from Excel ---------- */
  function xlsx() { return window.XLSX ? Promise.resolve(window.XLSX) : new Promise(function (ok, no) { var s = document.createElement("script"); s.src = "vendor/xlsx.full.min.js"; s.onload = function () { ok(window.XLSX); }; s.onerror = function () { no(new Error("Excel support could not be loaded")); }; document.head.appendChild(s); }); }
  function sheet(m) {
    return [["ID", "Description", "Status", "Item numbers"].concat(m.features.map(function (f) { return f.id; }))].concat(m.variants.map(function (v) {
      return [v.id, v.text, v.status || "active", H.itemsToText(v.items)].concat(m.features.map(function (f) { var x = (v.values || {})[f.id]; return x === undefined ? "" : x; }));
    }));
  }
  function excelOut(m) { return xlsx().then(function (X) { var wb = X.utils.book_new(), ws = X.utils.aoa_to_sheet(sheet(m)); ws["!cols"] = [{ wch: 18 }, { wch: 60 }, { wch: 10 }, { wch: 28 }]; X.utils.book_append_sheet(wb, ws, "Variants"); X.writeFile(wb, "module-" + m.id + ".xlsx"); }); }
  function excelIn(d, m, file) {
    return Promise.all([xlsx(), file.arrayBuffer()]).then(function (r) {
      var X = r[0], wb = X.read(r[1], { type: "array" }), rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" });
      return applyRows(d, m, rows);
    });
  }
  function applyRows(d, m, rows) {
    var head = (rows[0] || []).map(function (x) { return String(x).trim(); }), low = head.map(function (x) { return x.toLowerCase(); });
    var iId = low.indexOf("id"), iT = low.indexOf("description"), iS = low.indexOf("status"), iN = low.indexOf("item numbers");
    if (iT < 0) throw new Error("the first row must have the column “Description” (download the Excel first to get the right columns)");
    var news = [], fcol = [];
    head.forEach(function (c, i) {
      if (!c || [iId, iT, iS, iN].indexOf(i) >= 0) return;
      var f = m.features.filter(function (x) { return x.id.toLowerCase() === c.toLowerCase() || x.name.toLowerCase() === c.toLowerCase(); })[0];
      if (!f) { f = { id: c.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "f" + i, name: c, domain: rows.slice(1).every(function (r) { return r[i] === "" || typeof r[i] === "number"; }) ? "num" : "text" }; news.push(f); }
      fcol.push({ f: f, i: i });
    });
    var body = rows.slice(1).filter(function (r) { return String(r[iT] || "").trim(); }), add = 0, upd = 0;
    function find(r) { var id = iId >= 0 && String(r[iId]).trim(), t = String(r[iT]).trim(); return m.variants.filter(function (v) { return id ? v.id === id : v.text === t; })[0]; }
    body.forEach(function (r) { if (find(r)) upd++; else add++; });
    if (!confirm("Excel: " + upd + " variant(s) updated, " + add + " new" + (news.length ? ", new features: " + news.map(function (f) { return f.name; }).join(", ") : "") + ". Variants that are not in the file stay as they are. Continue?")) return "";
    m.features = m.features.concat(news);
    body.forEach(function (r) {
      var v = find(r); if (!v) { v = { id: CM.uid(m.id), items: [], values: {} }; m.variants.push(v); }
      v.text = String(r[iT]).trim(); v.values = v.values || {};
      if (iN >= 0) v.items = H.textToItems(r[iN]);
      if (iS >= 0) { var s = String(r[iS]).toLowerCase().trim(); if (s === "draft") v.status = "draft"; else if (s === "old" || s === "phased out") v.status = "old"; else delete v.status; }
      fcol.forEach(function (c) { var x = r[c.i]; if (x === "") delete v.values[c.f.id]; else v.values[c.f.id] = x; });
    });
    return "Excel: " + upd + " updated, " + add + " new";
  }

  /* ---------- constraints ---------- */
  function refSelect(d, val, attr, none) {
    return "<select " + attr + '><option value="">' + (none || "— choose —") + "</option>" + d.modules.filter(function (m) { return m.features.length; }).map(function (m) {
      return '<optgroup label="' + esc(m.name) + '">' + m.features.map(function (f) { var r = m.id + "." + f.id; return '<option value="' + esc(r) + '"' + (r === val ? " selected" : "") + ">" + esc(m.name + " · " + f.name) + "</option>"; }).join("") + "</optgroup>";
    }).join("") + "</select>";
  }
  function opSelect(val, attr) { return "<select " + attr + ">" + CM.OPS.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === val ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select>"; }
  function rules(d, B, mod) {
    var list = d.constraints.filter(function (c) { return !mod || !CM.refModules(c).length || CM.refModules(c).indexOf(mod.id) >= 0; });
    function again() { var y = window.scrollY; d = db(); rules(d, B, mod); window.scrollTo(0, y); }
    var h = '<p class="lead">A constraint compares <b>properties</b>, not single options. It works at once for all variants, also new ones, in every product that has the modules. Example: <i>Discs · Max. width ≤ Boom · Width</i>.</p>' +
      '<div class="admbar"><button class="btn" id="cAdd">+ Add constraint</button><a class="btn secondary" href="#/admin/matrix">See the matrix</a></div>';
    h += list.map(function (c) {
      var i = d.constraints.indexOf(c), a = 'data-c="' + i + '"', t = CM.test(d, c), twoF = c.rf !== undefined;
      var res = !t ? "Not complete yet: choose the properties and the value." : t.bad === null ? t.total + " combinations." :
        "<b>" + (c.level === "warn" ? "Warns on " : "Blocks ") + t.bad.length + " of " + t.total + " combinations</b>" + (t.mods.length > 1 ? " of " + t.mods.map(function (x) { return esc((CM.module(d, x) || {}).name); }).join(" × ") : "") + (c.off ? " <b>when switched on</b>" : "") + ".";
      return '<div class="rule' + (c.off ? " off" : "") + '"><div class="l1"><label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" ' + a + ' data-f="on"' + (c.off ? "" : " checked") + "> On</label>" +
        '<input class="nm" ' + a + ' data-f="name" value="' + esc(c.name || "") + '" placeholder="Name of the rule">' +
        "<select " + a + ' data-f="level"><option value="block">✗ Not possible</option><option value="warn"' + (c.level === "warn" ? " selected" : "") + ">! Only a warning</option></select>" +
        '<button class="ib" ' + a + ' data-b="copy" title="Copy">⧉</button><button class="ib bad" ' + a + ' data-b="del" title="Delete">🗑</button></div>' +
        (c.if ? '<div class="cond"><span class="kw">IF</span>' + refSelect(d, c.if.l, a + ' data-f="if.l"') + opSelect(c.if.op, a + ' data-f="if.op"') + valInput(d, CM.feature(d, c.if.l), c.if.r, a + ' data-f="if.r"', "value") + '<button class="ib" ' + a + ' data-b="noif" title="Remove the condition">×</button></div>' : "") +
        '<div class="cond"><span class="kw">' + (c.if ? "THEN" : "MUST") + "</span>" + refSelect(d, c.l, a + ' data-f="l"') + opSelect(c.op, a + ' data-f="op"') +
        "<select " + a + ' data-f="kind"><option value="v">a value</option><option value="f"' + (twoF ? " selected" : "") + ">another property</option></select>" +
        (twoF ? refSelect(d, c.rf, a + ' data-f="rf"') : valInput(d, CM.feature(d, c.l), c.r, a + ' data-f="r"', "value")) +
        (c.if ? "" : '<button class="btn sm secondary" ' + a + ' data-b="if">+ IF condition</button>') + "</div>" +
        '<div class="cond"><span class="kw">TEXT</span><input ' + a + ' data-f="message" value="' + esc(c.message || "") + '" placeholder="Why it does not fit (shown to the customer)" style="flex:1;max-width:none"></div>' +
        '<div class="res1">' + res + (t && t.bad && t.bad.length ? "<details><summary>Show them</summary><ul>" + t.bad.slice(0, 60).map(function (p) { return "<li>" + t.mods.map(function (x) { return esc(p[x].text); }).join(" &nbsp;✗&nbsp; ") + "</li>"; }).join("") + (t.bad.length > 60 ? "<li>…</li>" : "") + "</ul></details>" : "") + "</div></div>";
    }).join("") || '<div class="empty">No constraints yet.</div>';
    B.innerHTML = h;
    $("cAdd").onclick = function () { d.constraints.push({ id: CM.uid("c"), name: "New rule", level: "block", l: mod && mod.features[0] ? mod.id + "." + mod.features[0].id : "", op: "=", r: "" }); H.changed("Constraint added"); again(); };
    B.querySelectorAll("[data-c]").forEach(function (el) {
      var c = d.constraints[+el.getAttribute("data-c")], f = el.getAttribute("data-f"), b = el.getAttribute("data-b");
      if (b) { el.onclick = function () {
        if (b === "del") { if (!confirm("Delete the rule “" + (c.name || "") + "”?")) return; d.constraints.splice(d.constraints.indexOf(c), 1); H.changed("Constraint deleted"); }
        else if (b === "copy") { var k = JSON.parse(JSON.stringify(c)); k.id = CM.uid("c"); k.name += " (copy)"; d.constraints.push(k); H.changed("Constraint copied"); }
        else if (b === "if") { c.if = { l: "", op: "=", r: "" }; H.changed("Constraint saved"); }
        else { delete c.if; H.changed("Constraint saved"); }
        again();
      }; return; }
      el.onchange = function () {
        var v = el.value;
        if (f === "on") { if (el.checked) delete c.off; else c.off = true; }
        else if (f === "kind") { if (v === "f") { c.rf = ""; delete c.r; } else { delete c.rf; c.r = ""; } }
        else if (f === "if.l") { c.if.l = v; c.if.r = ""; }
        else if (f === "if.op") c.if.op = v;
        else if (f === "if.r") c.if.r = readVal(d, CM.feature(d, c.if.l), v);
        else if (f === "l") { c.l = v; if (c.rf === undefined) c.r = ""; }
        else if (f === "r") c.r = readVal(d, CM.feature(d, c.l), v);
        else c[f] = v;
        H.changed("Constraint saved"); again();
      };
    });
  }

  /* ---------- compatibility matrix: any two steps of a product ---------- */
  function viewMatrix(id) {
    var d = db(), list = d.models.filter(function (m) { return m.groups.length > 1; }), m = list.filter(function (x) { return x.id === id; })[0] || list[0];
    var h = '<div class="phead"><h1><span class="ic">▦</span>Compatibility matrix</h1></div>' + saved();
    if (!m) { app.innerHTML = h + '<div class="empty">Make a product with at least two steps first.</div>'; return; }
    var st = ui["mx:" + m.id] = ui["mx:" + m.id] || { a: 0, b: 1 }; st.a = Math.min(st.a, m.groups.length - 1); st.b = Math.min(st.b, m.groups.length - 1);
    if (st.a === st.b) st.b = st.a ? 0 : 1;
    var A = m.groups[st.a], B = m.groups[st.b], bad = 0;
    function gs(k) { return '<select data-mx="' + k + '">' + m.groups.map(function (g, i) { return '<option value="' + i + '"' + (i === st[k] ? " selected" : "") + ">" + esc(g.title) + "</option>"; }).join("") + "</select>"; }
    function rule(a, b) { return (m.rules || []).filter(function (r) { return r.type === "excludes" && (r.a === a.id && r.b === b.id || r.a === b.id && r.b === a.id); })[0]; }
    h += '<p class="lead">Choose two steps. Click a cell to say whether the two fit together. ✓ fits · ✗ does not fit · striped = blocked by a constraint (change it under <a href="#/admin/constraints">Constraints</a>).</p>' +
      '<div class="bar">Product <select id="mxM">' + list.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x === m ? " selected" : "") + ">" + esc(x.name) + "</option>"; }).join("") + "</select> Rows " + gs("a") + " Columns " + gs("b") + '<button class="btn sm secondary" id="mxS">⇄ Swap</button></div>';
    var body = A.options.map(function (a) {
      return "<tr><th>" + esc(a.text) + "</th>" + B.options.map(function (b) {
        var r = rule(a, b), k = r ? [] : CM.broken(d, m, A, a, function (g) { return g === B ? [b] : []; }, "block");
        if (r || k.length) bad++;
        return '<td><button class="' + (r ? "no" : k.length ? "rl" : "") + '" data-a="' + esc(a.id) + '" data-bb="' + esc(b.id) + '" title="' + esc(a.text + "  +  " + b.text + (k.length ? " — " + (k[0].c.name || CM.reason(k[0])) : "")) + '">' + (r || k.length ? "✗" : "✓") + "</button></td>";
      }).join("") + "</tr>";
    }).join("");
    h += '<div class="tw"><table class="cm"><thead><tr><th></th>' + B.options.map(function (b) { return "<th>" + esc(b.text) + "</th>"; }).join("") + "</tr></thead><tbody>" + body + "</tbody></table></div>" +
      '<p class="lead" style="margin-top:12px">' + (A.options.length * B.options.length - bad) + " of " + A.options.length * B.options.length + " combinations are possible.</p>";
    app.innerHTML = h;
    $("mxM").onchange = function () { location.hash = "#/admin/matrix/" + $("mxM").value; };
    all("[data-mx]", function (s) { s.onchange = function () { var k = s.getAttribute("data-mx"), o = k === "a" ? "b" : "a", old = st[k]; st[k] = +s.value; if (st[o] === st[k]) st[o] = old; viewMatrix(m.id); }; });
    $("mxS").onclick = function () { var t = st.a; st.a = st.b; st.b = t; viewMatrix(m.id); };
    all("[data-bb]", function (b) {
      b.onclick = function () {
        if (b.className === "rl") { alert(b.title); return; }
        var x = { id: b.getAttribute("data-a") }, y = { id: b.getAttribute("data-bb") }, r = rule(x, y);
        if (r) m.rules.splice(m.rules.indexOf(r), 1); else (m.rules = m.rules || []).push({ type: "excludes", a: x.id, b: y.id, message: "" });
        H.changed("Matrix saved"); keepScroll(function () { viewMatrix(m.id); });
      };
    });
  }

  /* ---------- value lists ---------- */
  function viewDomains() {
    var d = db();
    function uses(x) { var u = []; d.modules.forEach(function (m) { m.features.forEach(function (f) { if (f.domain === x.id) u.push({ m: m, f: f }); }); }); return u; }
    app.innerHTML = '<div class="phead"><h1><span class="ic">☰</span>Value lists</h1></div>' + saved() + '<p class="lead">The values a feature can have. Integer, Number, Text and Yes / no are always there; add your own lists here.</p><div class="admbar"><button class="btn" id="dAdd">+ Add value list</button></div>' +
      '<div class="panel"><table class="mt"><thead><tr><th>Name</th><th>Values (separated by comma)</th><th>Used by</th><th></th></tr></thead><tbody>' + d.domains.map(function (x, i) {
        return '<tr><td><input data-dn="' + i + '" value="' + esc(x.name) + '"></td><td class="wide"><input data-dv="' + i + '" value="' + esc((x.values || []).join(", ")) + '"></td><td>' + (uses(x).map(function (u) { return esc(u.m.name + " · " + u.f.name); }).join("<br>") || '<span class="tag">not used</span>') + '</td><td class="acts"><button class="ib bad" data-dd="' + i + '" title="Delete">🗑</button></td></tr>';
      }).join("") + "</tbody></table></div>";
    $("dAdd").onclick = function () { if (newDomain(d)) { H.changed("Value list added"); viewDomains(); } };
    all("[data-dn]", function (el) { el.onchange = function () { if (el.value.trim()) { d.domains[+el.getAttribute("data-dn")].name = el.value.trim(); H.changed("Value list saved"); } }; });
    all("[data-dv]", function (el) { el.onchange = function () { d.domains[+el.getAttribute("data-dv")].values = splitVals(el.value); H.changed("Value list saved"); }; });
    all("[data-dd]", function (b) { b.onclick = function () { var x = d.domains[+b.getAttribute("data-dd")], u = uses(x); if (u.length) { alert("Used by " + u.map(function (y) { return y.m.name + " · " + y.f.name; }).join(", ") + "."); return; } if (confirm("Delete the value list “" + x.name + "”?")) { d.domains.splice(d.domains.indexOf(x), 1); H.changed("Value list deleted"); viewDomains(); } }; });
  }

  /* ---------- item numbers, assemblies ---------- */
  function tableSearch(id) { $(id).oninput = function () { var q = $(id).value.trim().toLowerCase(); all("tbody tr", function (r) { r.style.display = r.textContent.toLowerCase().indexOf(q) >= 0 ? "" : "none"; }); }; }
  function viewParts() {
    var p = partList();
    app.innerHTML = '<div class="phead"><h1><span class="ic">#</span>Item numbers <span class="cnt">' + p.length + '</span></h1></div>' + saved() + '<p class="lead">40… are sales items, 10… and 20… are parts. The list is made from the variants; change a number on the variant.</p><div class="bar"><input type="search" id="pQ" placeholder="Search number or text"></div>' +
      '<div class="panel"><table class="mt"><thead><tr><th>Item number</th><th>Type</th><th>Where used</th></tr></thead><tbody>' + p.map(function (x) {
        var c = x.no.slice(0, 2);
        return '<tr><td><span class="itemno c' + esc(c) + '">' + esc(x.no) + "</span></td><td>" + (c === "40" ? "Sales item" : c === "10" || c === "20" ? "Part" : "Other") + (x.uses.length > 1 ? ' <span class="tag">shared × ' + x.uses.length + "</span>" : "") + '</td><td class="link">' + x.uses.map(function (u) { return '<a style="font-weight:400" href="' + esc(u.href) + '">' + esc(u.where) + "</a>"; }).join("<br>") + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    tableSearch("pQ");
  }
  function viewAssemblies() {
    var d = db(), B = H.asmBooks(), link = {}, rows = "", cnt = 0;
    d.models.forEach(function (m) { m.groups.forEach(function (g) { g.options.forEach(function (o) {
      (o.spareParts || []).map(function (s) { return H.findAsm(s.book, s.drawing, s.page); }).concat((o.items || []).map(function (i) { return H.findAsm(null, i.no); })).forEach(function (f) { if (f) { var k = f.book + ":" + f.no; (link[k] = link[k] || {})[m.name + ": " + o.text] = "#/admin/map/" + m.id; } });
    }); }); });
    Object.keys(B).forEach(function (bk) { Object.keys(B[bk]).forEach(function (no) {
      var a = B[bk][no], l = link[bk + ":" + no], sub = a.items.filter(function (i) { return B[bk][i[2]]; }).length; cnt++;
      rows += '<tr><td><span class="itemno c10">' + esc(no) + "</span></td><td>" + esc(a.t || "(no title)") + "</td><td>" + esc(H.bookTitle(bk)) + ", p. " + esc(a.p.join(", ")) + "</td><td>" + a.items.length + (sub ? " (" + sub + " sub-assemblies)" : "") + '</td><td class="link">' + (l ? Object.keys(l).map(function (t) { return '<a style="font-weight:400" href="' + esc(l[t]) + '">' + esc(t) + "</a>"; }).join("<br>") : '<span class="tag draft">not linked</span>') + "</td></tr>";
    }); });
    app.innerHTML = '<div class="phead"><h1><span class="ic">⚙</span>Assemblies <span class="cnt">' + cnt + '</span></h1></div>' + saved() + '<p class="lead">Assemblies from the spare parts books and the option that points to them. The whole tree is in the Structure map of each product.</p><div class="bar"><input type="search" id="aQ" placeholder="Search number or title"></div><div class="panel"><table class="mt"><thead><tr><th>Number</th><th>Title</th><th>Book</th><th>Parts</th><th>Used by option</th></tr></thead><tbody>' + rows + "</tbody></table></div>";
    tableSearch("aQ");
  }

  /* ---------- history ---------- */
  function historyList(d, B, at) {
    var l = (d.log || []).filter(function (x) { return !at || x.at === at; });
    function name(a) { var p = a.split("/"), m = p[0] === "module" && CM.module(d, p[1]); if (m) return "Module " + m.name; m = (p[0] === "edit" || p[0] === "matrix") && H.api.model(p[1]); return m ? "Product " + m.name : p[0] ? p[0].charAt(0).toUpperCase() + p[0].slice(1) : "Products"; }
    B.innerHTML = '<div class="panel"><table class="mt"><thead><tr><th>When</th><th>Where</th><th>What</th></tr></thead><tbody>' + l.map(function (x) {
      return "<tr><td>" + esc(when(x.t)) + '</td><td class="link"><a href="#/admin/' + esc(x.at) + '">' + esc(name(x.at)) + "</a></td><td>" + esc(x.msg) + (x.n > 1 ? ' <span class="tag">× ' + x.n + "</span>" : "") + "</td></tr>";
    }).join("") + "</tbody></table>" + (l.length ? "" : '<div class="empty">No changes yet.</div>') + "</div>";
  }

  /* ---------- publish ---------- */
  function viewPublish(msg) {
    var d = db(), on = H.online(), F = ST.Folder, master = ST.isMaster();
    if (!master) return elsewhere();
    var pics = on ? ST.newPictures(d) : [], old = on && d.baseVersion !== window.CONFIG_ONLINE.version && window.CONFIG_ONLINE.version > (d.baseVersion || 0);
    var since = d.publishedAt ? (d.log || []).filter(function (x) { return x.t > d.publishedAt && x.at !== "publish"; }) : (d.log || []);
    var h = '<div class="phead"><h1><span class="ic">⬆</span>Publish</h1></div>' + saved();
    h += '<div class="flow"><div class="main"><b>1 · This computer</b>The original. You work here; every change is saved at once.<br>' + (d.updatedAt ? "Last change " + esc(when(d.updatedAt)) : "No changes yet") + "</div><span>➜</span><div><b>2 · Publish</b>Sends a copy online when you decide. Nothing goes out before.</div><span>➜</span><div><b>3 · Other computers</b>" +
      (on ? "People sign in and see the published version " + esc(d.baseVersion || "") + "." : "They see the published version after sign-in.") + "</div></div>";
    if (old) h += '<div class="notes"><b>Another computer published version ' + esc(window.CONFIG_ONLINE.version) + " in the meantime.</b><p>Your original started from version " + esc(d.baseVersion) + '. Choose which one is right:</p><button class="btn sm" id="pOver">Publish mine over it</button> <button class="btn sm secondary bad" id="pTheirs">Throw mine away and use the published one</button></div>';
    h += '<div class="panel"><div class="ph"><h2>Publish online</h2></div>';
    if (!on) h += '<p style="margin-top:0">The online database (Supabase) is <b>not connected yet</b>. Your work is safe on this computer. When it is connected, the button below sends it online.</p><button class="btn" disabled>⬆ Publish</button>';
    else {
      h += '<p style="margin-top:0">' + (d.dirty ? "<b>There are changes that are not published.</b>" : "Everything is published.") + (d.publishedAt ? " Last published " + esc(when(d.publishedAt)) + "." : "") + "</p>";
      if (since.length && d.dirty) h += "<details style=\"margin-bottom:10px\"><summary>" + since.length + " change(s) since last time</summary><ul>" + since.slice(0, 40).map(function (x) { return "<li>" + esc(when(x.t)) + " – " + esc(x.msg) + "</li>"; }).join("") + "</ul></details>";
      if (pics.length) h += "<p><b>" + pics.length + " new picture(s) will be uploaded.</b> Check that none has a logo:</p><div class=\"newpics\">" + pics.map(function (k) { return '<img src="' + d.images[k] + '" alt="">'; }).join("") + "</div>";
      h += '<button class="btn" id="pGo"' + (d.dirty && !old ? "" : " disabled") + '>⬆ Publish</button> <span id="pMsg" style="font-size:14px">' + esc(msg || "") + "</span>";
    }
    h += "</div>";
    h += '<div class="panel"><div class="ph"><h2>Folder on this computer</h2></div>';
    if (!F.supported) h += "<p>This browser cannot write in a folder. Use Chrome or Edge, or download a copy below.</p>";
    else if (F.state === "ok") h += "<p>The original is also saved in the folder <b>" + esc(F.dir.name) + "</b> as <span class=\"mono\">configurator-original.json</span>, with one backup per day in <span class=\"mono\">backups</span>." + (F.error ? ' <b style="color:var(--accent)">Last save failed: ' + esc(F.error) + "</b>" : F.savedAt ? " Saved " + esc(when(F.savedAt)) + "." : "") + '</p><button class="btn sm secondary" id="fNow">Save now</button> <button class="btn sm secondary" id="fRead">Open the file from the folder</button> <button class="btn sm secondary" id="fNo">Stop using this folder</button>';
    else if (F.state === "ask") h += "<p>The browser needs your OK again to write in the folder <b>" + esc(F.dir.name) + '</b>.</p><button class="btn" id="fRe">Allow the folder</button>';
    else h += "<p>Without a folder the original is only inside this browser: if the browser data is cleared, it is gone. Choose a folder, for example <i>Documents › Configurator</i>, and every change is also saved there as a file.</p><button class=\"btn\" id=\"fSel\">Choose a folder …</button>";
    h += "</div>";
    h += '<div class="panel"><div class="ph"><h2>Copy by hand</h2></div><button class="btn sm secondary" id="bDown">⬇ Download product data (.json)</button> <label class="btn sm secondary">⬆ Restore from file …<input type="file" id="bUp" accept=".json" hidden></label> <button class="btn sm secondary bad" id="bReset">Throw my changes away (back to the published version)</button></div>';
    app.innerHTML = h;

    function go(over) {
      if (pics.length && !confirm("Publish now with " + pics.length + " new picture(s)?")) return;
      var b = $("pGo"); b.disabled = true;
      ST.publish(d, { over: over, step: function (t) { var e = $("pMsg"); if (e) e.textContent = t; } }).then(function (v) {
        window.CONFIG_ONLINE.version = v; badge(); viewPublish("✓ Version " + v + " is online.");
      }).catch(function (e) {
        if (/CONFLICT/.test(e.message)) { window.SB.load().then(function (r) { window.CONFIG_ONLINE.version = r.version; viewPublish("Not published."); }); return; }
        b.disabled = false; $("pMsg").textContent = "Not published: " + e.message;
      });
    }
    if ($("pGo")) $("pGo").onclick = function () { go(false); };
    if ($("pOver")) $("pOver").onclick = function () { if (confirm("Replace the published version with yours? The old one stays in the Supabase history.")) go(true); };
    function drop() { if (confirm("Throw away the changes made on this computer and go back to the published products? This cannot be undone.")) { H.api.resetDb(); if (!H.online()) viewPublish(); badge(); } }
    if ($("pTheirs")) $("pTheirs").onclick = drop;
    $("bReset").onclick = drop;
    function err(e) { if (e && e.name !== "AbortError") alert(e.message); }
    function first() { return F.read().then(function (x) { if (x && x.updatedAt && confirm("This folder already has an original from " + when(x.updatedAt) + ". Open it? (Cancel = keep what is in the browser and write over the file)")) { take(x); return; } return F.write(d); }).then(function () { viewPublish(); }); }
    function take(x) { ST.restore(d, x); H.changed("Opened from file"); }
    if ($("fSel")) $("fSel").onclick = function () { F.choose().then(first).catch(err); };
    if ($("fRe")) $("fRe").onclick = function () { F.reconnect().then(function (ok) { return ok ? first() : null; }).catch(err); };
    if ($("fNow")) $("fNow").onclick = function () { F.write(d).then(function () { viewPublish(); }).catch(err); };
    if ($("fNo")) $("fNo").onclick = function () { F.forget().then(function () { viewPublish(); }); };
    if ($("fRead")) $("fRead").onclick = function () { F.read().then(function (x) { if (!x) return alert("There is no original in the folder yet."); if (confirm("Replace what is in the browser with the file from " + when(x.updatedAt) + "?")) { take(x); viewPublish(); } }).catch(err); };
    $("bDown").onclick = function () { var x = ST.exportData(d); x.exportedAt = new Date().toISOString(); H.api.download(x, "configurator-products-" + x.exportedAt.slice(0, 10) + ".json"); };
    $("bUp").onchange = function (e) {
      var f = e.target.files[0]; if (!f) return;
      f.text().then(function (t) { var x = JSON.parse(t); if (!x.catalog || !x.models) throw new Error("not a product data file"); if (!confirm("Replace all products on this computer with the file “" + f.name + "”?")) return; take(x); viewPublish(); })
        .catch(function (er) { alert("Could not read the file: " + er.message); });
    };
  }

  /* signed in as Administrator on a computer that does not have the original */
  function elsewhere() {
    app.innerHTML = '<div class="phead"><h1><span class="ic">⌂</span>The original is on another computer</h1></div><div class="panel" style="max-width:680px"><p style="margin-top:0">On this computer you see the <b>published</b> products (version ' + esc(window.CONFIG_ONLINE.version) + "). Changes are made on the computer that has the original, and are published from there.</p>" +
      '<p><a class="btn" href="#/">Open the configurator</a></p><hr style="border:0;border-top:1px solid var(--line);margin:18px 0"><p><b>Work from this computer instead?</b> It gets a copy of the published version. Changes on the other computer that were not published are not included, and you should then stop editing there.</p><button class="btn secondary" id="mkMaster">Make this computer the original</button></div>';
    $("mkMaster").onclick = function () { if (!confirm("Make this computer the original, starting from the published version?")) return; ST.Local.del(ST.draftKey()).then(function () { ST.setMaster(true); location.reload(); }); };
  }

  return {
    side: side, badge: badge,
    view: function (sub, id, tab) {
      if (sub === "modules") viewModules();
      else if (sub === "module") viewModule(id, tab);
      else if (sub === "constraints") { app.innerHTML = '<div class="phead"><h1><span class="ic">⇄</span>Constraints</h1></div>' + saved() + '<div id="cBody"></div>'; rules(db(), $("cBody"), null); }
      else if (sub === "matrix") viewMatrix(id);
      else if (sub === "domains") viewDomains();
      else if (sub === "parts") viewParts();
      else if (sub === "assemblies") viewAssemblies();
      else if (sub === "history") { app.innerHTML = '<div class="phead"><h1><span class="ic">⟲</span>History</h1></div><p class="lead">The last changes on this computer.</p><div id="hBody"></div>'; historyList(db(), $("hBody"), ""); }
      else if (sub === "publish") viewPublish();
      else if (sub === "elsewhere") elsewhere();
      else return false;
      return true;
    },
    applyRows: applyRows, sheet: sheet
  };
};
