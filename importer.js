/*
 * Price list importer: reads a price list as PDF, Excel (.xlsx/.xls), CSV or a
 * previously exported .json, and turns it into configurator models.
 *
 * Both PDF and Excel are first turned into "rows of cells", then one parser reads
 * the rows the way a person reads the price list:
 *   "K110 XE(SC)"                     -> a new product (model)
 *   short text lines under the title  -> product specs
 *   "Vælg bremsesystem"               -> a new step (group)
 *   header row with "Varenr" / "Pris" -> table header (label = sub title)
 *   text + item numbers + price       -> an option
 *   "* ..."                           -> footnote of the step
 * Lines with item numbers but no price are reported as warnings.
 */
(function () {
  "use strict";

  var RE_ITEM = /(?:(\d+)\s*[x×]\s*)?(?<![\d.,])(\d{9,10})(?![\d.,])/g;
  var RE_PRICE_END = /(?:^|\s)(\d{1,3}(?:[. ]\d{3})+|\d{3,7})(?:,(?:\d{1,2}|-+))?\s*(?:kr\.?|DKK|EUR|€|,-)?\s*$/i;
  var RE_HEADER = /\b(varenr\.?|varenummer|item\s*no\.?|part\s*no\.?|art\.?\s*nr\.?)(?=\s|$)/i;
  var RE_CHOOSE = /^(v[æa]lg|choose|select|w[äa]hlen)\s+(.+)$/i;
  var RE_MODEL = /^[A-ZÆØÅ]{1,4}[\s-]?\d{1,4}[A-Za-z0-9 ()\/+.\-]*$/;
  var RE_NOT_EU = /s[æa]lges\s+ikke\s+i\s+eu|not\s+(sold|available)\s+in\s+(the\s+)?eu/i;
  var RE_MANY = /skiver|tilbeh[øo]r|ekstra|udstyr|extra|accessor|option/i;

  function slug(s) {
    return String(s).toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "x";
  }
  function clean(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  function cap(s) { s = clean(s); return s.charAt(0).toUpperCase() + s.slice(1); }
  function parsePrice(s) { return Number(String(s).replace(/[. ]/g, "")); }

  /* ---------- file -> rows ---------- */

  function readFile(file, onProgress) {
    var name = file.name.toLowerCase();
    return file.arrayBuffer().then(function (buf) {
      if (/\.pdf$/.test(name)) return pdfRows(buf, onProgress);
      if (/\.json$/.test(name)) return { json: JSON.parse(new TextDecoder().decode(buf)) };
      if (/\.(xlsx|xlsm|xls|csv|ods)$/.test(name)) return excelRows(buf);
      throw new Error("Unsupported file type. Use PDF, Excel (.xlsx/.xls), CSV or a .json exported from the configurator.");
    });
  }

  function loadScript(src) {
    return new Promise(function (ok, fail) {
      var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = function () { fail(new Error("Could not load " + src)); };
      document.head.appendChild(s);
    });
  }

  function excelRows(buf) {
    var ready = window.XLSX ? Promise.resolve() : loadScript("vendor/xlsx.full.min.js");
    return ready.then(function () {
      var wb = window.XLSX.read(buf, { type: "array" });
      return {
        pages: wb.SheetNames.map(function (sn) {
          var rows = window.XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: false, defval: "" });
          return {
            name: sn,
            raw: rows.map(function (r) { return r.map(clean); }),
            rows: rows.map(function (r) { return r.map(clean).filter(function (c) { return c !== ""; }); })
              .filter(function (r) { return r.length; })
          };
        })
      };
    });
  }

  function pdfRows(buf, onProgress) {
    return import("./vendor/pdf.min.mjs").then(function (pdfjs) {
      pdfjs.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.mjs";
      return pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
    }).then(function (pdf) {
      var pages = [], n = pdf.numPages, chain = Promise.resolve();
      for (var i = 1; i <= n; i++) (function (i) {
        chain = chain.then(function () { return pdf.getPage(i); }).then(function (page) {
          return page.getTextContent();
        }).then(function (tc) {
          pages.push({ name: "Page " + i, rows: textToRows(tc.items) });
          if (onProgress) onProgress(i, n);
        });
      })(i);
      return chain.then(function () { return { pages: pages }; });
    });
  }

  /* Group PDF text pieces into rows (same y) and cells (big x gaps). */
  function textToRows(items) {
    var pieces = items.filter(function (it) { return it.str && it.str.trim(); }).map(function (it) {
      var h = Math.abs(it.transform[3]) || it.height || 8;
      return { s: it.str, x: it.transform[4], y: it.transform[5], w: it.width || it.str.length * h * 0.5, h: h };
    });
    pieces.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
    var rows = [];
    pieces.forEach(function (p) {
      var row = rows.length && rows[rows.length - 1];
      if (row && Math.abs(row.y - p.y) <= Math.max(2, p.h * 0.35)) row.p.push(p);
      else rows.push({ y: p.y, p: [p] });
    });
    return rows.map(function (r) {
      r.p.sort(function (a, b) { return a.x - b.x; });
      var cells = [], cur = null, end = 0;
      r.p.forEach(function (p) {
        var gap = p.x - end;
        if (!cur || gap > Math.max(6, p.h * 0.9)) { cur = { t: p.s }; cells.push(cur); }
        else cur.t += (gap > p.h * 0.15 ? " " : "") + p.s;
        end = p.x + p.w;
      });
      return cells.map(function (c) { return clean(c.t); }).filter(Boolean);
    }).filter(function (r) { return r.length; });
  }

  /* ---------- rows -> models ---------- */

  /* ---------- Excel template: one row per option ----------
   * Columns (any order, header row anywhere): Product | Series | Key facts | Step | Step type |
   * Option | Price list text | Item numbers | Market | Note | Spare parts | Price
   * An empty Product / Step cell means "same as the row above". */
  var COLS = {
    product: /^(product|produkt|model|maskine)$/i, series: /^(series|serie)$/i, facts: /^(key facts|specs|fakta|data)$/i,
    step: /^(step|trin|v[æa]lg|group)$/i, type: /^(step type|type|valg)$/i, option: /^(option|option text|tekst|text)$/i,
    textDa: /^(price list text|prisliste ?tekst|dansk tekst)$/i, items: /^(item numbers?|varenr\.?|varenumre?|part numbers?)$/i,
    market: /^(market|marked)$/i, note: /^(note|bem[æa]rkning)$/i, spare: /^(spare parts|reservedele|drawing)$/i, price: /^(price|pris)$/i
  };
  function findHeader(raw) {
    for (var r = 0; r < Math.min(raw.length, 30); r++) {
      var map = {};
      raw[r].forEach(function (c, i) { Object.keys(COLS).forEach(function (k) { if (map[k] === undefined && COLS[k].test(clean(c).replace(/\s*\(.*\)$/, ""))) map[k] = i; }); });
      if (map.product !== undefined && map.option !== undefined) return { row: r, map: map };
    }
    return null;
  }
  function stepType(t) {
    t = String(t || "").toLowerCase();
    if (/many|flere|several|multi/.test(t)) return /optional|valgfri/.test(t) ? { select: "many", min: 0 } : { select: "many", min: 1 };
    return /optional|valgfri/.test(t) ? { select: "one", min: 0, optional: true } : { select: "one", min: 1 };
  }
  function parseTable(doc) {
    var models = [], warnings = [], byName = {};
    doc.pages.forEach(function (page) {
      if (!page.raw) return;
      var hd = findHeader(page.raw); if (!hd) return;
      var M = hd.map, cur = {}, model = null, group = null;
      function cell(row, k) { return M[k] === undefined ? "" : clean(row[M[k]]); }
      page.raw.slice(hd.row + 1).forEach(function (row, ri) {
        if (!row.some(function (c) { return clean(c); })) return;
        var pName = cell(row, "product") || cur.product, sName = cell(row, "step") || (pName === cur.product ? cur.step : "");
        if (!pName) { warnings.push({ page: page.name, text: row.join(" | "), reason: "No product name" }); return; }
        if (pName !== cur.product || !model) {
          model = byName[pName];
          if (!model) {
            model = byName[pName] = { id: slug(pName), name: pName, series: cell(row, "series") || (pName.match(/^[A-ZÆØÅ]+/) || ["?"])[0], specs: [], groups: [], rules: [], imported: true };
            models.push(model);
          }
          group = null;
        }
        if (cell(row, "series")) model.series = cell(row, "series");
        if (cell(row, "facts")) cell(row, "facts").split(/\s*[;\n]\s*/).forEach(function (f) { if (f && model.specs.indexOf(f) < 0) model.specs.push(f); });
        if (!sName) sName = "Base machine";
        if (!group || group.title !== sName) {
          group = model.groups.filter(function (g) { return g.title === sName; })[0];
          if (!group) {
            var id = slug(sName), n = 2; while (model.groups.some(function (g) { return g.id === id; })) id = slug(sName) + "-" + n++;
            group = Object.assign({ id: id, title: sName, options: [] }, stepType(cell(row, "type")));
            model.groups.push(group);
          }
        }
        if (cell(row, "type")) Object.assign(group, stepType(cell(row, "type")));
        cur = { product: pName, step: sName };
        var text = cell(row, "option");
        if (!text) { if (cell(row, "items")) warnings.push({ page: page.name, text: row.join(" | "), reason: "Item numbers but no option text" }); return; }
        var o = { id: group.id + "-" + (group.options.length + 1), text: text, items: [] };
        if (cell(row, "textDa")) o.textDa = cell(row, "textDa");
        cell(row, "items").split(/[+,;]/).forEach(function (p) {
          p = p.trim(); if (!p) return;
          var m = p.match(/^(\d+)\s*[x×]\s*(\S+)$/i); o.items.push(m ? { no: m[2], qty: +m[1] } : { no: p, qty: 1 });
        });
        var mk = cell(row, "market").toLowerCase();
        if (/outside|uden for|non|ikke/.test(mk)) o.markets = ["NON_EU"]; else if (/^eu/.test(mk)) o.markets = ["EU"];
        if (cell(row, "note")) o.note = cell(row, "note");
        if (cell(row, "spare")) o.spareParts = cell(row, "spare").split(",").map(function (p) {
          var m = p.trim().match(/^(\S+)(?:\s*p\.?\s*(\d+))?$/i) || [null, p.trim()]; return { drawing: m[1], page: m[2] ? +m[2] : undefined };
        });
        if (cell(row, "price")) { var pr = parsePrice(cell(row, "price").replace(/,\d{1,2}$/, "")); if (pr) o.price = pr; }
        group.options.push(o);
      });
    });
    models.forEach(function (m) { m.groups = m.groups.filter(function (g) { return g.options.length; }); });
    return models.length ? { models: models.filter(function (m) { return m.groups.length; }), warnings: warnings, table: true } : null;
  }

  function parse(doc, fileName) {
    var t = parseTable(doc);
    if (t) return t;
    var models = [], warnings = [], model = null, group = null, lastChoose = null;
    var fallbackName = clean(String(fileName || "Price list").replace(/\.[^.]+$/, "").replace(/[_]+/g, " "));

    function newModel(name) {
      model = { id: slug(name), name: name, series: (name.match(/^[A-ZÆØÅ]+/) || ["?"])[0], specs: [], groups: [], rules: [], imported: true };
      models.push(model); group = null; lastChoose = null;
    }
    function newGroup(title, titleDa, many, min) {
      if (!model) newModel(fallbackName);
      var id = slug(title), n = 2;
      while (model.groups.some(function (g) { return g.id === id; })) id = slug(title) + "-" + n++;
      group = { id: id, title: title, titleDa: titleDa, select: many ? "many" : "one", min: min, options: [] };
      if (!many && min === 0) group.optional = true;
      model.groups.push(group);
      return group;
    }

    doc.pages.forEach(function (page) {
      page.rows.forEach(function (cells) {
        var text = clean(cells.join("  "));
        if (!text) return;
        var items = [], m;
        RE_ITEM.lastIndex = 0;
        while ((m = RE_ITEM.exec(text))) items.push({ no: m[2], qty: m[1] ? +m[1] : 1, at: m.index });

        /* 1. table header: "<label>  Varenr.  ...  Pris" */
        var hm = RE_HEADER.exec(text);
        if (hm && !items.length) {
          var label = clean(text.slice(0, hm.index));
          if (!model && label && RE_MODEL.test(label)) newModel(label);
          if (lastChoose && lastChoose.options.length === 0) {
            if (label) lastChoose.sub = label;
          } else if (model && model.groups.length === 0) {
            newGroup("Base machine", label || model.name, false, 1);
          } else if (label && (!group || group.options.length)) {
            newGroup(cap(label), label, true, 0);
          }
          lastChoose = null;
          return;
        }

        /* 2. product title */
        if (!items.length && text.length <= 40 && RE_MODEL.test(text) && !RE_PRICE_END.test(text)) {
          if (!model || model.name !== text) newModel(text);
          return;
        }

        /* 3. "Vælg ..." step */
        var cm = RE_CHOOSE.exec(text);
        if (cm && !items.length) {
          var rest = clean(cm[2]);
          var many = RE_MANY.test(rest);
          lastChoose = newGroup(cap(rest), text, many, 1);
          return;
        }

        /* 4. footnote */
        if (/^\*/.test(text) && group) { group.footnote = clean(text.replace(/^\*+/, "")); return; }

        /* 5. option line */
        if (items.length) {
          var pm = RE_PRICE_END.exec(text);
          var priceStart = pm ? text.length - pm[0].length : -1;
          var lastItem = items[items.length - 1];
          if (pm && priceStart < lastItem.at) pm = null;   /* the "price" was part of an item number */
          var desc = clean(text.slice(0, items[0].at).replace(/[+&]\s*$/, ""));
          if (!desc) { warnings.push({ page: page.name, text: text, reason: "Price line without text" }); return; }
          if (!group) {
            if (!model) newModel(fallbackName);
            newGroup("Base machine", model.name, false, 1);
          }
          lastChoose = null;
          var opt = {
            id: group.id + "-" + (group.options.length + 1),
            text: desc, textDa: desc,
            items: items.map(function (it) { return { no: it.no, qty: it.qty }; }),
          };
          if (pm) opt.price = parsePrice(pm[1]);
          if (RE_NOT_EU.test(text)) { opt.markets = ["NON_EU"]; opt.note = "Not sold in the EU"; }
          group.options.push(opt);
          return;
        }

        /* 6. specs under the product title */
        if (model && model.groups.length === 0 && text.length <= 120 && model.specs.length < 10) {
          model.specs.push(text);
        }
      });
    });

    /* drop empty groups / models */
    models.forEach(function (md) { md.groups = md.groups.filter(function (g) { return g.options.length; }); });
    models = models.filter(function (md) { return md.groups.length; });
    /* unique model ids */
    var seen = {};
    models.forEach(function (md) { var id = md.id, n = 2; while (seen[id]) id = md.id + "-" + n++; md.id = id; seen[id] = 1; });
    return { models: models, warnings: warnings };
  }

  /* Excel file in the same format, made from the current products (edit in Excel, upload again). */
  function downloadTemplate(models, fileName) {
    var ready = window.XLSX ? Promise.resolve() : loadScript("vendor/xlsx.full.min.js");
    return ready.then(function () {
      var X = window.XLSX;
      var HEAD = ["Product", "Series", "Key facts", "Step", "Step type", "Option", "Price list text", "Item numbers", "Market", "Note", "Spare parts", "Price"];
      var rows = [HEAD];
      function typeOf(g) { return g.select === "many" ? (g.min ? "many" : "many optional") : (g.optional ? "one optional" : "one"); }
      models.forEach(function (m) {
        m.groups.forEach(function (g, gi) {
          g.options.forEach(function (o, oi) {
            var first = gi === 0 && oi === 0;
            rows.push([
              first ? m.name : "", first ? (m.series || "") : "", first ? (m.specs || []).join("; ") : "",
              oi === 0 ? g.title : "", oi === 0 ? typeOf(g) : "",
              o.text, o.textDa || "",
              (o.items || []).map(function (it) { return (it.qty > 1 ? it.qty + " x " : "") + it.no; }).join(" + "),
              o.markets ? (o.markets[0] === "NON_EU" ? "Outside EU" : "EU") : "",
              o.note || "",
              (o.spareParts || []).map(function (sp) { return sp.drawing + (sp.page ? " p." + sp.page : ""); }).join(", "),
              ""
            ]);
          });
        });
      });
      if (rows.length === 1) rows.push(["NEW MACHINE X1", "X", "Working width 12 m; Hopper 3,000 L", "Base machine", "one", "X1 basic version", "", "400000001", "", "", "", ""]);
      var help = [
        ["Configurator – product list"], [""],
        ["One row per option. Empty Product / Step = same as the row above. Upload in Administration › Upload price list."], [""],
        ["Columns", "What to write", "Example"],
        ["Product", "Name of the machine (first row of the product).", "K110 XE(SC)"],
        ["Series", "Product series (front page filter).", "K"],
        ["Key facts", "Short facts under the name, separated by ;", "Lime up to 30 m; ISOBUS controller"],
        ["Step", "The step the customer goes through.", "Brake system"],
        ["Step type", "one · one optional · many · many optional", "one"],
        ["Option", "Text the customer sees. Required.", "Air brakes incl. handbrake"],
        ["Price list text", "Original price list text (shown to Sales).", "Luftbremser inkl. håndbremse"],
        ["Item numbers", "Joined with +, quantity with x.", "401000207 + 2 x 1010033495"],
        ["Market", "Empty = all · Outside EU · EU", "Outside EU"],
        ["Note", "Short note under the option.", "Not sold in the EU"],
        ["Spare parts", "Drawing number with page.", "1010011160 p.22"],
        ["Price", "Leave empty in the demo.", ""], [""],
        ["Rules (needs / not together with) are kept in the configurator: add them in Administration › Products › Edit after uploading."]
      ];
      var wb = X.utils.book_new(), ws = X.utils.aoa_to_sheet(rows), wh = X.utils.aoa_to_sheet(help);
      ws["!cols"] = [16, 7, 34, 30, 13, 60, 60, 30, 11, 30, 18, 9].map(function (w) { return { wch: w }; });
      ws["!autofilter"] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length - 1, c: HEAD.length - 1 } }) };
      wh["!cols"] = [{ wch: 18 }, { wch: 70 }, { wch: 34 }];
      X.utils.book_append_sheet(wb, wh, "Instructions");
      X.utils.book_append_sheet(wb, ws, "Products");
      X.writeFile(wb, fileName || "configurator-products.xlsx");
    });
  }

  window.PriceListImporter = { readFile: readFile, parse: parse, slug: slug, downloadTemplate: downloadTemplate };
})();
