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

  function parse(doc, fileName) {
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
          if (!pm || priceStart < lastItem.at) {
            warnings.push({ page: page.name, text: text, reason: "Item number but no price" });
            return;
          }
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
            price: parsePrice(pm[1])
          };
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

  window.PriceListImporter = { readFile: readFile, parse: parse, slug: slug };
})();
