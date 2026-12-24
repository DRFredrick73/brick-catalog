// Brick Catalog web app: screens and interaction.
// Views: #parts, #sets, #set-<id>, #lists, #list-<id>, #list-all, #build, #locations, #settings.
{
  var main = document.getElementById("main");
  var dialog = document.getElementById("dialog");
  var dialogBody = document.getElementById("dialog-body");
  var toastEl = document.getElementById("toast");

  var PAGE = 200; // rows drawn at a time in long lists
  var partsState = { q: "", locationID: "", source: "", shown: PAGE };
  var lookup = null; // set up by newLookup() below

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
    var opts = extra != null ? extra : '<option value="">Not located</option>';
    return opts + Store.data.locations.slice().sort(byName).map(function (l) {
      return '<option value="' + esc(l.id) + '"' + (l.id === selectedID ? " selected" : "") + ">" + esc(l.name) +
        (l.purpose ? " · " + esc(l.purpose) : "") + "</option>";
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

  // Drop-downs (class "float") lie over the form, just below the field that has their id in aria-controls, or above it
  // when there's no room. They're fixed to the window, so that a short dialog doesn't cut them off.
  function placeFloats() {
    $all(".float:not([hidden])", dialogBody).forEach(function (list) {
      var field = $('[aria-controls="' + list.id + '"]', dialogBody).getBoundingClientRect(), v = window.visualViewport;
      var top = v ? v.offsetTop : 0, bottom = top + (v ? v.height : innerHeight); // without a tablet's keyboard
      var below = bottom - field.bottom - 14, above = field.top - top - 14, up = below < 180 && above > below;
      list.style.left = field.left + "px"; list.style.width = field.width + "px";
      list.style.maxHeight = Math.max(120, Math.min(340, up ? above : below)) + "px";
      list.style.top = up ? "auto" : field.bottom + 4 + "px";
      list.style.bottom = up ? innerHeight - field.top + 4 + "px" : "auto";
    });
  }
  dialog.addEventListener("scroll", placeFloats, true);
  // A press anywhere else closes them, also one that opened by itself.
  on(dialog, "pointerdown", function (e) {
    $all(".float:not([hidden])", dialogBody).forEach(function (list) {
      var field = $('[aria-controls="' + list.id + '"]', dialogBody);
      if (list.contains(e.target) || field.parentNode.contains(e.target)) return;
      list.hidden = true; field.setAttribute("aria-expanded", "false");
    });
  });
  window.addEventListener("resize", placeFloats);
  if (window.visualViewport) { visualViewport.addEventListener("resize", placeFloats); visualViewport.addEventListener("scroll", placeFloats); }
  if (window.ResizeObserver) new ResizeObserver(placeFloats).observe(dialog);

  // ---------- routing ----------
  function route() {
    var hash = location.hash.replace(/^#/, "") || "parts";
    var view = hash.indexOf("set-") === 0 ? "sets" : hash.indexOf("list-") === 0 ? "lists" : hash;
    $all("#tabs a").forEach(function (a) {
      if (a.dataset.view === view) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    drawSideBins();
    drawAccount();
    if (Cloud.blocking) return renderCloudScreen();
    if (hash.indexOf("set-") === 0) return renderSetDetail(hash.slice(4));
    if (hash === "list-all") return renderToBuy();
    if (hash.indexOf("list-") === 0) return renderList(hash.slice(5));
    switch (hash) {
      case "sets": return renderSets();
      case "lists": return renderLists();
      case "build": return renderBuild();
      case "locations": return renderLocations();
      case "settings": return renderSettings();
      default: return renderParts();
    }
  }
  window.addEventListener("hashchange", function () { route(); main.focus({ preventScroll: true }); window.scrollTo(0, 0); });

  // ---------- Where pieces are ----------
  // A short name for where an entry's pieces are: a location, inside a complete set, or not located.
  function placeLabel(h) {
    var p = Store.placeOf(h);
    if (p.unlocated) return "Not located";
    if (p.set) return "In set " + p.set.setNumber;
    var loc = Store.location(p.locationID);
    return loc ? loc.name : "Not located";
  }
  // Does an entry match the Location filter? "" all, "sets" (inside complete sets),
  // "unlocated" (owned, but nobody knows where), or a location id.
  function matchesPlace(h, filter) {
    if (!filter) return true;
    var p = Store.placeOf(h);
    if (filter === "sets") return !!p.set;
    if (filter === "unlocated") return !!p.unlocated;
    return p.locationID === filter;
  }

  // ---------- Parts ----------
  // One group per part and color, holding every entry for it (each bin, each set).
  function partGroups() {
    var byKey = {}, list = [];
    Store.entries().forEach(function (h) {
      var k = Store.groupKey(h);
      var g = byKey[k];
      if (!g) {
        g = byKey[k] = { key: k, partNumber: h.partNumber, partName: h.partName, colorName: h.colorName,
          colorRGB: h.colorRGB, imageURL: "", holdings: [], total: 0, estimate: false, latest: "" };
        list.push(g);
      }
      g.holdings.push(h);
      g.total += h.quantity;
      g.estimate = g.estimate || h.isEstimate;
      if (!g.imageURL) g.imageURL = h.imageURL;
      if (!g.colorRGB) g.colorRGB = h.colorRGB;
      if (h.addedAt > g.latest) g.latest = h.addedAt;
    });
    return list;
  }
  function findGroup(key) {
    return partGroups().find(function (g) { return g.key === key; }) || null;
  }

  // Groups that match the search and filters, each with the count that matches.
  function filteredGroups() {
    var q = partsState.q.trim().toLowerCase();
    var out = [];
    partGroups().forEach(function (g) {
      if (q && g.partName.toLowerCase().indexOf(q) < 0 && g.partNumber.toLowerCase().indexOf(q) < 0 &&
        g.colorName.toLowerCase().indexOf(q) < 0) return;
      var hits = g.holdings.filter(function (h) {
        return matchesPlace(h, partsState.locationID) && (!partsState.source || h.source === partsState.source);
      });
      if (!hits.length) return;
      out.push({ group: g, shown: totalQty(hits) });
    });
    return out.sort(function (a, b) { return a.group.latest < b.group.latest ? 1 : a.group.latest > b.group.latest ? -1 : 0; });
  }

  function placeTags(holdings) {
    var labels = [];
    holdings.forEach(function (h) { var l = placeLabel(h); if (labels.indexOf(l) < 0) labels.push(l); });
    var shown = labels.slice(0, 3).map(function (l) { return '<span class="tag">' + esc(l) + "</span>"; }).join("");
    return shown + (labels.length > 3 ? '<span class="muted small">+' + (labels.length - 3) + " more</span>" : "");
  }

  function groupRow(item) {
    var g = item.group;
    return '<li class="row" tabindex="0" data-id="' + esc(g.key) + '">' +
      img(g.imageURL, "thumb") +
      '<div><div class="name">' + esc(g.partName) + '</div><div class="meta">' +
      "<span>" + swatch(g.colorRGB) + esc(g.partNumber) + " · " + esc(g.colorName) + "</span>" +
      placeTags(g.holdings) + "</div></div>" +
      '<div class="qty">' + (g.estimate ? "~" : "") + num(item.shown) +
      (item.shown !== g.total ? '<div class="muted small" style="font-weight:400">of ' + num(g.total) + "</div>" : "") +
      "</div></li>";
  }

  // One entry, used in a set's part list.
  function holdingRow(h) {
    return '<li class="row" tabindex="0" data-id="' + esc(h.id) + '">' +
      img(h.imageURL, "thumb") +
      '<div><div class="name">' + esc(h.partName) + '</div><div class="meta">' +
      "<span>" + swatch(h.colorRGB) + esc(h.partNumber) + " · " + esc(h.colorName) + "</span>" +
      '<span class="tag">' + esc(placeLabel(h)) + "</span></div></div>" +
      '<div class="qty">' + (h.isEstimate ? "~" : "") + num(h.quantity) + "</div></li>";
  }

  function renderParts() {
    if (!Store.entries().length) {
      main.innerHTML = '<div class="empty-state"><h1>No parts yet</h1>' +
        "<p>Add parts one at a time, or add a whole set by its number and get every part at once.</p>" +
        '<p class="bar" style="justify-content:center"><button class="primary" id="add-part">Add a part</button>' +
        '<a class="btn" href="#sets" style="text-decoration:none">Add a set</a></p></div>';
      on($("#add-part"), "click", function () { addPart(); });
      return;
    }
    main.innerHTML =
      '<div class="stats" id="stats"></div><div class="bin-strip" id="bin-strip"></div>' +
      '<div class="head-row"><h1 id="parts-title"></h1><button class="primary" id="add-part">+ Add part</button></div>' +
      '<div class="bar">' +
      '<label class="grow">Search<input id="q" type="search" placeholder="Name, number, or color" value="' + esc(partsState.q) + '"></label>' +
      (partsState.source ? '<button id="clear-source">Only set ' + esc(partsState.source) + " ✕</button>" : "") +
      "</div>" +
      '<div class="parts-split"><div><ul class="list" id="parts-list"></ul><div id="parts-more"></div></div>' +
      '<aside class="dock" id="dock" aria-label="Selected part"></aside></div>';
    on($("#add-part"), "click", function () { addPart(); });
    $all("#bin-strip, #stats").forEach(function (box) {
      on(box, "click", function (e) {
        var b = e.target.closest("[data-filter]");
        if (!b) return;
        partsState.locationID = b.dataset.filter; partsState.shown = PAGE; drawPartsList();
      });
    });
    on($("#q"), "input", function (e) { partsState.q = e.target.value; partsState.shown = PAGE; drawPartsList(); });
    on($("#clear-source"), "click", function () { partsState.source = ""; renderParts(); });
    drawPartsList();
  }

  function drawPartsList() {
    var list = filteredGroups();
    var shown = list.reduce(function (s, x) { return s + x.shown; }, 0);
    var filtering = partsState.q || partsState.locationID || partsState.source;
    $("#parts-title").textContent = num(shown) + (filtering ? " of " + num(totalQty(Store.entries())) : "") + " parts";
    var ul = $("#parts-list");
    ul.innerHTML = list.length
      ? list.slice(0, partsState.shown).map(groupRow).join("")
      : '<li class="empty-state">Nothing matches.</li>';
    bindRows(ul, openPart);
    drawOverview();
    drawDock();
    var more = $("#parts-more");
    more.innerHTML = list.length > partsState.shown
      ? '<button class="more" id="show-more">Show more (' + num(list.length - partsState.shown) + " left)</button>" : "";
    on($("#show-more"), "click", function () { partsState.shown += PAGE; drawPartsList(); });
  }

  // A part in one color: its total, and where those pieces are.
  function openPart(key) {
    var g = findGroup(key);
    if (useDock()) { partsState.selected = key; closeDialog(); drawDock(); return; }
    if (!g) { closeDialog(); return; }
    openDialog(partDetailHTML(g, false), function (root) { bindPartDetail(root, g, false); });
  }

  function partDetailHTML(g, docked) {
    var rows = g.holdings.slice().sort(function (a, b) { return b.quantity - a.quantity; });
    return '<div class="part-head">' +
      img(g.imageURL, "thumb big-thumb") +
      "<div><h2 style=\"margin:0\">" + esc(g.partName) + "</h2>" +
      '<div class="muted">' + swatch(g.colorRGB) + esc(g.partNumber) + " · " + esc(g.colorName) + "</div>" +
      '<div class="big">' + (g.estimate ? "~" : "") + num(g.total) + (g.total === 1 ? " piece" : " pieces") + "</div>" +
      splitLine(g.holdings) + "</div></div>" +
      stackedBar(rows) +
      "<h3 style=\"margin:0\">Where they are</h3>" +
      '<ul class="list" id="part-places">' + rows.map(function (h) {
        var p = Store.placeOf(h);
        var loc = Store.location(p.locationID);
        var kept = h.source && h.source !== "loose" && !p.set ? Store.piecedSets().find(function (s) { return Store.tagOf(s) === h.source; }) : null;
        var sub = h.unlocated ? "Needed by " + esc(waitingFor(g.key)) : p.unlocated ? "Logged without a location" : p.set ? esc(p.set.name) + (loc ? " · kept at " + esc(loc.name) : "") + " (complete set)"
          : (kept ? "Reserved for " + esc(kept.name) : h.source !== "loose" ? "From set " + esc(h.source) : "Loose") + (loc && loc.purpose ? " · " + esc(loc.purpose) : "");
        return '<li class="row place-row" tabindex="0" data-id="' + esc(h.id) + '">' +
          '<div><div class="name">' + placeDot(h) + esc(placeLabel(h)) + '</div><div class="meta">' + sub + "</div>" +
          '<div class="bar-track"><div class="bar-fill" style="width:' + (g.total ? 100 * h.quantity / g.total : 0) + '%"></div></div>' +
          (rows.length > 1 ? '<div class="muted small share">' + percent(h.quantity, g.total) + " of this part</div>" : "") + "</div>" +
          '<div class="qty">' + (h.isEstimate ? "~" : "") + num(h.quantity) + "</div></li>";
      }).join("") + "</ul>" +
      '<p class="muted small" style="margin:0">Click a place to change its count, move it, or add notes.' +
        (rows.some(function (h) { return h.unlocated; }) ? " Click “Not located” when you find some." : "") + '</p>' +
      '<div class="actions">' + (docked ? "" : '<button id="p-close">Close</button>') +
      (rows.some(canMove) ? '<button id="p-move">Move…</button>' : "") +
      '<button class="primary" id="p-add">Add more</button></div>';
  }

  function bindPartDetail(root, g, docked) {
    var key = g.key;
    var back = function () { openPart(key); };
    on($("#p-close", root), "click", closeDialog);
    bindRows($("#part-places", root), function (id) { editHolding(id, docked ? null : back); });
    on($("#p-move", root), "click", function () { movePart(key, docked ? closeDialog : back); });
    on($("#p-add", root), "click", function () {
      var first = g.holdings[0];
      addPart({ line: Object.assign({}, first, { imageURL: g.imageURL }), back: docked ? null : back });
    });
  }
  function canMove(h) { return !h.unlocated && h.quantity > 0; }

  // Moves some or all of a part's pieces to another bin, or in or out of a complete set.
  function movePart(key, done) {
    var g = findGroup(key), rows = g ? g.holdings.filter(canMove).sort(function (a, b) { return b.quantity - a.quantity; }) : [];
    if (!rows.length) { done(); return; }
    var complete = Store.data.sets.filter(function (s) { return s.status === "complete"; }).sort(byName);
    openDialog("<h2>Move " + esc(g.partName) + "</h2>" +
      '<p style="margin:0">' + swatch(g.colorRGB) + esc(g.partNumber) + " · " + esc(g.colorName) + "</p>" +
      '<form id="mv-form" class="grid2">' +
      '<label style="grid-column:1/-1">From<select id="mv-from">' + rows.map(function (h) {
        var kept = Store.placeOf(h).set || h.source === "loose" ? null : Store.piecedSets().find(function (s) { return Store.tagOf(s) === h.source; });
        return '<option value="' + esc(h.id) + '">' + esc(placeLabel(h)) + (kept ? ", reserved for " + esc(kept.name) : "") + " (" + num(h.quantity) + ")</option>";
      }).join("") + "</select></label>" +
      '<label>How many<input id="mv-n" type="number" min="1" inputmode="numeric" required></label>' +
      '<label>To<select id="mv-to" required></select></label>' +
      '<div class="actions" style="grid-column:1/-1"><button type="button" id="mv-cancel">Cancel</button><button class="primary" type="submit">Move</button></div></form>',
      function (root) {
        var fromEl = $("#mv-from", root), toEl = $("#mv-to", root), nEl = $("#mv-n", root);
        var from = function () { return rows.find(function (h) { return h.id === fromEl.value; }); };
        var drawTo = function () {
          var h = from(), p = Store.placeOf(h), was = toEl.value;
          var sets = complete.filter(function (s) { return s !== p.set; });
          toEl.innerHTML = '<option value="">Pick a place</option>' +
            Store.data.locations.filter(function (l) { return p.set || l.id !== p.locationID; }).sort(byName).map(function (l) {
              return '<option value="bin:' + esc(l.id) + '">' + esc(l.name) + (l.purpose ? " · " + esc(l.purpose) : "") + "</option>";
            }).join("") + (p.set || p.locationID ? '<option value="bin:">Not located</option>' : "") +
            (sets.length ? '<optgroup label="Inside a complete set">' + sets.map(function (s) {
              return '<option value="set:' + esc(s.id) + '">' + esc(s.name) + " (" + esc(s.setNumber) + ")</option>";
            }).join("") + "</optgroup>" : "");
          toEl.value = was;
          if (!toEl.value) toEl.value = "";
          nEl.max = nEl.value = h.quantity;
        };
        drawTo();
        on(fromEl, "change", drawTo);
        on($("#mv-cancel", root), "click", done);
        on($("#mv-form", root), "submit", function (e) {
          e.preventDefault();
          var h = from(), to = toEl.value, name = toEl.selectedOptions[0].textContent, place = placeLabel(h);
          var intoSet = to.indexOf("set:") === 0, before = Store.gaps(), left = totalMissing(before);
          var n = Store.movePieces(h.id, parseInt(nEl.value, 10) || 0, intoSet ? { setID: to.slice(4) } : { locationID: to.slice(4) || null });
          done();
          if (!n) { toast("Nothing was moved. That place may have changed meanwhile."); return; }
          var filled = left - totalMissing(Store.gaps());
          toast("Moved " + num(n) + " to " + name + "." + (filled > 0 ? " A set was waiting for " + num(filled) + " of them, so fewer are not located now." : ""));
          if (filled < 0 && to !== "bin:") askAboutMissing(before, place, intoSet ? name : "");
        });
      });
  }
  function totalMissing(gaps) { return Object.keys(gaps).reduce(function (n, k) { return n + gaps[k].missing; }, 0); }

  // The sets in pieces that are still missing this part: "Castle (4) and Police Car (2)".
  function waitingFor(key) {
    var names = Store.linesFor(key).filter(function (l) { return l.missing; }).map(function (l) { return l.set.name + " (" + num(l.missing) + ")"; });
    return names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
  }

  // ---------- Overview, side panels ----------
  var BIN_COLORS = ["#0055BF", "#E3000B", "#237841", "#F2A900", "#FE8A18", "#6C3082", "#00A3DA", "#8A6E4B"];
  var SET_COLOR = "#C2410C", NONE_COLOR = "#A0A5A9", UNLOCATED_COLOR = "#D6B656";
  function binColor(id) {
    var i = Store.data.locations.slice().sort(byName).findIndex(function (l) { return l.id === id; });
    return i < 0 ? NONE_COLOR : BIN_COLORS[i % BIN_COLORS.length];
  }
  function placeColor(h) {
    var p = Store.placeOf(h);
    return p.unlocated ? UNLOCATED_COLOR : p.set ? SET_COLOR : binColor(p.locationID);
  }
  function placeDot(h) { return '<span class="dot" style="background:' + placeColor(h) + '"></span>'; }
  function stackedBar(rows) {
    var total = totalQty(rows) || 1;
    return '<div class="stack" aria-hidden="true">' + rows.map(function (h) {
      return '<span style="flex:' + Math.max(h.quantity, total / 100) + ';background:' + placeColor(h) + '"></span>';
    }).join("") + "</div>";
  }

  // Counts for every place, over the whole collection: bins, inside complete sets, not located.
  function placeCounts() {
    var c = { "": 0, sets: 0, unlocated: 0 };
    Store.entries().forEach(function (h) {
      var p = Store.placeOf(h);
      c[""] += h.quantity;
      if (p.unlocated) c.unlocated += h.quantity;
      else if (p.set) c.sets += h.quantity;
      else c[p.locationID] = (c[p.locationID] || 0) + h.quantity;
    });
    return c;
  }

  // Totals and bin cards above the list. Clicking one filters the list; clicking it again shows everything.
  function drawOverview() {
    var c = placeCounts(), sets = Store.data.sets;
    var locs = Store.data.locations.slice().sort(byName);
    var complete = sets.filter(function (s) { return s.status === "complete"; }).length;
    $("#stats").innerHTML =
      stat("Pieces", num(c[""]), num(partGroups().length) + " kinds", "", "") +
      stat("In bins", num(c[""] - c.sets - c.unlocated), num(locs.length) + (locs.length === 1 ? " location" : " locations")) +
      stat("Inside complete sets", num(c.sets), "stay with their set", "orange", "sets") +
      (c.unlocated || partsState.locationID === "unlocated" ? stat("Not located", num(c.unlocated), "yours, still to find", "", "unlocated") : "") +
      stat("Sets", num(sets.length), num(complete) + " complete · " + num(sets.length - complete) + " in pieces");
    $("#bin-strip").innerHTML = locs.map(function (l) {
      return binCard(l.id, l.name, l.purpose || "No description yet", c[l.id] || 0, c[""]);
    }).join("");
  }
  function binCard(filter, name, purpose, n, total) {
    var on = partsState.locationID === filter;
    return '<button class="bincard" data-filter="' + (on ? "" : esc(filter)) + '" aria-pressed="' + on + '">' +
      '<span class="bc-top"><b>' + esc(name) + '</b><span class="n">' + num(n) + "</span></span>" +
      '<span class="small muted">' + esc(purpose) + "</span>" + shareBar(n, total) + "</button>";
  }
  // A bin's share of every piece in the collection, as a bar and in words.
  function shareBar(n, total) {
    return '<span class="fill"><span style="width:' + (total ? 100 * n / total : 0) + '%"></span></span>' +
      '<span class="small muted share">' + percent(n, total) + " of all pieces</span>";
  }
  // Whole percents, but never 0% for something or 100% for less than everything.
  function percent(n, total) {
    if (!n || !total) return "0%";
    if (n === total) return "100%";
    var p = Math.round(100 * n / total);
    return p < 1 ? "under 1%" : Math.min(p, 99) + "%";
  }
  // filter: what clicking it shows in the list, or null for a plain total.
  function stat(label, value, sub, cls, filter) {
    var click = filter != null, on = partsState.locationID === filter;
    return (click ? '<button data-filter="' + (on ? "" : filter) + '" aria-pressed="' + on + '"' : "<div") + ' class="stat ' + (cls || "") +
      '"><div class="label">' + label + '</div><div class="value">' + value +
      '</div><div class="small muted">' + sub + "</div>" + (click ? "</button>" : "</div>");
  }

  // The selected part's breakdown stays open beside the list on wide screens.
  function useDock() {
    return !!$("#dock") && window.matchMedia("(min-width: 1100px)").matches;
  }
  function drawDock() {
    var dock = $("#dock");
    if (!dock) return;
    if (!useDock()) { dock.innerHTML = ""; return; }
    var g = partsState.selected ? findGroup(partsState.selected) : null;
    if (!g) {
      var first = filteredGroups()[0];
      g = first ? first.group : null;
      partsState.selected = g ? g.key : "";
    }
    $all("#parts-list .row").forEach(function (r) { r.classList.toggle("selected", r.dataset.id === partsState.selected); });
    dock.innerHTML = g ? partDetailHTML(g, true) : '<p class="muted">Pick a part to see where its pieces are.</p>';
    if (g) bindPartDetail(dock, g, true);
  }
  var resizeT;
  window.addEventListener("resize", function () {
    clearTimeout(resizeT);
    resizeT = setTimeout(function () { drawDock(); }, 150);
  });

  // The bins in the sidebar (hidden on small screens, where the header is on top).
  function drawSideBins() {
    var side = $("#side-bins");
    if (!side) {
      side = document.createElement("div");
      side.id = "side-bins";
      side.className = "side-bins";
      $(".top .top-row").appendChild(side);
      on(side, "click", function (e) {
        var a = e.target.closest("[data-filter]");
        if (!a) return;
        e.preventDefault();
        partsState.locationID = a.dataset.filter; partsState.shown = PAGE;
        if ((location.hash || "#parts") === "#parts") route(); else location.hash = "#parts";
      });
    }
    var c = placeCounts();
    var locs = Store.data.locations.slice().sort(byName);
    side.innerHTML = '<div class="side-h">Bins</div>' + locs.map(function (l) {
      return '<a href="#parts" data-filter="' + esc(l.id) + '"><span class="dot" style="background:' + binColor(l.id) + '"></span>' +
        '<span class="sb-name">' + esc(l.name) + (l.purpose ? '<span class="sb-p">' + esc(l.purpose) + "</span>" : "") + "</span>" +
        '<span class="n">' + num(c[l.id] || 0) + "</span></a>";
    }).join("") +
      '<a href="#parts" data-filter="sets"><span class="dot" style="background:' + SET_COLOR + '"></span>' +
      '<span class="sb-name">Inside complete sets</span><span class="n">' + num(c.sets) + "</span></a>" +
      (c.unlocated ? '<a href="#parts" data-filter="unlocated"><span class="dot" style="background:' + UNLOCATED_COLOR + '"></span>' +
        '<span class="sb-name">Not located</span><span class="n">' + num(c.unlocated) + "</span></a>" : "") +
      (locs.length ? "" : '<a href="#locations" class="sb-empty">Add your first bin</a>');
  }

  // "20 in bins · 4 inside complete sets", when a part is in both kinds of place.
  function splitLine(holdings) {
    var inSets = 0, loose = 0, unlocated = 0;
    holdings.forEach(function (h) {
      var p = Store.placeOf(h);
      if (p.unlocated) unlocated += h.quantity; else if (p.set) inSets += h.quantity; else loose += h.quantity;
    });
    var parts = [];
    if (loose) parts.push(num(loose) + " in bins");
    if (inSets) parts.push(num(inSets) + " inside complete sets");
    if (unlocated) parts.push(num(unlocated) + " not located");
    return parts.length > 1 ? '<div class="muted">' + parts.join(" · ") + "</div>" : "";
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
      Store.entries().forEach(function (h) {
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

  // An order that's easy to scan by eye: grays, then around the color wheel, then see-through colors.
  function sortForGrid(list) {
    var keyed = list.map(function (c) {
      var m = /^#?([0-9a-f]{6})$/i.exec(c.rgb || "");
      var n = m ? parseInt(m[1], 16) : 0;
      var r = (n >> 16) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
      var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, hue = 0;
      if (d) hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      var gray = d < 0.1;
      return { c: c, trans: isTrans(c) ? 1 : 0, band: gray ? -1 : Math.floor(hue * 2), light: max + min };
    });
    keyed.sort(function (a, b) { return a.trans - b.trans || a.band - b.band || b.light - a.light || byName(a.c, b.c); });
    return keyed.map(function (k) { return k.c; });
  }
  function isTrans(c) { return !!c.isTrans || /^(trans|glitter trans)/i.test(c.name); }

  // "brick 2x4" -> "brick 2 x 4", the way Rebrickable writes sizes.
  function tidySearch(q) {
    return String(q || "").trim().replace(/\s+/g, " ").replace(/(\d)\s*[x×]\s*(?=\d)/gi, "$1 x ");
  }
  // Parts already in the collection that match every word, one per part number.
  // Only those in one color, if colorID is given.
  function ownedParts(q, colorID) {
    var words = q.toLowerCase().split(" "), byNumber = {}, list = [];
    Store.entries().forEach(function (h) {
      if (colorID >= 0 && h.colorID !== colorID) return;
      var k = h.partNumber.toLowerCase();
      var p = byNumber[k];
      if (!p) {
        var text = " " + h.partName.toLowerCase() + " " + k;
        if (!words.every(function (w) { return text.indexOf(/^\d+$|^x$/.test(w) ? " " + w : w) >= 0; })) return;
        p = byNumber[k] = { partNumber: h.partNumber, name: h.partName, imageURL: "", owned: 0 };
        list.push(p);
      }
      p.owned += h.quantity;
      if (!p.imageURL) p.imageURL = h.imageURL;
    });
    return Rebrickable.rankParts(list.filter(function (p) { return Rebrickable.sizeFits(p, q); }), q);
  }

  // What someone typed to find a part: "red 2x2 bricks" -> { q: "brick 2 x 2", color: Red }, the way Rebrickable
  // names parts. hint: a word like "gray" that could be several colors.
  var LOOSE_COLORS = ["gray", "purple", "pink", "brown", "azure", "lavender", "nougat", "gold", "silver", "turquoise", "aqua"];
  function readQuery(text, colors) {
    var t = " " + text.toLowerCase().replace(/grey/g, "gray").replace(/[,“”"]/g, " ").replace(/\s+/g, " ").trim() + " ", color = null, hint = "";
    t = t.replace(/ (\d+) by (?=\d)/g, " $1 x ").replace(/ (?:transparent|translucent|clear|trans)[ -](?=[a-z])/g, " trans-");
    var cut = function (word) { var i = t.indexOf(" " + word + " "); if (i < 0) return false; t = t.slice(0, i) + t.slice(i + word.length + 1); return true; };
    color = colors.slice().sort(function (a, b) { return b.name.length - a.name.length; }).find(function (c) { return c.id >= 0 && c.id !== Rebrickable.ANY_COLOR && cut(c.name.toLowerCase()); }) || null;
    if (!color) t = t.replace(/ trans-/g, " trans ");
    if (!color && cut("clear")) color = colors.find(function (c) { return /^trans-clear$/i.test(c.name); }) || null;
    if (!color && colors.length) hint = LOOSE_COLORS.find(cut) || "";
    // Words that aren't in the names of parts would find nothing.
    var said = tidySearch(t);
    t = said.replace(/(^| )(?:(?:in|a|an|the|of|lego|colou?r|colou?red|pieces?|parts?)(?= |$) ?)+/g, "$1").trim() || said;
    var q = tidySearch(t), size = /(?:^| )(\d+(?:\/\d+)?(?: x \d+(?:\/\d+)?)+)(?= |$)/.exec(q);
    q = q.split(" ").map(function (w) { return /^[a-z]{4,}$/.test(w) && /[^siu]s$/.test(w) ? w.slice(0, -1) : w; }).join(" ");
    if (size) { // the kind of part first, then its size, then the rest
      var words = q.replace(size[1], " ").trim().split(/\s+/).filter(Boolean);
      q = (words.length ? words.join(" ") + " " : "") + size[1];
    }
    return { q: q.trim(), color: color, hint: hint };
  }

  // The "Find a part" box. Calls pick(part) with the one chosen.
  // options, for the Add part form: { read(text): what to search for, as readQuery gives it; auto(part or null, query):
  // the one that's clearly meant, without a click; changed(): the text isn't what was picked anymore }.
  var FIND_STEP = 24;
  function bindPartSearch(root, pick, options) {
    var input = $("#find-q", root), box = $("#find-results", root), note = $("#find-status", root);
    var timer = null, run = 0, last = "", form = options || null, asked = { q: "", color: null, hint: "" };
    var found = [], next = null, shown = FIND_STEP;
    var chosen = null, open = false; // in the form the results are a drop-down: closed once one is chosen

    // In the color that was asked for, or the part's usual picture when there's none.
    function picture(p, c) {
      if (!asked.color || p.color || p.otherColors || p.owned && p.imageURL) return img(p.imageURL, "thumb");
      return '<img class="thumb" alt="" loading="lazy" src="' + esc(Rebrickable.drawingURL(p.partNumber, c.id)) + '" data-usual="' + esc(p.imageURL) + '">';
    }
    box.addEventListener("error", function (e) { // (errors of pictures don't bubble)
      var usual = e.target.dataset && e.target.dataset.usual;
      if (usual === undefined) return;
      delete e.target.dataset.usual;
      if (usual) e.target.src = usual; else e.target.style.visibility = "hidden";
    }, true);

    function drop(show) {
      if (!form) return;
      open = show;
      box.hidden = !open || !box.innerHTML || (chosen && found.length === 1 && !next);
      input.setAttribute("aria-expanded", String(!box.hidden));
      placeFloats();
    }
    function clear() { run++; last = ""; found = []; next = null; chosen = null; box.innerHTML = ""; drop(false); note.textContent = ""; }
    function draw(busy) {
      box.innerHTML = found.slice(0, shown).map(function (p, i) {
        var c = p.color || asked.color;
        return '<li><button type="button" class="find-row" data-i="' + i + '"' + (p === chosen ? ' aria-current="true"' : "") + ">" + picture(p, c) +
          '<span><span class="name">' + esc(p.name) + '</span><span class="muted small">' + esc(p.partNumber) +
          (c && !p.otherColors ? " · " + swatch(c.rgb) + esc(c.name) : "") + (p.owned ? " · you have " + num(p.owned) : "") + "</span></span></button></li>";
      }).join("") + (!busy && (found.length > shown || next)
        ? '<li><button type="button" id="find-more">Show more</button></li>' : "");
      $all(".find-row", box).forEach(function (b) {
        on(b, "click", function () {
          var p = found[+b.dataset.i], a = asked;
          if (form) { chosen = p; input.value = last = p.partNumber; note.textContent = ""; draw(); drop(false); } else { clear(); input.value = ""; }
          pick(p, a);
        });
      });
      drop(open);
      on($("#find-more", box), "click", function () {
        if (form) input.focus(); // the button is about to go
        shown += FIND_STEP;
        if (found.length >= shown || !next) { draw(); return; }
        load(next);
      });
    }
    // Asks Rebrickable: an element number, then (in the form) a part number, then words.
    async function ask(q, key, page) {
      var tryOne = function (p) { return p.catch(function (e) { if (e.code === "notFound") return null; throw e; }); };
      if (!page && Rebrickable.looksLikeElement(q)) {
        // One part in one color: nothing else to look for.
        var e = await tryOne(Rebrickable.getElement(q, key));
        if (e) return { parts: [Object.assign(e, { element: q })], next: null };
      }
      if (!page && form && /^\d[\w.-]*$/.test(q)) {
        var p = await tryOne(Rebrickable.getPart(q, key));
        if (p) return { parts: [p], next: null };
      }
      var color = asked.color ? asked.color.id : -1, r = await Rebrickable.searchParts(q, key, page, color);
      if (r.parts.length || page || color < 0) return r;
      // Not in that color. Say so, and show what there is.
      r = await Rebrickable.searchParts(q, key);
      r.parts.forEach(function (x) { x.otherColors = true; });
      return r;
    }
    function load(page) {
      var mine = ++run, q = asked.q;
      draw(true);
      note.textContent = "Searching…";
      ask(q, Store.getSetting("apiKey", ""), page).then(function (r) {
        if (mine !== run) return; // typed something else meanwhile
        var have = {};
        found.forEach(function (p) { have[p.partNumber.toLowerCase()] = true; });
        found = found.concat(r.parts.filter(function (p) { return !have[p.partNumber.toLowerCase()]; }));
        // Best answers first, the owner's own among equals. More pages only add to the end.
        if (!page) found = Rebrickable.rankParts(found, q);
        next = r.next;
        note.textContent = !found.length ? "No part matches. Try fewer words, like “plate 2 x 4” or “wheel”."
          : found.every(function (p) { return p.otherColors; }) ? "Nothing like this in " + asked.color.name + ". These come in other colors." : "Pick the one that matches your part.";
        if (!page) settle();
        draw();
      }).catch(function (err) {
        if (mine !== run) return;
        next = page || null;
        note.textContent = err.code === "missingKey"
          ? "Add your free Rebrickable API key in Settings to search every LEGO part." +
            (found.length ? " These are from your collection." : "")
          : err.message;
        if (!page) settle();
        draw();
      });
    }
    // In the form: the only match, or the one with exactly this number or name, is chosen right away.
    function settle() {
      if (!form) return;
      var is = function (p) { return Rebrickable.partRank(p, asked.q) <= 1; };
      var best = Rebrickable.rankParts(found.filter(function (p) { return !p.otherColors && is(p); }), asked.q)[0] || (found.length === 1 ? found[0] : null);
      if (best) {
        if (/^\d[\w.-]*$/.test(asked.q)) { found = []; next = null; }
        chosen = best; open = false;
        note.textContent = "";
      }
      form.auto(best || null, asked, !found.length && !best);
    }
    function search() {
      clearTimeout(timer);
      var q = form ? input.value.trim() : tidySearch(input.value);
      if (q === last) return;
      if (form) form.changed();
      asked = form ? form.read(q) : { q: q, color: null, hint: "" };
      found = []; next = null; shown = FIND_STEP; chosen = null; open = document.activeElement === input;
      if (asked.q.length < 2) {
        clear(); last = q;
        if (asked.color) note.textContent = asked.color.name + ", and which part? Like “" + asked.color.name.toLowerCase() + " 2x2 brick”.";
        return;
      }
      last = q;
      found = ownedParts(asked.q, asked.color ? asked.color.id : -1).slice(0, 5);
      load(null);
    }
    on(input, "input", function () { clearTimeout(timer); timer = setTimeout(search, 600); });
    on(input, "keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); search(); } });
    if (form) {
      on(input, "click", function () { drop(true); });
      on(input, "keydown", function (e) {
        if (e.key === "Escape" && !box.hidden) { e.preventDefault(); drop(false); }
        if (e.key === "ArrowDown" && found.length) { e.preventDefault(); drop(true); var b = $("button", box); if (b && !box.hidden) b.focus(); }
      });
      on(box, "keydown", function (e) {
        var step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0, rows = $all("button", box);
        if (step) { e.preventDefault(); (rows[rows.indexOf(document.activeElement) + step] || (step < 0 ? input : rows[rows.length - 1])).focus(); }
        if (e.key === "Escape") { e.preventDefault(); input.focus(); drop(false); }
      });
      on(box, "mousedown", function (e) { e.preventDefault(); }); // keeps the focus in the field
      var left = function (e) { if (e.relatedTarget !== input && !box.contains(e.relatedTarget)) drop(false); };
      on(input, "blur", left); on(box, "focusout", left);
    }
    return { search: search, again: function () { if (last && /[a-z]{3}/i.test(last)) { last = ""; search(); } }, settled: function (text) { clearTimeout(timer); input.value = last = text; } };
  }

  // ---------- Add part ----------
  // One field after another: the part, its color, how many, and where (the owner's wireframe, Dec 2026).
  // o: { line: a part and color that are already known, found: a sentence, when these were not located until now,
  //   source: the set in pieces they're for, back: what to show when done, draft and files: what was entered before
  //   Batch was ticked, or unticked, said and count: when adding one part after another, place: the last one's location }.
  var BRICK = '<svg viewBox="0 0 34 24" aria-hidden="true"><path d="M5 4h8v4H5zM21 4h8v4h-8zM1 8h32v14H1z"/></svg>';
  function addPart(o) {
    o = o || {};
    var st = o.draft || { text: "", part: null, color: undefined, wanted: null, typed: "", n: "1", known: !!(o.found || o.place), split: false, one: o.place || "", rows: [], byHand: false, name: "" };
    var fixed = !!o.line, comes = null, all = [], list = null, run = 0, loading = false; // comes: the colors the part comes in, when known
    if (fixed) {
      st.part = { partNumber: o.line.partNumber, name: o.line.partName, imageURL: o.line.imageURL };
      st.color = o.line.colorID >= 0 ? { id: o.line.colorID, name: o.line.colorName, rgb: o.line.colorRGB, imageURL: o.line.imageURL } : null;
    }
    var done = function () { if (o.back) o.back(); else closeDialog(); };
    openDialog('<div class="add-head"><h2 id="a-name"></h2>' + (fixed ? "" : '<label class="check"><input type="checkbox" id="a-batch"> Batch</label>') + "</div>" +
      (o.said ? '<p class="added" id="a-added" role="status">✓ ' + esc(o.said) + (o.count > 1 ? " " + num(o.count) + " parts added so far." : "") + "</p>" : "") +
      (o.found ? '<p style="margin:0" id="a-found">' + esc(o.found) + "</p>" : "") +
      '<form id="a-form" autocomplete="off"><div class="a-pic" id="a-pic"></div>' +
      (fixed ? '<p class="muted" id="a-fixed"></p>' :
        '<div><label>Element ID<input id="find-q" type="search" autocomplete="off" spellcheck="false" placeholder="3001" role="combobox" aria-expanded="false" aria-controls="find-results"></label>' +
        '<p class="muted small" id="find-status" role="status"></p><ul id="find-results" class="float" hidden></ul>' +
        '<button type="button" id="a-hand" hidden>Add it by hand</button><label id="a-hand-box" hidden>Name<input id="a-hand-name" placeholder="Brick 2 x 4"></label></div>' +
        '<div id="a-step-color" hidden><label for="a-color">Color</label><div class="a-combo" id="a-combo"><span id="a-swatch"></span><input id="a-color" role="combobox" aria-expanded="false" aria-controls="a-colors" autocomplete="off" spellcheck="false" placeholder="Red">' +
        '<button type="button" id="a-open" tabindex="-1" aria-label="Show the colors">▾</button></div><ul class="a-list float" id="a-colors" role="listbox" aria-label="Colors" hidden></ul>' +
        '<p class="small" id="a-color-note" role="status"></p></div>') +
      '<div id="a-step-n" hidden><label>Quantity<input id="a-n" type="number" min="1" max="100000" inputmode="numeric"></label>' +
      '<div class="a-checks"><label class="check"><input type="checkbox" id="a-known"> Location known</label><label class="check" id="a-split-box"><input type="checkbox" id="a-split"> In Different Locations</label></div>' +
      '<div id="a-places" style="display:grid;gap:10px"></div><button type="button" id="a-more">+ Add location</button><p class="muted small" id="a-rest" role="status"></p>' +
      '<label class="check" id="a-same-box"><input type="checkbox" id="a-same" checked> <span></span></label></div>' +
      '<p class="error" id="a-error" role="alert" hidden></p>' +
      '<div class="actions"><button type="button" id="a-cancel">' + (o.count ? "Done" : "Cancel") + "</button>" +
      // Enter presses the main button: while adding many, that's the one that goes on.
      (fixed ? "" : '<button type="button" id="a-other" hidden>' + (o.count ? "Save and finish" : "Save and add another") + "</button>") +
      '<button class="primary" type="submit" id="a-save" hidden>' + (o.count ? "Save and add another" : "Save") + "</button></div></form>", function (root) {
      var q = $("#find-q", root), colorEl = $("#a-color", root), nEl = $("#a-n", root), finder = null;
      var total = function () { return Math.min(100000, Math.max(0, parseInt(st.n, 10) || 0)); };
      var fail = function (text, el) { var e = $("#a-error", root); e.textContent = text; e.hidden = !text; if (el) el.focus(); };
      var picture = function () { return st.color && st.color.imageURL || (st.part ? st.part.imageURL : ""); };

      // ---- What's shown, from what's chosen so far
      function draw() {
        var name = $("#a-name", root);
        name.textContent = st.part ? st.part.name || "Type its name" : "No brick selected";
        name.className = st.part ? "" : "muted";
        $("#a-pic", root).innerHTML = picture() ? '<img alt="" src="' + esc(picture()) + '" onerror="this.style.visibility=\'hidden\'">' : BRICK;
        if (fixed) $("#a-fixed", root).innerHTML = esc(st.part.partNumber) + " · " + (st.color ? swatch(st.color.rgb) + esc(st.color.name) : "color not written down");
        else {
          $("#a-step-color", root).hidden = !st.part;
          $("#a-hand-box", root).hidden = !st.byHand;
          $("#a-swatch", root).innerHTML = st.color ? swatch(st.color.rgb) : "";
          $("#a-combo", root).classList.toggle("known", !!(st.color && swatch(st.color.rgb)));
        }
        var ready = !!st.part && st.color !== undefined;
        $("#a-step-n", root).hidden = $("#a-save", root).hidden = !ready;
        if ($("#a-other", root)) $("#a-other", root).hidden = !ready;
        drawPlaces();
        placeFloats();
      }

      // ---- Color: only the ones this part comes in
      function choices() {
        if (!comes) return sortForGrid(all);
        return comes.map(function (x) { var c = all.find(function (y) { return y.id === x.colorID; }); return c ? Object.assign({ imageURL: x.imageURL, elements: x.elements }, c) : null; }).filter(Boolean);
      }
      function drawList(open, typed) {
        var word = String(typed || "").trim().toLowerCase().replace(/grey/g, "gray");
        list = choices().filter(function (c) { return !word || c.name.toLowerCase().indexOf(word) >= 0; });
        var ul = $("#a-colors", root);
        ul.innerHTML = list.map(function (c, i) {
          return '<li><button type="button" role="option" tabindex="-1" data-i="' + i + '" aria-selected="' + !!(st.color && st.color.id === c.id) + '">' + swatch(c.rgb) + "<span>" + esc(c.name) + "</span></button></li>";
        }).join("") + (word ? "" : '<li><button type="button" role="option" tabindex="-1" data-i="none" aria-selected="' + (st.color === null) + '"><span class="no-color">?</span><span>Not sure</span></button></li>');
        ul.hidden = !open || loading || !ul.innerHTML;
        colorEl.setAttribute("aria-expanded", String(!ul.hidden));
        placeFloats();
      }
      function noteColor(html) { $("#a-color-note", root).innerHTML = html || ""; }
      function setColor(c) {
        st.color = c; st.wanted = null; st.typed = c ? c.name : c === null ? "Not sure" : st.typed;
        colorEl.value = st.typed;
        drawList(false);
        noteColor(c && c.elements && c.elements.length ? '<span class="muted">LEGO element ' + esc(c.elements.slice(0, 3).join(", ")) + "</span>" : "");
        fail(""); draw();
        if (c && !c.imageURL) colorPicture(c);
      }
      function colorPicture(c) {
        var key = Store.getSetting("apiKey", ""), n = st.part.partNumber;
        var mine = Store.data.holdings.find(function (h) { return h.colorID === c.id && h.imageURL && h.partNumber.toLowerCase() === n.toLowerCase(); });
        if (mine) { c.imageURL = mine.imageURL; draw(); return; }
        if (!key || st.byHand) return;
        Rebrickable.getPartColorImage(n, c.id, key).then(function (url) { if (url && st.color === c) { c.imageURL = url; draw(); } }).catch(function () { /* the plain picture stays */ });
      }
      // A color this part doesn't come in: say so, and offer the one it comes in most.
      function noColor(name) {
        var best = choices()[0], known = findColor(all, name);
        st.color = undefined; st.typed = name;
        colorEl.value = name;
        if (!all.length) { noteColor('<span class="error">The colors couldn\'t be loaded. Check the Rebrickable API key in Settings, or choose “Not sure”.</span>'); drawList(true); draw(); return; }
        noteColor('<span class="error">' + (known ? "This part doesn't come in " + esc(known.name) + "." : "No color “" + esc(name) + "”.") + "</span>" +
          (comes && best ? ' <button type="button" id="a-common">' + swatch(best.rgb) + "Use " + esc(best.name) + ", " + (choices().length > 1 ? "its most common" : "its only color") + "</button>" : ""));
        on($("#a-common", root), "click", function () { setColor(best); nEl.select(); });
        draw();
      }
      // What was typed in Color, once it's finished.
      function readColor() {
        var name = colorEl.value.trim().replace(/grey/gi, "gray");
        if (st.color !== undefined && st.typed.toLowerCase() === name.toLowerCase()) return true;
        if (!name) { st.color = undefined; st.typed = ""; noteColor(""); draw(); return false; }
        if (/^not sure$/i.test(name)) { setColor(null); return true; }
        var c = findColor(choices(), name);
        if (c) { setColor(c); return true; }
        noColor(name);
        return false;
      }
      // Colors arrive after the part does. Then the color that was typed along with it can be filled in.
      async function loadPartColors() {
        var mine = ++run, part = st.part, key = Store.getSetting("apiKey", "");
        comes = null; loading = true; drawList(false);
        if (!all.length) { all = await loadColors(); if (mine !== run) return; }
        if (key && !st.byHand) {
          noteColor('<span class="muted">Looking up its colors…</span>');
          try { var got = await Rebrickable.getPartColors(part.partNumber, key); if (mine !== run) return; if (got.length) comes = got; }
          catch (e) { if (mine !== run) return; /* every color, then */ }
          noteColor("");
        }
        loading = false;
        var here = choices();
        if (st.color) { // chosen already: only its picture and element numbers can be new
          var same = here.find(function (c) { return c.id === st.color.id; });
          if (same) setColor(Object.assign({}, same, { imageURL: same.imageURL || st.color.imageURL })); else if (comes && !part.color) noColor(st.color.name); else setColor(st.color);
          return;
        }
        if (st.color === null) return;
        if (st.wanted) {
          var c = st.wanted.color && here.find(function (x) { return x.id === st.wanted.color.id; });
          if (c) { setColor(c); return; }
          if (st.wanted.color) { noColor(st.wanted.color.name); return; }
          if (st.wanted.hint && here.some(function (x) { return x.name.toLowerCase().indexOf(st.wanted.hint) >= 0; })) { colorEl.value = st.wanted.hint; drawList(true, st.wanted.hint); return; }
        }
        if (comes && here.length === 1) { setColor(here[0]); return; }
        if (document.activeElement === colorEl) drawList(true, colorEl.value);
      }

      // ---- The part
      function setPart(p, asked) {
        st.part = p; st.byHand = false; st.color = undefined; st.typed = ""; colorEl.value = "";
        st.wanted = asked && (asked.color || asked.hint) ? { color: asked.color, hint: asked.hint } : null;
        if (p.color) st.color = Object.assign({ imageURL: p.imageURL }, p.color);
        $("#a-hand", root).hidden = true;
        noteColor(""); fail(""); draw(); loadPartColors();
      }
      if (!fixed) {
        finder = bindPartSearch(root, function (p, asked) { setPart(p, asked); colorEl.focus(); }, {
          read: function (text) { return readQuery(text, all); },
          changed: function () { run++; st.part = null; st.byHand = false; st.color = undefined; st.wanted = null; $("#a-hand", root).hidden = true; draw(); },
          auto: function (p, asked, nothing) { if (p) setPart(p, asked); else $("#a-hand", root).hidden = !nothing; }
        });
        q.value = st.text || (st.part ? st.part.partNumber : "");
        if (st.part) finder.settled(q.value); else if (q.value) q.dispatchEvent(new Event("input"));
        on(q, "input", function () { st.text = q.value; });
        // Moving on: the field shows the number of the part that was found.
        on(q, "change", function () { if (st.part && !st.byHand && !$("#find-status", root).textContent.match(/^Searching/)) { st.text = st.part.partNumber; finder.settled(st.text); } });
        on($("#a-hand", root), "click", function () {
          var typed = q.value.trim(), number = /^\S*\d\S*$/.test(typed);
          st.part = { partNumber: number ? typed : "?", name: number ? "" : typed, imageURL: "" }; st.byHand = true; st.name = st.part.name;
          $("#a-hand", root).hidden = true; $("#find-status", root).textContent = "";
          draw(); $("#a-hand-name", root).value = st.name; $("#a-hand-name", root).focus(); loadPartColors();
        });
        $("#a-hand-name", root).value = st.name;
        on($("#a-hand-name", root), "input", function (e) { st.name = st.part.name = e.target.value.trim(); $("#a-name", root).textContent = st.name || "Type its name"; });
        colorEl.value = st.typed;
        on(colorEl, "focus", function () { colorEl.select(); drawList(true); });
        on(colorEl, "input", function () {
          var c = findColor(choices(), colorEl.value);
          st.color = c || undefined; st.typed = c ? c.name : "";
          noteColor(""); draw(); drawList(true, colorEl.value);
          if (c && !c.imageURL) colorPicture(c);
        });
        on(colorEl, "keydown", function (e) {
          if (e.key === "Escape" && !$("#a-colors", root).hidden) { e.preventDefault(); drawList(false); }
          if (e.key === "ArrowDown") { e.preventDefault(); drawList(true, st.color ? "" : colorEl.value); var b = $("#a-colors button", root); if (b) b.focus(); }
          if (e.key !== "Enter") return;
          e.preventDefault();
          if (!findColor(choices(), colorEl.value) && colorEl.value.trim() && list && list.length) setColor(list[0]); else if (!readColor()) return;
          nEl.select();
        });
        on($("#a-colors", root), "keydown", function (e) {
          var step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0, all = $all("#a-colors button", root), to = all[all.indexOf(document.activeElement) + step];
          if (step) { e.preventDefault(); (to || (step < 0 ? colorEl : all[all.length - 1])).focus(); }
        });
        on($("#a-step-color", root), "focusout", function (e) {
          if (e.relatedTarget && $("#a-step-color", root).contains(e.relatedTarget)) return;
          var leave = function () { drawList(false); if (st.part && dialog.open && colorEl.isConnected) readColor(); };
          // Leaving with a click: folding the list moves what's below it, so wait until the click has landed.
          if (pressed) lifted = leave; else leave();
        });
        var pressed = false, lifted = null;
        var lift = function () { pressed = false; if (lifted) { setTimeout(lifted, 0); lifted = null; } };
        on($("#a-form", root), "pointerdown", function () {
          pressed = true;
          ["pointerup", "pointercancel"].forEach(function (t) { document.addEventListener(t, lift, { once: true }); });
        });
        // Keeps the focus in the field, so that leaving it doesn't read half a word first.
        on($("#a-colors", root), "mousedown", function (e) { e.preventDefault(); });
        on($("#a-open", root), "mousedown", function (e) { e.preventDefault(); });
        on($("#a-open", root), "click", function () { var open = $("#a-colors", root).hidden; colorEl.focus(); drawList(open); });
        on($("#a-colors", root), "click", function (e) {
          var b = e.target.closest("[data-i]");
          if (!b) return;
          setColor(b.dataset.i === "none" ? null : list[+b.dataset.i]);
          nEl.select();
        });
        on($("#a-batch", root), "change", function () { run++; addMany(st, o.files); });
      }

      // ---- How many, and where
      var complete = Store.data.sets.filter(function (s) { return s.status === "complete"; }).sort(byName), bins = Store.data.locations.length;
      var spots = bins + complete.length, most = Math.max(bins, Math.min(2, spots)); // "Add location" goes away once there's a row for every bin
      function placeOptions(chosen, taken) {
        var option = function (v, name) { return '<option value="' + esc(v) + '"' + (v === chosen ? " selected" : "") + (v !== chosen && taken[v] ? " disabled" : "") + ">" + esc(name) + "</option>"; };
        return '<option value="">Select</option>' + Store.data.locations.slice().sort(byName).map(function (l) { return option("bin:" + l.id, l.name + (l.purpose ? " · " + l.purpose : "")); }).join("") +
          (complete.length ? '<optgroup label="Inside a complete set">' + complete.map(function (s) { return option("set:" + s.id, s.name + " (" + s.setNumber + ")"); }).join("") + "</optgroup>" : "");
      }
      var splitting = function () { return st.known && st.split && total() > 1 && spots > 1; };
      var placed = function (but) { return st.rows.reduce(function (n, r) { return n + (r === but ? 0 : r.n); }, 0); };
      function drawPlaces() {
        var split = splitting(), n = total();
        $("#a-known", root).checked = st.known; $("#a-split", root).checked = st.split;
        $("#a-split-box", root).hidden = !st.known || n < 2 || spots < 2;
        while (split && st.rows.length < 2) st.rows.push({ to: st.rows.length ? "" : st.one, n: 1 });
        // Fewer pieces than were given a place: the last ones give way.
        for (var i = st.rows.length - 1, over = placed() - n; split && i >= 0 && over > 0; i--) { var less = Math.min(over, st.rows[i].n); st.rows[i].n -= less; over -= less; }
        var taken = {};
        st.rows.forEach(function (r) { if (r.to) taken[r.to] = true; });
        $("#a-places", root).innerHTML = !st.known ? "" : !spots ? '<p class="muted">You have no locations yet. Add one on the <a href="#locations">Locations</a> page first.</p>'
          : !split ? '<div class="a-place one"><label>Location<select id="a-one">' + placeOptions(st.one, {}) + "</select></label></div>"
          : st.rows.map(function (r, i) {
            return '<div class="a-place" data-row="' + i + '"><label>Location ' + (i + 1) + "<select>" + placeOptions(r.to, taken) + "</select></label>" +
              '<label>Quantity<input type="number" min="0" inputmode="numeric" value="' + r.n + '"></label>' +
              (st.rows.length > 2 ? '<button type="button" aria-label="Remove location ' + (i + 1) + '">✕</button>' : "") + "</div>";
          }).join("");
        $("#a-more", root).hidden = !split || st.rows.length >= most;
        drawRest();
      }
      function drawRest() {
        var n = total(), rest = n - placed(), split = splitting(), key = st.part && st.color !== undefined ? Store.groupKey(fields()) : "";
        $all("#a-places input", root).forEach(function (x, i) { x.max = n - placed(st.rows[i]); });
        $("#a-rest", root).textContent = !st.known ? "These will be saved as not located." : !split ? "" : rest ? num(rest) + " of " + num(n) + " left. " + (rest === 1 ? "It" : "They") + "'ll be saved as not located." : "All " + num(n) + " have a location.";
        // Ones logged before without a location may be these same ones.
        var nowhere = key && st.known && !o.found ? Store.loggedNowhere(key) : 0;
        $("#a-same-box", root).hidden = !nowhere;
        $("#a-same-box span", root).textContent = "You have " + num(nowhere) + " of these as not located. I found them, so don't count them twice.";
      }
      function fields() {
        return { partNumber: st.part.partNumber, partName: st.part.name || "Part " + st.part.partNumber, imageURL: picture(),
          colorID: st.color ? st.color.id : -1, colorName: st.color ? st.color.name : "Unknown", colorRGB: st.color ? st.color.rgb : "" };
      }
      nEl.value = st.n;
      on(nEl, "input", function () { st.n = nEl.value; drawPlaces(); });
      on($("#a-known", root), "change", function (e) { st.known = e.target.checked; drawPlaces(); });
      on($("#a-split", root), "change", function (e) { st.split = e.target.checked; drawPlaces(); });
      on($("#a-more", root), "click", function () {
        st.rows.push({ to: "", n: Math.min(1, total() - placed()) });
        drawPlaces(); $all("#a-places select", root).pop().focus();
      });
      on($("#a-places", root), "change", function (e) {
        var row = e.target.closest("[data-row]");
        if (e.target.id === "a-one") st.one = e.target.value;
        else if (row && e.target.tagName === "SELECT") { st.rows[+row.dataset.row].to = e.target.value; drawPlaces(); $('[data-row="' + row.dataset.row + '"] select', root).focus(); }
        else if (row) e.target.value = st.rows[+row.dataset.row].n;
        fail("");
      });
      on($("#a-places", root), "input", function (e) {
        var row = e.target.closest("[data-row]");
        if (!row || e.target.tagName !== "INPUT") return;
        // Never more than there are: what's too much is taken off right away.
        var r = st.rows[+row.dataset.row], n = Math.max(0, parseInt(e.target.value, 10) || 0), room = total() - placed(r);
        r.n = Math.min(n, room);
        if (n > room) e.target.value = r.n;
        drawRest();
      });
      on($("#a-places", root), "click", function (e) {
        if (e.target.closest("a")) { closeDialog(); return; }
        var b = e.target.closest("[data-row] > button");
        if (b) { st.rows.splice(+b.parentNode.dataset.row, 1); drawPlaces(); }
      });

      // ---- Saving
      var goOn = !!o.count;
      on($("#a-cancel", root), "click", done);
      on($("#a-other", root), "click", function () { goOn = !o.count; $("#a-form", root).requestSubmit(); goOn = !!o.count; });
      on($("#a-form", root), "submit", function (e) {
        e.preventDefault();
        var n = total(), split = splitting(), to = function (v) { return v.indexOf("set:") === 0 ? { setID: v.slice(4) } : { locationID: v.slice(4) || null }; };
        if (!st.part) return;
        if (st.byHand && !st.part.name && st.part.partNumber === "?") { fail("Give it a name.", $("#a-hand-name", root)); return; }
        if (!fixed && !readColor()) { fail("Choose a color, or “Not sure”.", colorEl); return; }
        if (n < 1) { fail("How many are there?", nEl); return; }
        var places = [];
        if (st.known && !split) {
          if (!st.one) { fail("Select the location, or untick “Location known”.", $("#a-one", root)); return; }
          places.push(Object.assign(to(st.one), { quantity: n }));
        } else if (split) {
          var open = st.rows.findIndex(function (r) { return r.n && !r.to; });
          if (open >= 0) { fail("Select location " + (open + 1) + ", or set its quantity to 0.", $('[data-row="' + open + '"] select', root)); return; }
          st.rows.forEach(function (r) { if (r.n) places.push(Object.assign(to(r.to), { quantity: r.n })); });
          if (n > placed()) places.push({ locationID: null, quantity: n - placed() });
        } else places.push({ locationID: null, quantity: n });
        var gone = places.some(function (p) { return p.locationID && !Store.location(p.locationID) || p.setID && !Store.data.sets.some(function (s) { return s.id === p.setID && s.status === "complete"; }); });
        if (gone) { fail("One of these locations was deleted meanwhile. Select another."); st.one = ""; st.rows = []; drawPlaces(); return; }
        var part = fields(), same = !$("#a-same-box", root).hidden && $("#a-same", root).checked;
        var r = Store.addPieces(part, places, { source: o.source, found: !!o.found || same });
        var said = num(n) + " × " + part.partName + (st.color ? ", " + part.colorName : "") + ": " + places.map(function (p) {
          var set = p.setID && Store.data.sets.find(function (s) { return s.id === p.setID; });
          return (places.length > 1 ? num(p.quantity) + " " : "") + (set ? "in " + set.name : p.locationID ? "in " + Store.location(p.locationID).name : "not located");
        }).join(", ") + "." + (r.more < n ? " " + (r.more ? num(n - r.more) + " of them were" : n === 1 ? "It was" : "They were") + " already counted as not located, so your total " + (r.more ? "went up by " + num(r.more) : "stays the same") + "." : "");
        if (goOn) addPart({ said: said, count: (o.count || 0) + 1, place: st.known && !split ? st.one : "" });
        else { toast("Added " + said); done(); }
      });

      draw();
      if (fixed) { if (!st.color || !st.color.imageURL) loadColors().then(function () { if (st.color) colorPicture(st.color); }); }
      else if (st.part) loadPartColors();
      else loadColors().then(function (c) {
        all = c;
        if (st.color === undefined && $("#find-q", root).isConnected) finder.again(); // words typed before the colors were known
      });
    });
    if (fixed) $("#a-n").select(); else if (!st.part) $("#find-q").focus();
  }

  // Edit one entry. back: what to show when done, instead of just closing (the part's breakdown).
  function editHolding(id, back) {
    if (id.indexOf("unlocated|") === 0) {
      // Found some of the pieces that weren't located: that's logging them.
      var u = Store.entries().find(function (x) { return x.id === id; });
      if (u) addPart({ line: u, back: back, found: "Up to " + num(u.quantity) + " of these are not located yet, for " + waitingFor(u.key) +
        ". The ones you log here stop being “not located”, so your total stays the same." });
      return;
    }
    var h = Store.data.holdings.find(function (x) { return x.id === id; });
    if (!h) return;
    var opened = Object.assign({}, h), v = h; // opened: as the form shows it, to tell what was changed
    var inSet = Store.placeOf(h).set;
    var done = function () { if (back) back(); else closeDialog(); };
    var colors = [];
    var imageURL = v.imageURL;
    var autoName = null;           // the name we filled in, so we only replace our own text
    var lastLooked = v.partNumber.trim().toLowerCase();
    var timer = null;

    openDialog(
      '<h2>' + esc(h.partName) + ' <span class="muted" style="font-weight:500">· ' + esc(placeLabel(h)) + "</span></h2>" +
      '<img id="f-img" alt="" style="max-height:140px;max-width:100%;object-fit:contain;background:#fff;border-radius:8px;justify-self:start"' +
        (imageURL ? ' src="' + esc(imageURL) + '"' : " hidden") + ">" +
      '<form id="part-form" class="grid2">' +
      '<label>Part number<input id="f-number" value="' + esc(v.partNumber) + '" placeholder="for example 3001" autocomplete="off" spellcheck="false"></label>' +
      '<label><span>Color <span id="f-swatch"></span></span><input id="f-color" autocomplete="off" value="' +
        esc(v.colorName === "Unknown" ? "" : v.colorName) + '" placeholder="Pick below, or type to narrow"></label>' +
      '<details id="color-box" style="grid-column:1/-1"><summary>Colors</summary>' +
      '<p class="muted small" id="f-color-hint" style="margin:6px 0"></p>' +
      '<div class="color-grid" id="color-grid" role="group" aria-label="Colors"></div></details>' +
      '<p class="muted small" id="f-status" role="status" style="grid-column:1/-1;margin:0"></p>' +
      '<label style="grid-column:1/-1">Name<input id="f-name" value="' + esc(v.partName) + '" placeholder="for example Brick 2 x 4"></label>' +
      '<label>Quantity<input id="f-qty" type="number" min="0" max="100000" inputmode="numeric" value="' + esc(v.quantity) + '"></label>' +
      (inSet
        ? '<p class="small" style="margin:0;align-self:end">Inside the complete set <strong>' + esc(inSet.name) +
          "</strong>. To put these pieces in a bin, take the set apart on <a href=\"#set-" + esc(inSet.id) + "\">its page</a>.</p>"
        : '<label>Stored in<select id="f-loc">' + locationOptions(v.locationID) + "</select></label>") +
      '<div id="f-for-box" style="grid-column:1/-1" hidden></div>' +
      (h.isEstimate ? '<p class="muted small" style="grid-column:1/-1;margin:0">This count was a rough estimate. Saving makes it exact.</p>' : "") +
      '<label style="grid-column:1/-1">Notes<textarea id="f-notes">' + esc(v.notes) + "</textarea></label>" +
      (inSet ? '<p class="muted small" style="grid-column:1/-1;margin:0">From set ' + esc(h.source) + "</p>" : "") +
      '<p class="error" id="f-error" style="grid-column:1/-1;margin:0" hidden></p>' +
      '<div class="actions" style="grid-column:1/-1">' +
      '<button type="button" class="danger" id="f-delete" style="margin-right:auto">Delete</button>' +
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

        // Which set in pieces these are for. Only asked when one uses this part.
        var forSet = v.source;
        function drawFor() {
          var box = $("#f-for-box", root), n = numberEl.value.trim();
          if (inSet) return;
          var c = findColor(colors, colorEl.value) || (colorEl.value === v.colorName ? { id: v.colorID } : null);
          var lines = n && c ? Store.linesFor(Store.groupKey({ partNumber: n, colorID: c.id, colorName: "" })) : [];
          var options = lines.map(function (l) { return { tag: Store.tagOf(l.set), name: l.set.name + " (" + l.set.setNumber + ")" }; });
          var kept = v.source !== "loose" && !options.some(function (o) { return o.tag === v.source; })
            ? Store.piecedSets().find(function (s) { return Store.tagOf(s) === v.source; }) : null;
          if (kept) options.push({ tag: v.source, name: kept.name + " (" + kept.setNumber + ")" });
          box.hidden = !options.length;
          box.innerHTML = options.length ? '<label>For which set?<select id="f-for"><option value="loose">Whichever needs it first, by your set order</option>' +
            options.map(function (o) { return '<option value="' + esc(o.tag) + '"' + (o.tag === forSet ? " selected" : "") + ">Only " + esc(o.name) + "</option>"; }).join("") +
            "</select></label>" : "";
          on($("#f-for", box), "change", function (e) { forSet = e.target.value; });
        }

        // Part number -> name and picture: first from parts already owned, then Rebrickable.
        function lookUpPart() {
          var n = numberEl.value.trim();
          if (n.toLowerCase() === lastLooked) return;
          lastLooked = n.toLowerCase();
          if (!n) { status(""); return; }
          var same = Store.entries().filter(function (x) { return x.partNumber.toLowerCase() === n.toLowerCase() && x !== h; });
          var known = same.find(function (x) { return x.imageURL; }) || same[0];
          partColors = null; setColorOptions();
          if (known) { fill(known.partName, known.imageURL, "✓ " + known.partName + " (from your collection)"); fetchPartColors(n); colorImage(); return; }
          var key = Store.getSetting("apiKey", "");
          if (!key) { showImage(""); status("Add your Rebrickable API key in Settings to fill this in automatically."); return; }
          status("Looking up " + n + "…");
          var find = !Rebrickable.looksLikeElement(n) ? Rebrickable.getPart(n, key)
            : Rebrickable.getElement(n, key).catch(function (e) {
              if (e.code !== "notFound") throw e;
              return Rebrickable.getPart(n, key);
            });
          find.then(function (p) {
            if (numberEl.value.trim().toLowerCase() !== n.toLowerCase()) return; // typed something else meanwhile
            if (p.color) { useElement(p, n); return; }
            fill(p.name, p.imageURL, "✓ " + p.name + " (from Rebrickable)");
            fetchPartColors(n);
            colorImage();
          }).catch(function (err) {
            if (numberEl.value.trim().toLowerCase() !== n.toLowerCase()) return;
            showImage("");
            status(err.message, err.code !== "notFound");
          });
        }
        // An element number says both the part and its color.
        function useElement(p, n) {
          clearTimeout(timer); clearTimeout(colorTimer);
          numberEl.value = p.partNumber;
          lastLooked = p.partNumber.toLowerCase();
          if (!colors.some(function (c) { return c.id === p.color.id; })) colors.push(p.color);
          colorEl.value = p.color.name;
          colorFilter = "";
          lastColorKey = lastLooked + "|" + p.color.id; // it came with its own picture
          partColors = null; setColorOptions();
          if (!nameEl.value.trim() || nameEl.value === autoName) nameEl.value = autoName = p.name;
          showImage(p.imageURL);
          drawSwatch(); drawFor();
          fetchPartColors(p.partNumber);
          status("✓ Element " + n + " is " + p.name + " in " + p.color.name + ". Now enter how many.");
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
        var colorFilter = "";        // what was typed in Color, to narrow the grid
        function markColor() {
          var cur = colorEl.value.trim().toLowerCase();
          $all("#color-grid button", root).forEach(function (b) {
            b.setAttribute("aria-pressed", String(b.dataset.color.toLowerCase() === cur));
          });
        }
        function setColorOptions() {
          var ids = {};
          (partColors || []).forEach(function (pc) { ids[pc.colorID] = true; });
          var shown = partColors ? colors.filter(function (c) { return ids[c.id]; }) : colors;
          var typed = colorFilter.trim().toLowerCase();
          var tiles = sortForGrid(typed ? shown.filter(function (c) { return c.name.toLowerCase().indexOf(typed) >= 0; }) : shown);
          var grid = $("#color-grid", root);
          grid.innerHTML = (typed || !shown.length ? "" : '<button type="button" data-color=""><span class="chip-color none">?</span><span>Not sure</span></button>') +
            tiles.map(function (c) {
              var rgb = /^#?[0-9a-f]{6}$/i.test(c.rgb || "") ? "#" + c.rgb.replace("#", "") : "transparent";
              return '<button type="button" data-color="' + esc(c.name) + '"><span class="chip-color' + (isTrans(c) ? " trans" : "") +
                '" style="--c:' + rgb + '"></span><span>' + esc(c.name) + "</span></button>";
            }).join("") + (typed && !tiles.length ? '<p class="muted small">No color here matches “' + esc(colorFilter.trim()) + "”.</p>" : "");
          markColor();
          $("#f-color-hint", root).textContent = partColors
            ? "This part comes in " + shown.length + (shown.length === 1 ? " color" : " colors") + ". Leave the color blank if you don't know it."
            : colors.length ? "Pick one of Rebrickable's colors, or leave it blank if you don't know it."
            : "Colors appear here once your Rebrickable API key is in Settings.";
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

        on(numberEl, "input", function () { drawFor(); clearTimeout(timer); timer = setTimeout(lookUpPart, 600); });
        on(numberEl, "change", function () { clearTimeout(timer); lookUpPart(); });
        var colorTimer = null;
        on(colorEl, "input", function () { drawSwatch(); drawFor(); clearTimeout(colorTimer); colorTimer = setTimeout(colorImage, 400);
          colorFilter = colorEl.value; $("#color-box", root).open = true; setColorOptions(); });
        on($("#color-grid", root), "click", function (e) {
          var b = e.target.closest("[data-color]");
          if (!b) return;
          var narrowed = !!colorFilter;
          clearTimeout(colorTimer);
          colorEl.value = b.dataset.color;
          colorFilter = "";
          if (narrowed) {
            setColorOptions();
            b = $all("#color-grid button", root).find(function (x) { return x.dataset.color === colorEl.value; });
            if (b) { b.focus({ preventScroll: true }); b.scrollIntoView({ block: "nearest" }); }
          } else markColor();
          drawSwatch();
          drawFor();
          colorImage();
        });
        loadColors().then(function (list) {
          colors = list.sort(byName);
          setColorOptions();
          drawSwatch();
          drawFor();
          colorImage(); // fixes the picture of a part added before this existed
        });
        drawSwatch();
        drawFor();
        if (v.partNumber) fetchPartColors(v.partNumber);

        on($("#f-cancel", root), "click", done);
        on($("a[href^='#set-']", root), "click", closeDialog);
        on($("#f-delete", root), "click", function (e) {
          if (e.target.dataset.armed) {
            var had = Store.gaps();
            Store.deleteHolding(h.id); done(); toast("Deleted.");
            if (!inSet) askAboutMissing(had, placeLabel(h));
            return;
          }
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
            isEstimate: false,
            locationID: inSet ? h.locationID : $("#f-loc", root).value || null,
            notes: $("#f-notes", root).value
          };
          if (!inSet) fields.source = $("#f-for", root) ? $("#f-for", root).value : "loose";
          // Only Rebrickable's colors are allowed (or blank for Unknown), so every color has an id and a swatch.
          var match = findColor(colors, color);
          var keepKnown = h.colorID >= 0 && color === h.colorName; // a color that already came from Rebrickable stays valid
          if (!color) { fields.colorName = "Unknown"; fields.colorID = -1; fields.colorRGB = ""; }
          else if (match) { fields.colorName = match.name; fields.colorID = match.id; fields.colorRGB = match.rgb; }
          else if (keepKnown) { fields.colorID = h.colorID; fields.colorRGB = h.colorRGB; }
          else {
            showErr(colors.length
              ? "“" + color + "” isn't one of Rebrickable's colors. Pick one from the list, or leave it blank if you don't know it."
              : "Couldn't load Rebrickable's colors. Check the API key in Settings, or leave the color blank for now.");
            colorEl.focus();
            return;
          }
          // Only what was changed here, so a change someone else made meanwhile stays.
          var current = Store.data.holdings.find(function (x) { return x.id === h.id; });
          Object.keys(fields).forEach(function (k) { if (fields[k] === opened[k]) delete fields[k]; });
          if ("quantity" in fields && current) {
            fields.quantity = Math.max(0, current.quantity + fields.quantity - opened.quantity);
          }
          var gapsBefore = Store.gaps();
          // A smaller count, of the same part: were they put somewhere else, or are they gone?
          var fewer = !inSet && current && fields.quantity < current.quantity && !("partNumber" in fields) && !("colorID" in fields) && !("source" in fields);
          if (!Store.updateHolding(h.id, fields)) toast("This entry was deleted meanwhile, so there was nothing to save.");
          done();
          if (fewer) askAboutMissing(gapsBefore, placeLabel(h));
        });
        function showErr(m) { var el = $("#f-error", root); el.textContent = m; el.hidden = false; }
      });
  }

  // ---------- Adding many pieces at once ----------
  // From a file, which Claude can make from a photo (docs/photo-instructions.md). Every row is checked with Rebrickable and shown
  // before anything is added, and a whole upload can be undone.
  var MOST_ROWS = 1000;
  var unfinished = null; // the list being checked, in case its dialog gets closed by accident
  function day(iso) { var d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" }); }
  function binName(id) { var l = Store.location(id); return l ? l.name : "not located"; }
  function markOf(text) { // the same for the same list
    var h = 2166136261;
    text = text.replace(/\s+/g, "");
    for (var i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return text.length + "-" + (h >>> 0).toString(36);
  }

  // The Add part form with Batch ticked. draft: what was entered for a single part, for when it's unticked again.
  // files: the file chosen before.
  function addMany(draft, files) {
    var key = Store.getSetting("apiKey", ""), run = 0, past = Store.uploads();
    openDialog('<div class="add-head"><h2>Add a batch</h2><label class="check"><input type="checkbox" id="a-batch" checked> Batch</label></div>' +
      (unfinished ? '<div class="status-box" style="margin:0"><p>You were checking “' + esc(unfinished.name) + '” and didn\'t add it yet.</p><button type="button" id="up-resume">Continue with it</button></div>' : "") +
      '<form id="up-form" style="display:grid;gap:14px"><label>Upload CSV<input id="up-file" type="file" accept=".csv,.tsv,.txt,text/csv,text/plain"></label>' +
      '<p class="muted small" style="margin:0">With the columns Part, Color and Quantity. You check every row before anything is added.</p>' +
      (past.length ? '<details id="up-past"><summary>Earlier uploads</summary><ul class="plain-list">' + past.map(function (u) {
        return "<li><span>" + esc(u.name) + '<br><span class="muted small">' + countOf(u.pieces, "piece") + ", " + esc(binName(u.locationID)) + ", " + esc(day(u.addedAt)) + '</span></span><button type="button" data-undo="' + esc(u.id) + '">Undo…</button></li>';
      }).join("") + "</ul></details>" : "") +
      '<p id="up-status" role="status" style="margin:0" hidden></p>' +
      '<div class="actions"><button type="button" id="up-cancel">Cancel</button><button class="primary" type="submit" id="up-next">Next</button></div></form>', function (root) {
      var fileEl = $("#up-file", root);
      var say = function (text, isError) { var s = $("#up-status", root); s.hidden = !text; s.textContent = text; s.className = isError ? "error" : "muted"; };
      if (files && files.length) fileEl.files = files;
      on($("#a-batch", root), "change", function () { run++; addPart({ draft: draft, files: fileEl.files }); });
      on($("#up-cancel", root), "click", closeDialog);
      on($("#up-resume", root), "click", function () { reviewUpload(unfinished); });
      $all("[data-undo]", root).forEach(function (b) { on(b, "click", function () { var had = fileEl.files; undoUpload(b.dataset.undo, function () { addMany(draft, had); }); }); });
      dialog.addEventListener("close", function () { run++; }, { once: true });
      on($("#up-form", root), "submit", async function (e) {
        e.preventDefault();
        var mine = ++run, file = fileEl.files[0];
        $("#up-next", root).disabled = true;
        try {
          if (!file) throw new Error("Choose a file first.");
          var text = await file.text();
          say("Reading the file…");
          var colors = await loadColors();
          if (!colors.length) throw new Error("Add your Rebrickable API key in Settings first. It's needed to check the parts and colors.");
          var found = Rebrickable.parsePieces(text, colors);
          if (!found.rows.length) throw new Error("There are no pieces in this file.");
          if (found.rows.length > MOST_ROWS) throw new Error("This file has " + num(found.rows.length) + " rows. Split it into files of " + num(MOST_ROWS) + " or fewer, so they can be checked.");
          await lookUpRows(found.rows, key, function (t) { if (mine === run) say(t); }, function () { return mine !== run; });
          if (mine !== run) return;
          reviewUpload(unfinished = { name: file.name, mark: markOf(text), rows: joinRows(found.rows), skipped: found.skipped, locationID: "", colorsOf: {}, draft: draft, files: fileEl.files });
        } catch (err) {
          if (mine !== run) return;
          say(err.message, true);
          $("#up-next", root).disabled = false;
        }
      });
    });
  }

  // Fills in names and pictures, and what element numbers stand for. A row whose part isn't found gets noPart.
  async function lookUpRows(rows, key, say, stopped) {
    var numbered = rows.filter(function (r) { return r.partNumber; }), unknown = {}, seen = {};
    say("Asking Rebrickable about the parts…");
    if (numbered.length) (await nameParts(numbered, key)).forEach(function (n) { unknown[n] = true; });
    var elements = rows.filter(function (r) {
      if (r.partNumber && !unknown[r.partNumber]) return false;
      if (!r.element && Rebrickable.looksLikeElement(r.partNumber)) r.element = r.partNumber;
      r.noPart = true;
      return !!r.element;
    });
    for (var i = 0; i < elements.length; i++) {
      var row = elements[i], e = seen[row.element];
      if (stopped()) return;
      if (e === undefined) {
        if (i) await wait(Rebrickable.pause);
        say("Looking up element numbers: " + (i + 1) + " of " + elements.length + "…");
        try { e = await Rebrickable.getElement(row.element, key); } catch (err) { if (err.code !== "notFound") throw err; e = null; }
        seen[row.element] = e;
      }
      if (!e) { if (!row.partNumber) row.partNumber = row.element; continue; }
      Object.assign(row, { noPart: false, badColor: "", partNumber: e.partNumber, partName: e.name, imageURL: e.imageURL, colorID: e.color.id, colorName: e.color.name, colorRGB: e.color.rgb, made: true });
    }
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  // Rows of the same part and color become one, unless something about them has to be checked.
  function joinRows(rows) {
    var first = {}, order = function (r) { return rowIssue(r).bad ? 0 : rowIssue(r).check ? 1 : 2; };
    return rows.filter(function (r) {
      if (order(r) < 2) return true;
      var k = Store.groupKey(r);
      if (!first[k]) { first[k] = r; return true; }
      first[k].quantity += r.quantity;
      return false;
    }).map(function (r, i) { return { r: r, o: order(r), i: i }; }).sort(function (a, b) { return a.o - b.o || a.i - b.i; }).map(function (x) { return x.r; });
  }
  // "Plate 2 x 4" -> "2x4", to compare what was seen with what the part number means.
  function sizeIn(name) { var m = /\d+(?:\/\d+)?(?:\s*[x×]\s*\d+(?:\/\d+)?)+/i.exec(name || ""); return m ? m[0].toLowerCase().replace(/\s/g, "").replace(/×/g, "x") : ""; }
  // What's wrong with a row (bad: it can't be added like this), or worth a look (check).
  function rowIssue(r) {
    if (r.noPart) return { bad: r.partNumber ? "Rebrickable doesn't know part " + r.partNumber : "No part number" };
    if (r.badColor) return { bad: "“" + r.badColor + "” isn't one of Rebrickable's colors" };
    if (!(r.quantity > 0)) return { bad: "How many?" };
    if (r.looked) return {};
    var a = sizeIn(r.said), b = sizeIn(r.partName), why = [];
    if (a && b && a !== b && a !== b.split("x").reverse().join("x") && b.indexOf(a + "x") !== 0 && a.indexOf(b + "x") !== 0) why.push("The list calls this “" + r.said + "”, which is another size");
    if (r.unsure) why.push("Marked unsure: " + r.unsure);
    if (r.made === false) why.push("Rebrickable has no record of this part in " + r.colorName);
    if (r.colorID < 0) why.push("No color given");
    return why.length ? { check: why.join(". ") } : {};
  }

  function reviewUpload(up) {
    var rows = up.rows, before = Store.data.uploads.find(function (u) { return u.mark === up.mark; }), open = true, onlyChecks = false;
    openDialog("<h2>Check the pieces</h2>" +
      '<p style="margin:0">Compare each picture and count with your pieces. Nothing is added until you press the button below.</p>' +
      (before ? '<p class="status-box" style="margin:0" id="up-twice">You already added this same list on ' + esc(day(before.addedAt)) + ". Adding it again counts its pieces twice.</p>" : "") +
      (up.skipped.length ? '<p class="muted small" style="margin:0" id="up-skipped">Left out, because ' + (up.skipped.length === 1 ? "it isn't a row" : "they aren't rows") + " of the list: " + esc(up.skipped.slice(0, 5).join(" / ")) + "</p>" : "") +
      '<label class="check" id="up-only-box"><input type="checkbox" id="up-only"> <span></span></label>' +
      '<ul class="list up-rows" id="up-rows">' + rows.map(function (r, i) {
        return '<li class="up-row" data-i="' + i + '"><span class="up-pic"></span><span class="up-info"></span><input type="number" min="0" max="100000" inputmode="numeric" value="' + (r.quantity || "") + '"><button type="button" class="up-edit">' + PENCIL + '</button><span class="up-issue small"></span></li>';
      }).join("") + "</ul>" +
      '<p class="muted small" id="up-colors" role="status" style="margin:0" hidden></p>' +
      '<label>Put them all in<select id="up-loc">' + locationOptions(up.locationID) + "</select></label>" +
      '<p class="error" id="up-left" role="status" style="margin:0" hidden></p>' +
      '<div class="actions"><button type="button" id="up-drop" style="margin-right:auto">Cancel</button><button type="button" id="up-back">Back</button><button class="primary" id="up-ok"></button></div>', function (root) {
      var item = function (i) { return $('[data-i="' + i + '"]', root); };
      var good = function () { return rows.filter(function (r) { return !rowIssue(r).bad; }); };
      function drawRow(i) {
        var r = rows[i], li = item(i), issue = rowIssue(r), name = r.noPart ? r.said || (r.partNumber ? "Part " + r.partNumber : "Unknown piece") : r.partName;
        $(".up-pic", li).innerHTML = img(r.noPart ? "" : r.imageURL, "thumb");
        $(".up-info", li).innerHTML = '<span class="name">' + esc(name) + '</span><br><span class="muted small">' + esc(r.partNumber || "no number") + " · " + (r.badColor ? esc(r.badColor) : r.colorID < 0 ? "no color" : swatch(r.colorRGB) + esc(r.colorName)) + "</span>";
        $(".up-issue", li).innerHTML = issue.bad ? '<span class="up-bad">Fix this: ' + esc(issue.bad) + "</span>" : issue.check ? '<span class="up-check">Check: ' + esc(issue.check) + "</span>" : "";
        $("input", li).setAttribute("aria-label", "How many: " + name);
        $(".up-edit", li).setAttribute("aria-label", "Edit " + name);
        li.hidden = onlyChecks && !issue.bad && !issue.check;
      }
      function drawSums() {
        var ok = good(), bad = rows.length - ok.length, look = ok.filter(function (r) { return rowIssue(r).check; }).length;
        $("#up-ok", root).textContent = "Add " + countOf(totalQty(ok), "piece");
        $("#up-ok", root).disabled = !ok.length;
        $("#up-left", root).hidden = !bad;
        $("#up-left", root).textContent = countOf(bad, "row") + (bad === 1 ? " needs" : " need") + " fixing, and won't be added until then.";
        $("#up-only-box", root).hidden = !bad && !look && !onlyChecks;
        $("#up-only-box span", root).textContent = "Only show the " + countOf(bad + look, "row") + " to fix or check";
      }
      rows.forEach(function (r, i) { drawRow(i); });
      drawSums();
      on($("#up-rows", root), "input", function (e) {
        var i = +e.target.closest("li").dataset.i;
        rows[i].quantity = Math.min(100000, Math.max(0, parseInt(e.target.value, 10) || 0));
        drawRow(i); drawSums();
      });
      on($("#up-rows", root), "click", function (e) { if (e.target.closest(".up-edit")) { open = false; fixRow(up, +e.target.closest("li").dataset.i); } });
      on($("#up-only", root), "change", function (e) { onlyChecks = e.target.checked; rows.forEach(function (r, i) { drawRow(i); }); });
      on($("#up-loc", root), "change", function (e) { up.locationID = e.target.value; });
      on($("#up-drop", root), "click", function () { unfinished = null; closeDialog(); });
      on($("#up-back", root), "click", function () { open = false; addMany(up.draft, up.files); });
      on($("#up-ok", root), "click", function () {
        var ok = good(), left = rows.length - ok.length;
        if (!ok.length) return;
        open = false; unfinished = null;
        // Picked before, but someone deleted that bin meanwhile
        var place = Store.location(up.locationID) ? up.locationID : null;
        uploadDone(Store.addUpload({ name: up.name, mark: up.mark }, ok, place), left);
      });
      dialog.addEventListener("close", function () { open = false; }, { once: true });

      // Meanwhile, one part at a time: does it come in that color, and what does it look like in it?
      (async function () {
        var key = Store.getSetting("apiKey", ""), todo = {}, note = $("#up-colors", root);
        var due = function (r) { return !rowIssue(r).bad && r.colorID >= 0 && r.made === undefined; };
        rows.forEach(function (r) { if (due(r)) todo[r.partNumber] = true; });
        var numbers = Object.keys(todo);
        for (var n = 0; n < numbers.length; n++) {
          note.hidden = false; note.textContent = "Checking colors with Rebrickable: " + (n + 1) + " of " + numbers.length + ". You don't have to wait for this.";
          var list = up.colorsOf[numbers[n]];
          if (!list) {
            try { list = up.colorsOf[numbers[n]] = await Rebrickable.getPartColors(numbers[n], key); }
            catch (err) { if (open) note.textContent = "Couldn't check all the colors: " + err.message; return; }
          }
          if (!open) return;
          rows.forEach(function (r, i) {
            if (r.partNumber !== numbers[n] || !due(r) || !list.length) return;
            var c = list.find(function (x) { return x.colorID === r.colorID; });
            r.made = !!c;
            if (c && c.imageURL) r.imageURL = c.imageURL;
            drawRow(i);
          });
          drawSums();
          if (n < numbers.length - 1) await wait(Rebrickable.pause);
          if (!open) return;
        }
        note.hidden = true;
      })();
    });
  }

  // One row that's wrong: another part, color or count, or leave it out.
  function fixRow(up, i) {
    var r = up.rows[i], back = function () { reviewUpload(up); };
    openDialog("<h2>Fix this row</h2>" +
      '<p style="margin:0" class="muted" id="fx-said">The list says: ' + esc([r.quantity ? num(r.quantity) + " ×" : "", r.said, r.element || r.partNumber, r.badColor || (r.colorID < 0 ? "" : r.colorName)].filter(Boolean).join(" ")) + (r.unsure ? " (unsure: " + esc(r.unsure) + ")" : "") + "</p>" + PICKER +
      '<form id="w-form" style="display:grid;gap:14px" hidden>' + PICKED +
      '<label>How many<input id="w-n" type="number" min="1" max="100000" inputmode="numeric" value="' + (r.quantity || "") + '"></label></form>' +
      '<div class="actions"><button type="button" class="danger" id="fx-drop" style="margin-right:auto">Leave it out</button><button type="button" id="fx-back">Back</button><button class="primary" id="fx-ok" form="w-form">Save</button></div>', function (root) {
      var known = r.colorID >= 0 ? { id: r.colorID, name: r.colorName, rgb: r.colorRGB } : null, q = $("#find-q", root);
      var it = bindPicker(root, "Not sure", "?", known);
      if (!r.noPart) it.pick({ partNumber: r.partNumber, name: r.partName, imageURL: r.imageURL, color: known });
      else {
        // Search for what the list calls it. The color it gives is kept.
        q.value = r.said || r.partNumber;
        if (q.value) q.dispatchEvent(new Event("input"));
      }
      on($("#fx-back", root), "click", back);
      on($("#fx-drop", root), "click", function () { up.rows.splice(i, 1); if (up.rows.length) back(); else { unfinished = null; closeDialog(); toast("Nothing left to add."); } });
      on($("#fx-ok", root), "click", function (e) { if (!it.part) { e.preventDefault(); q.focus(); } });
      on($("#w-form", root), "submit", function (e) {
        e.preventDefault();
        var n = Math.min(100000, parseInt($("#w-n", root).value, 10) || 0), c = it.color;
        if (n < 1) { $("#w-n", root).focus(); return; }
        Object.assign(r, { partNumber: it.part.partNumber, partName: it.part.name, imageURL: it.picture(), quantity: n, noPart: false, badColor: "", looked: true, made: undefined,
          colorID: c ? c.id : -1, colorName: c ? c.name : "Unknown", colorRGB: c ? c.rgb : "" });
        back();
      });
    });
  }

  function uploadDone(result, left) {
    var u = result.upload, all = result.filled === u.pieces;
    openDialog("<h2>Added " + countOf(u.pieces, "piece") + "</h2>" +
      '<p style="margin:0" id="up-done">They\'re ' + (u.locationID ? "in <strong>" + esc(binName(u.locationID)) + "</strong>" : "saved as not located") + "." +
      (result.filled ? " " + (all ? "All" : num(result.filled)) + " of them " + (result.filled === 1 ? "was a piece" : "were pieces") + " your sets were still missing, so " + (all ? "your total stays the same." : "your total went up by " + num(u.pieces - result.filled) + ".") : "") + "</p>" +
      (left ? '<p style="margin:0">' + countOf(left, "row") + " that needed fixing " + (left === 1 ? "was" : "were") + " left out.</p>" : "") +
      '<p class="muted small" style="margin:0">You can undo this later too, under “Add part” with Batch ticked.</p>' +
      '<div class="actions"><button type="button" id="up-undo" style="margin-right:auto">Undo</button><button type="button" id="up-more">Add another file</button><button class="primary" id="up-close">Done</button></div>', function (root) {
      on($("#up-undo", root), "click", function () { closeDialog(); sayUndone(Store.undoUpload(u.id)); });
      on($("#up-more", root), "click", function () { addMany(); });
      on($("#up-close", root), "click", closeDialog);
    });
  }
  function sayUndone(r) {
    toast(!r ? "That was undone already." : "Took " + countOf(r.taken, "piece") + " out again." + (r.left ? " " + num(r.left) + " had been moved or removed since, so nothing was changed for those." : ""));
  }
  function undoUpload(id, back) {
    var u = Store.data.uploads.find(function (x) { return x.id === id; });
    if (!u) { closeDialog(); sayUndone(null); return; }
    openDialog("<h2>Undo this upload?</h2><p style=\"margin:0\">This takes the " + countOf(u.pieces, "piece") + " of “" + esc(u.name) + "” (" + esc(day(u.addedAt)) + ", " + esc(binName(u.locationID)) + ") out of the collection again. Everything else stays.</p>" +
      '<div class="actions"><button id="uu-back">Back</button><button class="primary" id="uu-ok">Undo upload</button></div>', function (root) {
      on($("#uu-back", root), "click", back);
      on($("#uu-ok", root), "click", function () { closeDialog(); sayUndone(Store.undoUpload(id)); });
    });
  }

  // After a count went down: if sets in pieces are now short of those pieces, are they misplaced or gone?
  // intoSet: they were moved inside this complete set, so the ones the other set needs are different ones.
  function askAboutMissing(before, place, intoSet) {
    var more = [], now = Store.gaps(), n = 0;
    Object.keys(now).forEach(function (k) {
      var d = now[k].missing - (before[k] ? before[k].missing : 0);
      if (d > 0) { more.push({ setID: now[k].setID, key: now[k].key, count: d }); n += d; }
    });
    if (!n) return;
    var one = n === 1;
    var names = more.map(function (m) { return Store.data.sets.find(function (s) { return s.id === m.setID; }).name; });
    var who = esc(names.join(", "));
    openDialog(intoSet
      ? "<h2>" + (one ? "That piece was" : num(n) + " of those pieces were") + " counted for " + who + "</h2>" +
        "<p>Now that " + (one ? "it's" : "they're") + " inside " + esc(intoSet) + ", does " + who + " have others of its own?</p>" +
        '<div class="choices"><button id="am-lost-track"><strong>Yes, somewhere</strong><span class="muted small">Those count as “not located”, so your total goes up by ' + num(n) + ".</span></button>" +
        '<button id="am-gone"><strong>No, ' + (one ? "that was it" : "those were the ones") + '</strong><span class="muted small">Your total stays the same, and ' + who + " lists " + (one ? "it" : "them") + " as lost.</span></button></div>"
      : "<h2>What happened to " + (one ? "that piece" : "those " + num(n) + " pieces") + "?</h2>" +
      "<p>" + who + (one ? " needs it" : " needs them") + ", and " + (one ? "it's" : "they're") + " no longer in " + esc(place) + ".</p>" +
      '<div class="choices"><button id="am-lost-track"><strong>' + (one ? "It's" : "They're") + ' somewhere else</strong><span class="muted small">Counts as “not located” and stays in your total.</span></button>' +
      '<button id="am-gone"><strong>' + (one ? "It's" : "They're") + ' gone for good</strong><span class="muted small">Leaves your total, and the set shows ' + (one ? "it" : "them") + " as lost.</span></button></div>",
      function (root) {
        on($("#am-lost-track", root), "click", closeDialog);
        on($("#am-gone", root), "click", function () { closeDialog(); Store.markGone(more); toast("Marked as lost."); });
      });
  }

  // ---------- Themes (Rebrickable's list, cached in this browser; only shown on sets) ----------
  var themes = Store.getSetting("themes", null) || [];
  var themesPromise = null;
  function loadThemes() {
    if (themes.length) return Promise.resolve(themes);
    var key = Store.getSetting("apiKey", "");
    if (!key) return Promise.resolve([]);
    if (!themesPromise) {
      themesPromise = Rebrickable.getThemes(key).then(function (t) {
        themes = t;
        Store.setSetting("themes", t);
        return t;
      }).catch(function () { themesPromise = null; return []; });
    }
    return themesPromise;
  }
  function theme(id) { return themes.find(function (t) { return t.id === id; }) || null; }
  // A theme and the themes it sits under, closest first: Police, City.
  function themeChain(id) {
    var chain = [], t = theme(id);
    while (t && chain.length < 10) { chain.push(t); t = t.parentID ? theme(t.parentID) : null; }
    return chain;
  }
  function themePath(id) {
    return themeChain(id).reverse().map(function (t) { return t.name; }).join(" › ");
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
      orderHTML() +
      (sets.length ? '<div class="cards">' + sets.map(setCard).join("") + "</div>"
        : '<p class="muted">Look up a set above and every part in it is added to your parts list.</p>');
    bindOrder();
    on($("#lookup-form"), "submit", function (e) { e.preventDefault(); doLookup(); });
    on($("#set-number"), "input", function (e) { lookup.number = e.target.value; });
    $all(".card").forEach(function (c) { on(c, "click", function () { location.hash = "set-" + c.dataset.id; }); });
    drawLookup();
  }

  function statusTag(s) {
    return s.status === "complete"
      ? '<span class="tag status-complete">Complete</span>' : '<span class="tag">In pieces</span>';
  }

  // Which set in pieces gets found parts first. Only worth showing once there are two.
  function orderHTML() {
    var list = Store.piecedSets();
    if (list.length < 2) return "";
    return '<section class="lookup"><h2>Which set gets found pieces first</h2>' +
      '<p class="muted small" style="margin:0 0 10px">When two sets need the same part, the one higher up is filled first. Moving a set never changes your totals.</p>' +
      '<ol class="list" id="set-order">' + list.map(function (s, i) {
        var r = Store.setSummary(s.id);
        return '<li class="row order-row"><span class="order-n">' + (i + 1) + "</span>" +
          '<div><div class="name"><a href="#set-' + esc(s.id) + '">' + esc(s.name) + '</a></div><div class="meta"><span>' + progressText(r) + "</span></div>" + progressBar(r) + "</div>" +
          '<span class="bar" style="margin:0"><button data-move="' + esc(s.id) + '" data-to="' + (i - 1) + '" aria-label="Move ' + esc(s.name) + ' up"' + (i ? "" : " disabled") + ">↑</button>" +
          '<button data-move="' + esc(s.id) + '" data-to="' + (i + 1) + '" aria-label="Move ' + esc(s.name) + ' down"' + (i < list.length - 1 ? "" : " disabled") + ">↓</button></span></li>";
      }).join("") + "</ol></section>";
  }
  function bindOrder() {
    $all("[data-move]").forEach(function (b) {
      on(b, "click", function () {
        var id = b.dataset.move, up = +b.dataset.to < Store.piecedSets().findIndex(function (s) { return s.id === id; });
        Store.moveSet(id, +b.dataset.to); // redraws
        var same = $all("[data-move]").filter(function (x) { return x.dataset.move === id && !x.disabled; });
        var next = same[up ? 0 : same.length - 1];
        if (next) next.focus({ preventScroll: true });
      });
    });
  }
  function progressText(r) {
    var due = r.want - r.lost;
    return (r.missing ? num(r.found) + " of " + num(due) + " pieces located" : due ? "All " + num(due) + " pieces located" : "No pieces") +
      (r.lost ? " · " + num(r.lost) + " lost" : "");
  }
  function progressBar(r) {
    var due = r.want - r.lost;
    return '<div class="bar-track"><div class="bar-fill" style="width:' + (due ? 100 * r.found / due : 0) + '%"></div></div>';
  }

  function setCard(s) {
    return '<button class="card" data-id="' + esc(s.id) + '">' +
      (s.imageURL ? '<img loading="lazy" alt="" src="' + esc(s.imageURL) + '" onerror="this.style.visibility=\'hidden\'">' : '<div class="noimg">no picture</div>') +
      '<div class="body"><strong>' + esc(s.name) + "</strong>" +
      '<span class="muted small">' + esc(s.setNumber) + " · " + esc(s.year) + " · " + num(s.numParts) + " pieces</span>" +
      '<span class="meta" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' + statusTag(s) +
      (s.copies > 1 ? '<span class="copies">×' + s.copies + " copies</span>" : "") + "</span>" +
      (s.status === "parted" ? '<span class="muted small">' + progressText(Store.setSummary(s.id)) + "</span>" : "") + "</div></button>";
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
      await loadThemes();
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
    var owned = Store.data.sets.filter(function (s) { return s.setNumber === set.setNumber; });
    var mode = lookup.mode;
    var path = themePath(set.themeID);
    var UNKNOWN = '<option value="">I don\'t know where</option>';

    var placeHTML =
      (owned.length ? '<p style="margin:0">You already have ' + owned.map(function (s) {
        return num(s.copies) + (s.status === "complete" ? " complete" : " in pieces");
      }).join(" and ") + ". This adds another copy.</p>" : "") +
      '<fieldset class="choice"><legend>' + (owned.length ? "What about this copy?" : "Is it built, or in pieces?") + "</legend>" +
      '<label class="check"><input type="radio" name="mode" value="complete"' + (mode === "complete" ? " checked" : "") + "> " +
      "<span><strong>Complete</strong><br><span class=\"muted small\">Built or in its box. Its pieces count in your collection and stay with the set.</span></span></label>" +
      (mode === "complete" ? '<label class="indent">Kept at (optional)<select id="shelf">' + locationOptions(lookup.shelfID, '<option value="">Not set</option>') + "</select></label>" : "") +
      '<label class="check"><input type="radio" name="mode" value="parted"' + (mode === "parted" ? " checked" : "") + "> " +
      "<span><strong>In pieces</strong><br><span class=\"muted small\">You have its pieces, mixed in with others. Logging them later won't count them twice.</span></span></label>" +
      (mode === "parted" ? '<label class="indent">Where are its pieces?<select id="bin">' + locationOptions(lookup.binID, UNKNOWN) + "</select></label>" +
        '<p class="muted small indent" style="margin:0">' + (lookup.binID ? "All of them are logged in that bin now."
          : "They count as “not located” until you log them. Pieces already in your bins are matched right away.") + "</p>" : "") +
      "</fieldset>";

    box.innerHTML =
      '<div class="preview">' + (set.imageURL ? '<img alt="" src="' + esc(set.imageURL) + '">' : "") +
      '<div class="facts"><div class="big">' + esc(set.name) + "</div>" +
      '<div class="muted">' + esc(set.setNumber) + " · " + esc(set.year) + (path ? " · " + esc(path) : "") + " · " +
        num(pieces) + " pieces in " + num(lines.length) + " kinds</div>" +
      (spareCount
        ? '<label class="check"><input type="checkbox" id="spares"' + (lookup.includeSpares ? " checked" : "") + "> Include the " +
          num(spareCount) + " spare " + (spareCount === 1 ? "part" : "parts") + "</label>"
        : '<p class="muted small" style="margin:0">Rebrickable lists no spare parts for this set.</p>') +
      placeHTML +
      (lines.length ? '<div><button class="primary" id="add-set">' + (owned.length ? "Add another copy (" + num(pieces) + " parts)" : "Add set and " + num(pieces) + " parts") + "</button></div>"
        : '<p class="muted">Rebrickable lists no parts for this set.</p>') +
      "</div></div>" +
      (lines.length ? '<details style="margin-top:16px"><summary>See the inventory</summary><ul class="list" style="margin-top:8px">' +
        lines.map(function (l) {
          return '<li class="row" style="cursor:default">' + img(l.imageURL, "thumb") +
            '<div><div class="name">' + esc(l.partName) + '</div><div class="meta"><span>' + swatch(l.colorRGB) +
            esc(l.partNumber) + " · " + esc(l.colorName) + '</span></div></div><div class="qty">×' + num(l.quantity) + "</div></li>";
        }).join("") + "</ul></details>" : "");
    on($("#spares"), "change", function (e) { lookup.includeSpares = e.target.checked; drawLookup(); });
    $all("input[name=mode]").forEach(function (r) { on(r, "change", function () { lookup.mode = r.value; drawLookup(); }); });
    on($("#shelf"), "change", function (e) { lookup.shelfID = e.target.value; });
    on($("#bin"), "change", function (e) { lookup.binID = e.target.value; drawLookup(); $("#bin").focus(); });
    on($("#add-set"), "click", function () {
      var parted = mode === "parted";
      var r = Store.importSet(set, lines, lookup.includeSpares,
        { status: mode, locationID: (parted ? lookup.binID : lookup.shelfID) || null });
      var where = Store.location(parted ? lookup.binID : null);
      toast("Added " + set.name + " (" + num(r.pieces) + " pieces" + (where ? ", in " + where.name
        : r.found ? ", " + num(r.found) + " already in your bins" : "") + ").");
      lookup = newLookup(lookup);
      location.hash = "set-" + r.set.id;
    });
  }

  function newLookup(prev) {
    return { number: "", phase: "idle", set: null, rows: [], error: "", includeSpares: false,
      mode: prev ? prev.mode : "complete", shelfID: prev ? prev.shelfID : "", binID: prev ? prev.binID : "" };
  }

  function renderSetDetail(id) {
    var s = Store.data.sets.find(function (x) { return x.id === id; });
    if (!s) { main.innerHTML = '<div class="empty-state"><h1>Set not found</h1><p><a href="#sets">Back to sets</a></p></div>'; return; }
    var pieced = s.status === "parted";
    var byColor = function (a, b) { return a.colorName.localeCompare(b.colorName) || a.partName.localeCompare(b.partName); };
    var parts = pieced ? [] : Store.data.holdings.filter(function (h) { return h.source === Store.tagOf(s); }).sort(byColor);
    var lines = pieced ? Store.setLines(s.id).slice().sort(byColor) : [];
    var sum = Store.setSummary(s.id);
    var path = themePath(s.themeID);
    var pieces = totalQty(parts);
    var statusHTML;
    if (!pieced) {
      statusHTML = '<section class="status-box"><h2>' + statusTag(s) + "</h2>" +
        "<p>Built or in its box. Its " + num(pieces) + " pieces count in your collection and show as “In set " + esc(s.setNumber) + "”.</p>" +
        '<div class="bar"><label class="grow">Kept at<select id="shelf">' + locationOptions(s.locationID, '<option value="">Not set</option>') + "</select></label>" +
        '<button id="part-out">Take it apart…</button></div></section>';
    } else {
      var order = Store.piecedSets(), place = order.indexOf(s) + 1;
      statusHTML = '<section class="status-box"><h2>' + statusTag(s) + "</h2>" +
        '<p id="set-progress"><strong>' + progressText(sum) + "</strong>" + (sum.missing ? ", " + num(sum.missing) + " not located" : "") + "</p>" + progressBar(sum) +
        (order.length > 1 ? '<p class="small muted" style="margin-top:10px">Number ' + place + " of " + order.length +
          ' to get found pieces. <a href="#sets">Change the order</a></p>' : '<div style="height:10px"></div>') +
        '<div class="bar">' + (sum.missing ? '<button id="put-rest">The rest are in one bin…</button>' : "") +
        (lines.length ? '<button id="rebuild">It\'s complete again…</button>' : "") + "</div></section>";
    }
    var missing = lines.filter(function (l) { return l.missing; }), located = lines.filter(function (l) { return !l.missing; });
    var partsHTML = !pieced
      ? "<h2>Parts from this set (" + num(pieces) + ")</h2>" + '<ul class="list" id="set-parts">' + parts.map(holdingRow).join("") + "</ul>"
      : (missing.length ? "<h2>Still to find (" + num(sum.missing) + ")</h2>" +
          '<p class="muted small">Tap a part when you find some, or to say that it\'s lost.</p>' +
          '<ul class="list" id="set-missing">' + missing.map(lineRow).join("") + "</ul>" : "") +
        (located.length ? "<h2 style=\"margin-top:24px\">Located</h2>" + '<ul class="list" id="set-located">' + located.map(lineRow).join("") + "</ul>" : "") +
        (lines.length ? "" : '<p class="muted">There\'s no parts list for this set here. Delete it and look the set up again to get one.</p>');
    main.innerHTML =
      '<p><a href="#sets">← Sets</a></p>' +
      '<div class="detail">' + (s.imageURL ? '<img alt="" src="' + esc(s.imageURL) + '">' : "") +
      "<div><h1>" + esc(s.name) + "</h1>" +
      '<dl class="facts"><dt>Number</dt><dd>' + esc(s.setNumber) + "</dd>" +
      (path ? "<dt>Theme</dt><dd>" + esc(path) + "</dd>" : "") +
      "<dt>Year</dt><dd>" + esc(s.year) +
      "</dd><dt>Pieces per copy</dt><dd>" + num(s.numParts) + "</dd><dt>Spares included</dt><dd>" + (s.includesSpares ? "Yes" : "No") +
      "</dd><dt>Copies</dt><dd><span class=\"stepper\"><button id=\"less\" aria-label=\"One fewer copy\"" + (s.copies <= 1 ? " disabled" : "") +
      ">−</button><strong>" + s.copies + "</strong><button id=\"more\" aria-label=\"One more copy\">+</button></span></dd></dl>" +
      '<p class="muted small">' + (pieced ? "Each copy adds its pieces to what this set needs."
        : "Changing copies here doesn\'t change part counts. To add the parts of another copy, look the set up again.") + "</p>" +
      statusHTML +
      '<div class="bar"><a href="https://rebrickable.com/sets/' + encodeURIComponent(s.setNumber) + '/" style="align-self:center">View on Rebrickable</a>' +
      (pieced ? "" : '<button id="show-parts">Show in parts list</button>') + '<button class="danger" id="delete-set">Delete set…</button></div>' +
      "</div></div>" + partsHTML;
    on($("#less"), "click", function () { Store.changeCopies(s.id, -1); });
    on($("#more"), "click", function () { Store.changeCopies(s.id, 1); });
    on($("#shelf"), "change", function (e) { Store.updateSet(s.id, { locationID: e.target.value || null }); toast("Saved."); });
    // With more than one copy, some can be taken apart or rebuilt and the rest left as they are.
    var copiesField = s.copies > 1 ? '<label>How many copies<input id="n-copies" type="number" min="1" max="' + s.copies + '" value="1" inputmode="numeric"></label>' : "";
    var copiesIn = function (root) { return s.copies > 1 ? Math.min(s.copies, Math.max(1, parseInt($("#n-copies", root).value, 10) || 1)) : 1; };
    on($("#part-out"), "click", function () {
      openDialog("<h2>Take " + esc(s.name) + " apart</h2>" +
        "<p>Its pieces won't stay with the set any more.</p>" + copiesField +
        '<label>Where are its pieces?<select id="po-bin">' + locationOptions("", '<option value="">I don\'t know where</option>') + "</select></label>" +
        '<p class="muted small" style="margin:0">Without a bin, they count as “not located” until you log them. Your total stays the same.</p>' +
        '<div class="actions"><button id="po-cancel">Cancel</button><button class="primary" id="po-ok">Take it apart</button></div>',
        function (root) {
          on($("#po-cancel", root), "click", closeDialog);
          on($("#po-ok", root), "click", function () {
            var locID = $("#po-bin", root).value || null, n = copiesIn(root);
            closeDialog();
            var r = Store.partOutSet(s.id, locID, n), loc = Store.location(locID);
            if (!r) return;
            toast(num(r.pieces) + " pieces are now " + (loc ? "in " + loc.name : "not located") + ".");
            location.hash = "set-" + r.set.id;
          });
        });
    });
    on($("#put-rest"), "click", function () {
      openDialog("<h2>The rest are in one bin</h2><p>The " + num(sum.missing) + " pieces of " + esc(s.name) +
        " that aren't located yet are logged in this bin. Pieces already found stay where they are.</p>" +
        '<label>Bin<select id="pr-bin">' + locationOptions("", '<option value="">Pick a bin</option>') + "</select></label>" +
        '<div class="actions"><button id="pr-cancel">Cancel</button><button class="primary" id="pr-ok">Log them there</button></div>',
        function (root) {
          on($("#pr-cancel", root), "click", closeDialog);
          on($("#pr-ok", root), "click", function () {
            var loc = Store.location($("#pr-bin", root).value);
            if (!loc) { $("#pr-bin", root).focus(); return; }
            closeDialog();
            toast("Logged " + num(Store.putRest(s.id, loc.id)) + " pieces in " + loc.name + ".");
          });
        });
    });
    on($("#rebuild"), "click", function () {
      openDialog("<h2>" + esc(s.name) + " is complete again</h2>" +
        "<p>For when the set has been rebuilt or boxed up again. The pieces found for it leave their bins and count as inside the set.</p>" + copiesField +
        (sum.missing ? '<fieldset class="choice"><legend>' + num(sum.missing) + (sum.missing === 1 ? " piece isn't" : " pieces aren't") + " located yet</legend>" +
          '<label class="check"><input type="radio" name="rb-rest" value="in" checked> <span>They\'re in the set too</span></label>' +
          '<label class="check"><input type="radio" name="rb-rest" value="out"> <span>The set is missing them<br><span class="muted small">They leave your total.</span></span></label></fieldset>' : "") +
        '<label>Kept at (optional)<select id="rb-shelf">' + locationOptions("", '<option value="">Not set</option>') + "</select></label>" +
        '<div class="actions"><button id="rb-cancel">Cancel</button><button class="primary" id="rb-ok">Mark as complete</button></div>',
        function (root) {
          on($("#rb-cancel", root), "click", closeDialog);
          on($("#rb-ok", root), "click", function () {
            var shelf = $("#rb-shelf", root).value || null, n = copiesIn(root), out = $("input[name=rb-rest][value=out]", root);
            closeDialog();
            var to = Store.rebuildSet(s.id, shelf, n, !(out && out.checked));
            if (!to) return;
            toast(s.name + " is marked as complete.");
            location.hash = "set-" + to.id;
          });
        });
    });
    $all("#set-missing, #set-located").forEach(function (ul) { bindRows(ul, function (key) { openLine(s.id, key); }); });
    on($("#show-parts"), "click", function () {
      partsState = { q: "", locationID: "", source: Store.tagOf(s), shown: PAGE };
      location.hash = "parts";
    });
    if (!pieced) bindRows($("#set-parts"), function (hid) { editHolding(hid); });
    on($("#delete-set"), "click", function () {
      var reserved = pieced ? totalQty(Store.data.holdings.filter(function (h) { return h.source === Store.tagOf(s) && h.locationID; })) : 0;
      openDialog(
        "<h2>Delete " + esc(s.name) + "?</h2>" +
        (pieced
          ? "<p>" + (sum.missing ? "Its " + num(sum.missing) + " pieces that aren't located leave your total. " : "") +
            (sum.found ? "The " + num(sum.found) + " found ones stay in their bins, for the next set that needs them." : "") + "</p>"
          : "<p>Keep the parts if they're still yours. They stay in the parts list as loose parts.</p>") +
        '<div class="actions"><button id="d-cancel">Cancel</button>' +
        (pieced && !reserved ? '<button class="primary" id="d-keep">Delete set</button>'
          : '<button id="d-keep">Delete set, keep parts</button><button class="primary" id="d-all">Delete set and ' +
            (pieced ? "the " + num(reserved) + " pieces reserved for it" : "its parts") + "</button>") + "</div>",
        function (root) {
          on($("#d-cancel", root), "click", closeDialog);
          on($("#d-keep", root), "click", function () { closeDialog(); Store.deleteSet(s.id, false); location.hash = "sets"; toast(pieced ? "Set deleted." : "Set deleted; parts kept."); });
          on($("#d-all", root), "click", function () { closeDialog(); Store.deleteSet(s.id, true); location.hash = "sets"; toast("Set and its parts deleted."); });
        });
    });
  }

  // One part a set in pieces is made of: how many are found, and in which bins.
  function lineRow(l) {
    var due = l.want - l.lost;
    return '<li class="row" tabindex="0" data-id="' + esc(l.key) + '">' + img(l.imageURL, "thumb") +
      '<div><div class="name">' + esc(l.partName) + '</div><div class="meta"><span>' + swatch(l.colorRGB) + esc(l.partNumber) + " · " + esc(l.colorName) + "</span>" +
      gatherTags(l.from.map(function (f) { return Object.assign({}, f.holding, { quantity: f.quantity }); })) +
      (l.lost ? "<span>" + num(l.lost) + " lost</span>" : "") +
      (l.missing && Store.possibleFor(l).length ? '<span class="tag hint">Possible match</span>' : "") + "</div></div>" +
      '<div class="qty">' + num(l.found) + '<div class="muted small" style="font-weight:400">of ' + num(due) + "</div></div></li>";
  }
  function openLine(setID, key) {
    var l = Store.setLines(setID).find(function (x) { return x.key === key; });
    if (!l) { closeDialog(); return; }
    var again = function () { openLine(setID, key); };
    var possible = Store.possibleFor(l);
    var others = l.also.map(function (k) {
      var h = Store.data.holdings.find(function (x) { return Store.groupKey(x) === k; });
      return '<li><span>' + esc(h ? h.partNumber + " · " + h.colorName : k.split("|")[0]) + '</span><button data-not="' + esc(k) + '">Not the same</button></li>';
    }).join("");
    openDialog('<div class="part-head">' + img(l.imageURL, "thumb big-thumb") +
      '<div><h2 style="margin:0">' + esc(l.partName) + '</h2><div class="muted">' + swatch(l.colorRGB) + esc(l.partNumber) + " · " + esc(l.colorName) + "</div>" +
      '<div class="big" id="ln-count">' + num(l.found) + " of " + num(l.want - l.lost) + " located</div><div class=\"muted\">for " + esc(l.set.name) + (l.lost ? " · " + num(l.lost) + " lost" : "") + "</div></div></div>" +
      (l.from.length ? '<div class="meta">' + gatherTags(l.from.map(function (f) { return Object.assign({}, f.holding, { quantity: f.quantity }); })) + "</div>" : "") +
      possible.map(function (p, i) {
        return '<div class="status-box" style="margin:0"><p>You also have <strong>' + num(p.quantity) + "</strong> of " + swatch(p.colorRGB) + esc(p.partNumber) + " · " +
          esc(p.colorID === -1 ? "color not written down" : p.colorName) + " (" + esc(p.holdings.map(placeLabel).filter(function (x, j, a) { return a.indexOf(x) === j; }).join(", ")) +
          "). Could they be this piece?</p><button data-same=\"" + i + '">Yes, count them</button></div>';
      }).join("") +
      (others ? '<div><div class="small muted">Also counted as this piece</div><ul class="plain-list">' + others + "</ul></div>" : "") +
      '<div class="actions"><button id="ln-close" style="margin-right:auto">Close</button>' +
      (l.missing || l.lost ? '<button id="ln-lost">' + (l.lost ? "Change lost pieces…" : "Mark as lost…") + "</button>" : "") +
      (l.missing ? '<button class="primary" id="ln-found">Add found pieces</button>' : "") + "</div>",
      function (root) {
        on($("#ln-lost", root), "click", function () { askLost(l, again); });
        on($("#ln-close", root), "click", closeDialog);
        on($("#ln-found", root), "click", function () {
          addPart({ line: l, source: Store.tagOf(l.set), back: again, found: num(l.missing) + " of " + l.set.name + (l.missing === 1 ? " is" : " are") +
            " not located yet. The ones you log here stop being “not located”, so your total stays the same. They're kept for this set." });
        });
        $all("[data-same]", root).forEach(function (b) {
          on(b, "click", function () { Store.acceptPart(setID, key, possible[+b.dataset.same].key, true); again(); });
        });
        $all("[data-not]", root).forEach(function (b) {
          on(b, "click", function () { Store.acceptPart(setID, key, b.dataset.not, false); again(); });
        });
        (l.missing ? $("#ln-found", root) : $("#ln-close", root)).focus();
      });
  }
  // How many of a set's pieces of one part are lost for good. back: shows the part again.
  function askLost(l, back) {
    var most = l.missing + l.lost; // the ones already found can't be lost
    openDialog("<h2>Lost pieces</h2>" +
      '<form id="lost-form" style="display:grid;gap:14px"><p style="margin:0">' + esc(l.partName) + " · " + esc(l.colorName) + ", for " + esc(l.set.name) + "</p>" +
      "<label>How many are lost for good? (up to " + num(most) + ')<input id="lost-n" type="number" min="0" max="' + most +
      '" inputmode="numeric" value="' + (l.lost || 1) + '"></label>' +
      '<p class="muted small" style="margin:0">Lost pieces leave your total.' + (l.lost ? " Enter 0 if they turned up." : "") + "</p>" +
      '<div class="actions"><button type="button" id="lost-cancel">Cancel</button><button class="primary" type="submit">Save</button></div></form>',
      function (root) {
        on($("#lost-cancel", root), "click", back);
        on($("#lost-form", root), "submit", function (e) {
          e.preventDefault();
          Store.setLost(l.set.id, l.key, Math.max(0, Math.min(most, parseInt($("#lost-n", root).value, 10) || 0)));
          back();
        });
      });
  }

  // ---------- Can I build it? ----------
  // Checks a set's parts list against the collection. Looking a set up here doesn't add it.
  var build = { number: "", phase: "idle", set: null, lines: [], error: "", errorCode: "", useSets: false, anyColor: false, run: 0 };

  function renderBuild() {
    main.innerHTML = "<h1>Can I build it?</h1>" +
      '<section class="lookup"><form id="build-form" class="bar" style="margin-bottom:8px">' +
      '<label class="grow">Set number<input id="build-number" autocomplete="off" placeholder="for example 6080" value="' + esc(build.number) + '"></label>' +
      '<button class="primary" type="submit" id="build-btn">Check my parts</button></form>' +
      '<p class="muted small" style="margin:0">See how much of a set you already own. This only checks: the set isn\'t added to your collection.</p></section>' +
      '<div id="build-result" aria-live="polite"></div>';
    on($("#build-number"), "input", function (e) { build.number = e.target.value; });
    on($("#build-form"), "submit", function (e) { e.preventDefault(); checkSet(); });
    drawBuild();
  }

  async function checkSet() {
    var run = ++build.run;
    var number = Rebrickable.normalizeSetNumber(build.number);
    build.errorCode = "";
    if (!number) { build.phase = "failed"; build.error = "Type a set number, like 6080 or 10497-1."; drawBuild(); return; }
    build.number = number;
    $("#build-number").value = number;
    build.phase = "loading"; drawBuild();
    var key = Store.getSetting("apiKey", "");
    try {
      var set = await Rebrickable.getSet(number, key);
      var rows = await Rebrickable.getSetParts(set.setNumber, key);
      if (run !== build.run) return;
      build.set = set; build.lines = Rebrickable.consolidate(rows, false); build.phase = "found";
    } catch (err) {
      if (run !== build.run) return;
      build.phase = "failed"; build.error = err.message; build.errorCode = err.code;
    }
    drawBuild();
  }

  // Which bins to look in: "Bin A 46".
  function gatherTags(holdings) {
    var by = {}, order = [];
    holdings.forEach(function (h) {
      var l = placeLabel(h);
      if (!(l in by)) { by[l] = 0; order.push(l); }
      by[l] += h.quantity;
    });
    return order.sort(function (a, b) { return by[b] - by[a]; }).map(function (l) {
      return '<span class="tag">' + esc(l) + " <b>" + num(by[l]) + "</b></span>";
    }).join("");
  }

  function buildRow(r) {
    var l = r.line;
    var others = r.others.length ? "<span>" + (build.anyColor ? "Using " : "You have ") + r.others.slice(0, 3).map(function (o) {
      return swatch(o.colorRGB) + num(o.quantity) + " " + esc(o.colorName === "Unknown" ? "of unknown color" : o.colorName);
    }).join(", ") + (r.others.length > 3 ? " and more" : "") + "</span>" : "";
    return '<li class="row" style="cursor:default">' + img(l.imageURL, "thumb") +
      '<div><div class="name">' + esc(l.partName) + '</div><div class="meta"><span>' + swatch(l.colorRGB) +
      esc(l.partNumber) + " · " + esc(l.colorName) + "</span>" + gatherTags(r.from) + others + "</div></div>" +
      '<div class="qty">' + (r.missing ? num(r.missing) + ' <span class="muted small" style="font-weight:400">missing</span>' : "✓") +
      '<div class="muted small" style="font-weight:400">' + num(r.have) + " of " + num(l.quantity) + "</div></div></li>";
  }

  function drawBuild() {
    var box = $("#build-result");
    if (!box) return; // on another screen by now
    $("#build-btn").disabled = build.phase === "loading";
    if (build.phase === "idle") { box.innerHTML = ""; return; }
    if (build.phase === "loading") { box.innerHTML = "<p>Asking Rebrickable…</p>"; return; }
    if (build.phase === "failed") {
      box.innerHTML = '<p class="error">' + esc(build.error) + "</p>" +
        (build.errorCode === "missingKey" || build.errorCode === "badKey" ? '<p><a href="#settings">Go to Settings</a></p>' : "");
      return;
    }
    var set = build.set;
    if (!build.lines.length) { box.innerHTML = "<h2>" + esc(set.name) + '</h2><p class="muted">Rebrickable lists no parts for this set.</p>'; return; }
    var r = Store.checkBuild(build.lines, build);
    var short = r.rows.filter(function (x) { return x.missing; });
    var full = r.rows.filter(function (x) { return !x.missing; });
    // Never says 100% with a piece missing, or 0% with one found.
    var pct = r.have ? Math.max(1, Math.floor(100 * r.have / r.need)) : 0;
    var owned = Store.data.sets.find(function (s) { return s.setNumber === set.setNumber && s.status === "complete"; });
    var completes = Store.data.sets.some(function (s) { return s.status === "complete"; });
    box.innerHTML =
      '<div class="preview">' + (set.imageURL ? '<img alt="" src="' + esc(set.imageURL) + '">' : "") +
      '<div class="facts"><div class="big">' + esc(set.name) + "</div>" +
      '<div class="muted">' + esc(set.setNumber) + " · " + esc(set.year) + "</div>" +
      '<div><div class="big" id="build-pct">' + (short.length ? "You have " + (r.estimate ? "about " : "") + pct + "%"
        : r.estimate ? "You probably have every piece" : "You can build it!") + "</div>" +
      '<div class="bar-track build-track"><div class="bar-fill" style="width:' + pct + '%"></div></div></div>' +
      '<div id="build-sum">' + num(r.have) + " of " + num(r.need) + " pieces" +
      (short.length ? ". Missing " + num(r.need - r.have) + " pieces of " + num(short.length) + (short.length === 1 ? " kind." : " kinds.") : ".") + "</div>" +
      (r.unlocated ? '<p style="margin:0" id="build-unlocated">' + num(r.unlocated) + (r.unlocated === 1 ? " of them isn't" : " of them aren't") + " located yet, so you'd have to find " + (r.unlocated === 1 ? "it" : "them") + " first.</p>" : "") +
      (r.estimate ? '<p class="muted small" style="margin:0">Some of your counts are rough estimates, so check those bins.</p>' : "") +
      '<label class="check"><input type="checkbox" id="any-color"' + (build.anyColor ? " checked" : "") + "> Any color will do</label>" +
      (completes ? '<label class="check"><input type="checkbox" id="use-sets"' + (build.useSets ? " checked" : "") +
        "> Also use pieces from my complete sets</label>" : "") +
      (owned && owned.status === "complete" ? '<p class="small" style="margin:0">You already have this set complete. ' +
        (build.useSets ? "Its own pieces are counted here." : "This checks whether your other pieces could build another one.") + "</p>" : "") +
      '<div><button id="build-save">Save as a build list</button></div>' +
      "</div></div>" +
      (short.length ? '<h2 style="margin-top:24px">Missing</h2><ul class="list" id="build-missing">' + short.map(buildRow).join("") + "</ul>" : "") +
      (full.length ? "<details" + (short.length ? "" : " open") + ' style="margin-top:20px"><summary>Pieces you have, and where they are (' + num(full.length) +
        (full.length === 1 ? " kind" : " kinds") + ')</summary><ul class="list" id="build-have" style="margin-top:8px">' + full.map(buildRow).join("") + "</ul></details>" : "");
    on($("#build-save"), "click", function () {
      var list = Store.addList({ name: set.name, setNumber: set.setNumber, imageURL: set.imageURL, anyColor: build.anyColor, useSets: build.useSets }, build.lines, set);
      location.hash = "list-" + list.id;
    });
    on($("#any-color"), "change", function (e) { build.anyColor = e.target.checked; drawBuild(); $("#any-color").focus(); });
    on($("#use-sets"), "change", function (e) { build.useSets = e.target.checked; drawBuild(); $("#use-sets").focus(); });
  }

  // ---------- Build lists ----------
  // Something to build, or wish for: which of its parts are here, where, and which are left to buy.
  var listState = { id: "", show: "", shown: PAGE };

  // Other collections that lists look in, read once and kept for a while: { <id>: { items, at, busy, failed } }.
  var peeks = {}, PEEK_AGE = 2 * 60000;
  function elsewhere(list) {
    return list.also.split("\n").filter(function (id) { return id && id !== Cloud.project; });
  }
  function projectName(id) {
    var p = Cloud.projects.find(function (x) { return x.id === id; });
    return p ? p.name : "";
  }
  // What the open collection has, and the others these lists look in. Those arrive later, and redraw.
  function stockFor(lists) {
    var items = Store.stock(), seen = {};
    lists.forEach(function (list) {
      elsewhere(list).forEach(function (id) {
        if (seen[id] || !projectName(id)) return;
        seen[id] = true;
        var p = peeks[id] || (peeks[id] = { items: [], at: 0 });
        if (!p.busy && Date.now() - p.at > PEEK_AGE) {
          p.busy = true;
          Cloud.peek(id).then(function (d) { p.items = Store.stock(d, id); p.failed = false; p.ready = true; }, function (e) {
            console.warn("Couldn't look in another collection", e);
            p.failed = true;
          }).then(function () {
            p.busy = false; p.at = Date.now();
            if (peeks[id] === p && /^#list/.test(location.hash) && Cloud.active) redrawKeepingInput();
          });
        }
        items = items.concat(p.items);
      });
    });
    return items;
  }
  function listRows(list, items) { return Store.matchStock(Store.listLines(list), items || stockFor([list])); }
  function countOf(n, one, many) { return num(n) + " " + (n === 1 ? one : many || one + "s"); }

  function renderLists() {
    var lists = Store.data.lists.slice().sort(function (a, b) { return a.addedAt < b.addedAt ? 1 : -1; });
    var items = stockFor(lists);
    main.innerHTML = '<div class="head-row"><h1>Build lists</h1><div class="bar" style="margin:0">' +
      (lists.length > 1 ? '<a class="btn" id="lists-all" href="#list-all" style="text-decoration:none">Everything to buy</a>' : "") +
      '<button class="primary" id="new-list">New list</button></div></div>' +
      '<p class="muted">Things you want to build, or just wish for. Each list shows which parts you have, where they are, and what you\'d need to buy. Nothing on a list counts as yours.</p>' +
      (lists.length ? '<div class="cards">' + lists.map(function (l) {
        var t = Store.sumRows(listRows(l, items)), sets = Store.listSets(l.id);
        return '<button class="card" data-id="' + esc(l.id) + '">' +
          (cover(l) || '<div class="noimg">no picture</div>') +
          '<div class="body"><strong>' + esc(l.name) + "</strong>" + (sets.length > 1 ? '<span class="muted small">' + num(sets.length) + " sets</span>" : "") + (l.copies > 1 ? '<span class="copies">×' + l.copies + "</span>" : "") +
          (t.need ? '<span class="muted small">You have ' + num(t.need - t.buy) + " of " + countOf(t.need, "piece") + "</span>" + ownedBar(t) +
            '<span class="small">' + (t.buy ? countOf(t.buy, "piece") + " to buy" : "Nothing to buy") + "</span>" : '<span class="muted small">No parts yet</span>') +
          "</div></button>";
      }).join("") + "</div>" : '<div class="empty-state"><h2>No lists yet</h2><p>Start one from a set number, from parts you pick, or from a parts file.</p></div>');
    on($("#new-list"), "click", function () { addToList(null); });
    $all(".card").forEach(function (c) { on(c, "click", function () { location.hash = "list-" + c.dataset.id; }); });
  }
  // A list's picture: the one its owner chose, or its sets', or without any sets a pile of its pieces.
  function cover(list) {
    if (list.picture) return '<div class="collage n1' + (list.picture.indexOf("data:image/jpeg") ? "" : " own") + '"><img alt="" src="' + esc(list.picture) + '" onerror="this.style.visibility=\'hidden\'"></div>';
    return autoCover(list);
  }
  function autoCover(list) {
    var sets = Store.listSets(list.id);
    return sets.length ? collage(sets) : pile(Store.listLines(list));
  }
  // Pieces of a list in a heap: one of each kind, the most needed first, then more of them, up to PILE.
  // The same list always gives the same heap. "" when no piece has a picture.
  var PILE = 14;
  function pile(lines) {
    var kinds = lines.filter(function (l) { return l.imageURL; }).sort(function (a, b) { return b.need - a.need || (a.key < b.key ? -1 : 1); });
    var picked = [];
    for (var round = 0, before = -1; picked.length < PILE && picked.length !== before; round++) {
      before = picked.length;
      kinds.forEach(function (l) { if (l.need > round && picked.length < PILE) picked.push({ line: l, chance: scatter(l.key + round) }); });
    }
    if (!picked.length) return "";
    // Shuffled, but with very light pieces at the bottom of the heap: taking the white out of a picture can leave
    // holes in a white piece, and there they show the white behind it.
    picked.sort(function (a, b) { return isLight(b.line) - isLight(a.line) || a.chance - b.chance; });
    var base = 1;
    while (base * (base + 1) / 2 < picked.length) base++;
    var size = [70, 50, 40, 34, 28][base - 1], row = 0, at = 0;
    return '<div class="collage pile"><div>' + picked.map(function (p) {
      if (at === base - row) { row++; at = 0; }
      var inRow = Math.min(base - row, picked.length - rowStart(base, row)), more = scatter(p.line.key + "x" + p.chance);
      var x = 50 + (at - (inRow - 1) / 2) * size * 0.55 + (p.chance - 0.5) * size * 0.12;
      var y = 100 - size * 0.67 - row * size * 0.53 + (more - 0.5) * size * 0.12;
      at++;
      return '<img loading="lazy" alt="" src="' + esc(p.line.imageURL) + '" onerror="this.style.visibility=\'hidden\'" style="width:' + size + "%;left:" + x.toFixed(1) + "%;top:" + y.toFixed(1) +
        "%;transform:translate(-50%,-50%) rotate(" + Math.round((more - 0.5) * 70) + 'deg);filter:url(#no-white) drop-shadow(0 1px 2px rgba(0,0,0,.35))">';
    }).join("") + "</div></div>";
  }
  function rowStart(base, row) { return row * base - row * (row - 1) / 2; }
  // A number from 0 to 1 that looks random, but is always the same for the same text.
  function scatter(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    h = Math.imul(h ^ h >>> 15, 2246822507);
    return ((h ^ h >>> 13) >>> 0) / 4294967296;
  }
  function isLight(part) {
    var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(part.colorRGB || "");
    return m && Math.min(parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)) > 215 ? 1 : 0;
  }
  // The first nine sets' pictures side by side. "" when none has one.
  function collage(sets) {
    var pics = sets.filter(function (s) { return s.imageURL; }).slice(0, 9);
    return pics.length ? '<div class="collage n' + pics.length + '">' + pics.map(function (s) {
      return '<img loading="lazy" alt="" src="' + esc(s.imageURL) + '" onerror="this.style.visibility=\'hidden\'">';
    }).join("") + "</div>" : "";
  }
  function ownedBar(t) {
    return '<div class="bar-track"><div class="bar-fill" style="width:' + (t.need ? 100 * (t.need - t.buy) / t.need : 0) + '%"></div></div>';
  }

  // Where a row's pieces are: "Bin A 8", with the collection's name when it isn't the open one.
  function sourceTags(row) {
    var by = {}, order = [];
    row.from.forEach(function (f) {
      var l = f.item.place + (f.item.coll ? " · " + projectName(f.item.coll) : ""), k = l + "|" + f.item.key;
      if (!by[k]) { by[k] = { label: l, item: f.item, n: 0 }; order.push(k); }
      by[k].n += f.quantity;
    });
    return order.map(function (k) {
      var b = by[k], other = b.item.key !== row.line.key;
      return '<span class="tag' + (b.item.kind === "unlocated" ? " hint" : "") + '">' + esc(b.label) + " <b>" + num(b.n) + "</b>" +
        (other ? " " + swatch(b.item.colorRGB) + esc(colorLabel(b.item)) : "") + "</span>";
    }).join("");
  }
  function colorLabel(x) { return x.colorID === -1 && x.colorName === "Unknown" ? "color not written down" : x.colorName; }
  function wantColor(l) { return l.colorID === -1 ? "Any color" : l.colorName; }
  function wantRow(r, clash) {
    var l = r.line, close = r.others.slice(0, 3).map(function (o) {
      return num(o.quantity) + " " + swatch(o.item.colorRGB) + esc(colorLabel(o.item)) + (o.item.partNumber.toLowerCase() === l.partNumber.toLowerCase() ? "" : " (" + esc(o.item.partNumber) + ")");
    }).join(", ");
    return '<li class="row" tabindex="0" data-id="' + esc(l.key) + '">' + img(l.imageURL, "thumb") +
      '<div><div class="name">' + esc(l.partName) + '</div><div class="meta"><span>' + swatch(l.colorRGB) + esc(l.partNumber) + " · " + esc(wantColor(l)) + "</span>" +
      sourceTags(r) + (r.inSets ? "<span>" + num(r.inSets) + " more inside complete sets</span>" : "") +
      (close ? "<span>Similar: " + close + "</span>" : "") +
      (clash ? '<span class="tag hint">Also counted for ' + esc(clash.join(", ")) + "</span>" : "") + "</div></div>" +
      '<div class="qty">' + (r.buy ? num(r.buy) + ' <span class="muted small" style="font-weight:400">to buy</span>' : "✓") +
      '<div class="muted small" style="font-weight:400">' + (r.estimate ? "about " : "") + num(l.need - r.buy) + " of " + num(l.need) + "</div></div></li>";
  }
  var LIST_VIEWS = {
    "": function () { return true; }, bin: function (r) { return r.bin; }, unlocated: function (r) { return r.unlocated; },
    set: function (r) { return r.set || r.inSets; }, buy: function (r) { return r.buy; }
  };
  function byColorName(a, b) { return wantColor(a.line).localeCompare(wantColor(b.line)) || a.line.partName.localeCompare(b.line.partName); }

  function renderList(id) {
    var list = Store.list(id);
    if (!list) { main.innerHTML = '<div class="empty-state"><h1>List not found</h1><p><a href="#lists">Back to build lists</a></p></div>'; return; }
    if (listState.id !== id) listState = { id: id, show: "", shown: PAGE };
    // Every list's collections: another list may count on the same pieces.
    var items = stockFor(Store.data.lists), rows = listRows(list, items).sort(byColorName), t = Store.sumRows(rows);
    var clashes = Store.sharedParts(id, items), clashing = rows.filter(function (r) { return clashes[r.line.key]; }).length;
    if (listState.show && !rows.some(LIST_VIEWS[listState.show])) listState.show = "";
    var view = rows.filter(LIST_VIEWS[listState.show]);
    var tile = function (show, label, n, sub, cls) {
      var pressed = listState.show === show && show;
      return '<button class="stat ' + (cls || "") + '" data-show="' + (pressed ? "" : show) + '" aria-pressed="' + !!pressed + '"><div class="label">' + label +
        '</div><div class="value">' + num(n) + '</div><div class="small muted">' + sub + "</div></button>";
    };
    var others = Cloud.active ? Cloud.projects.filter(function (p) { return p.id !== Cloud.project; }) : [];
    var also = elsewhere(list), hidden = Cloud.active ? also.filter(function (x) { return !projectName(x); }).length : 0;
    var busy = also.filter(function (x) { return peeks[x] && peeks[x].busy && !peeks[x].ready; });
    var failed = also.filter(function (x) { return peeks[x] && peeks[x].failed; });
    var sets = Store.listSets(id), picture = cover(list);
    var completes = list.useSets || items.some(function (i) { return i.kind === "set" && (!i.coll || also.indexOf(i.coll) >= 0); });
    main.innerHTML = '<p><a href="#lists">← Build lists</a></p><div class="' + (picture ? "detail" : "") + '">' + picture + "<div><h1>" + esc(list.name) + "</h1>" +
      (sets.length ? '<ul class="list-sets" id="list-sets" aria-label="Sets in this list">' + sets.map(function (s) {
        return '<li><button class="set-thumb" data-edit-set="' + esc(s.setNumber) + '" title="' + esc(s.name + (s.notes ? "\n" + s.notes : "")) + '" aria-label="Edit ' + esc(s.name) + (s.copies > 1 ? ", " + s.copies + " copies" : "") + '">' +
          img(s.imageURL, "thumb") + '<span class="set-pen">' + PENCIL + "</span>" + (s.copies > 1 ? '<span class="set-n">×' + s.copies + "</span>" : "") + "</button></li>";
      }).join("") + "</ul>" : "") +
      (list.notes ? '<p style="white-space:pre-wrap">' + esc(list.notes) + "</p>" : "") +
      (t.need ? '<p id="list-sum"><strong>' + (t.buy ? "You have " + (t.estimate ? "about " : "") + percent(t.need - t.buy, t.need) + " of the pieces." : t.estimate ? "You probably have every piece." : "You have every piece!") + "</strong>" +
        (t.unlocated ? " " + num(t.unlocated) + (t.unlocated === 1 ? " of them isn't" : " of them aren't") + " located yet." : "") + "</p>" : "") +
      '<div class="bar" style="align-items:center"><span class="stepper"><span class="muted">Building</span><button id="less" aria-label="One fewer"' + (list.copies <= 1 ? " disabled" : "") +
      ">−</button><strong>" + list.copies + '</strong><button id="more" aria-label="One more">+</button></span></div>' +
      '<div style="display:grid;gap:8px;margin-bottom:16px"><label class="check"><input type="checkbox" id="l-any"' + (list.anyColor ? " checked" : "") + "> Any color will do</label>" +
      (completes ? '<label class="check"><input type="checkbox" id="l-sets"' + (list.useSets ? " checked" : "") + "> Use pieces from complete sets too</label>" : "") +
      others.map(function (p) {
        return '<label class="check"><input type="checkbox" id="l-in-' + esc(p.id) + '" data-coll="' + esc(p.id) + '"' + (also.indexOf(p.id) >= 0 ? " checked" : "") + "> Also look in “" + esc(p.name) + "”</label>";
      }).join("") + "</div>" +
      (busy.length ? '<p class="muted small" id="list-busy">Looking in ' + esc(busy.map(projectName).join(", ")) + "…</p>" : "") +
      (failed.length ? '<p class="error small">Couldn\'t look in ' + esc(failed.map(projectName).join(", ")) + " just now, so the numbers may be low or out of date.</p>" : "") +
      (hidden ? '<p class="muted small">This list also looks in ' + countOf(hidden, "collection") + " you aren't in, so other people may see more pieces here.</p>" : "") +
      '<div class="bar"><button class="primary" id="l-add">Add parts</button><button id="l-edit">Edit</button></div></div></div>' +
      (rows.length ? '<div class="stats" id="list-stats">' +
        tile("", "Needed", t.need, countOf(rows.length, "kind")) + tile("bin", "In bins", t.bin, "ready to gather") +
        tile("unlocated", "Not located", t.unlocated, "yours, still to find") +
        (completes ? tile("set", "In complete sets", list.useSets ? t.set : t.inSets, list.useSets ? "you'd take these out" : "there, but not used") : "") +
        tile("buy", "To buy", t.buy, countOf(rows.filter(function (r) { return r.buy; }).length, "kind"), "orange") + "</div>" +
        (clashing ? '<p class="status-box" id="list-clash">Another list is counting on some of the same pieces, for ' + countOf(clashing, "part") + ". There aren't enough for both. “Everything to buy” on the lists page counts each piece once.</p>" : "") +
        '<ul class="list" id="want-list">' + view.slice(0, listState.shown).map(function (r) { return wantRow(r, clashes[r.line.key]); }).join("") + "</ul>" +
        (view.length > listState.shown ? '<button class="more" id="l-more">Show more</button>' : "")
        : '<div class="empty-state"><h2>No parts yet</h2><p>Add the parts you want, one by one, from a set, or from a file.</p></div>');
    on($("#less"), "click", function () { Store.updateList(id, { copies: Math.max(1, list.copies - 1) }); });
    on($("#more"), "click", function () { Store.updateList(id, { copies: Math.min(99, list.copies + 1) }); });
    on($("#l-any"), "change", function (e) { Store.updateList(id, { anyColor: e.target.checked }); });
    on($("#l-sets"), "change", function (e) { Store.updateList(id, { useSets: e.target.checked }); });
    $all("[data-coll]").forEach(function (box) {
      on(box, "change", function () {
        var now = Store.list(id).also.split("\n").filter(function (x) { return x && x !== box.dataset.coll; });
        if (box.checked) now.push(box.dataset.coll);
        Store.updateList(id, { also: now.join("\n") });
      });
    });
    on($("#l-add"), "click", function () { addToList(id); });
    on($("#l-edit"), "click", function () { editList(id); });
    $all("[data-edit-set]").forEach(function (b) { on(b, "click", function () { editListSet(id, b.dataset.editSet); }); });
    $all("#list-stats [data-show]").forEach(function (b) {
      on(b, "click", function () { 
        var at = $all("#list-stats [data-show]").indexOf(b), y = window.scrollY;
        listState.show = b.dataset.show; listState.shown = PAGE;
        renderList(id);
        window.scrollTo(0, y);
        $all("#list-stats [data-show]")[at].focus({ preventScroll: true });
      });
    });
    on($("#l-more"), "click", function () { listState.shown += PAGE; var y = window.scrollY; renderList(id); window.scrollTo(0, y); });
    if ($("#want-list")) bindRows($("#want-list"), function (key) { openWant(id, key); });
  }

  // ---- The sets on a list: how many copies, and taking one off ----
  function setControls(s) {
    var what = ' data-set-number="' + esc(s.setNumber) + '" aria-label="';
    return '<div class="set-controls"><span class="stepper"><button type="button" data-copies="-1"' + what + "One fewer " + esc(s.name) + '"' + (s.copies <= 1 ? " disabled" : "") + ">−</button><strong>" + s.copies +
      '</strong><button type="button" data-copies="1"' + what + "One more " + esc(s.name) + '">+</button></span><button type="button" class="danger" data-remove-set' + what + "Remove " + esc(s.name) + '">Remove…</button></div>';
  }
  // back: what to show afterwards, instead of just the page.
  function bindSetControls(root, id, back) {
    $all("[data-copies]", root).forEach(function (b) {
      on(b, "click", function () { changeCopiesOf(id, b.dataset.setNumber, +b.dataset.copies, back); });
    });
    $all("[data-remove-set]", root).forEach(function (b) { on(b, "click", function () { removeSet(id, b.dataset.setNumber, back); }); });
  }
  function setParts(setNumber) {
    return Rebrickable.getSetParts(setNumber, Store.getSetting("apiKey", "")).then(function (rows) { return Rebrickable.consolidate(rows, false); });
  }
  var copying = false; // one at a time: a second click while Rebrickable answers does nothing
  async function changeCopiesOf(id, setNumber, by, done) {
    var set = Store.listSets(id).find(function (s) { return s.setNumber === setNumber; });
    if (copying || !set || (by < 0 && set.copies < 2)) return;
    copying = true;
    try {
      if (by > 0) { if (!Store.addListSetCopy(id, setNumber)) Store.addListSetCopy(id, setNumber, await setParts(setNumber)); }
      else Store.removeListSet(id, setNumber, 1, set.parts ? null : await setParts(setNumber));
      if (done) done(setNumber, by);
    } catch (err) { toast(err.message); }
    copying = false;
  }

  var PENCIL = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L8 18.5z"/><path d="M14.5 6l3.5 3.5"/></svg>';
  // One set of a list: how many, notes, and taking it off. Nothing changes until Save.
  // typed: { copies, notes } as they were in the form, after going back from Remove.
  function editListSet(id, setNumber, typed) {
    var set = Store.list(id) && Store.listSets(id).find(function (s) { return s.setNumber === setNumber; });
    if (!set) { closeDialog(); return; }
    var was = { copies: set.copies, notes: set.notes };
    typed = typed || { copies: was.copies, notes: was.notes };
    openDialog('<div class="part-head">' + img(set.imageURL, "thumb big-thumb") + '<div><h2 style="margin:0">' + esc(set.name) + '</h2><div class="muted">' + esc(set.setNumber) + "</div></div></div>" +
      '<form id="es-form" style="display:grid;gap:14px"><div class="bar" style="margin:0;align-items:center"><span class="muted">How many</span><span class="stepper"><button type="button" id="es-less" aria-label="One fewer">−</button>' +
      '<strong id="es-n" aria-live="polite"></strong><button type="button" id="es-more" aria-label="One more">+</button></span></div>' +
      '<label>Notes for this set<textarea id="es-notes" placeholder="Like “only the baseplate”, or “for the winter scene”">' + esc(typed.notes) + "</textarea></label>" +
      '<p id="es-status" role="status" style="margin:0" hidden></p>' +
      '<div class="actions"><button type="button" class="danger" id="es-remove" style="margin-right:auto">Remove set…</button><button type="button" id="es-cancel">Cancel</button><button class="primary" type="submit" id="es-ok">Save</button></div></form>', function (root) {
      var n = typed.copies, closed = false;
      var draw = function () {
        $("#es-n", root).textContent = n;
        $("#es-less", root).disabled = n <= 1;
        $("#es-more", root).disabled = n >= 99;
      };
      draw();
      dialog.addEventListener("close", function () { closed = true; }, { once: true });
      on($("#es-less", root), "click", function () { n--; draw(); });
      on($("#es-more", root), "click", function () { n++; draw(); });
      on($("#es-cancel", root), "click", closeDialog);
      on($("#es-remove", root), "click", function () {
        var now = { copies: n, notes: $("#es-notes", root).value };
        removeSet(id, setNumber, function () { editListSet(id, setNumber, now); }, closeDialog);
      });
      on($("#es-form", root), "submit", async function (e) {
        e.preventDefault();
        var notes = $("#es-notes", root).value.trim(), by = n - was.copies, lines = null, status = $("#es-status", root);
        $("#es-ok", root).disabled = true;
        try {
          if (by < 0 && !set.parts) lines = await setParts(setNumber);
          // The first copy says whether the set's parts have to be looked up.
          if (by > 0 && !Store.addListSetCopy(id, setNumber)) {
            status.hidden = false; status.className = "muted"; status.textContent = "Asking Rebrickable for its parts…";
            lines = await setParts(setNumber);
            if (closed) return;
            Store.addListSetCopy(id, setNumber, lines);
          }
          if (closed) return;
          for (var i = 1; i < by; i++) Store.addListSetCopy(id, setNumber, lines);
          if (by < 0) Store.removeListSet(id, setNumber, -by, lines);
          if (notes !== was.notes) Store.setListSetNotes(id, setNumber, notes);
          closeDialog();
        } catch (err) {
          if (closed) return;
          status.hidden = false; status.className = "error"; status.textContent = err.message;
          $("#es-ok", root).disabled = false;
        }
      });
    });
    $("#dialog-body #es-cancel").focus();
  }
  // After a redraw, back to the button that was pressed (or its neighbor, when there are none left to take away).
  function focusCopies(root, setNumber, by) {
    var both = $all("[data-copies]", root).filter(function (b) { return b.dataset.setNumber === setNumber; });
    var b = both.find(function (x) { return +x.dataset.copies === by && !x.disabled; }) || both.find(function (x) { return !x.disabled; });
    if (b) b.focus({ preventScroll: true });
  }
  // Takes a set off a list, however many copies: its parts, and its picture. back: shows the dialog this came from.
  // after: what to do once it's gone, when that isn't going back.
  async function removeSet(id, setNumber, back, after) {
    var find = function () { return Store.listSets(id).find(function (s) { return s.setNumber === setNumber; }); };
    var set = find(), lines = null, closed = false;
    if (!set) return;
    var show = function (body, buttons, bind) {
      openDialog("<h2>Remove " + esc(set.name) + "?</h2>" + body + '<div class="actions"><button id="rs-cancel">Cancel</button>' + buttons + "</div>", function (root) {
        on($("#rs-cancel", root), "click", function () { closed = true; back(); });
        if (bind) bind(root);
      });
    };
    if (!set.parts) {
      // Added before lists kept each set's parts, so they're looked up again.
      show('<p role="status">Asking Rebrickable which parts are its…</p>', "");
      dialog.addEventListener("close", function () { closed = true; }, { once: true });
      try { lines = await setParts(setNumber); } catch (err) {
        if (!closed) show('<p class="error" id="rs-error">' + esc(err.message) + "</p><p>Its parts are needed to take it off the list. Nothing was changed.</p>", "");
        return;
      }
      if (closed) return;
      set = find();
      if (!set) { (after || back)(); return; }
    }
    show('<div class="part-head">' + img(set.imageURL, "thumb big-thumb") + '<p style="margin:0" id="rs-text">This takes ' + (set.copies > 1 ? "all " + set.copies + " copies, " : "") +
      countOf(totalQty(Store.listSetParts(id, set, set.copies, lines)), "piece") + ", off the list. Other sets' parts, and ones you added yourself, stay.</p></div>",
      '<button class="primary" id="rs-all">Remove set</button>', function (root) {
        on($("#rs-all", root), "click", function () {
          toast(Store.removeListSet(id, setNumber, set.copies, lines) ? set.name + " is off the list." : "It was already taken off.");
          (after || back)();
        });
      });
  }

  // What to buy for every list together, using each owned piece only once.
  function renderToBuy() {
    var lists = Store.data.lists.slice().sort(function (a, b) { return a.addedAt < b.addedAt ? -1 : 1; }), lines = [];
    lists.forEach(function (l) { lines = lines.concat(Store.listLines(l)); });
    var byKey = {}, rows = [];
    Store.matchStock(lines, stockFor(lists)).forEach(function (r) {
      if (!r.buy) return;
      var g = byKey[r.line.key];
      if (!g) rows.push(g = byKey[r.line.key] = { line: r.line, buy: 0, lists: [] });
      g.buy += r.buy;
      g.lists.push({ list: r.line.list, n: r.buy });
    });
    rows.sort(byColorName);
    var total = rows.reduce(function (n, r) { return n + r.buy; }, 0);
    main.innerHTML = '<p><a href="#lists">← Build lists</a></p><h1>Everything to buy</h1>' +
      (rows.length ? '<p id="buy-sum"><strong>' + countOf(total, "piece") + "</strong> of " + countOf(rows.length, "kind") + ", to build all of your lists at the same time.</p>" +
        '<div class="bar"><button id="l-file">Download what to buy</button></div><ul class="list" id="buy-list">' + rows.map(function (r) {
          return '<li class="row" style="cursor:default">' + img(r.line.imageURL, "thumb") + '<div><div class="name">' + esc(r.line.partName) + '</div><div class="meta"><span>' +
            swatch(r.line.colorRGB) + esc(r.line.partNumber) + " · " + esc(wantColor(r.line)) + "</span>" + r.lists.map(function (x) {
              return '<a class="tag" href="#list-' + esc(x.list.id) + '">' + esc(x.list.name) + " <b>" + num(x.n) + "</b></a>";
            }).join("") + '</div></div><div class="qty">' + num(r.buy) + "</div></li>";
        }).join("") + "</ul>" : '<p class="muted">Nothing: your pieces cover every list.</p>');
    on($("#l-file"), "click", function () { downloadToBuy("All lists", rows); });
  }
  function downloadToBuy(name, rows) {
    var lines = rows.filter(function (r) { return r.buy; }).map(function (r) { return { partNumber: r.line.partNumber, colorID: r.line.colorID, quantity: r.buy }; });
    downloadFile(name.replace(/[\\/:*?"<>|]+/g, " ").trim() + " - to buy.csv", Rebrickable.writePartsFile(lines), "text/csv");
  }

  // A picture for a list: the automatic one, one of its sets or pieces, or an upload.
  function choosePicture(id, back) {
    var list = Store.list(id), seen = {};
    if (!list) return;
    var pics = Store.listSets(id).concat(Store.listLines(list).sort(function (a, b) { return b.need - a.need; })).filter(function (x) {
      if (!x.imageURL || seen[x.imageURL]) return false;
      return seen[x.imageURL] = true;
    }).slice(0, 60);
    var auto = autoCover(list);
    openDialog("<h2>Picture for " + esc(list.name) + "</h2>" +
      '<div class="pic-top"><button type="button" class="pic-auto" id="pc-auto" aria-pressed="' + !list.picture + '">' + (auto || '<span class="collage noimg">no picture</span>') + "<span>Automatic</span></button>" +
      '<div><label>Your own picture<input type="file" id="pc-file" accept="image/*"></label><p class="muted small" style="margin:6px 0 0">A photo, a sketch, or a screenshot of what you\'re building. ' +
      (Cloud.active ? "Everyone in this collection sees it." : "It's saved with the list.") + "</p></div></div>" +
      '<p id="pc-status" role="status" style="margin:0" hidden></p>' +
      (pics.length ? '<div><strong>Or one from the list</strong><div class="pic-grid">' + pics.map(function (x, i) {
        return '<button type="button" data-pic="' + i + '" title="' + esc(x.name || x.partName) + '" aria-label="' + esc(x.name || x.partName) + '" aria-pressed="' + (x.imageURL === list.picture) + '">' + img(x.imageURL, "thumb") + "</button>";
      }).join("") + "</div></div>" : "") +
      '<div class="actions"><button id="pc-cancel">Cancel</button></div>', function (root) {
      var closed = false;
      var use = function (picture) { closeDialog(); Store.updateList(id, { picture: picture }); };
      dialog.addEventListener("close", function () { closed = true; }, { once: true });
      on($("#pc-cancel", root), "click", function () { closed = true; back(); });
      on($("#pc-auto", root), "click", function () { use(""); });
      $all("[data-pic]", root).forEach(function (b) { on(b, "click", function () { use(pics[+b.dataset.pic].imageURL); }); });
      on($("#pc-file", root), "change", function (e) {
        var file = e.target.files[0], s = $("#pc-status", root);
        if (!file) return;
        s.hidden = false; s.className = "muted"; s.textContent = "Getting the picture ready…";
        shrinkPicture(file).then(function (data) { if (!closed) use(data); }, function () {
          s.className = "error"; s.textContent = "This file couldn't be opened as a picture. Try a JPG or PNG.";
          e.target.value = "";
        });
      });
    });
  }
  // A picture file as a small JPEG in text form. It's saved among the collection's parts, where an online
  // document holds at most 1 MB and is sent again with each change in it, so it's kept under 60,000 characters.
  function shrinkPicture(file) {
    var url = URL.createObjectURL(file);
    return new Promise(function (resolve, reject) {
      var pic = new Image();
      pic.onload = function () { resolve(pic); };
      pic.onerror = reject;
      pic.src = url;
    }).then(function (pic) {
      var w = pic.naturalWidth || 640, h = pic.naturalHeight || 480, canvas = document.createElement("canvas"), out = "";
      for (var side = 720; side >= 180; side *= 0.75) {
        var scale = Math.min(1, side / Math.max(w, h)), ctx = canvas.getContext("2d");
        canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
        ctx.fillStyle = "#fff"; // behind see-through pictures
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(pic, 0, 0, canvas.width, canvas.height);
        for (var quality = 0.85; quality > 0.5; quality -= 0.15) {
          out = canvas.toDataURL("image/jpeg", quality);
          if (out.length <= 60000) return out;
        }
      }
      return out;
    }).finally(function () { URL.revokeObjectURL(url); });
  }

  // Everything about a list besides its parts. Name and description are saved with Save, or on the way to another option.
  function editList(id) {
    var list = Store.list(id);
    if (!list) { closeDialog(); return; }
    var sets = Store.listSets(id), rows = listRows(list), buy = Store.sumRows(rows).buy;
    openDialog('<h2>Edit list</h2><form id="le-form" style="display:grid;gap:14px"><label>Name<input id="le-name" maxlength="120" value="' + esc(list.name) + '"></label>' +
      '<label>Description<textarea id="le-notes" placeholder="Who it\'s for, a link to the instructions, a price…">' + esc(list.notes) + "</textarea></label>" +
      (sets.length ? '<div><strong>Sets</strong><ul class="edit-sets" id="le-sets">' + sets.map(function (s) {
        return "<li>" + img(s.imageURL, "thumb") + '<div class="edit-set-name"><strong>' + esc(s.name) + '</strong><div class="muted small">' + esc(s.setNumber) + "</div>" + (s.notes ? '<div class="small set-notes">' + esc(s.notes) + "</div>" : "") + "</div>" + setControls(s) + "</li>";
      }).join("") + "</ul></div>" : "") +
      '<div class="bar" style="margin:0"><button type="button" id="le-add">Add parts</button><button type="button" id="le-picture">Picture…</button>' +
      (buy ? '<button type="button" id="le-file">Download what to buy</button>' : "") + "</div>" +
      '<div class="actions"><button type="button" class="danger" id="le-delete" style="margin-right:auto">Delete list…</button><button type="button" id="le-cancel">Cancel</button><button class="primary" type="submit">Save</button></div></form>', function (root) {
      var keep = function () {
        var now = Store.list(id), name = $("#le-name", root).value.trim(), notes = $("#le-notes", root).value.trim(), fields = {};
        // Only what was changed here, so a change someone else made meanwhile stays.
        if (name && name !== list.name) fields.name = name;
        if (notes !== list.notes.trim()) fields.notes = notes;
        if (now && Object.keys(fields).length) Store.updateList(id, fields);
      };
      var opened = list; list = { name: opened.name, notes: opened.notes }; // as the form shows it
      var again = function (setNumber, by) { if (!dialog.open) return; editList(id); if (setNumber) focusCopies(dialogBody, setNumber, by); };
      $all("[data-copies], [data-remove-set]", root).forEach(function (b) { on(b, "click", keep); }); // before they redraw the form
      bindSetControls(root, id, again);
      on($("#le-add", root), "click", function () { keep(); addToList(id); });
      on($("#le-picture", root), "click", function () { keep(); choosePicture(id, again); });
      on($("#le-file", root), "click", function () { keep(); downloadToBuy(Store.list(id).name, rows); });
      on($("#le-cancel", root), "click", closeDialog);
      on($("#le-form", root), "submit", function (e) { e.preventDefault(); keep(); closeDialog(); });
      on($("#le-delete", root), "click", function () {
        openDialog("<h2>Delete " + esc(list.name) + "?</h2><p>Only the list goes. Your pieces stay as they are.</p>" +
          '<div class="actions"><button id="cf-cancel">Cancel</button><button class="primary" id="cf-ok">Delete list</button></div>', function (sure) {
          on($("#cf-cancel", sure), "click", function () { again(); });
          on($("#cf-ok", sure), "click", function () { closeDialog(); location.hash = "lists"; Store.deleteList(id); });
        });
      });
    });
  }

  // Starts a list (id null) or adds to one: a set's parts, a parts file, or parts picked one by one.
  // typed: what was in the form, after going back from a set's preview.
  function addToList(id, typed) {
    var list = id ? Store.list(id) : null, run = 0;
    typed = typed || { name: "", number: "" };
    if (id && !list) { closeDialog(); return; }
    openDialog("<h2>" + (list ? "Add to " + esc(list.name) : "New list") + '</h2><form id="nl-form" style="display:grid;gap:14px">' +
      (list ? "" : '<label>Name<input id="nl-name" maxlength="120" autocomplete="off" value="' + esc(typed.name) + '" placeholder="like “Mindstorms robot” (a set\'s own name if left empty)"></label>') +
      '<fieldset class="choice"><legend>Parts from</legend>' +
      '<label class="check"><input type="radio" name="nl-from" value="set" checked> A set, by its number</label>' +
      '<label class="indent" data-for="set">Set number<input id="nl-number" autocomplete="off" value="' + esc(typed.number) + '" placeholder="for example 31313"></label>' +
      '<label class="check"><input type="radio" name="nl-from" value="parts"> Parts I pick myself</label>' +
      '<label class="check"><input type="radio" name="nl-from" value="file"> A parts file (CSV)</label>' +
      '<label class="indent" data-for="file" hidden>File, like Rebrickable\'s parts list export<input id="nl-file" type="file" accept=".csv,.txt,text/csv,text/plain"></label></fieldset>' +
      '<p id="nl-status" role="status" style="margin:0" hidden></p>' +
      '<div class="actions"><button type="button" id="nl-cancel">Cancel</button><button class="primary" type="submit" id="nl-ok">Next</button></div></form>',
      function (root) {
        var from = function () { return $("[name=nl-from]:checked", root).value; };
        var say = function (text, isError) { var s = $("#nl-status", root); s.hidden = !text; s.textContent = text; s.className = isError ? "error" : "muted"; };
        $all("[name=nl-from]", root).forEach(function (r) {
          on(r, "change", function () { say(""); $all("[data-for]", root).forEach(function (x) { x.hidden = x.dataset.for !== from(); }); });
        });
        var finish = function (fields, lines, note, set) {
          var target = id;
          closeDialog();
          if (id) { if (!Store.addWants(id, lines, set)) { toast("This list was deleted meanwhile."); return; } }
          else { target = Store.addList(fields, lines, set).id; location.hash = "list-" + target; }
          if (note) toast(note);
          return target;
        };
        on($("#nl-cancel", root), "click", closeDialog);
        dialog.addEventListener("close", function () { run++; }, { once: true }); // a late answer must not add anything
        on($("#nl-form", root), "submit", async function (e) {
          e.preventDefault();
          var mine = ++run, kind = from(), name = list ? "" : $("#nl-name", root).value.trim(), key = Store.getSetting("apiKey", "");
          if (kind === "parts") {
            if (!list && !name) { say("Give the list a name.", true); $("#nl-name", root).focus(); return; }
            var target = id || finish({ name: name }, []);
            addWant(target);
            return;
          }
          $("#nl-ok", root).disabled = true;
          try {
            if (kind === "set") {
              var number = Rebrickable.normalizeSetNumber($("#nl-number", root).value);
              if (!number) throw new Error("Type a set number, like 31313 or 10497-1.");
              say("Asking Rebrickable…");
              var set = await Rebrickable.getSet(number, key);
              var lines = Rebrickable.consolidate(await Rebrickable.getSetParts(set.setNumber, key), false);
              if (mine !== run) return;
              if (!lines.length) throw new Error("Rebrickable lists no parts for " + set.name + ".");
              previewSet(id, set, lines, function () { addToList(id, { name: name, number: number }); }, function () {
                finish({ name: name || set.name, setNumber: set.setNumber, imageURL: set.imageURL }, lines, countOf(totalQty(lines), "piece") + " added to the list.", set);
              });
            } else {
              var file = $("#nl-file", root).files[0];
              if (!file) throw new Error("Choose a file first.");
              say("Reading the file…");
              var colors = await loadColors();
              if (!colors.length) throw new Error("Add your Rebrickable API key in Settings first. It's needed to look up the colors and part names.");
              var found = Rebrickable.parsePartsFile(await file.text(), colors);
              if (!found.lines.length && !found.bad.length) throw new Error("There are no parts in this file.");
              var unknown = await nameParts(found.lines, key);
              if (mine !== run) return;
              reviewFile(found, unknown, function () { finish({ name: name || file.name.replace(/\.[a-z]+$/i, "") }, found.lines, countOf(totalQty(found.lines), "piece") + " added to the list."); });
            }
          } catch (err) {
            if (mine !== run) return;
            say(err.message, true);
            $("#nl-ok", root).disabled = false;
          }
        });
      });
  }
  // Shows a set before it goes on a list, in case the number was wrong. id: the list, or null for a new one.
  function previewSet(id, set, lines, back, add) {
    var had = id ? Store.listSets(id).find(function (s) { return s.setNumber === set.setNumber; }) : null;
    var need = totalQty(lines), have = Store.checkBuild(lines, {}).have;
    openDialog("<h2>Is this the right set?</h2>" + (set.imageURL ? '<img class="set-pic" alt="" src="' + esc(set.imageURL) + '" onerror="this.hidden=true">' : "") +
      '<div id="ps-facts"><div class="big">' + esc(set.name) + '</div><div class="muted">' + esc(set.setNumber) + (set.year ? " · " + esc(set.year) : "") + "</div>" +
      '<p style="margin:8px 0 0">' + countOf(need, "piece") + " of " + countOf(lines.length, "kind") + ". You have " + num(have) + " of them outside complete sets.</p></div>" +
      (had ? '<p class="status-box" style="margin:0" id="ps-had">This set is already on the list' + (had.copies > 1 ? " " + had.copies + " times" : "") + ". Adding it again asks for its pieces once more.</p>" : "") +
      '<div class="actions"><button id="ps-cancel" style="margin-right:auto">Cancel</button><button id="ps-back">Change number</button><button class="primary" id="ps-ok">' +
      (id ? had ? "Add it again" : "Add this set" : "Create list") + "</button></div>", function (root) {
      on($("#ps-cancel", root), "click", closeDialog);
      on($("#ps-back", root), "click", function () { back(); $("#nl-number").select(); });
      on($("#ps-ok", root), "click", add);
    });
  }
  // Fills in names and pictures. Returns the part numbers Rebrickable doesn't know.
  async function nameParts(lines, key) {
    var known = {}, ask = {};
    Store.stock().concat(Store.data.wants).forEach(function (h) {
      var n = h.partNumber.toLowerCase();
      if (!known[n]) known[n] = { partNumber: h.partNumber, name: h.partName, imageURL: "" };
    });
    lines.forEach(function (l) { ask[l.partNumber.toLowerCase()] = l.partNumber; });
    // Asked for all of them, because the pictures of owned parts are of one color.
    var got = await Rebrickable.getParts(Object.keys(ask).map(function (n) { return ask[n]; }), key), unknown = {};
    lines.forEach(function (l) {
      var n = l.partNumber.toLowerCase(), p = got[n] || known[n];
      if (!p) { unknown[l.partNumber] = true; return; }
      l.partNumber = p.partNumber; l.partName = p.name; l.imageURL = p.imageURL;
    });
    return Object.keys(unknown);
  }
  function reviewFile(found, unknown, add) {
    var n = totalQty(found.lines);
    openDialog("<h2>Check the file</h2><p style=\"margin:0\" id=\"rf-sum\">" + countOf(n, "piece") + " of " + countOf(found.lines.length, "kind") + " can be added." +
      (found.spares ? " " + countOf(found.spares, "spare piece") + " left out." : "") + "</p>" +
      (unknown.length ? '<p style="margin:0">Rebrickable doesn\'t know ' + (unknown.length === 1 ? "this part number" : "these part numbers") + ", so check " + (unknown.length === 1 ? "it" : "them") + ": <strong>" + esc(unknown.slice(0, 20).join(", ")) + (unknown.length > 20 ? " and more" : "") + "</strong>. They'll be added as they are.</p>" : "") +
      (found.bad.length ? '<div><strong>' + countOf(found.bad.length, "row") + " can't be added:</strong><ul id=\"rf-bad\" style=\"margin:6px 0 0;padding-left:20px;max-height:200px;overflow:auto\">" + found.bad.slice(0, 50).map(function (b) {
        return "<li>Row " + b.row + " (" + esc(b.text) + "): " + esc(b.why) + "</li>";
      }).join("") + (found.bad.length > 50 ? "<li>and " + (found.bad.length - 50) + " more</li>" : "") + "</ul></div>" : "") +
      '<div class="actions"><button id="rf-cancel">Cancel</button>' + (n ? '<button class="primary" id="rf-ok">Add ' + countOf(n, "piece") + "</button>" : "") + "</div>", function (root) {
      on($("#rf-cancel", root), "click", closeDialog);
      on($("#rf-ok", root), "click", add);
    });
  }

  // Picking a part and then its color, in a dialog with the search box and the form of PICKER.
  // Returns { part, color, picture(), pick(part) }; pick is for starting with one.
  var PICKER = '<div class="find"><label>Find a part<input id="find-q" type="search" autocomplete="off" spellcheck="false" placeholder="like plate 2 x 4, 3001, or 300121"></label>' +
    '<p class="muted small" id="find-status" role="status"></p><ul id="find-results"></ul></div>';
  var PICKED = '<div class="part-head" id="w-part"></div><div><strong>Color</strong><div class="color-grid" id="color-grid" role="group" aria-label="Colors"></div></div>';
  function bindPicker(root, noColor, mark, startColor) {
    var colors = [], run = 0, it = { part: null, color: null, pick: pick, picture: function () { return it.color && it.color.imageURL || it.part.imageURL; } };
    function drawPart() {
      $("#w-part", root).innerHTML = img(it.picture(), "thumb big-thumb") + "<div><strong>" + esc(it.part.name) + '</strong><div class="muted">' + esc(it.part.partNumber) + " · " + (it.color ? swatch(it.color.rgb) + esc(it.color.name) : noColor) + "</div></div>";
      $all("#color-grid button", root).forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.color === (it.color ? String(it.color.id) : ""))); });
    }
    function drawColors(list) {
      colors = sortForGrid(list.filter(function (c) { return c.id !== Rebrickable.ANY_COLOR && c.id >= 0; }));
      $("#color-grid", root).innerHTML = '<button type="button" data-color=""><span class="chip-color none">' + mark + "</span><span>" + noColor + "</span></button>" + colors.map(function (c) {
        var rgb = /^#?[0-9a-f]{6}$/i.test(c.rgb || "") ? "#" + c.rgb.replace("#", "") : "transparent";
        return '<button type="button" data-color="' + c.id + '"><span class="chip-color' + (isTrans(c) ? " trans" : "") + '" style="--c:' + rgb + '"></span><span>' + esc(c.name) + "</span></button>";
      }).join("");
      drawPart();
    }
    async function pick(p) {
      var mine = ++run;
      it.part = p; it.color = p.color ? Object.assign({ imageURL: p.imageURL }, p.color) : startColor || null;
      $("#w-form", root).hidden = false;
      var all = await loadColors();
      if (mine !== run) return;
      if (it.color && !all.some(function (c) { return c.id === it.color.id; })) all.push(it.color);
      drawColors(all);
      $("#w-n", root).select();
      var key = Store.getSetting("apiKey", "");
      if (!key) return;
      try {
        var made = {};
        (await Rebrickable.getPartColors(p.partNumber, key)).forEach(function (c) { made[c.colorID] = c; });
        if (mine !== run || !Object.keys(made).length) return;
        var some = all.filter(function (c) { return made[c.id] || (it.color && c.id === it.color.id); }).map(function (c) { return Object.assign({ imageURL: made[c.id] ? made[c.id].imageURL : "" }, c); });
        if (it.color) it.color = some.find(function (c) { return c.id === it.color.id; }) || it.color;
        drawColors(some);
      } catch (e) { /* keep the full color list */ }
    }
    bindPartSearch(root, pick);
    on($("#color-grid", root), "click", function (e) {
      var b = e.target.closest("[data-color]");
      if (!b) return;
      it.color = colors.find(function (c) { return String(c.id) === b.dataset.color; }) || null;
      drawPart();
    });
    return it;
  }

  // Picks one part after another for a list.
  function addWant(id, said) {
    if (!Store.list(id)) { closeDialog(); return; }
    openDialog("<h2>Add parts to " + esc(Store.list(id).name) + "</h2>" + (said ? '<p class="added" role="status">✓ ' + esc(said) + "</p>" : "") + PICKER +
      '<form id="w-form" style="display:grid;gap:14px" hidden>' + PICKED +
      '<label>How many<input id="w-n" type="number" min="1" max="100000" inputmode="numeric" value="1"></label>' +
      '<div class="actions"><button class="primary" type="submit">Add to list</button></div></form>' +
      '<div class="actions"><button type="button" id="w-done">Done</button></div>', function (root) {
      var it = bindPicker(root, "Any color", "✓");
      on($("#w-done", root), "click", closeDialog);
      on($("#w-form", root), "submit", function (e) {
        e.preventDefault();
        var n = Math.min(100000, parseInt($("#w-n", root).value, 10) || 0), color = it.color;
        if (n < 1) { $("#w-n", root).focus(); return; }
        var ok = Store.addWants(id, [{ partNumber: it.part.partNumber, partName: it.part.name, imageURL: it.picture(), quantity: n,
          colorID: color ? color.id : -1, colorName: color ? color.name : "Unknown", colorRGB: color ? color.rgb : "" }]);
        if (!ok) { closeDialog(); toast("This list was deleted meanwhile."); return; }
        addWant(id, num(n) + " × " + it.part.name + ", " + (color ? color.name : "any color") + ".");
      });
    });
  }

  // One part of a list: where its pieces are, how many are needed, and logging ones that were bought.
  function openWant(id, key) {
    var list = Store.list(id), items = stockFor(Store.data.lists);
    var r = list && listRows(list, items).find(function (x) { return x.line.key === key; });
    if (!r) { closeDialog(); return; }
    var l = r.line, clash = Store.sharedParts(id, items)[key];
    var again = function () { openWant(id, key); };
    var line = function (label, n) { return n ? "<li><span>" + label + "</span><strong>" + num(n) + "</strong></li>" : ""; };
    openDialog('<div class="part-head">' + img(l.imageURL, "thumb big-thumb") + '<div><h2 style="margin:0">' + esc(l.partName) + '</h2><div class="muted">' + swatch(l.colorRGB) + esc(l.partNumber) + " · " + esc(wantColor(l)) +
      '</div><div class="big">' + (r.buy ? num(r.buy) + " to buy" : "You have " + (l.need === 1 ? "it" : "all " + num(l.need))) + "</div></div></div>" +
      '<ul class="plain-list" id="w-split">' + line("Needed", l.need) + line("In bins", r.bin) + line("Not located", r.unlocated) + line("Taken from complete sets", r.set) + line("To buy", r.buy) + "</ul>" +
      (r.from.length ? '<div class="meta">' + sourceTags(r) + "</div>" : "") +
      (r.inSets ? '<p class="muted small" style="margin:0">' + num(r.inSets) + " more " + (r.inSets === 1 ? "is" : "are") + " inside complete sets, and not used.</p>" : "") +
      (clash ? '<p class="small" style="margin:0">“' + esc(clash.join("”, “")) + "” is counting on some of the same pieces, and there aren't enough for both.</p>" : "") +
      '<form id="w-edit" class="bar" style="margin:0"><label class="grow">Needed' + (list.copies > 1 ? " for each one you build" : "") + '<input id="w-each" type="number" min="1" max="100000" inputmode="numeric" value="' + l.each + '"></label><button type="submit">Save</button></form>' +
      '<div class="actions"><button class="danger" id="w-remove" style="margin-right:auto">Take off the list</button><button id="w-close">Close</button>' +
      (r.buy ? '<button class="primary" id="w-got">I got some</button>' : "") + "</div>", function (root) {
      on($("#w-close", root), "click", closeDialog);
      on($("#w-remove", root), "click", function () { closeDialog(); Store.setWant(id, key, 0); toast("Taken off the list."); });
      on($("#w-edit", root), "submit", function (e) {
        e.preventDefault();
        var n = Math.min(100000, parseInt($("#w-each", root).value, 10) || 0);
        if (n < 1) return;
        closeDialog();
        Store.setWant(id, key, n);
      });
      on($("#w-got", root), "click", function () {
        addPart({ line: l, back: again });
      });
      (r.buy ? $("#w-got", root) : $("#w-close", root)).focus();
    });
  }

  // ---------- Locations ----------
  function renderLocations() {
    var locs = Store.data.locations.slice().sort(byName);
    var pieces = {}, kinds = {}, sets = {};
    Store.entries().forEach(function (h) {
      var p = Store.placeOf(h);
      if (!p.set && p.locationID) {
        pieces[p.locationID] = (pieces[p.locationID] || 0) + h.quantity;
        kinds[p.locationID] = (kinds[p.locationID] || 0) + 1;
      }
    });
    Store.data.sets.forEach(function (s) {
      if (s.status === "complete" && s.locationID) sets[s.locationID] = (sets[s.locationID] || 0) + 1;
    });
    main.innerHTML =
      "<h1>Locations</h1>" +
      '<form id="loc-form" class="bar"><label class="grow">New location<input id="loc-name" placeholder="like “Bin A” or “Garage shelf”" autocomplete="off"></label>' +
      '<label class="grow">What goes in it (optional)<input id="loc-purpose" placeholder="like “City pieces”" autocomplete="off"></label>' +
      '<button class="primary" type="submit">Add</button></form>' +
      (locs.length ? '<ul class="list" id="loc-list">' + locs.map(function (l) {
        var tagText = l.purpose ? [l.purpose] : [];
        return '<li class="row loc-row">' +
          '<div><div class="name">' + esc(l.name) + '</div><div class="meta">' +
          tagText.map(function (x) { return '<span class="tag">' + esc(x) + "</span>"; }).join("") +
          "<span>" + num(pieces[l.id] || 0) + " pieces in " + num(kinds[l.id] || 0) + " kinds" +
          (sets[l.id] ? " · " + sets[l.id] + " complete " + (sets[l.id] === 1 ? "set" : "sets") : "") + "</span></div></div>" +
          '<span class="bar" style="margin:0"><a class="btn" href="#parts" data-show="' + esc(l.id) + '" style="text-decoration:none">Show</a>' +
          '<button data-edit="' + esc(l.id) + '">Edit</button>' +
          '<button class="danger" data-delete="' + esc(l.id) + '">Delete</button></span></li>';
      }).join("") + "</ul>"
        : '<p class="muted">No locations yet. Add the bins, drawers, boxes and shelves where parts and sets live.</p>');
    on($("#loc-form"), "submit", function (e) {
      e.preventDefault();
      var l = Store.addLocation($("#loc-name").value);
      if (l) {
        Store.updateLocation(l.id, { purpose: e.target.querySelector("#loc-purpose").value });
        var nameEl = $("#loc-name");
        if (nameEl) nameEl.focus();
      }
    });
    $all("[data-show]").forEach(function (a) {
      on(a, "click", function () { partsState = { q: "", locationID: a.dataset.show, source: "", shown: PAGE }; });
    });
    $all("[data-edit]").forEach(function (b) { on(b, "click", function () { editLocation(b.dataset.edit); }); });
    $all("[data-delete]").forEach(function (b) {
      on(b, "click", function () {
        var l = Store.location(b.dataset.delete);
        openDialog("<h2>Delete " + esc(l.name) + "?</h2><p>Its " + num(pieces[l.id] || 0) +
          " pieces stay in the parts list, as not located." + (sets[l.id] ? " Complete sets kept there stay complete." : "") + "</p>" +
          '<div class="actions"><button id="x-cancel">Cancel</button><button class="primary" id="x-ok">Delete location</button></div>',
          function (root) {
            on($("#x-cancel", root), "click", closeDialog);
            on($("#x-ok", root), "click", function () { closeDialog(); Store.deleteLocation(l.id); });
          });
      });
    });
  }

  function editLocation(id) {
    var l = Store.location(id);
    openDialog('<h2>Edit ' + esc(l.name) + "</h2>" +
      '<form id="l-form" class="grid2">' +
      '<label style="grid-column:1/-1">Name<input id="l-name" value="' + esc(l.name) + '"></label>' +
      '<label style="grid-column:1/-1">What goes in it<input id="l-purpose" value="' + esc(l.purpose) + '" placeholder="like “City pieces” or “wheels and axles”"></label>' +
      '<div class="actions" style="grid-column:1/-1"><button type="button" id="l-cancel">Cancel</button><button class="primary" type="submit">Save</button></div></form>',
      function (root) {
        on($("#l-cancel", root), "click", closeDialog);
        on($("#l-form", root), "submit", function (e) {
          e.preventDefault();
          Store.updateLocation(l.id, { name: $("#l-name", root).value, purpose: $("#l-purpose", root).value });
          closeDialog();
        });
      });
  }

  // ---------- The shared collection ----------
  var SYNC_TEXT = { saved: "Saved online", saving: "Saving…", offline: "Offline" };
  function drawAccount() {
    var el = $("#account");
    el.hidden = Cloud.state === "off";
    el.className = "account " + (Cloud.active ? Cloud.sync : "");
    el.textContent = Cloud.active ? SYNC_TEXT[Cloud.sync] : Cloud.state === "signedOut" ? "Sign in to share" :
      Cloud.state === "loading" ? "Opening…" : Cloud.state === "joining" ? "Saving…" : "Signed in";
    drawActive();
    var pick = $("#project"), list = Cloud.projects;
    $("#switcher").hidden = list.length < 2;
    pick.innerHTML = list.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === Cloud.project ? " selected" : "") + ">" + esc(p.name) + "</option>";
    }).join("");
    pick.disabled = Cloud.state === "joining";
    el.title = Cloud.sync === "offline" ? "Changes are kept in this browser and sent when you're back online." : Cloud.email;
  }

  // For the app's owner: who else is using it now, under the menu and in Settings.
  var ACTIVE = 5 * 60000; // the app says "still here" every 2 minutes
  function isActive(p) { return Date.now() - p.seen < ACTIVE; }
  function lastActive(p) {
    if (isActive(p)) return "Active now";
    var min = Math.round((Date.now() - p.seen) / 60000), d = new Date(p.seen);
    if (min < 60) return "Last active " + min + " minutes ago";
    var time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    var midnight = new Date().setHours(0, 0, 0, 0);
    if (p.seen >= midnight) return "Last active today at " + time;
    return "Last active " + d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" }) + " at " + time;
  }
  function drawActive() {
    var el = $("#active-now");
    var others = (Cloud.people || []).filter(function (p) { return p.email !== Cloud.email && isActive(p); });
    el.hidden = !others.length;
    el.textContent = others.length === 1 ? others[0].email.split("@")[0] + " is active" : others.length + " others are active";
    var list = $("#people-now");
    if (list) list.innerHTML = peopleRows();
  }
  function peopleRows() {
    return (Cloud.people || []).map(function (p) {
      return '<li><span><span class="' + (isActive(p) ? "dot-now" : "dot-away") + '"></span>' + esc(p.email) + (p.email === Cloud.email ? " (you)" : "") +
        '</span><span class="muted">' + esc(lastActive(p)) + "</span></li>";
    }).join("");
  }
  setInterval(drawActive, 30000); // people go quiet without any news arriving
  function peopleSection() {
    if (!Cloud.active || Cloud.oldRules) return "";
    if (!Cloud.people) return '<p class="muted small">The person who runs this app can see when you last used it.</p>';
    return '<h3 style="margin:22px 0 6px">Who\'s using the app</h3><ul class="people" id="people-now">' + peopleRows() + "</ul>" +
      '<p class="muted small">Only you can see this. People show up here after they first sign in, and count as active for about 5 minutes after they last had the app in front of them.</p>';
  }

  // Shown instead of every screen until a collection is open.
  function renderCloudScreen() {
    if (Cloud.state === "none") {
      main.innerHTML = '<h1>Start a collection</h1><section class="lookup"><p>You\'re signed in as <strong>' + esc(Cloud.email) +
        "</strong>, and you aren't in a collection yet. Start your own here. To join someone else's, ask them to add your address to it.</p>" +
        newCollectionForm() + '<p><button id="cl-out">Sign out</button></p></section>';
      bindNewCollection();
      on($("#cl-out"), "click", Cloud.signOut);
      return;
    }
    if (Cloud.state !== "deciding") {
      main.innerHTML = '<div class="empty-state"><h1>' + (Cloud.state === "joining" ? "Adding your parts…" : "Opening " + (Cloud.project ? "“" + esc(Cloud.current.name) + "”" : "your collections") + "…") + "</h1>" +
        (Cloud.slow ? "<p>This is taking longer than it should. Check your internet connection. On a work computer, the network may be blocking Google's storage (firestore.googleapis.com).</p>" +
          '<p><button id="cl-retry">Try again</button> <button id="cl-out">Sign out</button></p>' : "") + "</div>";
      on($("#cl-retry"), "click", function () { location.reload(); });
      on($("#cl-out"), "click", Cloud.signOut);
      return;
    }
    var p = Cloud.plan, d = Store.data;
    var plural = function (n, one, many) { return num(n) + " " + (n === 1 ? one : many); };
    var adds = [];
    if (p.pieces) adds.push(plural(p.pieces, "piece", "pieces"));
    if (p.sets) adds.push(plural(p.sets, "set", "sets"));
    if (p.locations) adds.push(plural(p.locations, "location", "locations"));
    if (p.lists) adds.push(plural(p.lists, "build list", "build lists"));
    main.innerHTML = '<h1>This browser has parts of its own</h1><section class="lookup">' +
      (Cloud.projects.length > 1 ? "<p>Choose what to do with them in <strong>" + esc(Cloud.current.name) + "</strong>. To put them in another collection, pick that one in the menu first.</p>" : "") +
      "<p>“" + esc(Cloud.current.name) + "” has " + plural(totalQty(Store.entries()), "piece", "pieces") + ", " + plural(d.sets.length, "set", "sets") + " and " +
      plural(d.locations.length, "location", "locations") + ". " +
      (adds.length ? "This browser has " + adds.join(", ") + " that it doesn't have." : "This browser has nothing new for it.") + "</p>" +
      (adds.length ? "<p>Pieces of the same part, color and bin are added together. If you typed the same parts in on two computers, they'd be counted twice.</p>" : "") +
      (p.setsInBoth ? "<p>" + plural(p.setsInBoth, "set is", "sets are") + " in both. The online one is kept, and this browser's isn't added again.</p>" : "") +
      (p.different ? "<p>" + plural(p.different, "entry is", "entries are") + " in both with a different count. The online count is kept.</p>" : "") +
      '<p class="muted">Either way, this browser\'s own list is kept as a file you can download in Settings.</p>' +
      '<div class="bar">' + (adds.length ? '<button class="primary" id="jn-add">Add them to “' + esc(Cloud.current.name) + "”</button>" : "") +
      '<button id="jn-skip"' + (adds.length ? "" : ' class="primary"') + ">Leave them out</button>" +
      '<button id="jn-out">Sign out, change nothing</button></div></section>';
    on($("#jn-add"), "click", function () { Cloud.join(true); });
    on($("#jn-skip"), "click", function () { Cloud.join(false); });
    on($("#jn-out"), "click", Cloud.signOut);
  }

  function shareSection() {
    if (Cloud.state === "off") return "";
    var error = Cloud.error ? '<p class="error" id="share-error" role="alert">' + esc(Cloud.error) + "</p>" : "";
    if (!Cloud.active) {
      return '<section class="lookup"><h2>Online collections</h2>' +
        "<p>Sign in to open your collections from any computer, and share them with people you choose.</p>" +
        '<div class="bar"><button class="primary" id="sign-in">Sign in with Google</button></div>' + error + "</section>";
    }
    return '<section class="lookup"><h2>Online collections</h2>' +
      "<p>Signed in as <strong>" + esc(Cloud.email) + '</strong>. <button id="sign-out">Sign out</button></p>' +
      '<ul class="list" id="collections">' + Cloud.projects.map(collectionRow).join("") + "</ul>" +
      (Cloud.oldRules
        ? '<p id="old-rules">Separate collections, and saving your Rebrickable key to your sign-in, start working once the new rules are published in Firebase. Then reload this page.</p>'
        : newCollectionForm()) + peopleSection() + error + "</section>";
  }
  function collectionRow(p) {
    var open = p.id === Cloud.project, mine = p.owner === Cloud.email;
    var who = !p.members ? "Everyone who can sign in to the app"
      : p.members.length === 1 ? "Only you" : "You and " + p.members.filter(function (m) { return m !== Cloud.email; }).join(", ");
    var button = function (action, text, cls) {
      return "<button" + (cls ? ' class="' + cls + '"' : "") + ' data-' + action + '="' + esc(p.id) + '">' + text + "</button>";
    };
    return '<li class="row"><div><div class="name">' + esc(p.name) + '</div><div class="meta"><span>' + esc(who) + "</span>" +
      (open ? '<span class="tag">Open now</span>' : "") + '</div></div><span class="bar">' + (open ? "" : button("open", "Open")) +
      (Cloud.oldRules ? "" : mine || !p.members ? button("edit", "Name and people") : button("leave", "Leave", "danger")) +
      (mine && p.id !== "main" && !Cloud.oldRules ? button("remove", "Delete", "danger") : "") + "</span></li>";
  }
  function newCollectionForm() {
    return '<form id="new-collection" class="bar"><label class="grow">New collection<input id="nc-name" maxlength="60" placeholder="like “My house”" autocomplete="off"></label>' +
      '<button type="submit">Create</button></form><p class="muted small">Only you can open it until you add people.</p>';
  }
  function bindNewCollection() {
    on($("#new-collection"), "submit", function (e) {
      e.preventDefault();
      var name = $("#nc-name").value.trim(), button = $("button", e.target);
      if (!name) return;
      button.disabled = true;
      Cloud.create(name).then(function () { toast("“" + name + "” is ready."); }, function (err) { button.disabled = false; cloudFailed(err); });
    });
  }
  function cloudFailed(e) {
    console.warn(e);
    toast(e.code === "permission-denied" ? "Firebase didn't allow that. Only a collection's owner can change it." : "That didn't work: " + e.message);
  }
  function bindShareSection() {
    on($("#sign-in"), "click", Cloud.signIn);
    on($("#sign-out"), "click", confirmSignOut);
    bindNewCollection();
    var each = function (action, fn) {
      $all("#collections [data-" + action + "]").forEach(function (b) {
        on(b, "click", function () { fn(Cloud.projects.find(function (p) { return p.id === b.dataset[action]; })); });
      });
    };
    each("open", function (p) { Cloud.open(p.id); });
    each("edit", editCollection);
    each("leave", function (p) {
      confirmDialog("Leave " + p.name + "?", "You won't see its parts any more, and nothing in it changes. Its owner, " + p.owner + ", can add you again.",
        "Leave", function () { Cloud.leave(p.id).catch(cloudFailed); });
    });
    each("remove", function (p) {
      confirmDialog("Delete " + p.name + "?", "This deletes the collection and every part in it, for everyone in it. It can't be undone. If you might want it back, cancel, open it, and download a backup first.",
        "Delete for good", function () { Cloud.remove(p.id).then(function () { toast("Deleted."); }, cloudFailed); });
    });
  }
  function confirmDialog(title, text, action, done) {
    openDialog("<h2>" + esc(title) + "</h2><p>" + esc(text) + '</p><div class="actions"><button id="cf-cancel">Cancel</button>' +
      '<button class="primary" id="cf-ok">' + esc(action) + "</button></div>", function (root) {
      on($("#cf-cancel", root), "click", closeDialog);
      on($("#cf-ok", root), "click", function () { closeDialog(); done(); });
    });
  }
  function confirmSignOut() {
    if (Cloud.sync === "saved") return Cloud.signOut();
    confirmDialog("Some changes aren't online yet",
      "They're kept in this browser and sent the next time you sign in here. To send them now, cancel, connect to the internet and wait for “Saved online”.",
      "Sign out anyway", Cloud.signOut);
  }

  // A collection's name and who's in it. Nothing changes until Save.
  function editCollection(p) {
    var members = (p.members || [Cloud.email]).slice();
    openDialog("<h2>" + esc(p.name) + '</h2><form id="ec-form" style="display:grid;gap:14px">' +
      '<label>Name<input id="ec-name" maxlength="60" value="' + esc(p.name) + '"></label>' +
      "<h3 style=\"margin:0\">People</h3>" +
      (p.members ? "" : '<p style="margin:0">Right now, everyone who can sign in to the app can open this one. <strong>Once you save, only the people listed here can</strong>, and you\'ll be its owner.</p>') +
      '<ul class="people" id="ec-people"></ul>' +
      '<div class="bar" style="margin:0"><label class="grow">Add someone by their Gmail address<input id="ec-email" type="email" autocomplete="off"></label>' +
      '<button type="button" id="ec-add">Add</button></div>' +
      '<p class="muted small" style="margin:0">Someone new also has to be added to the list in the Firebase rules before they can sign in.</p>' +
      '<p class="error" id="ec-error" role="alert" hidden></p>' +
      '<div class="actions"><button type="button" id="ec-cancel">Cancel</button><button class="primary" type="submit">Save</button></div></form>',
      function (root) {
        var input = $("#ec-email", root), error = $("#ec-error", root);
        var fail = function (m) { error.textContent = m; error.hidden = !m; };
        var draw = function () {
          $("#ec-people", root).innerHTML = members.map(function (m) {
            return "<li><span>" + esc(m) + "</span>" + (m === Cloud.email ? '<span class="muted">You, the owner</span>'
              : '<button type="button" data-out="' + esc(m) + '">Remove</button>') + "</li>";
          }).join("");
          $all("[data-out]", root).forEach(function (b) {
            on(b, "click", function () { members = members.filter(function (m) { return m !== b.dataset.out; }); draw(); });
          });
        };
        // Adds what's typed, if anything. False if it isn't an address.
        var add = function () {
          var email = input.value.trim().toLowerCase();
          fail("");
          if (!email) return true;
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { fail("“" + email + "” isn't an email address."); return false; }
          if (members.indexOf(email) < 0) members.push(email);
          input.value = "";
          draw();
          return true;
        };
        draw();
        on($("#ec-add", root), "click", add);
        on(input, "input", function () { fail(""); });
        on(input, "keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); add(); } });
        on($("#ec-cancel", root), "click", closeDialog);
        on($("#ec-form", root), "submit", function (e) {
          e.preventDefault();
          if (!add()) return;
          if (members.length > 20) { fail("A collection can have up to 20 people."); return; }
          var button = $("button[type=submit]", root);
          button.disabled = true;
          Cloud.update(p.id, { name: $("#ec-name", root).value.trim() || p.name, members: members })
            .then(function () { closeDialog(); toast("Saved."); }, function (err) { button.disabled = false; closeDialog(); cloudFailed(err); });
        });
      });
  }

  // Redraws after a change from someone else, keeping anything half typed on the screen.
  function redrawKeepingInput() {
    var active = document.activeElement, activeID = active && main.contains(active) ? active.id : "";
    var kept = $all("input[id], select[id], textarea[id]", main).filter(function (el) {
      if (el.type === "file") return false;
      // Only what was typed or is in use; the rest is drawn fresh.
      return el.id === activeID || (el.type === "checkbox" ? el.checked !== el.defaultChecked : el.tagName !== "SELECT" && el.value !== el.defaultValue);
    }).map(function (el) {
      var sel = null;
      try { sel = [el.selectionStart, el.selectionEnd]; } catch (e) { /* not a text field */ }
      return { id: el.id, value: el.value, checked: el.checked, type: el.type, sel: sel };
    });
    route();
    kept.forEach(function (k) {
      var el = document.getElementById(k.id);
      if (!el || !main.contains(el)) return;
      if (k.type === "checkbox" || k.type === "radio") el.checked = k.checked; else el.value = k.value;
      if (k.id !== activeID) return;
      el.focus({ preventScroll: true });
      if (k.sel && k.sel[0] != null) try { el.setSelectionRange(k.sel[0], k.sel[1]); } catch (e) { /* not a text field */ }
    });
  }

  function downloadFile(name, text, type) {
    var a = document.createElement("a");
    a.download = name;
    a.href = URL.createObjectURL(new Blob([text], { type: type || "application/json" }));
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  // ---------- Settings ----------
  function renderSettings() {
    var d = Store.data;
    main.innerHTML =
      "<h1>Settings</h1>" + shareSection() +
      '<section class="lookup"><h2>Rebrickable API key</h2>' +
      "<p>Adding a set needs a free API key. Make an account at <a href=\"https://rebrickable.com\">rebrickable.com</a>, " +
      "open your account's Settings, choose the API tab, generate a key, and paste it here. " +
      (Cloud.active && !Cloud.oldRules ? "It's saved to your sign-in, so it works on every computer you sign in on. The other people in your collections can't see it."
        : "It's kept only in this browser.") + "</p>" +
      '<div class="bar"><label class="grow">API key<input id="api-key" type="password" autocomplete="off" spellcheck="false" value="' + esc(Store.getSetting("apiKey", "")) + '"></label>' +
      '<label class="check" style="margin-bottom:10px"><input type="checkbox" id="show-key"> Show</label>' +
      '<button id="check-key">Check key</button></div><p id="key-result" role="status"></p></section>' +
      '<section class="lookup"><h2>Backup</h2>' +
      "<p>" + (Cloud.active ? "“" + esc(Cloud.current.name) + "”" : "Your collection") + " (" + num(totalQty(Store.entries())) + " parts, " + num(d.sets.length) + " sets, " + num(d.locations.length) +
      (Cloud.active ? " locations) is saved online. Download a backup now and then anyway, in case something is deleted by mistake.</p>"
        : " locations) is saved in this browser only. Clearing browsing data erases it, so download a backup now and then." +
          " A backup file also moves the collection to another computer.</p>") +
      '<div class="bar"><button class="primary" id="backup">Download backup</button>' +
      '<label class="btn" style="display:flex;align-items:center;color:var(--ink);font-size:16px">Restore from backup…' +
      '<input type="file" id="restore" accept=".json,application/json" hidden></label></div>' +
      (Store.asideCopy() ? '<p>This browser also still has its own list from before you signed in. <button id="aside">Download it</button></p>' : "") + "</section>";
    bindShareSection();
    on($("#aside"), "click", function () { downloadFile("brick-catalog-before-sharing.json", Store.asideCopy()); });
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
      var day = new Date();
      var which = Cloud.projects.length > 1 ? Cloud.current.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" : "";
      downloadFile("brick-catalog-" + which + day.getFullYear() + "-" + String(day.getMonth() + 1).padStart(2, "0") + "-" +
        String(day.getDate()).padStart(2, "0") + ".json", Store.exportJSON());
    });
    on($("#restore"), "change", function (e) {
      var file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      file.text().then(function (text) {
        var parsed;
        try { parsed = JSON.parse(text); if (!Array.isArray(parsed.holdings)) throw 0; }
        catch (x) { toast("That file isn't a Brick Catalog backup."); return; }
        openDialog("<h2>Replace your collection?</h2><p>This replaces everything in " + (Cloud.active ? "“" + esc(Cloud.current.name) + "”, for everyone in it," : "this browser") + " with the backup (" +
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

  // ---------- New versions ----------
  // The published page knows its version (.github/build-site.sh). A page that's still open, or that the browser
  // had kept, asks now and then whether there's a newer one. Refreshing is up to the person: they may be typing.
  function watchVersion() {
    var mine = $("meta[name=version]").content, last = 0;
    if (!mine) return; // not the published one
    var ask = function () {
      if (document.hidden || Date.now() - last < 60000) return;
      last = Date.now();
      fetch("version.txt?t=" + last, { cache: "no-store" }).then(function (r) { return r.ok ? r.text() : mine; }).then(function (v) {
        if (v.trim() !== mine) $("#new-version").hidden = false;
      }).catch(function () { /* offline */ });
    };
    on($("#new-version-ok"), "click", function () { location.reload(); });
    document.addEventListener("visibilitychange", ask);
    window.addEventListener("focus", ask);
    setInterval(ask, 5 * 60000);
    ask();
  }

  // ---------- start ----------
  watchVersion();
  lookup = newLookup();
  Store.load();
  Store.onChange(function (fromElsewhere) {
    // Redraw the current screen, keeping the scroll position.
    var y = window.scrollY;
    if (fromElsewhere) redrawKeepingInput(); else route();
    window.scrollTo(0, y);
  });
  on($("#project"), "change", function (e) { Cloud.open(e.target.value); });
  var cloudState = "", openID = "";
  Cloud.onChange(function () {
    drawAccount();
    var now = JSON.stringify([Cloud.state, Cloud.slow, Cloud.error, Cloud.project, Cloud.projects, Cloud.oldRules, Cloud.keyVersion, !!Cloud.people]);
    if (now === cloudState) return; // only the saved/saving label changed
    cloudState = now;
    if (Cloud.project !== openID) {
      // Another collection: its bins and sets are different ones.
      openID = Cloud.project;
      partsState = { q: "", locationID: "", source: "", shown: PAGE };
      peeks = {};
      if (location.hash.indexOf("#set-") === 0) { location.hash = "#sets"; return; }
      if (location.hash.indexOf("#list-") === 0) { location.hash = "#lists"; return; }
    }
    if (Cloud.blocking) closeDialog();
    // Sign-in problems are explained in Settings, so go there.
    if (Cloud.error && location.hash !== "#settings") { location.hash = "#settings"; return; }
    redrawKeepingInput();
  });
  Cloud.start();
  route();
}
