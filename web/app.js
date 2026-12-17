// Brick Catalog web app: screens and interaction.
// Views: #parts, #sets, #set-<id>, #locations, #settings.
{
  var main = document.getElementById("main");
  var dialog = document.getElementById("dialog");
  var dialogBody = document.getElementById("dialog-body");
  var toastEl = document.getElementById("toast");

  var PAGE = 200; // rows drawn at a time in long lists

  var partsState = { q: "", locationID: "", source: "", shown: PAGE };
  var lookup = { number: "", phase: "idle", set: null, rows: [], error: "", includeSpares: false, locationID: "" };

  // ---------- helpers ----------
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function num(n) { return Number(n || 0).toLocaleString(); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function on(el, ev, fn) { if (el) el.addEventListener(ev, fn); }

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { toastEl.classList.remove("show"); }, 3500);
  }
  Store.onError = toast;

  function img(url, cls) {
    if (!url) return '<div class="' + cls + ' empty" aria-hidden="true">no pic</div>';
    return '<img class="' + cls + '" loading="lazy" alt="" src="' + esc(url) + '" onerror="this.style.visibility=\'hidden\'">';
  }
  function swatch(rgb) {
    return /^#?[0-9a-f]{6}$/i.test(rgb || "")
      ? '<span class="swatch" style="background:#' + esc(rgb.replace("#", "")) + '"></span>' : "";
  }
  function locationOptions(selectedID, extra) {
    var opts = (extra || '<option value="">No location</option>');
    return opts + Store.data.locations.slice().sort(byName).map(function (l) {
      return '<option value="' + esc(l.id) + '"' + (l.id === selectedID ? " selected" : "") + ">" + esc(l.name) + "</option>";
    }).join("");
  }
  function byName(a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); }
  function totalQty(list) { return list.reduce(function (s, h) { return s + h.quantity; }, 0); }

  function openDialog(html, bind) {
    dialogBody.innerHTML = html;
    if (bind) bind(dialogBody);
    if (!dialog.open) dialog.showModal();
    var first = $("input, select, textarea, button.primary", dialogBody);
    if (first) first.focus();
  }
  function closeDialog() { if (dialog.open) dialog.close(); }
  on(dialog, "click", function (e) { if (e.target === dialog) closeDialog(); });

  // ---------- routing ----------
  function route() {
    var hash = location.hash.replace(/^#/, "") || "parts";
    var view = hash.indexOf("set-") === 0 ? "sets" : hash;
    $all("#tabs a").forEach(function (a) {
      if (a.dataset.view === view) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    if (hash.indexOf("set-") === 0) return renderSetDetail(hash.slice(4));
    switch (hash) {
      case "sets": return renderSets();
      case "locations": return renderLocations();
      case "settings": return renderSettings();
      default: return renderParts();
    }
  }
  window.addEventListener("hashchange", function () { route(); main.focus({ preventScroll: true }); window.scrollTo(0, 0); });

  // ---------- Parts ----------
  function filteredHoldings() {
    var q = partsState.q.trim().toLowerCase();
    return Store.data.holdings.filter(function (h) {
      if (partsState.locationID === "none" && h.locationID) return false;
      if (partsState.locationID && partsState.locationID !== "none" && h.locationID !== partsState.locationID) return false;
      if (partsState.source && h.source !== partsState.source) return false;
      if (!q) return true;
      return h.partName.toLowerCase().indexOf(q) >= 0 || h.partNumber.toLowerCase().indexOf(q) >= 0 ||
        h.colorName.toLowerCase().indexOf(q) >= 0;
    }).sort(function (a, b) { return a.addedAt < b.addedAt ? 1 : a.addedAt > b.addedAt ? -1 : 0; });
  }

  function holdingRow(h) {
    var loc = Store.location(h.locationID);
    return '<li class="row" tabindex="0" data-id="' + esc(h.id) + '">' +
      img(h.imageURL, "thumb") +
      '<div><div class="name">' + esc(h.partName) + '</div><div class="meta">' +
      "<span>" + swatch(h.colorRGB) + esc(h.partNumber) + " · " + esc(h.colorName) + "</span>" +
      (loc ? '<span class="tag">' + esc(loc.name) + "</span>" : "") +
      (h.source !== "loose" ? '<span class="tag">Set ' + esc(h.source) + "</span>" : "") +
      "</div></div>" +
      '<div class="qty">' + (h.isEstimate ? "~" : "") + num(h.quantity) + "</div></li>";
  }

  function renderParts() {
    var all = Store.data.holdings;
    if (!all.length) {
      main.innerHTML = '<div class="empty-state"><h1>No parts yet</h1>' +
        "<p>Add parts one at a time, or add a whole set by its number and get every part at once.</p>" +
        '<p class="bar" style="justify-content:center"><button class="primary" id="add-part">Add a part</button>' +
        '<a class="btn" href="#sets" style="text-decoration:none">Add a set</a></p></div>';
      on($("#add-part"), "click", function () { editHolding(null); });
      return;
    }
    main.innerHTML =
      '<div class="head-row"><h1 id="parts-title"></h1><button class="primary" id="add-part">Add part</button></div>' +
      '<div class="bar">' +
      '<label class="grow">Search<input id="q" type="search" placeholder="Name, number, or color" value="' + esc(partsState.q) + '"></label>' +
      '<label>Location<select id="loc-filter">' +
      locationOptions(partsState.locationID, '<option value="">All locations</option><option value="none"' +
        (partsState.locationID === "none" ? " selected" : "") + ">No location</option>") +
      "</select></label>" +
      (partsState.source ? '<button id="clear-source">Only set ' + esc(partsState.source) + " ✕</button>" : "") +
      "</div>" +
      '<ul class="list" id="parts-list"></ul><div id="parts-more"></div>';
    on($("#add-part"), "click", function () { editHolding(null); });
    on($("#q"), "input", function (e) { partsState.q = e.target.value; partsState.shown = PAGE; drawPartsList(); });
    on($("#loc-filter"), "change", function (e) { partsState.locationID = e.target.value; partsState.shown = PAGE; drawPartsList(); });
    on($("#clear-source"), "click", function () { partsState.source = ""; renderParts(); });
    drawPartsList();
  }

  function drawPartsList() {
    var list = filteredHoldings();
    var filtering = partsState.q || partsState.locationID || partsState.source;
    $("#parts-title").textContent = filtering
      ? num(totalQty(list)) + " of " + num(totalQty(Store.data.holdings)) + " parts"
      : num(totalQty(list)) + " parts";
    var ul = $("#parts-list");
    ul.innerHTML = list.length
      ? list.slice(0, partsState.shown).map(holdingRow).join("")
      : '<li class="empty-state">Nothing matches.</li>';
    bindRows(ul, function (id) { editHolding(id); });
    var more = $("#parts-more");
    more.innerHTML = list.length > partsState.shown
      ? '<button class="more" id="show-more">Show more (' + num(list.length - partsState.shown) + " left)</button>" : "";
    on($("#show-more"), "click", function () { partsState.shown += PAGE; drawPartsList(); });
  }

  function bindRows(root, fn) {
    $all(".row", root).forEach(function (r) {
      on(r, "click", function () { fn(r.dataset.id); });
      on(r, "keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(r.dataset.id); } });
    });
  }

  // ---------- Colors (Rebrickable's list, cached in this browser) ----------
  var colorsPromise = null;
  function loadColors() {
    var cached = Store.getSetting("colors", null);
    var fromHoldings = function (list) {
      // Colors already in the collection fill in when Rebrickable's list isn't available.
      var seen = {};
      list.forEach(function (c) { seen[c.id] = true; });
      Store.data.holdings.forEach(function (h) {
        if (h.colorID >= 0 && !seen[h.colorID]) {
          seen[h.colorID] = true;
          list.push({ id: h.colorID, name: h.colorName, rgb: h.colorRGB });
        }
      });
      return list;
    };
    if (cached && cached.length) return Promise.resolve(fromHoldings(cached.slice()));
    var key = Store.getSetting("apiKey", "");
    if (!key) return Promise.resolve(fromHoldings([]));
    if (!colorsPromise) {
      colorsPromise = Rebrickable.getColors(key).then(function (c) {
        Store.setSetting("colors", c);
        return c;
      }).catch(function () { colorsPromise = null; return []; });
    }
    return colorsPromise.then(function (c) { return fromHoldings(c.slice()); });
  }
  function findColor(colors, name) {
    var n = String(name || "").trim().toLowerCase();
    if (!n) return null;
    return colors.find(function (c) { return c.name.toLowerCase() === n; }) || null;
  }

  function editHolding(id) {
    var h = id ? Store.data.holdings.find(function (x) { return x.id === id; }) : null;
    var v = h || { partNumber: "", partName: "", colorName: "", colorID: -1, colorRGB: "", imageURL: "", quantity: 1,
      isEstimate: false, locationID: "", notes: "", source: "loose" };
    var colors = [];
    var imageURL = v.imageURL;
    var autoName = null;           // the name we filled in, so we only replace our own text
    var lastLooked = v.partNumber.trim().toLowerCase();
    var timer = null;

    openDialog(
      '<h2>' + (h ? esc(h.partName) : "Add part") + "</h2>" +
      '<img id="f-img" alt="" style="max-height:140px;max-width:100%;object-fit:contain;background:#fff;border-radius:8px;justify-self:start"' +
        (imageURL ? ' src="' + esc(imageURL) + '"' : " hidden") + ">" +
      '<form id="part-form" class="grid2">' +
      '<label>Part number<input id="f-number" value="' + esc(v.partNumber) + '" placeholder="for example 3001" autocomplete="off" spellcheck="false"></label>' +
      '<label><span>Color <span id="f-swatch"></span></span><input id="f-color" list="color-list" autocomplete="off" value="' +
        esc(v.colorName === "Unknown" ? "" : v.colorName) + '" placeholder="Pick from the list"></label>' +
      '<datalist id="color-list"></datalist>' +
      '<p class="muted small" id="f-color-hint" style="grid-column:1/-1;margin:0"></p>' +
      '<p class="muted small" id="f-status" role="status" style="grid-column:1/-1;margin:0">' +
        (h ? "" : "Type the part number and the name and picture fill in.") + "</p>" +
      '<label style="grid-column:1/-1">Name<input id="f-name" value="' + esc(v.partName) + '" placeholder="for example Brick 2 x 4"></label>' +
      '<label>Quantity<input id="f-qty" type="number" min="0" max="100000" inputmode="numeric" value="' + esc(v.quantity) + '"></label>' +
      '<label>Stored in<select id="f-loc">' + locationOptions(v.locationID) + "</select></label>" +
      '<label class="check" style="grid-column:1/-1"><input id="f-est" type="checkbox"' + (v.isEstimate ? " checked" : "") + "> Rough estimate (“about 400”)</label>" +
      '<label style="grid-column:1/-1">Notes<textarea id="f-notes">' + esc(v.notes) + "</textarea></label>" +
      (h && h.source !== "loose" ? '<p class="muted small" style="grid-column:1/-1;margin:0">From set ' + esc(h.source) + "</p>" : "") +
      '<p class="error" id="f-error" style="grid-column:1/-1;margin:0" hidden></p>' +
      '<div class="actions" style="grid-column:1/-1">' +
      (h ? '<button type="button" class="danger" id="f-delete" style="margin-right:auto">Delete</button>' : "") +
      '<button type="button" id="f-cancel">Cancel</button><button class="primary" type="submit">Save</button></div></form>',
      function (root) {
        var numberEl = $("#f-number", root), nameEl = $("#f-name", root), colorEl = $("#f-color", root);
        var statusEl = $("#f-status", root), imgEl = $("#f-img", root);

        function status(msg, isError) { statusEl.textContent = msg; statusEl.className = isError ? "error small" : "muted small"; }
        function showImage(url) {
          imageURL = url || "";
          if (imageURL) { imgEl.src = imageURL; imgEl.hidden = false; } else { imgEl.removeAttribute("src"); imgEl.hidden = true; }
        }
        function fill(name, url, msg) {
          if (!nameEl.value.trim() || nameEl.value === autoName) { nameEl.value = name; autoName = name; }
          showImage(url);
          status(msg);
        }
        function drawSwatch() {
          var c = findColor(colors, colorEl.value) || (h && colorEl.value === h.colorName ? { rgb: h.colorRGB } : null);
          $("#f-swatch", root).innerHTML = c ? swatch(c.rgb) : "";
        }

        // Part number -> name and picture: first from parts already owned, then Rebrickable.
        function lookUpPart() {
          var n = numberEl.value.trim();
          if (n.toLowerCase() === lastLooked) return;
          lastLooked = n.toLowerCase();
          if (!n) { status(""); return; }
          var same = Store.data.holdings.filter(function (x) { return x.partNumber.toLowerCase() === n.toLowerCase() && x !== h; });
          var known = same.find(function (x) { return x.imageURL; }) || same[0];
          if (known) { fill(known.partName, known.imageURL, "✓ " + known.partName + " (from your collection)"); fetchPartColors(n); colorImage(); return; }
          partColors = null; setColorOptions();
          var key = Store.getSetting("apiKey", "");
          if (!key) { showImage(""); status("Add your Rebrickable API key in Settings to fill this in automatically."); return; }
          status("Looking up " + n + "…");
          Rebrickable.getPart(n, key).then(function (p) {
            if (numberEl.value.trim().toLowerCase() !== n.toLowerCase()) return; // typed something else meanwhile
            fill(p.name, p.imageURL, "✓ " + p.name + " (from Rebrickable)");
            fetchPartColors(n);
            colorImage();
          }).catch(function (err) {
            if (numberEl.value.trim().toLowerCase() !== n.toLowerCase()) return;
            showImage("");
            status(err.message, err.code !== "notFound");
          });
        }
        // The colors the typed part comes in, so the color list only offers those.
        var partColors = null;       // [{ colorID, imageURL }] or null when not known
        function fetchPartColors(n) {
          var key = Store.getSetting("apiKey", "");
          if (!key || !n) return;
          Rebrickable.getPartColors(n, key).then(function (list) {
            if (numberEl.value.trim().toLowerCase() !== n.toLowerCase()) return;
            partColors = list.length ? list : null;
            setColorOptions();
          }).catch(function () { /* keep the full color list */ });
        }
        function setColorOptions() {
          var ids = {};
          (partColors || []).forEach(function (pc) { ids[pc.colorID] = true; });
          var shown = partColors ? colors.filter(function (c) { return ids[c.id]; }) : colors;
          $("#color-list", root).innerHTML = shown.map(function (c) { return '<option value="' + esc(c.name) + '">'; }).join("");
          $("#f-color-hint", root).textContent = partColors
            ? "This part comes in " + shown.length + (shown.length === 1 ? " color" : " colors") + ". Leave the color blank if you don't know it."
            : colors.length ? "Pick one of Rebrickable's colors, or leave it blank if you don't know it." : "";
        }

        // Part number + color -> the picture of the part in that color.
        // Parts imported from sets already have one, so they start as "looked up".
        var lastColorKey = h && h.source !== "loose" ? h.partNumber.toLowerCase() + "|" + h.colorID : null;
        function colorImage() {
          var n = numberEl.value.trim();
          var c = findColor(colors, colorEl.value);
          if (!n || !c) return;
          var k = n.toLowerCase() + "|" + c.id;
          if (k === lastColorKey) return;
          lastColorKey = k;
          var current = function () {
            var cc = findColor(colors, colorEl.value);
            return cc && numberEl.value.trim().toLowerCase() + "|" + cc.id === k;
          };
          var owned = Store.data.holdings.find(function (x) {
            return x !== h && x.colorID === c.id && x.imageURL && x.partNumber.toLowerCase() === n.toLowerCase();
          });
          if (owned) { showImage(owned.imageURL); return; }
          var key = Store.getSetting("apiKey", "");
          if (!key) return;
          var listed = (partColors || []).find(function (pc) { return pc.colorID === c.id && pc.imageURL; });
          (listed ? Promise.resolve(listed.imageURL) : Rebrickable.getPartColorImage(n, c.id, key)).then(function (url) {
            if (!current() || !url) return;
            showImage(url);
            // Opening an existing part with nothing changed: save the better picture right away.
            if (h && h.partNumber.toLowerCase() === n.toLowerCase() && h.colorID === c.id && h.imageURL !== url) {
              h.imageURL = url;
              Store.updateHolding(h.id, { imageURL: url });
            }
          }).catch(function (err) {
            if (!current()) return;
            if (err.code === "notFound") status("Rebrickable has no picture of this part in " + c.name + ", so another color is shown.");
          });
        }

        on(numberEl, "input", function () { clearTimeout(timer); timer = setTimeout(lookUpPart, 600); });
        on(numberEl, "change", function () { clearTimeout(timer); lookUpPart(); });
        var colorTimer = null;
        on(colorEl, "input", function () { drawSwatch(); clearTimeout(colorTimer); colorTimer = setTimeout(colorImage, 400); });

        loadColors().then(function (list) {
          colors = list.sort(byName);
          setColorOptions();
          drawSwatch();
          colorImage(); // fixes the picture of a part added before this existed
        });
        drawSwatch();
        if (v.partNumber) fetchPartColors(v.partNumber);

        on($("#f-cancel", root), "click", closeDialog);
        on($("#f-delete", root), "click", function (e) {
          if (e.target.dataset.armed) { Store.deleteHolding(h.id); closeDialog(); toast("Part deleted."); return; }
          e.target.dataset.armed = "1"; e.target.textContent = "Click again to delete";
        });
        on($("#part-form", root), "submit", function (e) {
          e.preventDefault();
          var number = numberEl.value.trim();
          var name = nameEl.value.trim();
          var color = colorEl.value.trim();
          var qty = parseInt($("#f-qty", root).value, 10);
          if (!number && !name) { showErr("Give it a part number or a name."); return; }
          if (!(qty >= 0)) { showErr("Quantity must be a number."); return; }
          var fields = {
            partNumber: number || "?",
            partName: name || "Part " + number,
            colorName: color || "Unknown",
            imageURL: imageURL,
            quantity: Math.min(qty, 100000),
            isEstimate: $("#f-est", root).checked,
            locationID: $("#f-loc", root).value || null,
            notes: $("#f-notes", root).value
          };
          // Only Rebrickable's colors are allowed (or blank for Unknown), so every color has an id and a swatch.
          var match = findColor(colors, color);
          var keepImported = h && h.colorID >= 0 && color === h.colorName;
          if (!color) { fields.colorName = "Unknown"; fields.colorID = -1; fields.colorRGB = ""; }
          else if (match) { fields.colorName = match.name; fields.colorID = match.id; fields.colorRGB = match.rgb; }
          else if (!keepImported) {
            showErr(colors.length
              ? "“" + color + "” isn't one of Rebrickable's colors. Pick one from the list, or leave it blank if you don't know it."
              : "Couldn't load Rebrickable's colors. Check the API key in Settings, or leave the color blank for now.");
            colorEl.focus();
            return;
          }
          if (h) {
            Store.updateHolding(h.id, fields);
          } else {
            Store.addHolding(Object.assign({ source: "loose" }, fields));
            toast("Part added.");
          }
          closeDialog();
        });
        function showErr(m) { var el = $("#f-error", root); el.textContent = m; el.hidden = false; }
      });
  }

  // ---------- Sets ----------
  function renderSets() {
    var sets = Store.data.sets.slice().sort(function (a, b) { return a.addedAt < b.addedAt ? 1 : -1; });
    var copies = sets.reduce(function (s, x) { return s + x.copies; }, 0);
    main.innerHTML =
      "<h1>Sets</h1>" +
      '<section class="lookup"><form id="lookup-form" class="bar">' +
      '<label class="grow">Set number (from the box or instructions)<input id="set-number" autocomplete="off" placeholder="for example 6080" value="' + esc(lookup.number) + '"></label>' +
      '<button class="primary" type="submit" id="lookup-btn">Look up</button></form>' +
      '<p class="muted small" style="margin:0">“-1” is added for you if you leave it off.</p>' +
      '<div id="lookup-result"></div></section>' +
      '<div class="head-row"><h2>' + (sets.length ? num(copies) + (copies === 1 ? " set" : " sets") + " in the collection" : "No sets yet") + "</h2></div>" +
      (sets.length ? '<div class="cards">' + sets.map(setCard).join("") + "</div>"
        : '<p class="muted">Look up a set above and every part in it is added to your parts list.</p>');
    on($("#lookup-form"), "submit", function (e) { e.preventDefault(); doLookup(); });
    on($("#set-number"), "input", function (e) { lookup.number = e.target.value; });
    $all(".card").forEach(function (c) { on(c, "click", function () { location.hash = "set-" + c.dataset.id; }); });
    drawLookup();
  }

  function setCard(s) {
    return '<button class="card" data-id="' + esc(s.id) + '">' +
      (s.imageURL ? '<img loading="lazy" alt="" src="' + esc(s.imageURL) + '" onerror="this.style.visibility=\'hidden\'">' : '<div class="noimg">no picture</div>') +
      '<div class="body"><strong>' + esc(s.name) + "</strong>" +
      '<span class="muted small">' + esc(s.setNumber) + " · " + esc(s.year) + " · " + num(s.numParts) + " pieces</span>" +
      (s.copies > 1 ? '<span class="copies">×' + s.copies + " copies</span>" : "") + "</div></button>";
  }

  async function doLookup() {
    var number = Rebrickable.normalizeSetNumber(lookup.number);
    if (!number) { lookup.phase = "failed"; lookup.error = "Type a set number, like 6080 or 10497-1."; drawLookup(); return; }
    lookup.number = number;
    $("#set-number").value = number;
    lookup.phase = "loading"; drawLookup();
    var key = Store.getSetting("apiKey", "");
    try {
      var set = await Rebrickable.getSet(number, key);
      var rows = await Rebrickable.getSetParts(set.setNumber, key);
      lookup.set = set; lookup.rows = rows; lookup.phase = "found";
    } catch (err) {
      lookup.phase = "failed"; lookup.error = err.message;
      lookup.errorCode = err.code;
    }
    if (location.hash === "#sets" || location.hash === "") drawLookup();
  }

  function drawLookup() {
    var box = $("#lookup-result");
    if (!box) return;
    var btn = $("#lookup-btn");
    if (btn) btn.disabled = lookup.phase === "loading";
    if (lookup.phase === "idle") { box.innerHTML = ""; return; }
    if (lookup.phase === "loading") { box.innerHTML = '<p>Asking Rebrickable…</p>'; return; }
    if (lookup.phase === "failed") {
      box.innerHTML = '<p class="error">' + esc(lookup.error) + "</p>" +
        (lookup.errorCode === "missingKey" || lookup.errorCode === "badKey" ? '<p><a href="#settings">Go to Settings</a></p>' : "");
      return;
    }
    var set = lookup.set;
    var lines = Rebrickable.consolidate(lookup.rows, lookup.includeSpares);
    var pieces = totalQty(lines);
    var spareCount = totalQty(lookup.rows.filter(function (r) { return r.isSpare; }));
    var owned = Store.data.sets.find(function (s) { return s.setNumber === set.setNumber; });
    box.innerHTML =
      '<div class="preview">' + (set.imageURL ? '<img alt="" src="' + esc(set.imageURL) + '">' : "") +
      '<div class="facts"><div class="big">' + esc(set.name) + "</div>" +
      '<div class="muted">' + esc(set.setNumber) + " · " + esc(set.year) + " · " + num(pieces) + " pieces in " + num(lines.length) + " kinds</div>" +
      (owned ? "<p style=\"margin:0\">You already have " + (owned.copies === 1 ? "this set" : owned.copies + " copies") +
        ". Adding it again counts another copy and adds its parts.</p>" : "") +
      (spareCount
        ? '<label class="check"><input type="checkbox" id="spares"' + (lookup.includeSpares ? " checked" : "") + "> Include the " +
          num(spareCount) + " spare " + (spareCount === 1 ? "part" : "parts") + "</label>"
        : '<p class="muted small" style="margin:0">Rebrickable lists no spare parts for this set.</p>') +
      '<label>Put the parts in<select id="set-loc">' + locationOptions(lookup.locationID) + "</select></label>" +
      (lines.length ? '<div><button class="primary" id="add-set">' + (owned ? "Add another copy (" + num(pieces) + " parts)" : "Add set and " + num(pieces) + " parts") + "</button></div>"
        : '<p class="muted">Rebrickable lists no parts for this set.</p>') +
      "</div></div>" +
      (lines.length ? '<details style="margin-top:16px"><summary>See the inventory</summary><ul class="list" style="margin-top:8px">' +
        lines.map(function (l) {
          return '<li class="row" style="cursor:default">' + img(l.imageURL, "thumb") +
            '<div><div class="name">' + esc(l.partName) + '</div><div class="meta"><span>' + swatch(l.colorRGB) +
            esc(l.partNumber) + " · " + esc(l.colorName) + '</span></div></div><div class="qty">×' + num(l.quantity) + "</div></li>";
        }).join("") + "</ul></details>" : "");
    on($("#spares"), "change", function (e) { lookup.includeSpares = e.target.checked; drawLookup(); });
    on($("#set-loc"), "change", function (e) { lookup.locationID = e.target.value; });
    on($("#add-set"), "click", function () {
      var added = Store.importSet(set, lines, lookup.includeSpares, lookup.locationID || null);
      toast("Added " + set.name + " (" + num(added) + " parts).");
      var saved = Store.data.sets.find(function (s) { return s.setNumber === set.setNumber; });
      lookup = { number: "", phase: "idle", set: null, rows: [], error: "", includeSpares: false, locationID: lookup.locationID };
      location.hash = "set-" + saved.id;
    });
  }

  // The location all of these parts share, or "" when they're spread out or have none.
  function commonLocation(parts) {
    var first = parts.length ? parts[0].locationID : null;
    return first && parts.every(function (p) { return p.locationID === first; }) ? first : "";
  }

  function renderSetDetail(id) {
    var s = Store.data.sets.find(function (x) { return x.id === id; });
    if (!s) { main.innerHTML = '<div class="empty-state"><h1>Set not found</h1><p><a href="#sets">Back to sets</a></p></div>'; return; }
    var parts = Store.data.holdings.filter(function (h) { return h.source === s.setNumber; })
      .sort(function (a, b) { return a.colorName.localeCompare(b.colorName) || a.partName.localeCompare(b.partName); });
    main.innerHTML =
      '<p><a href="#sets">← Sets</a></p>' +
      '<div class="detail">' + (s.imageURL ? '<img alt="" src="' + esc(s.imageURL) + '">' : "") +
      "<div><h1>" + esc(s.name) + "</h1>" +
      '<dl class="facts"><dt>Number</dt><dd>' + esc(s.setNumber) + "</dd><dt>Year</dt><dd>" + esc(s.year) +
      "</dd><dt>Pieces per copy</dt><dd>" + num(s.numParts) + "</dd><dt>Spares included</dt><dd>" + (s.includesSpares ? "Yes" : "No") +
      "</dd><dt>Copies</dt><dd><span class=\"stepper\"><button id=\"less\" aria-label=\"One fewer copy\"" + (s.copies <= 1 ? " disabled" : "") +
      ">−</button><strong>" + s.copies + "</strong><button id=\"more\" aria-label=\"One more copy\">+</button></span></dd></dl>" +
      '<p class="muted small">Changing copies here doesn\'t change part counts. To add the parts of another copy, look the set up again.</p>' +
      '<p class="bar"><a href="https://rebrickable.com/sets/' + encodeURIComponent(s.setNumber) + '/">View on Rebrickable</a></p>' +
      '<div class="bar"><label class="grow">Move all of this set\'s parts to<select id="move-loc">' +
        locationOptions(commonLocation(parts)) + "</select></label>" +
        '<button id="move-btn">Move</button></div>' +
      '<div class="bar"><button id="show-parts">Show in parts list</button><button class="danger" id="delete-set">Delete set…</button></div>' +
      "</div></div>" +
      "<h2>Parts from this set (" + num(totalQty(parts)) + ")</h2>" +
      '<ul class="list" id="set-parts">' + parts.map(holdingRow).join("") + "</ul>";
    on($("#less"), "click", function () { Store.updateSet(s.id, { copies: Math.max(1, s.copies - 1) }); });
    on($("#more"), "click", function () { Store.updateSet(s.id, { copies: Math.min(99, s.copies + 1) }); });
    on($("#move-btn"), "click", function () {
      var locID = $("#move-loc").value || null;
      var moved = Store.moveSetParts(s.setNumber, locID);
      var loc = Store.location(locID);
      toast("Moved " + num(moved) + " kinds of parts to " + (loc ? loc.name : "no location") + ".");
    });
    on($("#show-parts"), "click", function () {
      partsState = { q: "", locationID: "", source: s.setNumber, shown: PAGE };
      location.hash = "parts";
    });
    bindRows($("#set-parts"), function (hid) { editHolding(hid); });
    on($("#delete-set"), "click", function () {
      openDialog(
        "<h2>Delete " + esc(s.name) + "?</h2>" +
        "<p>Keep the parts if the set was taken apart and mixed into your bins. They stay in the parts list as loose parts.</p>" +
        '<div class="actions"><button id="d-cancel">Cancel</button><button id="d-keep">Delete set, keep parts</button>' +
        '<button class="primary" id="d-all">Delete set and its parts</button></div>',
        function (root) {
          on($("#d-cancel", root), "click", closeDialog);
          on($("#d-keep", root), "click", function () { closeDialog(); Store.deleteSet(s.id, false); location.hash = "sets"; toast("Set deleted; parts kept."); });
          on($("#d-all", root), "click", function () { closeDialog(); Store.deleteSet(s.id, true); location.hash = "sets"; toast("Set and its parts deleted."); });
        });
    });
  }

  // ---------- Locations ----------
  function renderLocations() {
    var locs = Store.data.locations.slice().sort(byName);
    var counts = {};
    Store.data.holdings.forEach(function (h) { if (h.locationID) counts[h.locationID] = (counts[h.locationID] || 0) + h.quantity; });
    main.innerHTML =
      "<h1>Locations</h1>" +
      '<form id="loc-form" class="bar"><label class="grow">New location<input id="loc-name" placeholder="like “Bin 3, garage shelf”" autocomplete="off"></label>' +
      '<button class="primary" type="submit">Add</button></form>' +
      (locs.length ? '<ul class="list">' + locs.map(function (l) {
        return '<li class="row" style="grid-template-columns:minmax(0,1fr) auto auto;cursor:default">' +
          '<div class="name">' + esc(l.name) + "</div>" +
          '<a href="#parts" data-show="' + esc(l.id) + '">' + num(counts[l.id] || 0) + " parts</a>" +
          '<span class="bar" style="margin:0"><button data-rename="' + esc(l.id) + '">Rename</button>' +
          '<button class="danger" data-delete="' + esc(l.id) + '">Delete</button></span></li>';
      }).join("") + "</ul>"
        : '<p class="muted">No locations yet. Add the bins, drawers and boxes where parts live.</p>');
    on($("#loc-form"), "submit", function (e) {
      e.preventDefault();
      if (Store.addLocation($("#loc-name").value)) $("#loc-name").focus();
    });
    $all("[data-show]").forEach(function (a) {
      on(a, "click", function () { partsState = { q: "", locationID: a.dataset.show, source: "", shown: PAGE }; });
    });
    $all("[data-rename]").forEach(function (b) {
      on(b, "click", function () {
        var l = Store.location(b.dataset.rename);
        openDialog('<h2>Rename location</h2><form id="r-form" class="grid2"><label style="grid-column:1/-1">Name<input id="r-name" value="' + esc(l.name) + '"></label>' +
          '<div class="actions" style="grid-column:1/-1"><button type="button" id="r-cancel">Cancel</button><button class="primary" type="submit">Save</button></div></form>',
          function (root) {
            on($("#r-cancel", root), "click", closeDialog);
            on($("#r-form", root), "submit", function (e) { e.preventDefault(); Store.renameLocation(l.id, $("#r-name", root).value); closeDialog(); });
          });
      });
    });
    $all("[data-delete]").forEach(function (b) {
      on(b, "click", function () {
        var l = Store.location(b.dataset.delete);
        openDialog("<h2>Delete " + esc(l.name) + "?</h2><p>Its " + num(counts[l.id] || 0) +
          " parts stay in the parts list, with no location.</p>" +
          '<div class="actions"><button id="x-cancel">Cancel</button><button class="primary" id="x-ok">Delete location</button></div>',
          function (root) {
            on($("#x-cancel", root), "click", closeDialog);
            on($("#x-ok", root), "click", function () { closeDialog(); Store.deleteLocation(l.id); });
          });
      });
    });
  }

  // ---------- Settings ----------
  function renderSettings() {
    var d = Store.data;
    main.innerHTML =
      "<h1>Settings</h1>" +
      '<section class="lookup"><h2>Rebrickable API key</h2>' +
      "<p>Adding a set needs a free API key. Make an account at <a href=\"https://rebrickable.com\">rebrickable.com</a>, " +
      "open your account's Settings, choose the API tab, generate a key, and paste it here. It's kept only in this browser.</p>" +
      '<div class="bar"><label class="grow">API key<input id="api-key" type="password" autocomplete="off" spellcheck="false" value="' + esc(Store.getSetting("apiKey", "")) + '"></label>' +
      '<label class="check" style="margin-bottom:10px"><input type="checkbox" id="show-key"> Show</label>' +
      '<button id="check-key">Check key</button></div><p id="key-result" role="status"></p></section>' +
      '<section class="lookup"><h2>Backup</h2>' +
      "<p>Your collection (" + num(totalQty(d.holdings)) + " parts, " + num(d.sets.length) + " sets, " + num(d.locations.length) +
      " locations) is saved in this browser only. Clearing browsing data erases it, so download a backup now and then." +
      " A backup file also moves the collection to another computer.</p>" +
      '<div class="bar"><button class="primary" id="backup">Download backup</button>' +
      '<label class="btn" style="display:flex;align-items:center;color:var(--ink);font-size:16px">Restore from backup…' +
      '<input type="file" id="restore" accept=".json,application/json" hidden></label></div></section>';
    on($("#api-key"), "input", function (e) { Store.setSetting("apiKey", e.target.value.trim()); $("#key-result").textContent = ""; });
    on($("#show-key"), "change", function (e) { $("#api-key").type = e.target.checked ? "text" : "password"; });
    on($("#check-key"), "click", async function (e) {
      var out = $("#key-result");
      e.target.disabled = true; out.textContent = "Checking…"; out.className = "";
      try {
        var set = await Rebrickable.getSet("6080-1", Store.getSetting("apiKey", ""));
        out.textContent = "✓ Key works (found " + set.name + ").";
      } catch (err) {
        out.textContent = err.message; out.className = "error";
      }
      e.target.disabled = false;
    });
    on($("#backup"), "click", function () {
      var blob = new Blob([Store.exportJSON()], { type: "application/json" });
      var a = document.createElement("a");
      var day = new Date();
      a.download = "brick-catalog-" + day.getFullYear() + "-" + String(day.getMonth() + 1).padStart(2, "0") + "-" +
        String(day.getDate()).padStart(2, "0") + ".json";
      a.href = URL.createObjectURL(blob);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    });
    on($("#restore"), "change", function (e) {
      var file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      file.text().then(function (text) {
        var parsed;
        try { parsed = JSON.parse(text); if (!Array.isArray(parsed.holdings)) throw 0; }
        catch (x) { toast("That file isn't a Brick Catalog backup."); return; }
        openDialog("<h2>Replace your collection?</h2><p>This replaces everything in this browser with the backup (" +
          num((parsed.holdings || []).length) + " part entries, " + num((parsed.sets || []).length) + " sets). Download a backup of the current one first if you might want it.</p>" +
          '<div class="actions"><button id="rs-cancel">Cancel</button><button class="primary" id="rs-ok">Replace</button></div>',
          function (root) {
            on($("#rs-cancel", root), "click", closeDialog);
            on($("#rs-ok", root), "click", function () {
              closeDialog();
              try { Store.importJSON(text); toast("Backup restored."); } catch (err) { toast(err.message); }
            });
          });
      });
    });
  }

  // ---------- start ----------
  Store.load();
  Store.onChange(function () {
    // Redraw the current screen, keeping the scroll position.
    var y = window.scrollY;
    route();
    window.scrollTo(0, y);
  });
  route();
}
