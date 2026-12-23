// The collection, kept in this browser's localStorage. While the shared collection is open
// (cloud.js), data is the shared one instead: saves go there, and localStorage isn't touched.
// Records use the same fields as the Swift app's models (Models.swift):
//   Holding: one kind of part, in one color, in one place
//   StorageLocation: a bin, drawer, box, or shelf
//   LegoSet: a whole set; its parts are Holdings whose source is the set number.
//     status "complete": built or boxed, its parts stay with the set (their locationID is unused)
//     status "parted": taken apart, its parts are in bins like any others
// Fields added after the Swift app (port them there): StorageLocation.purpose,
// LegoSet.status and .locationID.

var Store = (function () {
  var KEY = "brickcatalog.v1";
  var SETTINGS_KEY = "brickcatalog.settings";
  var ASIDE_KEY = "brickcatalog.v1.before-sharing";
  var sendShared = null; // where saves go while the shared collection is open
  var listeners = [];
  var data = empty();

  function empty() {
    return { version: 1, holdings: [], locations: [], sets: [] };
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
        // Where a complete set is kept (a shelf, a box). Unused when parted out.
        locationID: s.locationID || null,
        addedAt: s.addedAt || now()
      };
    });
    return out;
  }

  function save() {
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
  function useShared(send) { sendShared = send; data = empty(); }
  function leaveShared() {
    if (!sendShared) return;
    sendShared = null;
    data = empty();
    load();
    listeners.forEach(function (f) { f(true); });
  }
  // Shows what the cloud has. Listeners get true: the change came from somewhere else.
  function setShared(d) {
    data = d;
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
  // Adds loose parts. If the same part, in the same color, is already loose in the same
  // location, its count goes up instead of making a second entry.
  // Returns { holding, merged }.
  function addLoose(fields) {
    var probe = normalize({ holdings: [Object.assign({ source: "loose" }, fields)] }).holdings[0];
    var same = data.holdings.find(function (h) {
      return h.source === "loose" && h.locationID === probe.locationID && groupKey(h) === groupKey(probe);
    });
    if (same) {
      same.quantity += probe.quantity;
      same.isEstimate = same.isEstimate || probe.isEstimate;
      if (!same.imageURL) same.imageURL = probe.imageURL;
      if (probe.notes && same.notes.indexOf(probe.notes) < 0) same.notes = same.notes ? same.notes + "\n" + probe.notes : probe.notes;
      save();
      return { holding: same, merged: true };
    }
    probe.source = "loose";
    probe.addedAt = now();
    data.holdings.push(probe);
    save();
    return { holding: probe, merged: false };
  }

  // Which entries count as the same part: same number and color.
  function groupKey(h) {
    var n = h.partNumber.trim().toLowerCase();
    return h.colorID >= 0 ? n + "|" + h.colorID : n + "|name:" + h.colorName.trim().toLowerCase();
  }

  // Where an entry's pieces are: inside a complete set, or in a location (or nowhere yet).
  function placeOf(h) {
    if (h.source !== "loose") {
      var set = data.sets.find(function (s) { return s.setNumber === h.source; });
      if (set && set.status === "complete") return { set: set, locationID: set.locationID };
    }
    return { set: null, locationID: h.locationID };
  }

  function updateHolding(id, fields) {
    var h = data.holdings.find(function (x) { return x.id === id; });
    if (h) { Object.assign(h, fields); save(); }
    return !!h;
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
    data.holdings.forEach(function (h) { if (h.locationID === id) h.locationID = null; });
    data.sets.forEach(function (s) { if (s.locationID === id) s.locationID = null; });
    save();
  }
  function location(id) {
    return id ? data.locations.find(function (x) { return x.id === id; }) || null : null;
  }

  // ---- Sets ----
  // Adds one copy of a set. If it's already here, counts another copy and adds
  // its parts to the ones already stored for that set (a copy follows the set's status).
  // options: { status: "complete" | "parted", locationID } where locationID is the shelf
  // for a complete set, or the bin its parts go in when parted out.
  // Returns the number of parts added.
  function importSet(set, lines, includeSpares, options) {
    options = options || {};
    var saved = data.sets.find(function (s) { return s.setNumber === set.setNumber; });
    if (saved) {
      saved.copies += 1;
    } else {
      saved = {
        id: uid(), setNumber: set.setNumber, name: set.name, year: set.year,
        themeID: set.themeID, numParts: set.numParts, imageURL: set.imageURL || "",
        copies: 1, includesSpares: !!includeSpares,
        status: options.status === "parted" ? "parted" : "complete",
        locationID: options.status === "parted" ? null : options.locationID || null,
        addedAt: now()
      };
      data.sets.push(saved);
    }
    var locationID = saved.status === "parted" ? options.locationID || null : null;
    var byKey = {};
    data.holdings.forEach(function (h) {
      if (h.source === set.setNumber) byKey[h.partNumber + "|" + h.colorID] = h;
    });
    var added = 0;
    var stamp = now();
    lines.forEach(function (line) {
      var k = line.partNumber + "|" + line.colorID;
      if (byKey[k]) {
        byKey[k].quantity += line.quantity;
      } else {
        var h = {
          id: uid(), partNumber: line.partNumber, partName: line.partName,
          colorID: line.colorID, colorName: line.colorName, colorRGB: line.colorRGB,
          imageURL: line.imageURL, quantity: line.quantity, isEstimate: false,
          source: set.setNumber, notes: "", addedAt: stamp, locationID: locationID || null
        };
        data.holdings.push(h);
        byKey[k] = h;
      }
      added += line.quantity;
    });
    save();
    return added;
  }

  // Removes a set. With removeParts its parts go too; otherwise they become loose parts.
  function deleteSet(id, removeParts) {
    var set = data.sets.find(function (s) { return s.id === id; });
    if (!set) return;
    if (removeParts) {
      data.holdings = data.holdings.filter(function (h) { return h.source !== set.setNumber; });
    } else {
      data.holdings.forEach(function (h) {
        if (h.source === set.setNumber) {
          h.source = "loose";
          if (!h.notes) h.notes = "From set " + set.setNumber;
        }
      });
    }
    data.sets = data.sets.filter(function (s) { return s.id !== id; });
    save();
  }
  // Takes a set apart: its parts go into one location (null for none) and count as being there.
  function partOutSet(id, locationID) {
    var set = data.sets.find(function (s) { return s.id === id; });
    if (!set) return 0;
    var moved = 0;
    data.holdings.forEach(function (h) {
      if (h.source === set.setNumber) { h.locationID = locationID || null; moved++; }
    });
    set.status = "parted";
    save();
    return moved;
  }
  // Puts a set back together: its parts count as inside the set again, kept at locationID.
  function markSetComplete(id, locationID) {
    var set = data.sets.find(function (s) { return s.id === id; });
    if (!set) return;
    data.holdings.forEach(function (h) { if (h.source === set.setNumber) h.locationID = null; });
    set.status = "complete";
    set.locationID = locationID || null;
    save();
  }
  function updateSet(id, fields) {
    var s = data.sets.find(function (x) { return x.id === id; });
    if (s) { Object.assign(s, fields); save(); }
  }

  // ---- What can I build ----
  // Compares a set's parts list with the collection. lines: Rebrickable.consolidate's rows.
  // options: { useSets: also count pieces inside complete sets, anyColor: another color will do }
  // Returns { need, have, estimate, rows: [{ line, have, missing, from: [holdings in the right color],
  //   others: [{ colorName, colorRGB, quantity }] }] }. In a row that is short, others are the spare pieces
  //   in other colors; with anyColor, they are the ones counted in have. No piece is counted twice.
  function checkBuild(lines, options) {
    options = options || {};
    var pool = {}; // part number -> { groupKey: { left, colorName, colorRGB, from } }
    data.holdings.forEach(function (h) {
      if (!h.quantity || (!options.useSets && placeOf(h).set)) return;
      var n = h.partNumber.trim().toLowerCase(), k = groupKey(h);
      var colors = pool[n] || (pool[n] = {});
      var c = colors[k] || (colors[k] = { left: 0, colorName: h.colorName, colorRGB: h.colorRGB, from: [] });
      c.left += h.quantity;
      c.from.push(h);
    });
    var out = { need: 0, have: 0, estimate: false, rows: [] };
    // The right color first, for every line, before another line may borrow it.
    lines.forEach(function (line) {
      var c = (pool[line.partNumber.trim().toLowerCase()] || {})[groupKey(line)];
      var have = c ? Math.min(c.left, line.quantity) : 0;
      if (c) c.left -= have;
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
            c.left -= take; row.have += take; row.missing -= take;
            if (c.from.some(function (h) { return h.isEstimate; })) out.estimate = true;
          });
      }
      out.need += row.line.quantity;
      out.have += row.have;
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
    addHolding: addHolding, updateHolding: updateHolding, deleteHolding: deleteHolding,
    addLoose: addLoose, groupKey: groupKey, placeOf: placeOf,
    addLocation: addLocation, updateLocation: updateLocation, deleteLocation: deleteLocation, location: location,
    importSet: importSet, deleteSet: deleteSet, partOutSet: partOutSet, markSetComplete: markSetComplete, updateSet: updateSet,
    checkBuild: checkBuild,
    normalize: normalize, useShared: useShared, leaveShared: leaveShared, setShared: setShared,
    replaceAll: replaceAll, localCopy: localCopy, setAsideLocal: setAsideLocal, asideCopy: asideCopy,
    exportJSON: exportJSON, importJSON: importJSON,
    useAccountKey: useAccountKey, browserKey: browserKey, forgetBrowserKey: forgetBrowserKey,
    getSetting: getSetting, setSetting: setSetting,
    onError: null
  };
})();
