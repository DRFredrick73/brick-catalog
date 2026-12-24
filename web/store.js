// The collection, kept in this browser's localStorage. While the shared collection is open
// (cloud.js), data is the shared one instead: saves go there, and localStorage isn't touched.
// Records use the same fields as the Swift app's models (Models.swift):
//   Holding: one kind of part, in one color, in one place
//   StorageLocation: a bin, drawer, box, or shelf
//   LegoSet: a set. Its tag (tagOf) is usually the set number.
//     status "complete": built or boxed. Its parts are Holdings whose source is the tag
//       (their locationID is unused).
//     status "parted": in pieces. Its parts list is kept as Needs, and its pieces are logged in bins
//       like any others. Holdings whose source is its tag are reserved for it.
//   Need: one kind of part, in one color, that a set in pieces is made of, for one copy.
//     lost: how many, over all copies, are gone for good.
//   BuildList: something to build or wish for. Nothing on it counts as owned.
//   ListSet: a set whose parts were added to a list, to show what the list is made of. The parts themselves are
//     pooled in Wants, so this changes no count. copies: how many times it was added. parts: what one copy added,
//     a line for each part: "<quantity> <group key>", to take it off again. Empty in the first ones made.
//   Want: one kind of part, in one color, that a list needs, for one copy. No color (-1) means any will do.
// Fields and records added after the Swift app (port them there): StorageLocation.purpose,
// LegoSet.status, .locationID, .rank and .tag, Need, BuildList, ListSet and Want.
//
// How sets in pieces are counted (tally): pieces logged in bins are matched with what the sets still
// need, in the sets' order. What's left to find is "not located": owned, but nobody knows where. So for
// one part and color, the total is the larger of what's logged and what the sets need, plus what's
// inside complete sets, and logging a piece that a set was waiting for doesn't count it twice.
// Which piece went to which set is worked out each time, never saved, so two people can log at once.

var Store = (function () {
  var KEY = "brickcatalog.v1";
  var SETTINGS_KEY = "brickcatalog.settings";
  var ASIDE_KEY = "brickcatalog.v1.before-sharing";
  var sendShared = null; // where saves go while the shared collection is open
  var listeners = [];
  var data = empty();

  function empty() {
    return { version: 1, holdings: [], locations: [], sets: [], needs: [], lists: [], listSets: [], wants: [], uploads: [] };
  }

  function uid() {
    if (window.crypto && crypto.randomUUID) {
      try { return crypto.randomUUID(); } catch (e) { /* not a secure context */ }
    }
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function now() { return new Date().toISOString(); }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) data = normalize(JSON.parse(raw));
    } catch (e) {
      console.error("Couldn't load saved collection", e);
    }
    return data;
  }

  // Another tab or window changed the collection: pick that up, so saving here doesn't undo it.
  window.addEventListener("storage", function (e) {
    if (sendShared || (e.key !== KEY && e.key !== null)) return;
    counted = null;
    if (!e.newValue) data = empty(); else load();
    listeners.forEach(function (f) { f(); });
  });

  // Fills in missing fields so older saves and hand-edited backups still open.
  function normalize(d) {
    var out = empty();
    out.locations = (d.locations || []).map(function (l) {
      return {
        id: l.id || uid(), name: String(l.name || "Unnamed"), details: String(l.details || ""),
        // What the owner keeps there, in their own words ("City", "wheels and axles").
        purpose: String(l.purpose || "")
      };
    });
    out.holdings = (d.holdings || []).map(function (h) {
      return {
        id: h.id || uid(),
        partNumber: String(h.partNumber || "?"),
        partName: String(h.partName || "Part"),
        colorID: Number.isFinite(h.colorID) ? h.colorID : -1,
        colorName: String(h.colorName || "Unknown"),
        colorRGB: String(h.colorRGB || ""),
        imageURL: String(h.imageURL || ""),
        quantity: Math.max(0, parseInt(h.quantity, 10) || 0),
        isEstimate: !!h.isEstimate,
        source: String(h.source || "loose"),
        notes: String(h.notes || ""),
        addedAt: h.addedAt || now(),
        locationID: h.locationID || null
      };
    });
    out.sets = (d.sets || []).map(function (s) {
      var status = s.status === "complete" || s.status === "parted" ? s.status : null;
      if (!status) {
        // Saved before sets had a status: a set whose parts were put in a bin was taken apart.
        status = out.holdings.some(function (h) { return h.source === String(s.setNumber) && h.locationID; })
          ? "parted" : "complete";
      }
      return {
        id: s.id || uid(),
        setNumber: String(s.setNumber),
        name: String(s.name || s.setNumber),
        year: s.year || 0,
        themeID: s.themeID || 0,
        numParts: s.numParts || 0,
        imageURL: String(s.imageURL || ""),
        copies: Math.max(1, parseInt(s.copies, 10) || 1),
        includesSpares: !!s.includesSpares,
        status: status,
        // Where a complete set is kept (a shelf, a box). Unused when in pieces.
        locationID: s.locationID || null,
        // Tells apart records of the same set number, one complete and one in pieces. "" is the plain number.
        tag: String(s.tag || ""),
        // Which set in pieces gets found parts first: the lowest. The order they were added, until moved.
        rank: Number.isFinite(s.rank) ? s.rank : Date.parse(s.addedAt) || 0,
        addedAt: s.addedAt || now()
      };
    });
    var setIDs = {};
    out.sets.forEach(function (s) { setIDs[s.id] = s; });
    (d.needs || []).forEach(function (n) {
      var set = setIDs[n.setID];
      if (!set) return; // its set was deleted by an older version of the app, which doesn't know about these
      set.status = "parted"; // the same: an older version may have marked it complete
      out.needs.push({
        id: n.id || uid(), setID: n.setID,
        partNumber: String(n.partNumber || "?"), partName: String(n.partName || "Part"),
        colorID: Number.isFinite(n.colorID) ? n.colorID : -1, colorName: String(n.colorName || "Unknown"),
        colorRGB: String(n.colorRGB || ""), imageURL: String(n.imageURL || ""),
        quantity: Math.max(0, parseInt(n.quantity, 10) || 0),
        lost: Math.max(0, parseInt(n.lost, 10) || 0),
        // Other parts the owner said are the same piece: their group keys, one per line.
        also: String(n.also || "")
      });
    });
    var listIDs = {};
    out.lists = (d.lists || []).map(function (l) {
      var list = {
        id: l.id || uid(), name: String(l.name || "Unnamed list"), notes: String(l.notes || ""),
        setNumber: String(l.setNumber || ""), imageURL: String(l.imageURL || ""),
        // The picture its owner chose, as a web address or the picture itself (data:). "" for the automatic one.
        picture: /^(https:\/\/|data:image\/)/.test(l.picture) ? l.picture : "",
        copies: Math.max(1, parseInt(l.copies, 10) || 1),
        anyColor: !!l.anyColor, useSets: !!l.useSets,
        // Other online collections it also looks in: their ids, one per line.
        also: String(l.also || ""), addedAt: l.addedAt || now()
      };
      listIDs[list.id] = true;
      return list;
    });
    (d.listSets || []).forEach(function (s) {
      if (!listIDs[s.listID]) return;
      out.listSets.push({
        id: s.id || uid(), listID: s.listID, setNumber: String(s.setNumber || "?"), name: String(s.name || s.setNumber || "Set"),
        imageURL: String(s.imageURL || ""), copies: Math.max(1, parseInt(s.copies, 10) || 1), parts: String(s.parts || ""), notes: String(s.notes || ""), addedAt: s.addedAt || now()
      });
    });
    (d.wants || []).forEach(function (w) {
      if (!listIDs[w.listID]) return; // its list was deleted while someone else added to it
      out.wants.push({
        id: w.id || uid(), listID: w.listID,
        partNumber: String(w.partNumber || "?"), partName: String(w.partName || "Part"),
        colorID: Number.isFinite(w.colorID) ? w.colorID : -1, colorName: String(w.colorName || "Unknown"),
        colorRGB: String(w.colorRGB || ""), imageURL: String(w.imageURL || ""),
        quantity: Math.max(0, parseInt(w.quantity, 10) || 0)
      });
    });
    // Pieces added many at once: what went where, to be able to undo it. lines has "<how many> <entry's id>" per line.
    out.uploads = (d.uploads || []).map(function (u) {
      return { id: u.id || uid(), name: String(u.name || "A list"), addedAt: u.addedAt || now(), pieces: Math.max(0, parseInt(u.pieces, 10) || 0),
        locationID: u.locationID || null, mark: String(u.mark || ""), lines: String(u.lines || "") };
    });
    return out;
  }

  function save() {
    counted = null;
    if (sendShared) {
      sendShared(data);
      listeners.forEach(function (f) { f(); });
      return;
    }
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch (e) {
      alertBox("Couldn't save: the browser's storage may be full. Download a backup from Settings.");
    }
    listeners.forEach(function (f) { f(); });
  }

  // ---- The shared collection (cloud.js) ----
  function useShared(send) { sendShared = send; data = empty(); counted = null; }
  function leaveShared() {
    if (!sendShared) return;
    sendShared = null;
    data = empty();
    counted = null;
    load();
    listeners.forEach(function (f) { f(true); });
  }
  // Shows what the cloud has. Listeners get true: the change came from somewhere else.
  function setShared(d) {
    data = d;
    counted = null;
    listeners.forEach(function (f) { f(true); });
  }
  function replaceAll(d) { data = d; save(); }
  // This browser's own collection, whichever one is open.
  function localCopy() {
    try { return normalize(JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { return empty(); }
  }
  // After joining the shared collection: this browser's own one is kept, but out of the way.
  function setAsideLocal() {
    var raw = localStorage.getItem(KEY);
    if (!raw) return;
    try {
      localStorage.setItem(ASIDE_KEY, raw);
      localStorage.removeItem(KEY);
    } catch (e) {
      // No room for a second copy: leave the original where it is.
      console.warn("Couldn't put the old copy aside", e);
    }
  }
  function asideCopy() { return localStorage.getItem(ASIDE_KEY); }

  function alertBox(msg) {
    if (Store.onError) Store.onError(msg); else console.error(msg);
  }

  // ---- Holdings ----
  function addHolding(fields) {
    var h = normalize({ holdings: [Object.assign({ addedAt: now() }, fields)] }).holdings[0];
    data.holdings.push(h);
    save();
    return h;
  }
  // Adds parts to a bin. If the same part, in the same color, is already in the same
  // location, its count goes up instead of making a second entry. fields.source is the tag of a set
  // in pieces to reserve them for it; left out, they go to whichever set needs them first.
  // Returns { holding, merged }.
  function addLoose(fields) {
    var probe = normalize({ holdings: [Object.assign({ source: "loose", addedAt: now() }, fields)] }).holdings[0];
    freeIfNowhere(probe);
    var merged = put(probe);
    save();
    return { holding: merged || probe, merged: !!merged };
  }
  // Puts an entry in the collection, into the one already there for the same part and place if there is one.
  function put(probe) {
    var same = data.holdings.find(function (h) {
      return h.source === probe.source && h.locationID === probe.locationID && groupKey(h) === groupKey(probe);
    });
    if (!same) { data.holdings.push(probe); return null; }
    same.quantity += probe.quantity;
    same.isEstimate = same.isEstimate || probe.isEstimate;
    if (!same.imageURL) same.imageURL = probe.imageURL;
    if (probe.notes && same.notes.indexOf(probe.notes) < 0) same.notes = same.notes ? same.notes + "\n" + probe.notes : probe.notes;
    return same;
  }

  // How many of a part and color were logged without a location, and taking some of those out because they were found.
  function nowhereOf(key) {
    return data.holdings.filter(function (h) { return !h.locationID && h.source === "loose" && groupKey(h) === key; });
  }
  function loggedNowhere(key) { return nowhereOf(key).reduce(function (n, h) { return n + h.quantity; }, 0); }
  function takeNowhere(key, count) {
    nowhereOf(key).forEach(function (h) {
      var n = Math.min(count, h.quantity);
      h.quantity -= n; count -= n;
      if (n && !h.quantity) data.holdings = data.holdings.filter(function (x) { return x !== h; });
    });
  }
  // Adds pieces of one part. places: [{ quantity, locationID } or { quantity, setID }], a complete set they go
  // inside of; without either, they're not located. options: { source: the tag of a set in pieces they're reserved
  // for, found: they're ones that were logged as not located before, so those are taken out }.
  // Returns { added, more }: more is how much the total went up, less than added when some counted already.
  function addPieces(part, places, options) {
    options = options || {};
    var total = function () { counted = null; return entries().reduce(function (n, h) { return n + h.quantity; }, 0); };
    var was = total(), added = 0, known = 0;
    places.forEach(function (p) { if (p.locationID || p.setID) known += p.quantity; });
    if (options.found) takeNowhere(groupKey(part), known);
    places.forEach(function (p) {
      if (!(p.quantity > 0)) return;
      added += p.quantity;
      var set = p.setID ? setByID(p.setID) : null;
      if (set && set.status === "complete") { addToComplete(set, [Object.assign(partFields(part), { quantity: p.quantity })]); return; }
      var probe = normalize({ holdings: [Object.assign(partFields(part), { quantity: p.quantity, source: options.source || "loose",
        locationID: location(p.locationID) ? p.locationID : null, addedAt: now() })] }).holdings[0];
      freeIfNowhere(probe);
      put(probe);
    });
    var more = total() - was;
    save();
    return { added: added, more: more };
  }

  // Adds many parts to one bin at once. fields: { name, mark } (mark tells whether the same list was added before).
  // Returns { upload, filled }; filled is how many were pieces that sets in pieces were missing.
  var UPLOADS_KEPT = 30;
  function addUpload(fields, rows, locationID) {
    var total = function () { counted = null; return entries().reduce(function (n, h) { return n + h.quantity; }, 0); };
    var before = total(), went = {}, pieces = 0;
    rows.forEach(function (r) {
      if (!(r.quantity > 0)) return;
      var probe = normalize({ holdings: [Object.assign(partFields(r), { quantity: r.quantity, source: "loose", locationID: locationID, addedAt: now() })] }).holdings[0];
      var id = (put(probe) || probe).id;
      went[id] = (went[id] || 0) + r.quantity;
      pieces += r.quantity;
    });
    var u = normalize({ uploads: [Object.assign({}, fields, { locationID: locationID, pieces: pieces,
      lines: Object.keys(went).map(function (id) { return went[id] + " " + id; }).join("\n") })] }).uploads[0];
    data.uploads = uploads().slice(0, UPLOADS_KEPT - 1).concat(u);
    var filled = pieces - (total() - before);
    save();
    return { upload: u, filled: filled };
  }
  // The latest first.
  function uploads() { return data.uploads.slice().sort(function (a, b) { return a.addedAt < b.addedAt ? 1 : -1; }); }
  // Takes an upload's pieces out again. Ones that were moved into another entry since can't be told apart, so they
  // stay. Returns { taken, left }, or null if it was undone already.
  function undoUpload(id) {
    var u = data.uploads.find(function (x) { return x.id === id; }), taken = 0;
    if (!u) return null;
    u.lines.split("\n").forEach(function (l) {
      var n = parseInt(l, 10) || 0, h = data.holdings.find(function (x) { return x.id === l.slice(l.indexOf(" ") + 1); });
      if (!h) return;
      n = Math.min(n, h.quantity);
      h.quantity -= n;
      taken += n;
      if (!h.quantity) data.holdings = data.holdings.filter(function (x) { return x !== h; });
    });
    data.uploads = data.uploads.filter(function (x) { return x !== u; });
    save();
    return { taken: taken, left: u.pieces - taken };
  }

  // Which entries count as the same part: same number and color.
  function groupKey(h) {
    var n = h.partNumber.trim().toLowerCase();
    return h.colorID >= 0 ? n + "|" + h.colorID : n + "|name:" + h.colorName.trim().toLowerCase();
  }

  // Where an entry's pieces are: inside a complete set, in a location, or not located.
  function placeOf(h) {
    if (h.unlocated) return { set: null, locationID: null, unlocated: true };
    if (h.source !== "loose") {
      var set = data.sets.find(function (s) { return tagOf(s) === h.source; });
      if (set && set.status === "complete") return { set: set, locationID: set.locationID };
    }
    return { set: null, locationID: h.locationID, unlocated: !h.locationID };
  }

  // ---- Sets in pieces: matching what's logged with what they need ----
  var counted = null; // the last tally, until something changes
  function tagOf(set) { return set.tag || set.setNumber; }
  // Sets in pieces, the first to get found parts first.
  function piecedSets() {
    return data.sets.filter(function (s) { return s.status === "parted"; }).sort(function (a, b) {
      return a.rank - b.rank || (a.id < b.id ? -1 : 1);
    });
  }
  function partFields(x) {
    return { partNumber: x.partNumber, partName: x.partName, colorID: x.colorID, colorName: x.colorName,
      colorRGB: x.colorRGB, imageURL: x.imageURL };
  }

  // Returns { lines: { <set id>: [line] }, entries, left: { <holding id>: pieces no set needs } }.
  // A line is one part of one set: the part's fields, { set, need, key, want, lost, found, missing,
  //   from: [{ holding, quantity }] }. want: for every copy. missing: not located yet.
  // entries: everything owned, as holdings, with one extra { unlocated: true } entry for each part
  //   and color that sets are still missing. Holdings without a location are "not located" too (placeOf):
  //   the owner logged them, but doesn't know where they are, so no set counts them as found.
  function tally() { return counted || (counted = compute()); }
  function compute() {
    var byTag = {}, needs = {}, own = {}, entries = [], stored = [], left = {}, nowhere = {};
    data.sets.forEach(function (s) { if (!byTag[tagOf(s)]) byTag[tagOf(s)] = s; needs[s.id] = []; });
    data.needs.forEach(function (n) { if (needs[n.setID]) needs[n.setID].push(n); });
    data.holdings.forEach(function (h) {
      var s = h.source === "loose" ? null : byTag[h.source];
      if (s && s.status === "complete") { entries.push(h); return; }
      if (s) (own[s.id] || (own[s.id] = [])).push(h);
      if (s && !h.locationID) return; // from before Needs: known to be the set's, but not where
      entries.push(h);
      if (!h.locationID) { var k = groupKey(h); nowhere[k] = (nowhere[k] || 0) + h.quantity; return; }
      stored.push(h);
      left[h.id] = h.quantity;
    });
    // Reserved pieces last, so other sets take loose ones first.
    var order = function (h) { return h.source === "loose" ? 0 : 1; };
    stored.sort(function (a, b) {
      return order(a) - order(b) || (a.addedAt < b.addedAt ? -1 : a.addedAt > b.addedAt ? 1 : a.id < b.id ? -1 : 1);
    });
    var byKey = {};
    stored.forEach(function (h) { var k = groupKey(h); (byKey[k] || (byKey[k] = [])).push(h); });

    var lines = {}, all = [];
    piecedSets().forEach(function (s) {
      var list = needs[s.id].map(function (n) {
        var want = n.quantity * s.copies, lost = Math.min(n.lost, want);
        return Object.assign(partFields(n), { set: s, need: n, key: groupKey(n), want: want, lost: lost,
          also: n.also ? n.also.split("\n") : [], found: 0, missing: want - lost, from: [] });
      });
      if (!list.length) {
        // Taken apart before Needs existed: its own entries are its parts list.
        var seen = {};
        (own[s.id] || []).forEach(function (h) {
          var k = groupKey(h);
          if (!seen[k]) list.push(seen[k] = Object.assign(partFields(h), { set: s, need: null, key: k, want: 0, lost: 0, also: [], found: 0, missing: 0, from: [] }));
          seen[k].want += h.quantity; seen[k].missing += h.quantity;
        });
      }
      lines[s.id] = list;
      all = all.concat(list);
    });
    var take = function (line, key, onlyOwn) {
      (byKey[key] || []).forEach(function (h) {
        if (!line.missing || !left[h.id] || (onlyOwn && h.source !== tagOf(line.set))) return;
        var n = Math.min(left[h.id], line.missing);
        left[h.id] -= n; line.missing -= n; line.found += n;
        var had = line.from.find(function (f) { return f.holding === h; });
        if (had) had.quantity += n; else line.from.push({ holding: h, quantity: n });
      });
    };
    // What's reserved for a set first, then the exact part, then parts the owner said are the same.
    all.forEach(function (l) { [l.key].concat(l.also).forEach(function (k) { take(l, k, true); }); });
    all.forEach(function (l) { take(l, l.key); });
    all.forEach(function (l) { l.also.forEach(function (k) { take(l, k); }); });

    var gaps = {};
    all.forEach(function (l) {
      if (!l.missing) return;
      var g = gaps[l.key];
      if (!g) {
        g = gaps[l.key] = Object.assign(partFields(l), { key: l.key, id: "unlocated|" + l.key, unlocated: true, quantity: 0,
          source: "", locationID: null, isEstimate: false, notes: "", addedAt: "" });
        entries.push(g);
      }
      g.quantity += l.missing;
      if (l.set.addedAt > g.addedAt) g.addedAt = l.set.addedAt;
    });
    // Pieces logged without a location may be the very ones a set is missing, so they're not counted on top.
    entries = entries.filter(function (g) {
      if (g.unlocated) g.quantity -= Math.min(g.quantity, nowhere[g.key] || 0);
      return !g.unlocated || g.quantity;
    });
    return { lines: lines, entries: entries, left: left };
  }
  function entries() { return tally().entries; }
  function setLines(id) { return tally().lines[id] || []; }
  function setSummary(id) {
    var r = { want: 0, found: 0, missing: 0, lost: 0 };
    setLines(id).forEach(function (l) { r.want += l.want; r.found += l.found; r.missing += l.missing; r.lost += l.lost; });
    return r;
  }
  // Every line, in any set in pieces, for one part and color.
  function linesFor(key) {
    var out = [];
    piecedSets().forEach(function (s) { setLines(s.id).forEach(function (l) { if (l.key === key) out.push(l); }); });
    return out;
  }

  // Entries no set needs that could be a missing piece all the same: the same part with no color
  // written down, or another version of its mold (3001 and 3001old, 3062a and 3062b).
  // Never counted by themselves; the owner decides (acceptPart).
  function family(n) { return n.trim().toLowerCase().replace(/^(\d{3,})[a-z]+$/, "$1"); }
  function possibleFor(line) {
    if (!line.missing) return [];
    var t = tally(), byKey = {}, out = [];
    t.entries.forEach(function (h) {
      var k = groupKey(h);
      if (h.unlocated || !t.left[h.id] || k === line.key || family(h.partNumber) !== family(line.partNumber)) return;
      if (h.colorID !== line.colorID && h.colorID !== -1) return;
      if (!byKey[k]) out.push(byKey[k] = Object.assign(partFields(h), { key: k, quantity: 0, holdings: [] }));
      byKey[k].quantity += t.left[h.id];
      byKey[k].holdings.push(h);
    });
    return out;
  }

  function updateHolding(id, fields) {
    var h = data.holdings.find(function (x) { return x.id === id; });
    if (!h) return false;
    Object.assign(h, fields);
    if ("locationID" in fields || "source" in fields) freeIfNowhere(h);
    if (["locationID", "source", "partNumber", "colorID"].some(function (f) { return f in fields; })) {
      // Now the same part in the same place as another entry: they become one.
      data.holdings = data.holdings.filter(function (x) { return x !== h; });
      put(h);
    }
    save();
    return true;
  }
  // Pieces without a location aren't reserved for a set in pieces: which set gets them shows when they're found.
  function freeIfNowhere(h) {
    if (h.locationID || h.source === "loose") return;
    var set = data.sets.find(function (s) { return tagOf(s) === h.source; });
    if (set && set.status === "parted") h.source = "loose";
  }
  // Moves some pieces of an entry. to: { locationID } (null for not located), or { setID }, a complete set
  // they go inside of. Returns how many moved.
  function movePieces(id, count, to) {
    var h = data.holdings.find(function (x) { return x.id === id; });
    count = h ? Math.min(h.quantity, Math.max(0, count)) : 0;
    if (!count) return 0;
    var into = to.setID ? setByID(to.setID) : null;
    if (to.setID && (!into || into.status !== "complete")) return 0;
    var fromSet = placeOf(h).set, all = count === h.quantity;
    if (into && into === fromSet) return 0;
    if (all) data.holdings = data.holdings.filter(function (x) { return x !== h; }); else h.quantity -= count;
    if (into) addToComplete(into, [Object.assign(partFields(h), { quantity: count })]);
    else {
      // The whole entry keeps its id, so a change someone else is making to it isn't lost.
      var moved = all ? h : Object.assign({}, h, { id: uid(), quantity: count, notes: "" });
      moved.locationID = to.locationID || null;
      if (fromSet) moved.source = "loose";
      freeIfNowhere(moved);
      put(moved);
    }
    save();
    return count;
  }
  function deleteHolding(id) {
    data.holdings = data.holdings.filter(function (x) { return x.id !== id; });
    save();
  }

  // ---- Locations ----
  function addLocation(name) {
    name = String(name || "").trim();
    if (!name) return null;
    var l = { id: uid(), name: name, details: "", purpose: "" };
    data.locations.push(l);
    save();
    return l;
  }
  function updateLocation(id, fields) {
    var l = data.locations.find(function (x) { return x.id === id; });
    if (!l) return;
    if (fields.name != null && String(fields.name).trim()) l.name = String(fields.name).trim();
    if (fields.purpose != null) l.purpose = String(fields.purpose).trim();
    save();
  }
  // Parts in a deleted location stay, with no location (like the Swift app's nullify rule).
  function deleteLocation(id) {
    data.locations = data.locations.filter(function (x) { return x.id !== id; });
    data.holdings.forEach(function (h) {
      if (h.locationID !== id) return;
      h.locationID = null;
      freeIfNowhere(h);
    });
    data.sets.forEach(function (s) { if (s.locationID === id) s.locationID = null; });
    save();
  }
  function location(id) {
    return id ? data.locations.find(function (x) { return x.id === id; }) || null : null;
  }

  // ---- Sets ----
  function setByID(id) { return data.sets.find(function (s) { return s.id === id; }) || null; }
  function addSetRecord(from, status, copies, locationID) {
    var set = {
      id: uid(), setNumber: from.setNumber, name: from.name, year: from.year,
      themeID: from.themeID, numParts: from.numParts, imageURL: from.imageURL || "",
      copies: copies, includesSpares: !!from.includesSpares, status: status,
      // Last in the order, whatever other sets were moved to.
      locationID: locationID || null, tag: "", rank: data.sets.reduce(function (m, s) { return Math.max(m, s.rank + 1); }, Date.now()), addedAt: now()
    };
    // The plain number if it's free, or else something readable that isn't taken.
    var taken = {};
    data.sets.forEach(function (s) { taken[tagOf(s)] = true; });
    if (taken[set.setNumber]) {
      var base = set.setNumber + (status === "complete" ? " (complete)" : " (in pieces)"), n = 2;
      set.tag = base;
      while (taken[set.tag]) set.tag = base + " " + n++;
    }
    data.sets.push(set);
    return set;
  }
  function needsOf(set) { return data.needs.filter(function (n) { return n.setID === set.id; }); }
  function removeNeeds(set) { data.needs = data.needs.filter(function (n) { return n.setID !== set.id; }); }
  function holdingsOf(set) { var t = tagOf(set); return data.holdings.filter(function (h) { return h.source === t; }); }

  // Adds pieces that stay with a complete set. lines: parts with the quantity for all copies being added.
  function addToComplete(set, lines) {
    var byKey = {}, stamp = now();
    holdingsOf(set).forEach(function (h) { byKey[groupKey(h)] = h; });
    lines.forEach(function (line) {
      if (!line.quantity) return;
      var k = groupKey(line);
      if (byKey[k]) { byKey[k].quantity += line.quantity; return; }
      data.holdings.push(byKey[k] = Object.assign({ id: uid(), quantity: line.quantity, isEstimate: false,
        source: tagOf(set), notes: "", addedAt: stamp, locationID: null }, partFields(line)));
    });
  }
  // A parts list for a set in pieces. lines hold the quantity for all its copies; when that doesn't
  // divide evenly, the difference is written down as lost, so the total stays what it was.
  function addNeeds(set, lines) {
    lines.forEach(function (line) {
      if (!line.quantity) return;
      var each = Math.ceil(line.quantity / set.copies);
      // Not a random id, so two people changing an old set at once make the same record, not two.
      var id = set.id + "_" + groupKey(line).replace(/[^a-z0-9]+/g, "_");
      data.needs.push(Object.assign({ id: id, setID: set.id, quantity: each, lost: each * set.copies - line.quantity, also: "" }, partFields(line)));
    });
  }
  // Adds copies of a set in pieces: to the record already there when the parts list is the same,
  // or else as its own. Returns that record.
  function addPieced(from, lines, copies) {
    var same = data.sets.find(function (s) {
      if (s.status !== "parted" || s.setNumber !== from.setNumber) return false;
      var needs = {}, count = 0;
      needsOf(s).forEach(function (n) { needs[groupKey(n)] = n.quantity; count++; });
      return count === lines.length && lines.every(function (l) { return needs[groupKey(l)] * copies === l.quantity; });
    });
    if (same) { same.copies += copies; return same; }
    var set = addSetRecord(from, "parted", copies, null);
    addNeeds(set, lines);
    return set;
  }
  // Puts pieces of a set in a bin, reserved for it.
  function putReserved(set, lines, locationID) {
    var stamp = now();
    lines.forEach(function (line) {
      if (line.quantity) put(Object.assign({ id: uid(), quantity: line.quantity, isEstimate: false, source: tagOf(set),
        notes: "", addedAt: stamp, locationID: locationID }, partFields(line)));
    });
  }
  // Gives a set that was taken apart before Needs existed a parts list, made from its own entries.
  function ensureNeeds(set) {
    if (set.status !== "parted" || needsOf(set).length) return;
    var lines = {}, own = holdingsOf(set);
    own.forEach(function (h) {
      var k = groupKey(h);
      if (lines[k]) lines[k].quantity += h.quantity; else lines[k] = Object.assign({ quantity: h.quantity }, partFields(h));
    });
    addNeeds(set, Object.keys(lines).map(function (k) { return lines[k]; }));
    var tag = tagOf(set);
    data.holdings = data.holdings.filter(function (h) { return h.source !== tag || h.locationID; });
    counted = null;
  }

  // Adds one copy of a set. options: { status: "complete" | "parted", locationID }, where locationID is
  // the shelf for a complete set, or the bin its pieces are in, null when nobody knows where they are.
  // Returns { set, pieces, found }: found is how many of its pieces were already logged.
  function importSet(set, lines, includeSpares, options) {
    options = options || {};
    var from = Object.assign({}, set, { includesSpares: !!includeSpares }), saved, found = 0;
    if (options.status === "parted") {
      data.sets.forEach(function (s) { if (s.setNumber === set.setNumber) ensureNeeds(s); });
      saved = addPieced(from, lines, 1);
      if (options.locationID) putReserved(saved, lines, options.locationID);
    } else {
      saved = data.sets.find(function (s) { return s.setNumber === set.setNumber && s.status === "complete"; });
      if (saved) saved.copies += 1; else saved = addSetRecord(from, "complete", 1, options.locationID);
      addToComplete(saved, lines);
    }
    save();
    if (options.status === "parted" && !options.locationID) found = setSummary(saved.id).found;
    return { set: saved, found: found, pieces: lines.reduce(function (n, l) { return n + l.quantity; }, 0) };
  }

  // Removes a set. With removeParts, the pieces inside it or reserved for it go too; otherwise they stay
  // as loose parts. Pieces of a set in pieces that were never located always go: only the set said they exist.
  function deleteSet(id, removeParts) {
    var set = setByID(id);
    if (!set) return;
    var own = holdingsOf(set), tag = tagOf(set);
    data.holdings = data.holdings.filter(function (h) { return h.source !== tag; });
    if (!removeParts) own.forEach(function (h) {
      if (set.status === "parted" && !h.locationID) return;
      h.source = "loose";
      if (!h.notes && set.status === "complete") h.notes = "From set " + set.setNumber;
      put(h);
    });
    removeNeeds(set);
    data.sets = data.sets.filter(function (s) { return s.id !== id; });
    save();
  }

  // Takes copies of a complete set apart. Their pieces go into one bin, or with no locationID become
  // "not located". Returns { set, pieces }: the record they're under now.
  function partOutSet(id, locationID, copies) {
    var set = setByID(id);
    if (!set || set.status !== "complete") return null;
    copies = Math.min(set.copies, Math.max(1, copies || set.copies));
    var whole = copies === set.copies, byKey = {}, pieces = 0;
    data.sets.forEach(function (s) { if (s.setNumber === set.setNumber) ensureNeeds(s); });
    holdingsOf(set).forEach(function (h) {
      var n = whole ? h.quantity : Math.round(h.quantity * copies / set.copies), k = groupKey(h);
      h.quantity -= n; pieces += n;
      if (byKey[k]) byKey[k].quantity += n; else byKey[k] = Object.assign({ quantity: n }, partFields(h));
    });
    var lines = Object.keys(byKey).map(function (k) { return byKey[k]; }).filter(function (l) { return l.quantity; });
    if (whole) {
      var tag = tagOf(set);
      data.holdings = data.holdings.filter(function (h) { return h.source !== tag; });
      data.sets = data.sets.filter(function (s) { return s !== set; });
    } else set.copies -= copies;
    var to = addPieced(set, lines, copies);
    if (locationID) putReserved(to, lines, locationID);
    save();
    return { set: to, pieces: pieces };
  }

  // Puts copies of a set in pieces back together. Its located pieces leave their bins and stay with the
  // set. withMissing: the ones not located are in it too; otherwise the set is short of them, and they
  // stop counting. Returns the record they're under now.
  function rebuildSet(id, locationID, copies, withMissing) {
    var set = setByID(id);
    if (!set || set.status !== "parted") return null;
    ensureNeeds(set);
    counted = null;
    copies = Math.min(set.copies, Math.max(1, copies || set.copies));
    var rest = set.copies - copies, inside = [];
    setLines(id).slice().forEach(function (l) {
      var goes = Math.min(l.need.quantity * copies, l.want - l.lost), take = Math.min(goes, l.found), left = take;
      l.from.forEach(function (f) {
        var n = Math.min(left, f.quantity);
        f.holding.quantity -= n; left -= n;
        if (n && !f.holding.quantity) data.holdings = data.holdings.filter(function (h) { return h !== f.holding; });
      });
      if (withMissing) takeNowhere(l.key, goes - take);
      inside.push(Object.assign({ quantity: withMissing ? goes : take }, partFields(l)));
      l.need.lost = Math.min(l.need.lost, l.need.quantity * rest);
    });
    var to = data.sets.find(function (s) { return s.setNumber === set.setNumber && s.status === "complete"; });
    if (to) { to.copies += copies; if (locationID) to.locationID = locationID; }
    if (rest) set.copies = rest;
    else {
      // Anything still reserved for it was more than it needs.
      var tag = tagOf(set), extra = holdingsOf(set);
      data.holdings = data.holdings.filter(function (h) { return h.source !== tag; });
      extra.forEach(function (h) { h.source = "loose"; put(h); });
      removeNeeds(set);
      data.sets = data.sets.filter(function (s) { return s !== set; });
    }
    if (!to) to = addSetRecord(set, "complete", copies, locationID);
    addToComplete(to, inside);
    save();
    return to;
  }

  // Everything a set is still missing is in one bin. Returns how many pieces that was.
  function putRest(id, locationID) {
    var set = setByID(id);
    if (!set || !locationID) return 0;
    ensureNeeds(set);
    var lines = setLines(id).map(function (l) { return Object.assign(partFields(l), { quantity: l.missing }); });
    lines.forEach(function (l) { takeNowhere(groupKey(l), l.quantity); });
    putReserved(set, lines, locationID);
    save();
    return lines.reduce(function (n, l) { return n + l.quantity; }, 0);
  }

  // How many copies of a set are owned. In pieces, that changes how many pieces it needs.
  function changeCopies(id, by) {
    var set = setByID(id);
    if (!set) return;
    ensureNeeds(set);
    set.copies = Math.min(99, Math.max(1, set.copies + by));
    save();
  }

  function needFor(setID, key) {
    var set = setByID(setID);
    if (!set) return null;
    ensureNeeds(set);
    return needsOf(set).find(function (n) { return groupKey(n) === key; }) || null;
  }
  function setLost(setID, key, lost) {
    var n = needFor(setID, key);
    if (!n) return;
    n.lost = Math.max(0, Math.min(lost, n.quantity * setByID(setID).copies));
    save();
  }
  // The owner says another part is the same piece for this set (or, with accept false, takes that back).
  function acceptPart(setID, key, otherKey, accept) {
    var n = needFor(setID, key);
    if (!n) return;
    var list = n.also ? n.also.split("\n").filter(function (k) { return k !== otherKey; }) : [];
    if (accept) list.push(otherKey);
    n.also = list.join("\n");
    save();
  }

  // Moves a set in pieces to another place in the order (0 is first). Only its own rank changes, so
  // two people reordering at once don't undo each other; when there's no room between two, all are renumbered.
  function moveSet(id, to) {
    var list = piecedSets(), set = setByID(id);
    list = list.filter(function (s) { return s !== set; });
    if (!set || !list.length) return;
    to = Math.max(0, Math.min(to, list.length));
    var before = list[to - 1], after = list[to];
    var rank = !before ? after.rank - 1000 : !after ? before.rank + 1 : (before.rank + after.rank) / 2;
    if ((!before || rank > before.rank) && (!after || rank < after.rank)) set.rank = rank;
    else {
      list.splice(to, 0, set);
      var last = Math.max.apply(null, list.map(function (s) { return s.rank; }));
      list.forEach(function (s, i) { s.rank = last - (list.length - 1 - i) * 1000; });
    }
    save();
  }

  // For asking what happened when a bin's count goes down: what every set is missing, before and after.
  function gaps() {
    var out = {};
    piecedSets().forEach(function (s) {
      setLines(s.id).forEach(function (l) { if (l.missing) out[s.id + "|" + l.key] = { setID: s.id, key: l.key, missing: l.missing }; });
    });
    return out;
  }
  // more: [{ setID, key, count }], the pieces that turned out to be gone.
  function markGone(more) {
    more.forEach(function (m) { var n = needFor(m.setID, m.key); if (n) n.lost += m.count; });
    save();
  }

  function updateSet(id, fields) {
    var s = data.sets.find(function (x) { return x.id === id; });
    if (s) { Object.assign(s, fields); save(); }
  }

  // ---- What can I build ----
  // Compares a set's parts list with the collection. lines: Rebrickable.consolidate's rows.
  // options: { useSets: also count pieces inside complete sets, anyColor: another color will do }
  // Returns { need, have, unlocated (how many of have are not located), estimate, rows: [{ line, have, missing, from: [holdings in the right color],
  //   others: [{ colorName, colorRGB, quantity }] }] }. In a row that is short, others are the spare pieces
  //   in other colors; with anyColor, they are the ones counted in have. No piece is counted twice.
  function checkBuild(lines, options) {
    options = options || {};
    var pool = {}; // part number -> { groupKey: { left, colorName, colorRGB, from } }
    entries().forEach(function (h) {
      if (!h.quantity || (!options.useSets && placeOf(h).set)) return;
      var n = h.partNumber.trim().toLowerCase(), k = groupKey(h);
      var colors = pool[n] || (pool[n] = {});
      var c = colors[k] || (colors[k] = { left: 0, located: 0, colorName: h.colorName, colorRGB: h.colorRGB, from: [] });
      c.left += h.quantity;
      if (!placeOf(h).unlocated) c.located += h.quantity;
      c.from.push(h);
    });
    var out = { need: 0, have: 0, unlocated: 0, estimate: false, rows: [] };
    // Pieces whose place is known are used first.
    var use = function (c, n) {
      var known = Math.min(c.located, n);
      c.left -= n; c.located -= known;
      out.unlocated += n - known;
    };
    // The right color first, for every line, before another line may borrow it.
    lines.forEach(function (line) {
      var c = (pool[line.partNumber.trim().toLowerCase()] || {})[groupKey(line)];
      var have = c ? Math.min(c.left, line.quantity) : 0;
      if (c) use(c, have);
      out.rows.push({ line: line, have: have, missing: line.quantity - have, from: c ? c.from : [], others: [] });
      if (c && c.from.some(function (h) { return h.isEstimate; })) out.estimate = true;
    });
    out.rows.forEach(function (row) {
      if (row.missing) {
        var colors = pool[row.line.partNumber.trim().toLowerCase()] || {};
        Object.keys(colors).map(function (k) { return colors[k]; })
          .filter(function (c) { return c.left > 0; })
          .sort(function (a, b) { return b.left - a.left; })
          .forEach(function (c) {
            var take = options.anyColor ? Math.min(c.left, row.missing) : c.left;
            if (!take) return;
            row.others.push({ colorName: c.colorName, colorRGB: c.colorRGB, quantity: take });
            if (!options.anyColor) return;
            use(c, take); row.have += take; row.missing -= take;
            if (c.from.some(function (h) { return h.isEstimate; })) out.estimate = true;
          });
      }
      out.need += row.line.quantity;
      out.have += row.have;
    });
    return out;
  }

  // ---- Build lists ----
  function listByID(id) { return data.lists.find(function (l) { return l.id === id; }) || null; }
  function wantsOf(id) { return data.wants.filter(function (w) { return w.listID === id; }); }
  // The sets a list's parts came from, the first added first. Lists from before ListSets only know their first one.
  function listSets(id) {
    var list = listByID(id), sets = data.listSets.filter(function (s) { return s.listID === id; });
    sets.sort(function (a, b) { return a.addedAt < b.addedAt ? -1 : a.addedAt > b.addedAt ? 1 : a.id < b.id ? -1 : 1; });
    if (list && list.setNumber && !sets.some(function (s) { return s.setNumber === list.setNumber; }))
      sets.unshift(newListSet(list, { setNumber: list.setNumber, name: "Set " + list.setNumber, imageURL: list.imageURL }, [], list.addedAt));
    return sets;
  }
  function newListSet(list, set, lines, addedAt) {
    return { id: list.id + "_" + set.setNumber, listID: list.id, setNumber: set.setNumber, name: set.name,
      imageURL: set.imageURL || "", copies: 1, parts: partsText(lines), notes: "", addedAt: addedAt || now() };
  }
  function partsText(lines) { return lines.map(function (l) { return l.quantity + " " + groupKey(l); }).join("\n"); }
  // What taking copies of a set off a list would take away: [{ want, quantity }]. lines: the set's parts, when its
  // record doesn't have them. Never more than the list still asks for, because counts can be changed by hand.
  function listSetParts(id, set, copies, lines) {
    var byKey = {};
    wantsOf(id).forEach(function (w) { byKey[groupKey(w)] = w; });
    return (set.parts || partsText(lines || [])).split("\n").map(function (line) {
      var at = line.indexOf(" "), w = byKey[line.slice(at + 1)];
      return { want: w, quantity: w ? Math.min(w.quantity, copies * parseInt(line, 10)) : 0 };
    }).filter(function (x) { return x.quantity > 0; });
  }
  // Takes copies of a set off a list, with their parts. Parts from other sets, or added by hand, stay.
  function removeListSet(id, setNumber, copies, lines) {
    var list = listByID(id), set = list && listSets(id).find(function (s) { return s.setNumber === setNumber; });
    if (!set) return false;
    copies = Math.min(copies, set.copies);
    listSetParts(id, set, copies, lines).forEach(function (x) { x.want.quantity -= x.quantity; });
    data.wants = data.wants.filter(function (w) { return w.listID !== id || w.quantity > 0; });
    if (copies < set.copies) set.copies -= copies;
    else {
      data.listSets = data.listSets.filter(function (s) { return s !== set; });
      if (list.setNumber === setNumber) { list.setNumber = ""; list.imageURL = ""; }
    }
    dropPicture(list);
    save();
    return true;
  }
  function setListSetNotes(id, setNumber, notes) {
    var set = listByID(id) && listSets(id).find(function (s) { return s.setNumber === setNumber; });
    if (!set) return;
    set.notes = notes;
    if (data.listSets.indexOf(set) < 0) data.listSets.push(set); // an older list's first set had no record yet
    save();
  }
  // Asks for one more copy of a set that's on a list. Returns false, having changed nothing, when it needs the
  // set's parts from Rebrickable (lines): the record doesn't have them, or one is no longer on the list.
  function addListSetCopy(id, setNumber, lines) {
    var list = listByID(id), set = list && listSets(id).find(function (s) { return s.setNumber === setNumber; });
    if (!set) return true; // taken off meanwhile
    var known = {}, add = lines;
    (lines || []).concat(wantsOf(id)).forEach(function (x) { known[groupKey(x)] = x; });
    if (set.parts) {
      add = set.parts.split("\n").map(function (line) {
        var x = known[line.slice(line.indexOf(" ") + 1)];
        return x && Object.assign(partFields(x), { quantity: parseInt(line, 10) });
      });
      if (!lines && add.indexOf(undefined) >= 0) return false;
      add = add.filter(Boolean);
    }
    if (!add) return false;
    putWants(list, add);
    putListSet(list, set, add);
    save();
    return true;
  }
  // A chosen picture of a set or piece goes when that set or piece does. An uploaded one stays.
  function dropPicture(list) {
    var from = listSets(list.id).concat(wantsOf(list.id));
    if (list.picture.indexOf("data:image/jpeg") !== 0 && !from.some(function (x) { return x.imageURL === list.picture; })) list.picture = "";
  }
  function putListSet(list, set, lines) {
    var had = listSets(list.id).find(function (s) { return s.setNumber === set.setNumber; });
    if (!had) { data.listSets.push(newListSet(list, set, lines)); return; }
    had.copies++;
    if (!had.parts) had.parts = partsText(lines);
    if (data.listSets.indexOf(had) < 0) { had.name = set.name; data.listSets.push(had); }
  }
  // Adds parts to a list, onto the ones already there. A new list and its parts are one save.
  function putWants(list, lines) {
    var byKey = {};
    wantsOf(list.id).forEach(function (w) { byKey[groupKey(w)] = w; });
    lines.forEach(function (line) {
      if (!(line.quantity > 0)) return;
      var k = groupKey(line);
      if (byKey[k]) { byKey[k].quantity += line.quantity; return; }
      // Not a random id, like Needs: two people adding the same part make one record.
      data.wants.push(byKey[k] = Object.assign({ id: list.id + "_" + k.replace(/[^a-z0-9]+/g, "_"), listID: list.id, quantity: line.quantity }, partFields(line)));
    });
  }
  // set: the set the lines are from, if they're from one.
  function addList(fields, lines, set) {
    var list = normalize({ lists: [Object.assign({}, fields, { id: uid(), addedAt: now() })] }).lists[0];
    data.lists.push(list);
    putWants(list, lines || []);
    if (set) data.listSets.push(newListSet(list, set, lines));
    save();
    return list;
  }
  function addWants(id, lines, set) {
    var list = listByID(id);
    if (!list) return false;
    putWants(list, lines);
    if (set) putListSet(list, set, lines);
    save();
    return true;
  }
  function updateList(id, fields) {
    var list = listByID(id);
    if (list) { Object.assign(list, fields); save(); }
  }
  function deleteList(id) {
    data.lists = data.lists.filter(function (l) { return l.id !== id; });
    data.wants = data.wants.filter(function (w) { return w.listID !== id; });
    data.listSets = data.listSets.filter(function (s) { return s.listID !== id; });
    save();
  }
  // How many of a part a list needs, for one copy. 0 takes it off.
  function setWant(id, key, quantity) {
    var w = wantsOf(id).find(function (x) { return groupKey(x) === key; });
    if (!w) return;
    if (quantity > 0) w.quantity = quantity; else data.wants = data.wants.filter(function (x) { return x !== w; });
    dropPicture(listByID(id));
    save();
  }

  // Everything a collection has, with each entry's place worked out, so that several can be searched
  // together. d: another collection's data, or left out for the open one. coll: its id, "" for the open one.
  // An item: the part's fields, { key, coll, quantity, estimate, kind: "bin" | "unlocated" | "set", place }.
  function stock(d, coll) {
    var kept = data, keptCount = counted;
    if (d) { data = d; counted = null; }
    try {
      return entries().filter(function (h) { return h.quantity; }).map(function (h) {
        var p = placeOf(h), l = location(p.locationID);
        return Object.assign(partFields(h), { key: groupKey(h), coll: coll || "", quantity: h.quantity, estimate: h.isEstimate,
          kind: p.unlocated ? "unlocated" : p.set ? "set" : "bin",
          place: p.unlocated ? "Not located" : p.set ? "In set " + p.set.setNumber : l ? l.name : "Not located" });
      });
    } finally { data = kept; counted = keptCount; }
  }

  // A list's parts as lines for matchStock.
  function listLines(list) {
    var colls = { "": true };
    list.also.split("\n").forEach(function (id) { if (id) colls[id] = true; });
    return wantsOf(list.id).map(function (w) {
      return Object.assign(partFields(w), { key: groupKey(w), list: list, each: w.quantity, need: w.quantity * list.copies,
        anyColor: list.anyColor || w.colorID === -1, useSets: list.useSets, colls: colls });
    });
  }
  // Matches lines with stock, using no piece twice. Pieces in bins first, then ones not located, then
  // (only with useSets) ones inside complete sets. Returns a row for each line: { line, from: [{ item, quantity }],
  //   bin, unlocated, set, buy: how many come from each, and how many are left to buy,
  //   inSets: pieces to buy that a complete set does have, others: [{ item, quantity }], spare pieces that
  //   are close (another color, or another version of the mold), estimate }.
  function matchStock(lines, items) {
    var KINDS = ["bin", "unlocated", "set"], byPart = {}, byFamily = {};
    var pool = items.map(function (i) { return { item: i, left: i.quantity }; });
    pool.sort(function (a, b) {
      return KINDS.indexOf(a.item.kind) - KINDS.indexOf(b.item.kind) || (a.item.coll ? 1 : 0) - (b.item.coll ? 1 : 0) || b.item.quantity - a.item.quantity;
    });
    var under = function (map, k, x) { (map[k] || (map[k] = [])).push(x); };
    pool.forEach(function (x) {
      under(byPart, x.item.partNumber.trim().toLowerCase(), x);
      under(byFamily, family(x.item.partNumber), x);
    });
    var usable = function (line, x) { return x.left > 0 && line.colls[x.item.coll] && (x.item.kind !== "set" || line.useSets); };
    var rows = lines.map(function (line) {
      return { line: line, from: [], bin: 0, unlocated: 0, set: 0, buy: line.need, inSets: 0, others: [], estimate: false };
    });
    var take = function (row, exact) {
      (byPart[row.line.partNumber.trim().toLowerCase()] || []).forEach(function (x) {
        if (!row.buy || !usable(row.line, x) || (exact && x.item.key !== row.line.key)) return;
        var n = Math.min(x.left, row.buy);
        x.left -= n; row.buy -= n; row[x.item.kind] += n;
        row.from.push({ item: x.item, quantity: n });
        row.estimate = row.estimate || x.item.estimate;
      });
    };
    // The right color first, for every line, before another line may borrow it.
    rows.forEach(function (r) { take(r, true); });
    rows.forEach(function (r) { if (r.line.anyColor) take(r, false); });
    rows.forEach(function (r) {
      if (!r.buy) return;
      var number = r.line.partNumber.trim().toLowerCase();
      (byFamily[family(number)] || []).forEach(function (x) {
        if (!x.left || !r.line.colls[x.item.coll]) return;
        var same = x.item.partNumber.trim().toLowerCase() === number;
        if (same && (r.line.anyColor || x.item.key === r.line.key)) {
          if (x.item.kind === "set") r.inSets = Math.min(r.buy, r.inSets + x.left);
        } else if (usable(r.line, x) && (same || x.item.colorID === r.line.colorID)) {
          var had = r.others.find(function (o) { return o.item.key === x.item.key; });
          if (had) had.quantity += x.left; else r.others.push({ item: x.item, quantity: x.left });
        }
      });
    });
    return rows;
  }
  function sumRows(rows) {
    var t = { need: 0, bin: 0, unlocated: 0, set: 0, buy: 0, inSets: 0, estimate: false };
    rows.forEach(function (r) {
      t.need += r.line.need;
      ["bin", "unlocated", "set", "buy", "inSets"].forEach(function (k) { t[k] += r[k]; });
      t.estimate = t.estimate || r.estimate;
    });
    return t;
  }
  // Lists don't hold pieces back, so two can count on the same ones. For one list: { <line key>: [names of
  // the other lists] }, where together they use more of a part than there is.
  function sharedParts(id, items) {
    var uses = {}, out = {}, have = {}, mine = [];
    data.lists.forEach(function (list) {
      matchStock(listLines(list), items).forEach(function (r) {
        r.from.forEach(function (f) {
          var k = f.item.coll + "|" + f.item.key, u = uses[k] || (uses[k] = { total: 0, sets: false, lists: {} });
          u.total += f.quantity;
          u.sets = u.sets || list.useSets;
          u.lists[list.id] = list.name;
          if (list.id === id) mine.push({ key: r.line.key, use: k });
        });
      });
    });
    items.forEach(function (i) {
      var k = i.coll + "|" + i.key;
      if (uses[k] && (i.kind !== "set" || uses[k].sets)) have[k] = (have[k] || 0) + i.quantity;
    });
    mine.forEach(function (m) {
      var u = uses[m.use];
      if (u.total <= have[m.use]) return;
      Object.keys(u.lists).forEach(function (other) {
        var names = out[m.key] || (out[m.key] = []);
        if (other !== id && names.indexOf(u.lists[other]) < 0) names.push(u.lists[other]);
      });
    });
    return out;
  }

  // ---- Backup ----
  function exportJSON() {
    return JSON.stringify(Object.assign({ app: "Brick Catalog", exportedAt: now() }, data), null, 1);
  }
  function importJSON(text) {
    var parsed = JSON.parse(text);
    if (!parsed || !Array.isArray(parsed.holdings)) throw new Error("This file isn't a Brick Catalog backup.");
    data = normalize(parsed);
    save();
  }

  // ---- Settings (kept apart from the collection, never in backups) ----
  // Signed in, the Rebrickable key is the account's (cloud.js); otherwise it's this browser's.
  var accountKey = null, saveAccountKey = null;
  function useAccountKey(key, save) { accountKey = key; saveAccountKey = save || null; }
  function browserKey() { return readSetting("apiKey", ""); }
  function forgetBrowserKey() { writeSetting("apiKey", ""); }
  function getSetting(name, fallback) {
    return name === "apiKey" && accountKey !== null ? accountKey : readSetting(name, fallback);
  }
  function setSetting(name, value) {
    if (name === "apiKey" && accountKey !== null) { accountKey = value; saveAccountKey(value); }
    else writeSetting(name, value);
  }
  function readSetting(name, fallback) {
    try {
      var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      return name in s ? s[name] : fallback;
    } catch (e) { return fallback; }
  }
  function writeSetting(name, value) {
    try {
      var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      s[name] = value;
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    } catch (e) { /* storage unavailable */ }
  }

  return {
    get data() { return data; },
    load: load, onChange: function (f) { listeners.push(f); },
    addHolding: addHolding, updateHolding: updateHolding, movePieces: movePieces, deleteHolding: deleteHolding,
    addLoose: addLoose, addUpload: addUpload, uploads: uploads, undoUpload: undoUpload, addPieces: addPieces, loggedNowhere: loggedNowhere, groupKey: groupKey, placeOf: placeOf, tagOf: tagOf,
    entries: entries, piecedSets: piecedSets, setLines: setLines, setSummary: setSummary, linesFor: linesFor, possibleFor: possibleFor,
    gaps: gaps, markGone: markGone, setLost: setLost, acceptPart: acceptPart, moveSet: moveSet, putRest: putRest, changeCopies: changeCopies,
    addLocation: addLocation, updateLocation: updateLocation, deleteLocation: deleteLocation, location: location,
    importSet: importSet, deleteSet: deleteSet, partOutSet: partOutSet, rebuildSet: rebuildSet, updateSet: updateSet,
    checkBuild: checkBuild,
    list: listByID, listSets: listSets, listSetParts: listSetParts, removeListSet: removeListSet, addListSetCopy: addListSetCopy, setListSetNotes: setListSetNotes, addList: addList, addWants: addWants, updateList: updateList, deleteList: deleteList, setWant: setWant,
    stock: stock, listLines: listLines, matchStock: matchStock, sumRows: sumRows, sharedParts: sharedParts,
    normalize: normalize, useShared: useShared, leaveShared: leaveShared, setShared: setShared,
    replaceAll: replaceAll, localCopy: localCopy, setAsideLocal: setAsideLocal, asideCopy: asideCopy,
    exportJSON: exportJSON, importJSON: importJSON,
    useAccountKey: useAccountKey, browserKey: browserKey, forgetBrowserKey: forgetBrowserKey,
    getSetting: getSetting, setSetting: setSetting,
    onError: null
  };
})();
