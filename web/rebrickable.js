// Rebrickable API v3 client and inventory helpers.
// Mirrors BrickCatalog.swiftpm/Rebrickable.swift so the two apps behave the same.
// Plain script (no modules) so index.html works when opened straight from disk.

var Rebrickable = (function () {
  var BASE = "https://rebrickable.com/api/v3/lego/";

  function RebrickableError(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }

  // "6080" -> "6080-1", " 10497-1 " -> "10497-1". Returns null for empty or odd input.
  function normalizeSetNumber(input) {
    var s = String(input || "").trim().replace(/\s+/g, "");
    if (!s || !/^[A-Za-z0-9._-]+$/.test(s)) return null;
    return s.indexOf("-") >= 0 ? s : s + "-1";
  }

  function sleep(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  }

  // The key goes in the query string instead of an Authorization header.
  // Rebrickable accepts both, and a plain GET avoids a browser preflight request.
  function withKey(url, key) {
    var u = new URL(url);
    u.searchParams.set("key", key);
    return u.toString();
  }

  async function get(url, apiKey, notFoundMessage, fetchImpl) {
    var key = String(apiKey || "").trim();
    if (!key) throw RebrickableError("missingKey", "Add your Rebrickable API key in Settings first.");
    var doFetch = fetchImpl || fetch.bind(window);
    for (var attempt = 0; ; attempt++) {
      var res;
      try {
        res = await doFetch(withKey(url, key), { headers: { Accept: "application/json" } });
      } catch (err) {
        throw RebrickableError("network",
          "Couldn't reach Rebrickable. Check the internet connection. (" + (err && err.message || err) + ")");
      }
      if (res.ok) {
        try {
          return await res.json();
        } catch (err) {
          throw RebrickableError("unreadable", "Rebrickable sent something the app couldn't read.");
        }
      }
      if (res.status === 401 || res.status === 403)
        throw RebrickableError("badKey", "Rebrickable didn't accept the API key. Check it in Settings.");
      if (res.status === 404)
        throw RebrickableError("notFound", notFoundMessage);
      if (res.status === 429) {
        // Rebrickable allows about one request a second. Wait and retry a couple of times.
        if (attempt < 2) { await sleep((attempt + 1) * 2000); continue; }
        throw RebrickableError("throttled", "Rebrickable is asking us to slow down. Wait a minute and try again.");
      }
      throw RebrickableError("server", "Rebrickable answered with an error (" + res.status + "). Try again later.");
    }
  }

  function setNotFound(setNumber) {
    return "Rebrickable has no set " + setNumber + ". Check the number on the box; some sets end in -2 or -3.";
  }

  // GET /lego/parts/{part_num}/
  async function getPart(partNumber, apiKey, fetchImpl) {
    var url = BASE + "parts/" + encodeURIComponent(partNumber) + "/";
    var j = await get(url, apiKey,
      "Rebrickable has no part " + partNumber + ". The number is stamped on the part, often under a stud or inside.", fetchImpl);
    return { partNumber: j.part_num, name: j.name, imageURL: j.part_img_url || "" };
  }

  // GET /lego/parts/?part_nums= : names and pictures for many parts at once.
  // Returns { <number, lower case>: { partNumber, name, imageURL } }, without the ones it doesn't know.
  async function getParts(numbers, apiKey, fetchImpl) {
    var out = {};
    for (var i = 0; i < numbers.length; i += 100) {
      var next = BASE + "parts/?page_size=1000&part_nums=" + encodeURIComponent(numbers.slice(i, i + 100).join(","));
      for (var pages = 0; next && pages < 10; pages++) {
        var j = await get(next, apiKey, "Rebrickable has none of these parts.", fetchImpl);
        j.results.forEach(function (p) {
          out[p.part_num.toLowerCase()] = { partNumber: p.part_num, name: p.name, imageURL: p.part_img_url || "" };
        });
        next = j.next;
      }
    }
    return out;
  }

  // An element number (on LEGO's parts lists and bags, like 300121) means one part in one color.
  // They're 6 to 8 digits; a few part numbers are too, so callers try the other if one isn't found.
  function looksLikeElement(number) { return /^\d{6,8}$/.test(String(number).trim()); }
  // GET /lego/elements/{element_id}/
  async function getElement(elementID, apiKey, fetchImpl) {
    var url = BASE + "elements/" + encodeURIComponent(String(elementID).trim()) + "/";
    var j = await get(url, apiKey, "Rebrickable has no element " + elementID + ".", fetchImpl);
    return { partNumber: j.part.part_num, name: j.part.name, imageURL: j.element_img_url || j.part.part_img_url || "",
      color: { id: j.color.id, name: j.color.name, rgb: j.color.rgb || "", isTrans: !!j.color.is_trans } };
  }

  // GET /lego/parts/?search= : one page of parts whose name or number matches the words.
  // Pass the previous answer's next to get the following page. colorID: only parts that come in that color.
  // Returns { parts, count, next }.
  async function searchParts(query, apiKey, next, colorID, fetchImpl) {
    var url = next || BASE + "parts/?page_size=100&search=" + encodeURIComponent(query) + (colorID >= 0 ? "&color_id=" + colorID : "");
    var j = await get(url, apiKey, "Rebrickable has no more parts for this search.", fetchImpl);
    var parts = j.results.map(function (p) {
      return { partNumber: p.part_num, name: p.name, imageURL: p.part_img_url || "" };
    });
    return { parts: rankParts(parts, query), count: j.count || parts.length, next: j.next || null };
  }

  // The exact number first, then plain parts, then printed ones (there can be hundreds of
  // prints of one brick). Otherwise keeps Rebrickable's order.
  function rankParts(parts, query) {
    var q = String(query || "").trim().toLowerCase();
    var rank = function (p) {
      if (p.partNumber.toLowerCase() === q) return 0;
      return /\d[a-z]?(pr|pat|pb|px|ps|p)\d+/i.test(p.partNumber) || /\bprint(ed)?\b/i.test(p.name) ? 2 : 1;
    };
    return parts.map(function (p, i) { return { p: p, r: rank(p), i: i }; })
      .sort(function (a, b) { return a.r - b.r || a.i - b.i; })
      .map(function (x) { return x.p; });
  }

  // GET /lego/parts/{part_num}/colors/{color_id}/ : the picture of a part in one color.
  // Not found means Rebrickable has no record of the part in that color.
  async function getPartColorImage(partNumber, colorID, apiKey, fetchImpl) {
    var url = BASE + "parts/" + encodeURIComponent(partNumber) + "/colors/" + encodeURIComponent(colorID) + "/";
    var j = await get(url, apiKey, "Rebrickable has no picture of part " + partNumber + " in that color.", fetchImpl);
    return j.part_img_url || "";
  }

  // GET /lego/parts/{part_num}/colors/ : every color Rebrickable knows the part in,
  // each with its picture. Returns [{ colorID, imageURL, sets, elements }], the most used color first.
  // sets: how many sets have it. elements: LEGO's own numbers for the part in that color, often none or several.
  async function getPartColors(partNumber, apiKey, fetchImpl) {
    var next = BASE + "parts/" + encodeURIComponent(partNumber) + "/colors/?page_size=1000";
    var out = [];
    for (var pages = 0; next && pages < 10; pages++) {
      var page = await get(next, apiKey, "Rebrickable has no part " + partNumber + ".", fetchImpl);
      page.results.forEach(function (r) { out.push({ colorID: r.color_id, imageURL: r.part_img_url || "", sets: r.num_sets || 0, elements: r.elements || [] }); });
      next = page.next;
    }
    return out.sort(function (a, b) { return b.sets - a.sets; });
  }

  // GET /lego/themes/, every page: [{ id, parentID, name }]. About 480 themes, many nested
  // (for example "Police" under "City").
  async function getThemes(apiKey, fetchImpl) {
    var next = BASE + "themes/?page_size=1000";
    var themes = [];
    for (var pages = 0; next && pages < 10; pages++) {
      var page = await get(next, apiKey, "Rebrickable's theme list wasn't found.", fetchImpl);
      page.results.forEach(function (t) { themes.push({ id: t.id, parentID: t.parent_id || null, name: t.name }); });
      next = page.next;
    }
    return themes;
  }

  // GET /lego/colors/, every page. About 270 colors.
  async function getColors(apiKey, fetchImpl) {
    var next = BASE + "colors/?page_size=1000";
    var colors = [];
    for (var pages = 0; next && pages < 10; pages++) {
      var page = await get(next, apiKey, "Rebrickable's color list wasn't found.", fetchImpl);
      page.results.forEach(function (c) {
        if (c.id >= 0) colors.push({ id: c.id, name: c.name, rgb: c.rgb || "", isTrans: !!c.is_trans });
      });
      next = page.next;
    }
    return colors;
  }

  // GET /lego/sets/{set_num}/
  async function getSet(setNumber, apiKey, fetchImpl) {
    var url = BASE + "sets/" + encodeURIComponent(setNumber) + "/";
    var j = await get(url, apiKey, setNotFound(setNumber), fetchImpl);
    return {
      setNumber: j.set_num,
      name: j.name,
      year: j.year,
      themeID: j.theme_id,
      numParts: j.num_parts,
      imageURL: j.set_img_url || ""
    };
  }

  // GET /lego/sets/{set_num}/parts/, following every page. Minifigure parts included.
  async function getSetParts(setNumber, apiKey, fetchImpl) {
    var next = BASE + "sets/" + encodeURIComponent(setNumber) + "/parts/?page_size=1000&inc_minifig_parts=1";
    var rows = [];
    for (var pages = 0; next && pages < 50; pages++) {
      var page = await get(next, apiKey, setNotFound(setNumber), fetchImpl);
      for (var i = 0; i < page.results.length; i++) {
        var r = page.results[i];
        rows.push({
          partNumber: r.part.part_num,
          partName: r.part.name,
          imageURL: r.part.part_img_url || "",
          colorID: r.color.id,
          colorName: r.color.name,
          colorRGB: r.color.rgb || "",
          quantity: r.quantity,
          isSpare: !!r.is_spare
        });
      }
      next = page.next;
    }
    return rows;
  }

  // Adds together rows for the same part and color (Rebrickable can list one
  // in the set, again inside a minifigure, again as a spare). Keeps Rebrickable's order.
  function consolidate(rows, includeSpares) {
    var lines = [];
    var index = {};
    rows.forEach(function (r) {
      if (r.isSpare && !includeSpares) return;
      var k = r.partNumber + "|" + r.colorID;
      if (k in index) {
        lines[index[k]].quantity += r.quantity;
      } else {
        index[k] = lines.length;
        lines.push({
          partNumber: r.partNumber, partName: r.partName,
          colorID: r.colorID, colorName: r.colorName, colorRGB: r.colorRGB,
          imageURL: r.imageURL, quantity: r.quantity
        });
      }
    });
    return lines;
  }

  // ---- Parts files ----
  var ANY_COLOR = 9999; // Rebrickable's own number for "any color"
  // Splits CSV text into rows of cells. Handles quotes, and tabs or semicolons instead of commas.
  function readCSV(text) {
    text = String(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    var first = text.split("\n")[0];
    var by = ["\t", ";", ","].sort(function (a, b) { return first.split(b).length - first.split(a).length; })[0];
    var rows = [[""]], quoted = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i], row = rows[rows.length - 1];
      if (quoted) {
        if (ch !== '"') row[row.length - 1] += ch;
        else if (text[i + 1] === '"') { row[row.length - 1] += '"'; i++; }
        else quoted = false;
      } else if (ch === '"' && !row[row.length - 1].trim()) { quoted = true; row[row.length - 1] = ""; }
      else if (ch === by) row.push("");
      else if (ch === "\n") rows.push([""]);
      else row[row.length - 1] += ch;
    }
    return rows.map(function (r) { return r.map(function (c) { return c.trim(); }); });
  }
  // The rows of a parts list, and which column is which (-1 for one it doesn't have).
  function partsTable(text) {
    if (/^\s*</.test(text)) throw RebrickableError("format", "This is an XML file, not a CSV one. On Rebrickable, choose the CSV export for the parts list.");
    var rows = readCSV(text), head = rows[0].map(function (c) { return c.toLowerCase().replace(/[^a-z]/g, ""); });
    var column = function (names) { return names.reduce(function (at, n) { return at >= 0 ? at : head.indexOf(n); }, -1); };
    var t = { rows: rows, start: 1,
      part: column(["part", "partnum", "partnumber", "partno", "blitemno", "itemno"]),
      element: column(["element", "elementid", "elementnumber", "elementno"]),
      color: column(["colorname", "colourname", "color", "colorid", "colour", "colourid"]),
      qty: column(["quantity", "qty", "count"]), spare: column(["isspare", "spare"]),
      name: column(["name", "partname", "description"]), unsure: column(["unsure", "check", "notes", "note"]) };
    if (t.part < 0 && t.element < 0 && t.color < 0 && t.qty < 0 && rows[0].length >= 3 && /^\d+$/.test(rows[0][2])) { t.part = 0; t.color = 1; t.qty = 2; t.start = 0; }
    return t;
  }
  function isAnyColor(c) { return !c || c === "-1" || +c === ANY_COLOR || /any color/i.test(c); }
  // Reads a parts list with the columns Part, Color and Quantity, the way Rebrickable exports it. A color is
  // Rebrickable's number or its name; empty means any. Returns { lines, bad: [{ row, text, why }], spares }.
  function parsePartsFile(text, colors) {
    var t = partsTable(text), rows = t.rows, part = t.part, color = t.color, qty = t.qty, spare = t.spare, start = t.start;
    if (part < 0 || color < 0 || qty < 0)
      throw RebrickableError("format", "The file needs a first row that names the columns: Part, Color and Quantity.");
    var out = { lines: [], bad: [], spares: 0 }, found = [];
    rows.slice(start).forEach(function (r, i) {
      if (!r.join("")) return;
      var bad = function (why) { out.bad.push({ row: i + start + 1, text: r.join(", "), why: why }); };
      var n = /^\d+$/.test(r[qty] || "") ? parseInt(r[qty], 10) : 0, c = r[color] || "";
      if (!r[part]) return bad("no part number");
      if (!(n > 0 && n <= 100000)) return bad("no quantity");
      if (spare >= 0 && /^(true|t|yes|1)$/i.test(r[spare] || "")) { out.spares += n; return; }
      var match = /^-?\d+$/.test(c) ? colors.find(function (x) { return x.id === +c; })
        : colors.find(function (x) { return x.name.toLowerCase() === c.toLowerCase(); });
      var any = isAnyColor(c);
      if (!match && !any) return bad("Rebrickable has no color “" + c + "”");
      found.push({ partNumber: r[part], partName: "Part " + r[part], imageURL: "", quantity: n, isSpare: false,
        colorID: any ? -1 : match.id, colorName: any ? "Unknown" : match.name, colorRGB: any ? "" : match.rgb });
    });
    out.lines = consolidate(found, false);
    return out;
  }
  // Reads a list of pieces to log: a file, or text copied from Claude. Unlike parsePartsFile it keeps every row, so
  // the ones with a mistake can be fixed. Also takes an Element column (a part and its color in one number), the
  // name the pieces were given (Name) and what to check (Unsure).
  // Returns { rows: [{ partNumber, element, quantity, colorID, colorName, colorRGB, badColor, said, unsure }], skipped: [text] }.
  function parsePieces(text, colors) {
    text = String(text).replace(/\r\n?/g, "\n");
    var fence = /```[^\n]*\n([\s\S]*?)```/.exec(text);
    if (fence) text = fence[1];
    // Words before the list, like "Here's what I found:"
    var lines = text.split("\n"), top = lines.findIndex(function (l) { return /[,;\t]/.test(l) && /\b(part|element)/i.test(l) && /\b(quantity|qty|count)\b/i.test(l); });
    var t = partsTable((top > 0 ? lines.slice(top) : lines).join("\n").trim());
    if (t.qty < 0 || (t.part < 0 && t.element < 0))
      throw RebrickableError("format", "The list needs a first row that names the columns: Part, Color and Quantity.");
    var plain = function (s) { return s.toLowerCase().replace(/grey/g, "gray").replace(/[^a-z0-9]/g, ""); };
    var out = { rows: [], skipped: [] }, cell = function (r, i) { return i >= 0 && r[i] || ""; };
    t.rows.slice(t.start).forEach(function (r) {
      if (!r.join("")) return;
      if (r.filter(Boolean).length === 1) { out.skipped.push(r.join("")); return; } // a line of text, not a row
      var c = cell(r, t.color), n = cell(r, t.qty), any = isAnyColor(c);
      var match = any ? null : colors.find(function (x) { return /^\d+$/.test(c) ? x.id === +c : plain(x.name) === plain(c); });
      out.rows.push({ partNumber: cell(r, t.part), element: cell(r, t.element), quantity: /^\d+$/.test(n) ? Math.min(100000, +n) : 0,
        colorID: match ? match.id : -1, colorName: match ? match.name : "Unknown", colorRGB: match ? match.rgb : "",
        badColor: any || match ? "" : c, said: cell(r, t.name), unsure: /^(no|false|0|sure|ok)$/i.test(cell(r, t.unsure)) ? "" : cell(r, t.unsure) });
    });
    return out;
  }
  // The other way: rows for a file Rebrickable can import. lines: { partNumber, colorID, quantity }.
  function writePartsFile(lines) {
    return "Part,Color,Quantity\n" + lines.map(function (l) {
      var n = /[",\n]/.test(l.partNumber) ? '"' + l.partNumber.replace(/"/g, '""') + '"' : l.partNumber;
      return n + "," + (l.colorID === -1 ? ANY_COLOR : l.colorID) + "," + l.quantity;
    }).join("\n") + "\n";
  }

  return {
    getParts: getParts,
    parsePartsFile: parsePartsFile,
    parsePieces: parsePieces,
    pause: 1000, // between requests when asking about many parts, one by one
    writePartsFile: writePartsFile,
    ANY_COLOR: ANY_COLOR,
    normalizeSetNumber: normalizeSetNumber,
    getSet: getSet,
    getPart: getPart,
    looksLikeElement: looksLikeElement,
    getElement: getElement,
    searchParts: searchParts,
    getPartColorImage: getPartColorImage,
    getPartColors: getPartColors,
    getThemes: getThemes,
    getColors: getColors,
    getSetParts: getSetParts,
    consolidate: consolidate
  };
})();
