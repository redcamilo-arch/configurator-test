/*
 * Administration of the configurator (role: Administrator).
 *   #/admin                 products: list, new, publish, order, delete
 *   #/admin/edit/<model>    product editor: specs, steps, options, rules
 *   #/admin/backup          download / restore / reset the product data
 * Every change is saved at once through the data store (store.js).
 */
window.ConfigAdmin = function (api) {
  "use strict";
  var esc = api.esc, app = api.app;

  var PAIR = { excludes: 1, warn: 1, question: 1 };
  var RULE_TYPES = [["excludes", "✗ not together"], ["requires", "→ needs"], ["warn", "! warning"], ["question", "? ask engineering"], ["note", "i note"]];
  function uid(prefix) { return prefix + "-" + Math.random().toString(36).slice(2, 7); }
  function slug(s) { return window.PriceListImporter.slug(s); }
  function db() { return api.db(); }
  function entryOf(m) { return db().catalog.filter(function (c) { return c.model === m.id; })[0]; }
  function changed(msg) {
    try { api.saveDb(); flash(msg || "Saved"); }
    catch (e) { alert(e.message); }
  }
  /* ---------- pictures ---------- */
  function pic(key) { var im = db().images || {}; return key && im[key] || ""; }
  function thumb(key, attr, title) {
    return '<button class="pic" ' + attr + ' title="' + esc(title) + '">' + (pic(key) ? '<img src="' + pic(key) + '" alt="">' : "<span>+ 📷</span>") + "</button>";
  }
  /* save a picture to the computer */
  function downloadPic(key, name) {
    var src = pic(key); if (!src) return;
    var el = document.createElement("a"); el.href = src; el.download = slug(name || "picture") + ".jpg";
    document.body.appendChild(el); el.click(); el.remove();
  }
  /* small Download / Remove / Upload buttons under a picture */
  function picBtns(key, kind, ref) {
    var r = ' data-' + kind + '="' + ref + '"';
    return '<span class="picbtns">' + (key && pic(key)
      ? '<button class="ib" data-act="down"' + r + ' title="Download picture">⬇</button><button class="ib bad" data-act="del"' + r + ' title="Remove picture">🗑</button>' : "") +
      '<button class="ib" data-act="up"' + r + ' title="Upload picture">⬆</button></span>';
  }
  /* choose a picture file, make it max 900 px JPEG, keep it in the database; cb(key) */
  function pickImage(cb) {
    var inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*";
    inp.onchange = function () {
      var f = inp.files[0]; if (!f) return;
      var url = URL.createObjectURL(f), im = new Image();
      im.onload = function () {
        var s = Math.min(1, 900 / Math.max(im.width, im.height)), cv = document.createElement("canvas");
        cv.width = Math.round(im.width * s); cv.height = Math.round(im.height * s);
        var cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(im, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        var key = uid("img"); db().images = db().images || {}; db().images[key] = cv.toDataURL("image/jpeg", 0.82);
        cb(key);
      };
      im.onerror = function () { alert("This file is not a picture the browser can read."); };
      im.src = url;
    };
    inp.click();
  }
  function flash(msg) {
    var el = document.getElementById("saved");
    if (!el) return;
    el.textContent = "✓ " + msg; el.style.opacity = 1;
    clearTimeout(flash.t); flash.t = setTimeout(function () { el.style.opacity = 0; }, 1400);
  }
  function move(arr, i, d) { var j = i + d; if (j < 0 || j >= arr.length) return false; var x = arr[i]; arr[i] = arr[j]; arr[j] = x; return true; }
  function tabs(active) {
    return '<div class="admtabs">' + [["#/admin", "Products", "products"], ["#/import", "Upload price list", "import"], ["#/data", "Price list data", "data"], ["#/admin/backup", "Backup & publish", "backup"]].map(function (t) {
      return '<a href="' + t[0] + '" class="' + (t[2] === active ? "on" : "") + '">' + t[1] + "</a>";
    }).join("") + '<span id="saved" class="saved"></span></div>';
  }
  function itemsToText(items) { return (items || []).map(function (it) { return (it.qty > 1 ? it.qty + " x " : "") + it.no; }).join(" + "); }
  function textToItems(t) {
    return String(t || "").split(/[+,;]/).map(function (p) { return p.trim(); }).filter(Boolean).map(function (p) {
      var m = p.match(/^(\d+)\s*[x×]\s*(\S+)$/i);
      return m ? { no: m[2], qty: +m[1] } : { no: p, qty: 1 };
    });
  }
  function spareToText(sp) { return (sp || []).map(function (s) { return s.drawing + (s.page ? " p." + s.page : ""); }).join(", "); }
  function textToSpare(t, old) {
    return String(t || "").split(",").map(function (p) { return p.trim(); }).filter(Boolean).map(function (p) {
      var m = p.match(/^(\S+)(?:\s*p\.?\s*(\d+))?$/i) || [null, p];
      var prev = (old || []).filter(function (s) { return s.drawing === m[1]; })[0] || {};
      return { book: prev.book || "", drawing: m[1], page: m[2] ? +m[2] : prev.page, title: prev.title || "" };
    });
  }

  /* ---------- products list ---------- */
  function viewProducts() {
    var d = db();
    var h = "<h1>Administration</h1>" + tabs("products");
    if (api.outdated()) h += '<div class="notes">A newer published version of the products exists. Your changes in this browser are kept. Go to <a href="#/admin/backup">Backup &amp; publish</a> to choose.</div>';
    h += '<div class="admbar"><input id="npName" placeholder="New product name, e.g. K85 / K105"><input id="npSeries" placeholder="Series, e.g. K" style="width:120px"><button class="btn" id="npAdd">+ New product</button></div>';
    h += '<table class="adm"><thead><tr><th style="width:70px">Order</th><th style="width:84px">Picture</th><th>Series</th><th>Product</th><th>Configuration</th><th>Status</th><th></th></tr></thead><tbody>';
    d.catalog.forEach(function (c, i) {
      var m = c.model && api.model(c.model);
      var nO = 0; if (m) m.groups.forEach(function (g) { nO += g.options.length; });
      h += "<tr><td><button class=\"ib\" data-up=\"" + i + "\" title=\"Move up\">↑</button><button class=\"ib\" data-down=\"" + i + "\" title=\"Move down\">↓</button></td>" +
        "<td>" + thumb(c.image, 'data-cpic="' + i + '"', "Change picture") + picBtns(c.image, "cp", i) + "</td>" +
        "<td>" + esc(c.series) + "</td><td><b>" + esc(c.name) + "</b></td>" +
        "<td>" + (m ? m.groups.length + " steps · " + nO + " options" : '<span class="tag">none yet</span>') + "</td>" +
        "<td>" + (!m ? '<span class="tag">Waiting for price list</span>' : c.published === false ? '<span class="tag draft">Draft</span>' : '<span class="tag pub">Published</span>') + "</td>" +
        '<td class="acts">' + (m
          ? '<a class="btn sm" href="#/admin/edit/' + esc(m.id) + '">Edit</a><a class="btn sm secondary" href="#/configure/' + esc(m.id) + '">Preview</a>' +
            '<button class="btn sm secondary" data-pub="' + i + '">' + (c.published === false ? "Publish" : "Unpublish") + "</button>" +
            '<button class="btn sm secondary" data-dup="' + i + '">Duplicate</button>'
          : '<button class="btn sm" data-create="' + i + '">Create configuration</button>') +
        '<button class="btn sm bad" data-del="' + i + '">Delete</button></td></tr>';
    });
    h += "</tbody></table>";
    h += '<p class="lead" style="margin-top:12px">Draft products are only visible to Administrator and Sales. Customers see published products only. Saved in ' + esc(window.ConfigStore.where) + ".</p>";
    app.innerHTML = h;

    function on(sel, fn) { app.querySelectorAll("[" + sel + "]").forEach(function (b) { b.onclick = function () { fn(+b.getAttribute(sel)); }; }); }
    on("data-up", function (i) { if (move(d.catalog, i, -1)) { changed("Order saved"); viewProducts(); } });
    on("data-down", function (i) { if (move(d.catalog, i, 1)) { changed("Order saved"); viewProducts(); } });
    app.querySelectorAll("[data-cp][data-act]").forEach(function (b) {
      b.onclick = function () {
        var c = d.catalog[+b.getAttribute("data-cp")], act = b.getAttribute("data-act");
        if (act === "down") downloadPic(c.image, c.name);
        else if (act === "del") { if (confirm("Remove the picture of " + c.name + "?")) { delete c.image; changed("Picture removed"); viewProducts(); } }
        else pickImage(function (k) { c.image = k; changed("Picture saved"); viewProducts(); });
      };
    });
    on("data-cpic", function (i) { pickImage(function (k) { d.catalog[i].image = k; changed("Picture saved"); viewProducts(); }); });
    on("data-pub", function (i) { var c = d.catalog[i]; c.published = c.published === false; changed(c.published ? "Published" : "Set to draft"); viewProducts(); });
    on("data-del", function (i) {
      var c = d.catalog[i];
      if (!confirm("Delete “" + c.name + "” and its configuration? This cannot be undone (except by restoring a backup).")) return;
      d.catalog.splice(i, 1);
      if (c.model && !d.catalog.some(function (x) { return x.model === c.model; })) d.models = d.models.filter(function (m) { return m.id !== c.model; });
      changed("Deleted"); viewProducts();
    });
    on("data-create", function (i) { var c = d.catalog[i]; var m = newModel(c.name, c.series); c.model = m.id; delete c.status; c.published = false; changed("Created"); location.hash = "#/admin/edit/" + m.id; });
    on("data-dup", function (i) {
      var c = d.catalog[i], src = api.model(c.model), name = prompt("Name of the copy:", c.name + " (copy)");
      if (!name) return;
      var m = JSON.parse(JSON.stringify(src)); m.id = uniqueModelId(name); m.name = name;
      d.models.push(m); d.catalog.splice(i + 1, 0, { series: c.series, name: name, model: m.id, published: false });
      changed("Duplicated"); viewProducts();
    });
    document.getElementById("npAdd").onclick = function () {
      var name = document.getElementById("npName").value.trim(), series = document.getElementById("npSeries").value.trim() || (name.match(/^[A-ZÆØÅ]+/i) || ["?"])[0].toUpperCase();
      if (!name) { document.getElementById("npName").focus(); return; }
      var m = newModel(name, series);
      d.catalog.push({ series: series, name: name, model: m.id, published: false });
      changed("Product created"); location.hash = "#/admin/edit/" + m.id;
    };
  }

  function uniqueModelId(name) { var base = slug(name), id = base, n = 2; while (api.model(id)) id = base + "-" + n++; return id; }
  function newModel(name, series) {
    var m = { id: uniqueModelId(name), name: name, series: series, specs: [], groups: [
      { id: "base", title: "Base machine", select: "one", min: 1, options: [{ id: uid("base"), text: name + " – basic version", items: [] }] }
    ], rules: [] };
    db().models.push(m);
    return m;
  }

  /* ---------- product editor ---------- */
  function viewEditor(id) {
    var m = api.model(id);
    if (!m) { app.innerHTML = '<div class="empty">Product not found. <a href="#/admin">Back</a></div>'; return; }
    var c = entryOf(m) || {}, SP = api.SP();
    var h = '<div class="crumbs"><a href="#/admin">Administration</a> › ' + esc(m.name) + "</div>";
    h += '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><h1 style="margin-right:auto">Edit ' + esc(m.name) + "</h1>" +
      '<span id="saved" class="saved"></span><a class="btn secondary" href="#/configure/' + esc(m.id) + '">Preview</a><a class="btn" href="#/admin">Done</a></div>';

    /* product */
    h += '<section class="group"><div class="gh"><h2>Product</h2></div><div class="form2">' +
      '<label>Name<input data-p="name" value="' + esc(m.name) + '"></label>' +
      '<label>Series<input data-p="series" value="' + esc(c.series || m.series || "") + '"></label>' +
      '<label>Status<select data-p="published"><option value="0"' + (c.published === false ? " selected" : "") + '>Draft (only staff)</option><option value="1"' + (c.published === false ? "" : " selected") + ">Published</option></select></label>" +
      '<label class="full">Key facts (one per line, shown under the name)<textarea rows="3" data-p="specs">' + esc((m.specs || []).join("\n")) + "</textarea></label>" +
      '<div class="full picrow">' + thumb(c.image || m.image, "data-ppic", "Change product picture") +
      "<div><b>Product picture</b><br><small>Shown on the product card and as the big picture while configuring. Steps show the picture of the chosen option when it has one.</small>" +
'<div class="picact">' + ((c.image || m.image) && pic(c.image || m.image) ? '<button class="btn sm secondary" data-pdown>⬇ Download</button><button class="btn sm bad" data-prm>🗑 Remove</button>' : "") +
      '<button class="btn sm" data-pup>⬆ Upload</button></div></div></div></div></section>';

    /* steps */
    m.groups.forEach(function (g, gi) {
      var type = g.select === "many" ? (g.min ? "many1" : "many0") : (g.optional ? "one0" : "one1");
      h += '<section class="group"><div class="gh" style="flex-wrap:wrap"><div class="step">' + (gi + 1) + "</div>" +
        '<input class="ttl" data-g="' + gi + '" data-f="title" value="' + esc(g.title) + '" placeholder="Step title (customer)">' +
        '<input data-g="' + gi + '" data-f="titleDa" value="' + esc(g.titleDa || "") + '" placeholder="Price list title, e.g. Vælg bremsesystem" style="flex:1;min-width:180px">' +
        '<select data-g="' + gi + '" data-f="type">' + [["one1", "Choose one (required)"], ["one0", "Choose one (optional)"], ["many1", "One or more (required)"], ["many0", "Any (optional)"]].map(function (t) {
          return '<option value="' + t[0] + '"' + (t[0] === type ? " selected" : "") + ">" + t[1] + "</option>";
        }).join("") + "</select>" +
        '<span><button class="ib" data-gup="' + gi + '" title="Move step up">↑</button><button class="ib" data-gdown="' + gi + '" title="Move step down">↓</button><button class="ib bad" data-gdel="' + gi + '" title="Delete step">🗑</button></span></div>';
      h += '<table class="adm opts"><thead><tr><th style="width:70px">Picture</th><th>Option text (customer)</th><th>Price list text</th><th>Item numbers <small>(401000207 + 2 x 1010033495)</small></th><th>Market</th><th>Note</th><th>Spare parts <small>(drawing p.page)</small></th>' + (SP ? "<th>Price</th>" : "") + "<th></th></tr></thead><tbody>";
      g.options.forEach(function (o, oi) {
        var a = 'data-g="' + gi + '" data-o="' + oi + '"';
        h += "<tr><td>" + thumb(o.image, 'data-opic="' + gi + "," + oi + '"', o.image ? "Change picture" : "Add picture") + picBtns(o.image, "op", gi + "," + oi) + "</td>" +
          "<td><input " + a + ' data-f="text" value="' + esc(o.text) + '"></td>' +
          "<td><input " + a + ' data-f="textDa" value="' + esc(o.textDa || "") + '"></td>' +
          "<td><input " + a + ' data-f="items" value="' + esc(itemsToText(o.items)) + '" class="mono"></td>' +
          "<td><select " + a + ' data-f="market"><option value="">All</option><option value="NON_EU"' + (o.markets && o.markets.join() === "NON_EU" ? " selected" : "") + '>Outside EU only</option><option value="EU"' + (o.markets && o.markets.join() === "EU" ? " selected" : "") + ">EU only</option></select></td>" +
          "<td><input " + a + ' data-f="note" value="' + esc(o.note || "") + '"></td>' +
          "<td><input " + a + ' data-f="spare" value="' + esc(spareToText(o.spareParts)) + '" class="mono"></td>' +
          (SP ? "<td><input " + a + ' data-f="price" type="number" min="0" value="' + esc(o.price || "") + '" style="width:110px"></td>' : "") +
          '<td class="acts"><button class="ib" data-oup="' + gi + "," + oi + '">↑</button><button class="ib" data-odown="' + gi + "," + oi + '">↓</button><button class="ib bad" data-odel="' + gi + "," + oi + '">🗑</button></td></tr>';
      });
      h += '</tbody></table><div class="footnote" style="display:flex;gap:8px;align-items:center"><button class="btn sm secondary" data-oadd="' + gi + '">+ Add option</button>' +
        '<input data-g="' + gi + '" data-f="footnote" value="' + esc(g.footnote || "") + '" placeholder="Footnote under this step (optional)" style="flex:1"></div></section>';
    });
    h += '<div class="admbar"><input id="nsTitle" placeholder="New step, e.g. Brake system"><button class="btn" id="nsAdd">+ Add step</button></div>';

    /* rules */
    var opts = []; m.groups.forEach(function (g) { g.options.forEach(function (o) { opts.push({ id: o.id, label: g.title + ": " + o.text }); }); });
    function optSelect(r, f) {
      return '<select data-r="' + r.i + '" data-f="' + f + '"><option value="">— choose option —</option>' + opts.map(function (o) {
        return '<option value="' + esc(o.id) + '"' + (r.v === o.id ? " selected" : "") + ">" + esc(o.label.length > 70 ? o.label.slice(0, 67) + "…" : o.label) + "</option>";
      }).join("") + "</select>";
    }
    h += '<section class="group"><div class="gh"><h2>Rules</h2><div class="hint">✗ A and B not together · → A needs B · ! warning when A and B are chosen · ? open question for engineering · i note when A is chosen.</div></div>';
    h += '<table class="adm"><thead><tr><th>Type</th><th>When this option is chosen (A)</th><th>Other option (B)</th><th>Message to the customer</th><th></th></tr></thead><tbody>';
    (m.rules || []).forEach(function (r, ri) {
      var a = PAIR[r.type] ? r.a : r.if, b = PAIR[r.type] ? r.b : (r.then || [])[0];
      h += '<tr><td><select data-r="' + ri + '" data-f="type">' + RULE_TYPES.map(function (t) { return "<option value=\"" + t[0] + "\"" + (t[0] === r.type ? " selected" : "") + ">" + t[1] + "</option>"; }).join("") + "</select></td>" +
        "<td>" + optSelect({ i: ri, v: a }, "a") + "</td><td>" + (r.type === "note" ? '<span class="tag">—</span>' : optSelect({ i: ri, v: b }, "b")) + "</td>" +
        '<td><input data-r="' + ri + '" data-f="message" value="' + esc(r.message || "") + '"></td><td><button class="ib bad" data-rdel="' + ri + '">🗑</button></td></tr>';
    });
    h += '</tbody></table><div class="footnote"><button class="btn sm secondary" id="rAdd">+ Add rule</button></div></section>';
    h += '<p class="lead">Changes are saved at once. Use <b>Preview</b> to try the configuration as a customer sees it.</p>';
    app.innerHTML = h;

    function rerender() { var y = window.scrollY; viewEditor(m.id); window.scrollTo(0, y); }

    /* product fields */
    app.querySelectorAll("[data-p]").forEach(function (el) {
      el.onchange = function () {
        var f = el.getAttribute("data-p"), v = el.value;
        if (f === "name") { v = v.trim(); if (!v) return; m.name = v; if (c) c.name = v; }
        else if (f === "series") { m.series = v.trim(); if (c) c.series = v.trim(); }
        else if (f === "published") { if (c) c.published = v === "1"; }
        else if (f === "specs") m.specs = v.split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
        changed();
      };
    });
    /* step + option fields */
    app.querySelectorAll("[data-g][data-f]").forEach(function (el) {
      el.onchange = function () {
        var g = m.groups[+el.getAttribute("data-g")], f = el.getAttribute("data-f"), v = el.value;
        if (el.hasAttribute("data-o")) {
          var o = g.options[+el.getAttribute("data-o")];
          if (f === "items") o.items = textToItems(v);
          else if (f === "market") { if (v) o.markets = [v]; else delete o.markets; }
          else if (f === "spare") { o.spareParts = textToSpare(v, o.spareParts); if (!o.spareParts.length) delete o.spareParts; }
          else if (f === "price") { if (v === "") delete o.price; else o.price = +v; }
          else if (v.trim()) o[f] = v.trim(); else if (f !== "text") delete o[f];
        } else if (f === "type") {
          g.select = v.indexOf("many") === 0 ? "many" : "one"; g.min = /1$/.test(v) ? 1 : 0; g.optional = v === "one0";
          if (!g.optional) delete g.optional;
        } else if (f === "title") { if (v.trim()) g.title = v.trim(); }
        else { if (v.trim()) g[f] = v.trim(); else delete g[f]; }
        changed();
      };
    });
    function on(sel, fn) { app.querySelectorAll("[" + sel + "]").forEach(function (b) { b.onclick = function () { var p = b.getAttribute(sel).split(",").map(Number); fn(p[0], p[1]); }; }); }
    on("data-gup", function (gi) { if (move(m.groups, gi, -1)) { changed(); rerender(); } });
    on("data-gdown", function (gi) { if (move(m.groups, gi, 1)) { changed(); rerender(); } });
    on("data-gdel", function (gi) {
      var g = m.groups[gi];
      if (!confirm("Delete the step “" + g.title + "” with its " + g.options.length + " option(s)?")) return;
      m.groups.splice(gi, 1); changed("Step deleted"); rerender();
    });
    on("data-opic", function (gi, oi) { pickImage(function (k) { m.groups[gi].options[oi].image = k; changed("Picture saved"); rerender(); }); });
    app.querySelectorAll("[data-opic]").forEach(function (b) {
      b.oncontextmenu = function (e) {
        var p = b.getAttribute("data-opic").split(",").map(Number), o = m.groups[p[0]].options[p[1]];
        if (!o.image) return; e.preventDefault();
        if (confirm("Remove the picture of “" + o.text + "”?")) { delete o.image; changed("Picture removed"); rerender(); }
      };
    });
    app.querySelectorAll("[data-op][data-act]").forEach(function (b) {
      b.onclick = function () {
        var p = b.getAttribute("data-op").split(",").map(Number), o = m.groups[p[0]].options[p[1]], act = b.getAttribute("data-act");
        if (act === "down") downloadPic(o.image, m.name + " " + o.text);
        else if (act === "del") { if (confirm("Remove the picture of “" + o.text + "”?")) { delete o.image; changed("Picture removed"); rerender(); } }
        else pickImage(function (k) { o.image = k; changed("Picture saved"); rerender(); });
      };
    });
    var pd = app.querySelector("[data-pdown]");
    if (pd) pd.onclick = function () { downloadPic(c.image || m.image, m.name); };
    var pu = app.querySelector("[data-pup]");
    if (pu) pu.onclick = function () { app.querySelector("[data-ppic]").click(); };
    var pp = app.querySelector("[data-ppic]");
    if (pp) pp.onclick = function () { pickImage(function (k) { if (entryOf(m)) c.image = k; else m.image = k; changed("Picture saved"); rerender(); }); };
    var pr = app.querySelector("[data-prm]");
    if (pr) pr.onclick = function () { if (!confirm("Remove the product picture?")) return; if (c) delete c.image; delete m.image; changed("Picture removed"); rerender(); };
    on("data-oup", function (gi, oi) { if (move(m.groups[gi].options, oi, -1)) { changed(); rerender(); } });
    on("data-odown", function (gi, oi) { if (move(m.groups[gi].options, oi, 1)) { changed(); rerender(); } });
    on("data-odel", function (gi, oi) {
      var o = m.groups[gi].options[oi];
      if (!confirm("Delete the option “" + o.text + "”?")) return;
      m.groups[gi].options.splice(oi, 1);
      m.rules = (m.rules || []).filter(function (r) { return [r.if, r.a, r.b].concat(r.then || []).indexOf(o.id) < 0; });
      changed("Option deleted"); rerender();
    });
    on("data-oadd", function (gi) {
      var g = m.groups[gi];
      g.options.push({ id: uid(g.id), text: "New option", items: [] });
      changed("Option added"); rerender();
      var rows = app.querySelectorAll('input[data-g="' + gi + '"][data-f="text"]'); var last = rows[rows.length - 1]; if (last) { last.focus(); last.select(); }
    });
    document.getElementById("nsAdd").onclick = function () {
      var t = document.getElementById("nsTitle").value.trim();
      if (!t) { document.getElementById("nsTitle").focus(); return; }
      var id = slug(t); while (m.groups.some(function (g) { return g.id === id; })) id = uid(slug(t));
      m.groups.push({ id: id, title: t, select: "one", min: 1, options: [{ id: uid(id), text: "New option", items: [] }] });
      changed("Step added"); rerender();
    };

    /* rules */
    app.querySelectorAll("[data-r]").forEach(function (el) {
      el.onchange = function () {
        var r = m.rules[+el.getAttribute("data-r")], f = el.getAttribute("data-f"), v = el.value;
        var oldThen = (r.then || []).slice();
        var a = PAIR[r.type] ? r.a : r.if, b = PAIR[r.type] ? r.b : (r.then || [])[0];
        if (f === "type") { r.type = v; }
        else if (f === "a") a = v;
        else if (f === "b") b = v;
        else if (f === "message") r.message = v;
        delete r.if; delete r.then; delete r.a; delete r.b;
        if (PAIR[r.type]) { r.a = a; r.b = b; }
        else if (r.type === "requires") { var rest = oldThen.slice(1); r.if = a; r.then = (b ? [b] : []).concat(rest); }
        else r.if = a;
        changed("Rule saved"); if (f === "type") rerender();
      };
    });
    on("data-rdel", function (ri) { m.rules.splice(ri, 1); changed("Rule deleted"); rerender(); });
    document.getElementById("rAdd").onclick = function () {
      (m.rules = m.rules || []).push({ type: "excludes", a: "", b: "", message: "" });
      changed("Rule added"); rerender();
    };
  }

  /* ---------- backup & publish ---------- */
  function viewBackup() {
    var d = db();
    var h = "<h1>Administration</h1>" + tabs("backup");
    h += '<section class="group"><div class="gh"><h2>Where the products are saved</h2></div><div class="footnote" style="font-size:14px;color:var(--ink)">' +
      "<p>Right now your changes are saved in <b>" + esc(window.ConfigStore.where) + "</b>" + (d.updatedAt ? " (last change " + esc(new Date(d.updatedAt).toLocaleString("da-DK")) + ")" : "") + ". " +
      "Other people see your changes when they are <b>published</b> as a new version of the site.</p>" +
      "<p><b>To publish:</b> click <i>Download product data</i> and give the file to Claude. It becomes the new version on the TEST site, protected with the access password.</p>" +
      '<p class="muted">Later the products will be saved in the online database, and every change will be visible to everybody at once.</p></div></section>';
    h += '<div class="admbar" style="flex-wrap:wrap"><button class="btn" id="bDown">Download product data (.json)</button>' +
      '<label class="btn secondary">Restore from file…<input type="file" id="bUp" accept=".json" hidden></label>' +
      '<button class="btn secondary bad" id="bReset">Discard my changes (back to the published version)</button></div>';
    var nP = d.catalog.length, nM = d.models.length, nO = 0; d.models.forEach(function (m) { m.groups.forEach(function (g) { nO += g.options.length; }); });
    h += '<p class="lead">' + nP + " products, " + nM + " with configuration, " + nO + " options." + (d.dirty ? " There are changes that are not published yet." : " No changes since the published version.") + "</p>";
    app.innerHTML = h;
    document.getElementById("bDown").onclick = function () {
      var data = window.ConfigStore.exportData(d);
      data.exportedAt = new Date().toISOString();
      api.download(data, "configurator-products-" + new Date().toISOString().slice(0, 10) + ".json");
    };
    document.getElementById("bUp").onchange = function (e) {
      var f = e.target.files[0]; if (!f) return;
      f.text().then(function (t) {
        var x = JSON.parse(t);
        if (!x.catalog || !x.models) throw new Error("not a product data file");
        if (!confirm("Replace all products in this browser with the file “" + f.name + "”?")) return;
        d.catalog = x.catalog; d.models = x.models; if (x.pricelist) d.pricelist = x.pricelist;
        changed("Restored"); viewBackup();
      }).catch(function (err) { alert("Could not read the file: " + err.message); });
    };
    document.getElementById("bReset").onclick = function () {
      if (!confirm("Discard all changes made in this browser and go back to the published products?")) return;
      api.resetDb(); viewBackup(); flash("Back to published version");
    };
  }

  return {
    view: function (sub, id) {
      if (sub === "edit") viewEditor(id);
      else if (sub === "backup") viewBackup();
      else viewProducts();
    }
  };
};
