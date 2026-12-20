/*
 * PDF configurator: a PDF file that works as the configurator.
 *   Pages 1…n  every step with a tick box per option. Rules are inside the PDF: options that do not fit
 *              are locked and show why, a step with one possible option is chosen by itself.
 *   Last page  the summary: customer, machine, the chosen options with item numbers, notes, status.
 *              "Print summary" prints only this page.
 * The tick boxes and buttons need a viewer that runs PDF JavaScript: Adobe Acrobat Reader or Firefox.
 * Other viewers show the PDF as it was made (with the choices of the moment and their summary).
 *
 * Lessons from the spare parts portal's order list:
 *   field names only ASCII letters, digits and "_";  all JavaScript in each action (nothing runs when the
 *   file opens);  the code does not use "this" inside functions;  non-ASCII letters are written as \uXXXX;
 *   buttons are screen-only (not printed);  the code is stored once, compressed, and shared by all fields.
 *
 * Settings (Administration › PDF designer / Interactive PDF) are kept with the products: db.pdf
 */
(function () {
  "use strict";
  var A4 = [595.28, 841.89], LM = 40, RM = 555;
  var DESIGN = {
    title: "CONFIGURATOR", color: "#c8102e", font: 9.5,
    intro: "Tick the options you want. Options that do not fit are locked and show why. The last page is the summary: print it and send it.",
    footer: "", specs: true, productPic: true, optionPics: true, itemNos: true, notes: true,
    summaryTitle: "CONFIGURATION SUMMARY", gridLines: true
  };
  var FIELDS = { customer: "Customer", serial: "Machine / serial no.", date: "Date", order: "Order no.", contact: "Contact / phone" };
  var BTNS = { summary: "Summary  >", clear: "Clear all", back: "<  Configurator", update: "Update", print: "Print summary" };
  var INTER = {
    rules: true, auto: true, reasons: true, remove: true,
    fields: {}, comment: { on: true, label: "Comment" }, btn: {},
    ask: "Clear all choices?", complete: "Configuration complete", missing: "NOT COMPLETE - missing: "
  };
  Object.keys(FIELDS).forEach(function (k, i) { INTER.fields[k] = { on: i < 3, label: FIELDS[k] }; });
  Object.keys(BTNS).forEach(function (k) { INTER.btn[k] = { on: true, label: BTNS[k] }; });

  function copy(x) { return JSON.parse(JSON.stringify(x)); }
  /* settings as stored, with every missing value from the standard */
  function settings(db) {
    var p = db && db.pdf && !Array.isArray(db.pdf) ? db.pdf : {};
    function merge(std, v) {
      var o = copy(std); if (!v || typeof v !== "object") return o;
      Object.keys(o).forEach(function (k) {
        if (o[k] && typeof o[k] === "object") o[k] = merge(o[k], v[k]);
        else if (v[k] !== undefined && typeof v[k] === typeof o[k]) o[k] = v[k];
      });
      return o;
    }
    return { design: merge(DESIGN, p.design), interactive: merge(INTER, p.interactive) };
  }

  /* ===== the logic inside the PDF (old JavaScript only: it runs in Acrobat) =====
   * d: the document, C: the data, name: the field that was clicked */
  function CFGLOGIC(d, C, name) {
    var DSP = typeof display != "undefined" ? display : { visible: 0, hidden: 1, noPrint: 2 };
    function g(n) { return d.getField(n); }
    function on(k) { var f = g("o_" + k); return !!f && f.value != "Off" && f.value != "" && f.value != null; }
    function set(k, b) { var f = g("o_" + k); if (f) f.checkThisBox(0, b); }
    function put(n, v) { var f = g(n); if (f) f.value = v; }
    function chosen() { var r = []; for (var k = 0; k < C.o.length; k++) if (on(k)) r.push(k); return r; }
    function has(a, k) { for (var i = 0; i < a.length; i++) if (a[i] == k) return true; return false; }
    function variant(a) { var v = null; for (var i = 0; i < a.length; i++) if (C.o[a[i]].sv) v = C.o[a[i]].sv; return v; }
    function all(s, k, a) { for (var j = 0; j < s.length; j++) if (s[j] != k && !has(a, s[j])) return false; return true; }
    function names(s, k) { var t = []; for (var j = 0; j < s.length; j++) if (s[j] != k) t.push(C.o[s[j]].t); return t.join(" + "); }
    function why(k, a) {
      if (!C.F.rules) return "";
      var o = C.o[k], v = variant(a);
      if (o.vs && v && !has(o.vs, v)) return "only for " + o.vs.join(" / ");
      for (var i = 0; i < C.bad.length; i++) {
        var s = C.bad[i][0];
        if (has(s, k) && all(s, k, a)) return C.bad[i][1] || "not possible with " + names(s, k);
      }
      return "";
    }
    function refresh() {
      var guard = 0, changed = true, a, i, k;
      while (C.F.rules && changed && guard++ < 6) {
        changed = false; a = chosen();
        for (i = 0; i < a.length; i++) if (why(a[i], a)) { set(a[i], false); changed = true; a = chosen(); }
      }
      if (C.F.auto) {
        a = chosen();
        for (i = 0; i < C.gr.length; i++) {
          var gr = C.gr[i]; if (!gr.one || gr.opt) continue;
          var any = false, ok = [];
          for (k = gr.a; k < gr.b; k++) { if (has(a, k)) any = true; else if (!why(k, a)) ok.push(k); }
          if (!any && ok.length == 1) { set(ok[0], true); a = chosen(); }
        }
      }
      a = chosen();
      for (k = 0; k < C.o.length; k++) {
        var w = has(a, k) ? "" : why(k, a), f = g("o_" + k);
        if (f) f.readonly = w != "";
        if (C.F.reasons) put("r_" + k, w ? "Not available: " + w : "");
      }
      summary(a);
    }
    function summary(a) {
      var rows = [], map = [], notes = [], missing = [], i, k;
      for (i = 0; i < C.gr.length; i++) {
        var gr = C.gr[i], n = 0;
        for (k = gr.a; k < gr.b; k++) if (has(a, k)) { rows.push([n ? "" : gr.t, C.o[k].t, C.o[k].n]); map.push(k); n++; }
        if (gr.one && !gr.opt && n != 1) missing.push(gr.t);
        if (!gr.one && n < gr.min) missing.push(gr.t);
      }
      for (i = 0; i < C.note.length; i++) if (has(a, C.note[i][0])) notes.push(C.note[i][1]);
      for (i = 0; i < C.warn.length; i++) if (all(C.warn[i][0], -1, a)) notes.push(C.warn[i][1]);
      for (i = 0; i < C.req.length; i++) {
        var q = C.req[i], ok = false;
        if (!has(a, q[0])) continue;
        for (k = 0; k < q[1].length; k++) if (has(a, q[1][k])) ok = true;
        if (!ok) { notes.push(q[2]); missing.push("required option"); }
      }
      for (i = 0; i < C.R; i++) {
        var r = rows[i], p = "_" + (i + 1);
        put("s_g" + p, r ? r[0] : ""); put("s_t" + p, r ? r[1] : ""); put("s_n" + p, r ? r[2] : "");
        var x = g("x" + p); if (x) x.display = r ? DSP.noPrint : DSP.hidden;
      }
      if (rows.length > C.R) notes.push((rows.length - C.R) + " more line(s) do not fit on this page.");
      var v = variant(a);
      put("s_model", C.name + (v ? "  -  " + v : ""));
      put("s_notes", notes.join("\n"));
      put("s_status", missing.length ? C.miss + missing.join(", ") : C.done);
      put("s_map", map.join(","));
    }
    var k, a;
    if (name.indexOf("o_") == 0) {
      k = +name.substring(2); var gr = C.gr[C.o[k].g];
      if (on(k) && gr.one) for (var j = gr.a; j < gr.b; j++) if (j != k) set(j, false);
      refresh();
    } else if (name.indexOf("x_") == 0) {
      var m = g("s_map"), ids = m ? String(m.value).split(",") : [], row = +name.substring(2);
      if (ids[row - 1] !== undefined && ids[row - 1] !== "") set(+ids[row - 1], false);
      refresh();
    } else if (name == "b_clear") {
      if (app.alert(C.ask, 2, 2) == 4) { a = chosen(); for (k = 0; k < a.length; k++) set(a[k], false); refresh(); }
    } else if (name == "b_sum") {
      var dt = g("f_date"); if (dt && dt.value == "") dt.value = util.printd("yyyy-mm-dd", new Date());
      refresh(); d.pageNum = C.S;
    } else if (name == "b_back") d.pageNum = 0;
    else if (name == "b_print") { refresh(); d.print({ bUI: true, nStart: C.S, nEnd: C.S, bShrinkToFit: true }); }
    else refresh();
  }

  /* ===== what goes into the PDF for one product ===== */
  function plan(db, m, opts) {
    var CM = window.ConfigModules, market = opts.market, o = [], gr = [], keyOf = {};
    m.groups.forEach(function (g) {
      var list = g.options.filter(function (x) { return (!x.status || x.status === "active") && (!x.markets || !market || x.markets.indexOf(market) >= 0); });
      if (!list.length) return;
      var G = { t: g.title, one: g.select !== "many", opt: !!g.optional, min: g.min || 0, a: o.length, src: g };
      list.forEach(function (x) {
        keyOf[x.id] = o.length;
        o.push({ g: gr.length, t: x.text, n: (x.items || []).map(function (i) { return (i.qty > 1 ? i.qty + " x " : "") + i.no; }).join(" + "), sv: x.setsVariant || undefined, vs: x.variants || undefined, src: x });
      });
      G.b = o.length; gr.push(G);
    });
    var bad = [], warn = [], note = [], req = [];
    function ks(ids) { var r = []; for (var i = 0; i < ids.length; i++) { if (keyOf[ids[i]] === undefined) return null; r.push(keyOf[ids[i]]); } return r; }
    (m.rules || []).forEach(function (r) {
      var s;
      if (r.type === "excludes" && (s = ks([r.a, r.b]))) bad.push([s, r.message || ""]);
      else if (r.type === "warn" && (s = ks([r.a, r.b]))) warn.push([s, r.message || "Check this combination"]);
      else if (r.type === "note" && keyOf[r.if] !== undefined) note.push([keyOf[r.if], r.message || ""]);
      else if (r.type === "requires" && keyOf[r.if] !== undefined) {
        var t = (r.then || []).map(function (x) { return keyOf[x]; }).filter(function (x) { return x !== undefined; });
        req.push([keyOf[r.if], t, r.message || "Missing a required option"]);
      }
    });
    /* property rules: every combination they forbid, for the options of this product */
    (db.constraints || []).forEach(function (c) {
      if (c.off || !CM.complete(c)) return;
      var mods = CM.refModules(c), lists = {}, ok = true;
      mods.forEach(function (id) {
        lists[id] = [];
        m.groups.forEach(function (g) { if (g.module === id) g.options.forEach(function (x) { if (keyOf[x.id] !== undefined) lists[id].push(x); }); });
        if (!lists[id].length) ok = false;
      });
      if (!ok) return;
      CM.combos(mods, lists).forEach(function (p) {
        if (!CM.breaks(c, p)) return;
        var s = mods.map(function (id) { return keyOf[p[id].id]; });
        if (c.level === "warn") warn.push([s, c.message || "Check: " + (c.name || "rule")]);
        else bad.push([s, c.message || ""]);
      });
    });
    return { o: o, gr: gr, bad: bad.slice(0, 4000), warn: warn.slice(0, 2000), note: note, req: req, keyOf: keyOf };
  }

  /* ===== make the PDF; returns Uint8Array ===== */
  function loadLib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    return new Promise(function (ok, no) { var s = document.createElement("script"); s.src = "vendor/pdf-lib.min.js"; s.onload = function () { ok(window.PDFLib); }; s.onerror = function () { no(new Error("The PDF library could not be loaded")); }; document.head.appendChild(s); });
  }
  function hex(c) { var n = parseInt(String(c || "#000").slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }
  function ascii(s) { return s.replace(/[\u0080-\uffff]/g, function (c) { return "\\u" + ("000" + c.charCodeAt(0).toString(16)).slice(-4); }); }

  function build(db, m, opts) {
    opts = opts || {};
    var S = settings(db), DS = S.design, IN = S.interactive, P = plan(db, m, opts);
    var showNo = opts.itemNos !== false && DS.itemNos;
    return loadLib().then(function (L) {
      var rgb = L.rgb, ACC = rgb.apply(null, hex(DS.color)), INK = rgb(0.1, 0.1, 0.12), GREY = rgb(0.42, 0.44, 0.48), LINE = rgb(0.78, 0.79, 0.81);
      return L.PDFDocument.create().then(function (pdf) {
        var ctx = pdf.context, form = pdf.getForm(), images = (db.images || {});
        pdf.setTitle(m.name + " - configurator"); pdf.setProducer("Configurator"); pdf.setCreator("Configurator");
        return Promise.all([pdf.embedFont(L.StandardFonts.Helvetica), pdf.embedFont(L.StandardFonts.HelveticaBold), pdf.embedFont(L.StandardFonts.ZapfDingbats)]).then(function (F) {
          var helv = F[0], bold = F[1], zapf = F[2];
          var SUB = { "\u2264": "<=", "\u2265": ">=", "\u2192": "->", "\u2190": "<-", "\u2713": "v", "\u2717": "x", "\u2009": " ", "\u202f": " ", "\u2212": "-", "\u00a0": " " };
          function safe(s) {
            return String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").split("").map(function (ch) {
              if (SUB[ch]) return SUB[ch];
              try { helv.widthOfTextAtSize(ch, 10); return ch; } catch (e) { return "?"; }
            }).join("");
          }
          function wrap(s, font, size, w, max) {
            var words = safe(s).split(/\s+/), lines = [], cur = "";
            words.forEach(function (wd) { var t = cur ? cur + " " + wd : wd; if (font.widthOfTextAtSize(t, size) <= w || !cur) cur = t; else { lines.push(cur); cur = wd; } });
            if (cur) lines.push(cur);
            if (lines.length > max) { lines = lines.slice(0, max); var l = lines[max - 1]; while (l && font.widthOfTextAtSize(l + "...", size) > w) l = l.slice(0, -1); lines[max - 1] = l + "..."; }
            return lines.map(function (l) { while (font.widthOfTextAtSize(l, size) > w && l.length > 1) l = l.slice(0, -2) + "."; return l; });
          }
          function text(pg, s, x, y, o) { o = o || {}; var f = o.bold ? bold : helv, z = o.size || DS.font, t = safe(s); if (o.right) x -= f.widthOfTextAtSize(t, z); pg.drawText(t, { x: x, y: y, size: z, font: f, color: o.color || INK }); }

          /* the code: once, compressed; every field points to it */
          var C = { o: P.o.map(function (x) { return { g: x.g, t: x.t, n: showNo ? x.n : "", sv: x.sv, vs: x.vs }; }), gr: P.gr.map(function (g) { return { t: g.t, one: g.one, opt: g.opt, min: g.min, a: g.a, b: g.b }; }),
            bad: P.bad, warn: P.warn, note: P.note, req: P.req, name: m.name, F: { rules: IN.rules, auto: IN.auto, reasons: IN.reasons }, ask: IN.ask, done: IN.complete, miss: IN.missing, R: 0, S: 0 };
          var code = null, codeRef = null;
          function action() { return ctx.obj({ Type: "Action", S: "JavaScript", JS: codeRef }); }
          function act(f) { f.acroField.getWidgets().forEach(function (w) { w.dict.set(L.PDFName.of("A"), action()); }); }
          function flags(f, n) { f.acroField.getWidgets().forEach(function (w) { w.dict.set(L.PDFName.of("F"), L.PDFNumber.of(n)); }); }   /* 4 printed · 0 screen only · 2 hidden */
          var fields = [], buttons = [];
          function field(pg, name, x, y, w, h, o) {
            o = o || {}; var f = form.createTextField(name);
            f.addToPage(pg, { x: x, y: y, width: w, height: h, font: helv, textColor: o.color || INK, borderWidth: o.border || 0, borderColor: o.border ? GREY : undefined, backgroundColor: undefined });
            if (o.multi) f.enableMultiline(); if (o.right) f.setAlignment(L.TextAlignment.Right);
            f.setFontSize(o.size || 9); if (o.ro) f.enableReadOnly();
            flags(f, o.flag === undefined ? 4 : o.flag); fields.push(f); return f;
          }
          var made = {};
          function button(pg, name, label, x, y, w, h, font) {
            var b = made[name] || (made[name] = form.createButton(name));   /* the same button on several pages: one field */
            b.addToPage(font === zapf ? label : safe(label), pg, { x: x, y: y, width: w, height: h, font: font || helv, textColor: INK, borderColor: GREY, borderWidth: 0.8, backgroundColor: rgb(0.93, 0.94, 0.95) });
            b.setFontSize(font === zapf ? 8 : 8.5); if (buttons.indexOf(b) < 0) buttons.push(b); return b;
          }

          /* pictures used, embedded once each */
          var keys = {};
          if (DS.productPic) { var c0 = (db.catalog || []).filter(function (c) { return c.model === m.id; })[0]; var pk = (c0 && c0.image) || m.image; if (pk && images[pk]) keys[pk] = 1; P.prodPic = pk; }
          if (DS.optionPics) P.o.forEach(function (x) { if (x.src.image && images[x.src.image]) keys[x.src.image] = 1; });
          var emb = {};
          return Promise.all(Object.keys(keys).map(function (k) {
            return fetch(images[k]).then(function (r) { return r.arrayBuffer(); }).then(function (b) {
              var u = new Uint8Array(b);
              return (u[0] === 0x89 ? pdf.embedPng(b) : pdf.embedJpg(b)).then(function (im) { emb[k] = im; });
            }).catch(function () {});
          })).then(function () {
            function pic(pg, k, x, y, w, h) { var im = emb[k]; if (!im) return; var s = Math.min(w / im.width, h / im.height); pg.drawImage(im, { x: x + (w - im.width * s) / 2, y: y + (h - im.height * s) / 2, width: im.width * s, height: im.height * s }); }

            /* ---------- configurator pages ---------- */
            var pages = [], pg, y, cbs = [];
            var withPic = DS.optionPics && P.o.some(function (x) { return emb[x.src.image]; });
            var TX = withPic ? 106 : 66, NX = 382, TW = (showNo ? NX - 10 : RM) - TX;
            function newPage(first) {
              pg = pdf.addPage(A4); pages.push(pg);
              pg.drawRectangle({ x: 0, y: A4[1] - 6, width: A4[0], height: 6, color: ACC });
              text(pg, DS.title, LM, 806, { size: 9, bold: true, color: ACC });
              text(pg, m.name, LM, 786, { size: first ? 18 : 13, bold: true });
              y = first ? 770 : 768;
              if (first) {
                var picW = 0;
                if (P.prodPic && emb[P.prodPic]) { picW = 160; pic(pg, P.prodPic, RM - 150, 688, 150, 100); }
                if (DS.specs && (m.specs || []).length) wrap((m.specs || []).join("   |   "), helv, 8.5, RM - LM - picW, 3).forEach(function (l) { text(pg, l, LM, y, { size: 8.5, color: GREY }); y -= 11; });
                y -= 4;
                if (DS.intro) wrap(DS.intro, helv, 8.5, RM - LM - picW, 4).forEach(function (l) { text(pg, l, LM, y, { size: 8.5 }); y -= 11; });
                y = Math.min(y - 8, picW ? 678 : y - 8);
              } else y -= 6;
              text(pg, "Option", TX, y, { size: 8, bold: true }); if (showNo) text(pg, "Item number", NX, y, { size: 8, bold: true });
              pg.drawLine({ start: { x: LM, y: y - 4 }, end: { x: RM, y: y - 4 }, thickness: 0.8, color: INK });
              y -= 20;
            }
            newPage(true);
            P.gr.forEach(function (G, gi) {
              var rowsH = 0; for (var k = G.a; k < G.b; k++) rowsH += rowH(P.o[k]);
              if (y - 18 - Math.min(rowsH, rowH(P.o[G.a]) * 2) < 60) newPage(false);
              var kind = G.one ? (G.opt ? "choose one (optional)" : "choose one") : (G.min ? "one or more" : "any (optional)"), head = (gi + 1) + ". " + G.t;
              text(pg, head, LM, y, { size: 10.5, bold: true });
              text(pg, "-  " + kind, LM + 6 + bold.widthOfTextAtSize(safe(head), 10.5), y, { size: 8, color: GREY });
              y -= 16;
              for (k = G.a; k < G.b; k++) {
                var x = P.o[k], h = rowH(x);
                if (y - h < 50) { newPage(false); text(pg, head + " (continued)", LM, y, { size: 10.5, bold: true }); y -= 16; }
                var top = y + 9, lines = wrap(x.t, helv, DS.font, TW, 2);
                var cb = form.createCheckBox("o_" + k);
                cb.addToPage(pg, { x: 47, y: top - 11, width: 11, height: 11, borderWidth: 1, borderColor: INK, textColor: INK, backgroundColor: undefined });
                flags(cb, 4); cbs.push(cb);
                if (withPic && emb[x.src.image]) pic(pg, x.src.image, 64, top - 30, 36, 28);
                lines.forEach(function (l, i) { text(pg, l, TX, top - 8 - i * (DS.font + 2)); });
                var ly = top - 8 - lines.length * (DS.font + 2);
                if (showNo && x.n) wrap(x.n, helv, 8, RM - NX, 2).forEach(function (l, i) { text(pg, l, NX, top - 8 - i * 10, { size: 8, color: GREY }); });
                if (DS.notes && x.src.note) { text(pg, wrap(x.src.note, helv, 7.5, TW, 1)[0], TX, ly + 1, { size: 7.5, color: GREY }); ly -= 9; }
                if (IN.reasons) field(pg, "r_" + k, TX - 2, ly - 1, TW, 10, { size: 7, ro: true, color: ACC });
                if (DS.gridLines) pg.drawLine({ start: { x: 64, y: y - h + 6 }, end: { x: RM, y: y - h + 6 }, thickness: 0.25, color: LINE });
                y -= h;
              }
              y -= 6;
            });
            function rowH(x) {
              var n = wrap(x.t, helv, DS.font, TW, 2).length, h = 8 + n * (DS.font + 2) + (IN.reasons ? 9 : 0) + (DS.notes && x.src.note ? 9 : 0);
              return Math.max(h, withPic && emb[x.src.image] ? 34 : 22);
            }
            pages.forEach(function (p, i) {
              text(p, (DS.footer ? DS.footer + "   ·   " : "") + "Page " + (i + 1) + " of " + (pages.length + 1), LM, 26, { size: 7, color: GREY });
              if (IN.btn.clear.on) button(p, "b_clear", IN.btn.clear.label, 372, 800, 86, 20);
              if (IN.btn.summary.on) button(p, "b_sum", IN.btn.summary.label, 465, 800, 90, 20);
            });

            /* ---------- summary (last page) ---------- */
            var sp = pdf.addPage(A4); C.S = pages.length;
            sp.drawRectangle({ x: 0, y: A4[1] - 6, width: A4[0], height: 6, color: ACC });
            text(sp, DS.summaryTitle, LM, 770, { size: 16, bold: true });
            var fy = 744;
            Object.keys(FIELDS).forEach(function (k) {
              var f = IN.fields[k]; if (!f.on) return;
              text(sp, f.label, LM, fy + 3, { size: 9, bold: true });
              sp.drawLine({ start: { x: 150, y: fy }, end: { x: RM, y: fy }, thickness: 0.5, color: INK });
              field(sp, "f_" + k, 150, fy + 1, RM - 150, 14, { size: 10 });
              fy -= 21;
            });
            text(sp, "Model", LM, fy + 3, { size: 9, bold: true });
            field(sp, "s_model", 150, fy, RM - 150, 14, { size: 10, ro: true });
            var ty = fy - 26, CL = { g: [LM, 108], t: [150, showNo ? 238 : 380], n: [392, 140] };
            text(sp, "Step", CL.g[0] + 2, ty, { size: 8.5, bold: true }); text(sp, "Option", CL.t[0] + 2, ty, { size: 8.5, bold: true });
            if (showNo) text(sp, "Item number", CL.n[0] + 2, ty, { size: 8.5, bold: true });
            sp.drawLine({ start: { x: LM, y: ty - 5 }, end: { x: RM - 18, y: ty - 5 }, thickness: 0.8, color: INK });
            var RH = 15, bottomNeed = 40 + 56 + 20 + (IN.comment.on ? 70 : 0) + 10;
            C.R = Math.max(5, Math.floor((ty - 5 - bottomNeed) / RH));
            for (var r = 1; r <= C.R; r++) {
              var ry = ty - 5 - r * RH;
              sp.drawLine({ start: { x: LM, y: ry }, end: { x: RM - 18, y: ry }, thickness: 0.25, color: LINE });
              field(sp, "s_g_" + r, CL.g[0], ry + 1, CL.g[1], RH - 2, { size: 7.5, ro: true });
              field(sp, "s_t_" + r, CL.t[0], ry + 1, CL.t[1], RH - 2, { size: 7.5, ro: true });
              if (showNo) field(sp, "s_n_" + r, CL.n[0], ry + 1, CL.n[1], RH - 2, { size: 7.5, ro: true });
              else field(sp, "s_n_" + r, 0, 0, 1, 1, { ro: true, flag: 2 });
            }
            var tb = ty - 5 - C.R * RH;
            sp.drawLine({ start: { x: LM, y: tb }, end: { x: RM - 18, y: tb }, thickness: 0.8, color: INK });
            text(sp, "Notes", LM, tb - 18, { size: 9, bold: true });
            field(sp, "s_notes", LM, tb - 70, RM - LM, 48, { size: 8.5, ro: true, multi: true });
            field(sp, "s_status", LM, tb - 88, RM - LM, 14, { size: 9.5, ro: true });
            if (IN.comment.on) { text(sp, IN.comment.label, LM, tb - 106, { size: 9, bold: true }); field(sp, "f_comment", LM, tb - 160, RM - LM, 50, { size: 9, multi: true, border: 0.5 }); }
            text(sp, (DS.footer ? DS.footer + "   ·   " : "") + m.name + "  -  " + DS.summaryTitle.toLowerCase() + "   ·   Page " + (pages.length + 1) + " of " + (pages.length + 1), LM, 26, { size: 7, color: GREY });
            field(sp, "s_map", LM, 8, 100, 10, { size: 6, ro: true, flag: 2 });
            if (IN.btn.back.on) button(sp, "b_back", IN.btn.back.label, LM, 800, 96, 20);
            if (IN.btn.update.on) button(sp, "b_upd", IN.btn.update.label, 300, 800, 62, 20);
            if (IN.btn.clear.on) button(sp, "b_clear", IN.btn.clear.label, 368, 800, 70, 20);
            if (IN.btn.print.on) button(sp, "b_print", IN.btn.print.label, 444, 800, 111, 20);

            /* ---------- run the same logic once now: the PDF opens with the right state ---------- */
            var values = {}, D = { visible: 0, hidden: 1, noPrint: 2 };
            function fake(n) {
              if (!values[n]) values[n] = { value: "", readonly: false, display: D.hidden, checkThisBox: function (i, b) { this.value = b ? "Yes" : "Off"; } };
              return values[n];
            }
            P.o.forEach(function (x, k) { fake("o_" + k).value = (opts.chosen || []).indexOf(x.src.id) >= 0 ? "Yes" : "Off"; });
            for (r = 1; r <= C.R; r++) fake("x_" + r);
            ["s_model", "s_notes", "s_status", "s_map"].forEach(fake);
            for (var k2 = 0; k2 < P.o.length; k2++) fake("r_" + k2);
            for (r = 1; r <= C.R; r++) ["s_g_", "s_t_", "s_n_"].forEach(function (p) { fake(p + r); });
            CFGLOGIC({ getField: function (n) { return values[n] || null; } }, C, "init");
            P.result = values;

            code = "var C=" + ascii(JSON.stringify(C)) + ";\n" + ascii(CFGLOGIC.toString()) + "\nCFGLOGIC(this, C, event.target.name);";
            codeRef = ctx.register(ctx.flateStream(code));
            cbs.forEach(function (cb, k) { var v = values["o_" + k]; if (v.value === "Yes") cb.check(); else cb.uncheck(); if (v.readonly) cb.enableReadOnly(); act(cb); });
            Object.keys(values).forEach(function (n) {
              if (/^(o|x)_/.test(n)) return;
              try { form.getTextField(n).setText(safe(values[n].value)); } catch (e) {}
            });
            buttons.forEach(function (b) { act(b); flags(b, 0); });
            /* the date is filled in when the summary button is clicked; with the PDF made today it starts with today */
            try { if (IN.fields.date.on) form.getTextField("f_date").setText(new Date().toISOString().slice(0, 10)); } catch (e) {}
            /* what the person already wrote on the web page (customer, order no. …) */
            Object.keys(opts.fields || {}).forEach(function (k) { var v = opts.fields[k]; if (!v) return; try { form.getTextField("f_" + k).setText(safe(v)); } catch (e) {} });
            form.updateFieldAppearances(helv);
            /* remove buttons on the summary lines (ZapfDingbats, after the Helvetica pass) */
            for (r = 1; r <= C.R; r++) {
              var by = ty - 5 - r * RH;
              if (!IN.remove) continue;
              var xb = button(sp, "x_" + r, "\u2716", RM - 14, by + 2, 13, RH - 4, zapf);
              xb.updateAppearances(zapf); act(xb); flags(xb, values["x_" + r].display === D.noPrint ? 0 : 2);
            }
            form.acroForm.dict.set(L.PDFName.of("NeedAppearances"), L.PDFBool.False);
            return pdf.save({ updateFieldAppearances: false }).then(function (bytes) {
              build.last = { pages: pages.length + 1, fields: form.getFields().length, options: P.o.length, rules: P.bad.length, code: code.length, result: values, C: C };
              return bytes;
            });
          });
        });
      });
    });
  }

  function download(db, m, opts) {
    return build(db, m, opts).then(function (bytes) {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      a.download = window.PriceListImporter.slug(m.name) + "-configurator.pdf";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
      return bytes;
    });
  }

  /* draw pages of a PDF in canvases (pdf.js); which: list of 0-based page numbers or null = all */
  function render(bytes, box, which, width) {
    return import("./vendor/pdf.min.mjs").then(function (pdfjs) {
      pdfjs.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.mjs";
      return pdfjs.getDocument({ data: bytes.slice(0) }).promise;
    }).then(function (doc) {
      var list = which ? which.map(function (i) { return i < 0 ? doc.numPages + i : i; }).filter(function (i) { return i >= 0 && i < doc.numPages; }) : Array.apply(null, Array(doc.numPages)).map(function (_, i) { return i; });
      return list.reduce(function (p, i) {
        return p.then(function (out) {
          return doc.getPage(i + 1).then(function (page) {
            var dpr = Math.min(2, window.devicePixelRatio || 1), v0 = page.getViewport({ scale: 1 }), s = width / v0.width, v = page.getViewport({ scale: s * dpr });
            var cv = document.createElement("canvas"); cv.width = v.width; cv.height = v.height; cv.style.width = width + "px"; cv.title = "Page " + (i + 1) + " of " + doc.numPages;
            return page.render({ canvasContext: cv.getContext("2d"), viewport: v }).promise.then(function () { out.push(cv); return out; });
          });
        });
      }, Promise.resolve([])).then(function (cvs) { box.replaceChildren.apply(box, cvs); return doc.numPages; });
    });
  }

  window.ConfigPdf = { build: build, download: download, render: render, settings: settings, plan: plan, logic: CFGLOGIC, DESIGN: DESIGN, INTER: INTER, FIELDS: FIELDS, BTNS: BTNS };
})();

/* ===== Administration pages: PDF configurator, PDF designer, Interactive PDF ===== */
window.ConfigPdfUI = function (H) {
  "use strict";
  var esc = H.esc, app = H.app, P = window.ConfigPdf, ui = { model: null, market: null, now: true };
  function $(id) { return document.getElementById(id); }
  function db() { return H.db(); }
  function models() { return db().models.filter(function (m) { return m.groups.length; }); }
  function pickModel() { var l = models(); return l.filter(function (m) { return m.id === ui.model; })[0] || l[0]; }
  function markets() { return (window.CONFIG_DATA && window.CONFIG_DATA.markets) || []; }
  function chosenOf(m) {
    try { var st = JSON.parse(localStorage.getItem("configurator-state-v1")) || {}, s = (st.configs || {})[m.id] || {}, out = []; Object.keys(s).forEach(function (k) { out = out.concat(s[k]); }); return out; } catch (e) { return []; }
  }
  function opts(m) { return { market: ui.market || (markets()[0] || {}).id, chosen: ui.now ? chosenOf(m) : [] }; }
  function head(title, icon, lead) {
    return '<div class="phead"><h1><span class="ic">' + icon + "</span>" + title + '</h1></div><div class="savedline"><span id="saved" class="saved"></span></div><p class="lead">' + lead + "</p>";
  }
  function pickers(m) {
    return '<div class="bar">Product <select id="pdfM">' + models().map(function (x) { return '<option value="' + esc(x.id) + '"' + (x === m ? " selected" : "") + ">" + esc(x.name) + "</option>"; }).join("") + "</select>" +
      (markets().length ? ' Market <select id="pdfK">' + markets().map(function (k) { return '<option value="' + esc(k.id) + '"' + (k.id === opts(m).market ? " selected" : "") + ">" + esc(k.label) + "</option>"; }).join("") + "</select>" : "") +
      '<label style="display:flex;gap:5px;align-items:center"><input type="checkbox" id="pdfNow"' + (ui.now ? " checked" : "") + "> Start with the choices made in the configurator</label></div>";
  }
  function wirePickers(again) {
    $("pdfM").onchange = function () { ui.model = $("pdfM").value; again(); };
    if ($("pdfK")) $("pdfK").onchange = function () { ui.market = $("pdfK").value; again(); };
    $("pdfNow").onchange = function () { ui.now = $("pdfNow").checked; again(); };
  }
  var WARN = '<p class="pwarn">The tick boxes, rules and buttons work in <b>Adobe Acrobat Reader</b> (free) and <b>Firefox</b>. Chrome, Edge and phones show the PDF as it was made and can print it, but do not run the rules.</p>';

  /* ---------- PDF configurator: make, see and download ---------- */
  function viewMake() {
    var m = pickModel();
    if (!m) { app.innerHTML = head("PDF configurator", "📄", "") + '<div class="empty">No product with steps yet.</div>'; return; }
    app.innerHTML = head("PDF configurator", "📄", "A PDF that <b>works as the configurator</b>: tick the options on the first pages, the rules lock what does not fit, and the <b>last page is the summary</b> to print or send. The look is set in <a href=\"#/admin/pdfdesign\">PDF designer</a>, the fields and buttons in <a href=\"#/admin/pdfinteractive\">Interactive PDF</a>.") +
      WARN + pickers(m) + '<div class="admbar"><button class="btn" id="pdfGo">⬇ Download PDF</button><button class="btn secondary" id="pdfOpen">Open in a new tab</button><span id="pdfInfo" class="muted" style="align-self:center;font-size:13px"></span></div>' +
      '<div class="pdfpages" id="pdfPrev"><p class="muted">Making the PDF …</p></div>';
    wirePickers(viewMake);
    var bytes = null;
    P.build(db(), m, opts(m)).then(function (b) {
      bytes = b; var L = P.build.last;
      $("pdfInfo").textContent = L.pages + " pages · " + L.options + " options · " + L.fields + " fields · " + L.rules + " forbidden combinations · " + (b.length / 1024).toFixed(0) + " KB";
      return P.render(b, $("pdfPrev"), null, 380);
    }).catch(function (e) { $("pdfPrev").innerHTML = '<div class="notes">The PDF could not be made: ' + esc(e.message) + "</div>"; });
    $("pdfGo").onclick = function () { P.download(db(), m, opts(m)).catch(function (e) { alert(e.message); }); };
    $("pdfOpen").onclick = function () { if (bytes) window.open(URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })), "_blank"); };
  }

  /* settings form helpers: path in db.pdf.<part> */
  function form(part, rows, again) {
    var S = P.settings(db())[part];
    function get(p) { return p.split(".").reduce(function (o, k) { return o && o[k]; }, S); }
    var h = rows.map(function (r) {
      if (r.h) return "<h3>" + esc(r.h) + "</h3>" + (r.p ? '<p class="muted small">' + r.p + "</p>" : "");
      var v = get(r.k), tip = r.tip ? ' title="' + esc(r.tip) + '"' : "";
      if (r.t === "chk") return '<label class="pck"' + tip + '><input type="checkbox" data-k="' + r.k + '"' + (v ? " checked" : "") + "> " + esc(r.l) + "</label>";
      if (r.t === "row") return '<div class="prow"><input type="checkbox" data-k="' + r.k + '.on"' + (get(r.k + ".on") ? " checked" : "") + '><input data-k="' + r.k + '.label" value="' + esc(get(r.k + ".label")) + '">' + (r.l ? '<span class="muted small">' + esc(r.l) + "</span>" : "") + "</div>";
      if (r.t === "area") return '<label class="pin"' + tip + "><span>" + esc(r.l) + '</span><textarea rows="3" data-k="' + r.k + '">' + esc(v) + "</textarea></label>";
      return '<label class="pin"' + tip + "><span>" + esc(r.l) + '</span><input data-k="' + r.k + '"' + (r.t === "num" ? ' type="number" step="0.5" min="7" max="12" data-n' : r.t === "color" ? ' type="color"' : "") + ' value="' + esc(v) + '"></label>';
    }).join("");
    return { html: h, wire: function (box, after) {
      box.oninput = box.onchange = function (e) {
        var t = e.target, p = t.getAttribute("data-k"); if (!p) return;
        if (e.type === "input" && t.type === "checkbox") return;
        var d = db(), cur = P.settings(d); var o = cur[part], ks = p.split("."), last = ks.pop();
        ks.reduce(function (x, k) { return x[k]; }, o)[last] = t.type === "checkbox" ? t.checked : t.hasAttribute("data-n") ? +t.value : t.value;
        d.pdf = { design: cur.design, interactive: cur.interactive };
        if (e.type === "change") H.changed(part === "design" ? "PDF design saved" : "Interactive PDF saved");
        after();
      };
    } };
  }
  function settingsPage(part, title, icon, lead, rows, which) {
    var m = pickModel();
    if (!m) { app.innerHTML = head(title, icon, lead) + '<div class="empty">No product with steps yet.</div>'; return; }
    var F = form(part, rows);
    app.innerHTML = head(title, icon, lead) + pickers(m) +
      '<div class="admbar"><button class="btn secondary" id="pdfStd" title="Everything back to the standard">↺ Standard</button><a class="btn secondary" href="#/admin/pdf">📄 Make the PDF</a><span id="pdfInfo" class="muted" style="align-self:center;font-size:13px"></span></div>' +
      '<div class="pgrid"><div class="pform" id="pdfForm">' + F.html + '</div><div><div class="muted small">Preview (' + esc(m.name) + ") · the boxes and buttons work in Acrobat Reader and Firefox</div><div class=\"pdfpages\" id=\"pdfPrev\"></div></div></div>";
    wirePickers(function () { settingsPage(part, title, icon, lead, rows, which); });
    var job = 0, t = null;
    function paint() {
      var k = ++job;
      P.build(db(), m, opts(m)).then(function (b) { if (k !== job) return; $("pdfInfo").textContent = P.build.last.pages + " pages"; return P.render(b, $("pdfPrev"), which, 360); })
        .catch(function (e) { $("pdfPrev").innerHTML = '<div class="notes">' + esc(e.message) + "</div>"; });
    }
    F.wire($("pdfForm"), function () { clearTimeout(t); t = setTimeout(paint, 450); });
    $("pdfStd").onclick = function () {
      if (!confirm("Put all " + (part === "design" ? "design" : "interactive") + " settings back to the standard?")) return;
      var cur = P.settings(db()); cur[part] = JSON.parse(JSON.stringify(part === "design" ? P.DESIGN : P.INTER)); db().pdf = cur;
      H.changed("Back to standard"); settingsPage(part, title, icon, lead, rows, which);
    };
    paint();
  }
  function viewDesign() {
    settingsPage("design", "PDF designer", "🎨", "How the PDF configurator looks. Every change is saved at once and shown on the right.", [
      { h: "Page" },
      { k: "title", l: "Small title at the top" }, { k: "color", l: "Colour", t: "color" }, { k: "font", l: "Text size of the options", t: "num" },
      { k: "intro", l: "Text under the product name", t: "area" }, { k: "footer", l: "Footer (left, every page)", tip: "For example the date of the price list. No company name needed." },
      { h: "What is shown" },
      { k: "specs", t: "chk", l: "Key facts under the name" }, { k: "productPic", t: "chk", l: "Product picture on the first page" },
      { k: "optionPics", t: "chk", l: "Small picture beside every option that has one" }, { k: "itemNos", t: "chk", l: "Item numbers (only in PDFs made by Administrator and Sales)" },
      { k: "notes", t: "chk", l: "Note under the option" }, { k: "gridLines", t: "chk", l: "Thin line between the options" },
      { h: "Summary page" }, { k: "summaryTitle", l: "Title of the summary" }
    ], [0, -1]);
  }
  function viewInteractive() {
    var rows = [
      { h: "Rules in the PDF", p: "The same rules as on the web page: not together, needs, warnings, notes, variants and the property constraints." },
      { k: "rules", t: "chk", l: "Lock the options that do not fit" }, { k: "reasons", t: "chk", l: "Show why an option is locked (small red text)" },
      { k: "auto", t: "chk", l: "Choose by itself when a step has only one possible option" },
      { h: "Fields on the summary page", p: "Filled in by the customer or the seller. The date is filled in by itself." }
    ];
    Object.keys(P.FIELDS).forEach(function (k) { rows.push({ t: "row", k: "fields." + k }); });
    rows.push({ t: "row", k: "comment", l: "box for a comment" });
    rows.push({ h: "Buttons", p: "Only on the screen: they are not printed." });
    var what = { summary: "configurator pages → to the summary", clear: "takes all choices away (asks first)", back: "summary → first page", update: "fills the summary again", print: "prints only the summary page" };
    Object.keys(P.BTNS).forEach(function (k) { rows.push({ t: "row", k: "btn." + k, l: what[k] }); });
    rows.push({ k: "remove", t: "chk", l: "✖ on every summary line to take the option away" });
    rows.push({ h: "Texts" }, { k: "ask", l: "Clear all asks" }, { k: "complete", l: "Status when complete" }, { k: "missing", l: "Status when something is missing" });
    settingsPage("interactive", "Interactive PDF", "🖱", "What can be clicked and filled in, in the PDF configurator. " + WARN.replace(/<\/?p[^>]*>/g, ""), rows, [-1, 0]);
  }

  return {
    view: function (sub) {
      if (sub === "pdf") viewMake(); else if (sub === "pdfdesign") viewDesign(); else if (sub === "pdfinteractive") viewInteractive(); else return false;
      return true;
    }
  };
};
