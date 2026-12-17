// The collection, kept in this browser's localStorage.
// Records use the same fields as the Swift app's models (Models.swift):
//   Holding: one kind of part, in one color, in one place
//   StorageLocation: a bin, drawer, box, or shelf
//   LegoSet: a whole set; its parts are Holdings whose source is the set number

var Store = (function () {
  var KEY = "brickcatalog.v1";
  var SETTINGS_KEY = "brickcatalog.settings";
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

  // Fills in missing fields so older saves and hand-edited backups still open.
  function normalize(d) {
    var out = empty();
    out.locations = (d.locations || []).map(function (l) {
      return { id: l.id || uid(), name: String(l.name || "Unnamed"), details: String(l.details || "") };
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
        addedAt: s.addedAt || now()
      };
    });
    return out;
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch (e) {
      alertBox("Couldn't save: the browser's storage may be full. Download a backup from Settings.");
    }
    listeners.forEach(function (f) { f(); });
  }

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
  function updateHolding(id, fields) {
    var h = data.holdings.find(function (x) { return x.id === id; });
    if (h) { Object.assign(h, fields); save(); }
  }
  function deleteHolding(id) {
    data.holdings = data.holdings.filter(function (x) { return x.id !== id; });
    save();
  }

  // ---- Locations ----
  function addLocation(name) {
    name = String(name || "").trim();
    if (!name) return null;
    var l = { id: uid(), name: name, details: "" };
    data.locations.push(l);
    save();
    return l;
  }
  function renameLocation(id, name) {
    var l = data.locations.find(function (x) { return x.id === id; });
    if (l && String(name).trim()) { l.name = String(name).trim(); save(); }
  }
  // Parts in a deleted location stay, with no location (like the Swift app's nullify rule).
  function deleteLocation(id) {
    data.locations = data.locations.filter(function (x) { return x.id !== id; });
    data.holdings.forEach(function (h) { if (h.locationID === id) h.locationID = null; });
    save();
  }
  function location(id) {
    return id ? data.locations.find(function (x) { return x.id === id; }) || null : null;
  }

  // ---- Sets ----
  // Adds one copy of a set. If it's already here, counts another copy and adds
  // its parts to the ones already stored for that set. Returns the number of parts added.
  function importSet(set, lines, includeSpares, locationID) {
    var existingSet = data.sets.find(function (s) { return s.setNumber === set.setNumber; });
    if (existingSet) {
      existingSet.copies += 1;
    } else {
      data.sets.push({
        id: uid(), setNumber: set.setNumber, name: set.name, year: set.year,
        themeID: set.themeID, numParts: set.numParts, imageURL: set.imageURL || "",
        copies: 1, includesSpares: !!includeSpares, addedAt: now()
      });
    }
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
  // Moves every part that came from a set into one location (null for none).
  function moveSetParts(setNumber, locationID) {
    var moved = 0;
    data.holdings.forEach(function (h) {
      if (h.source === setNumber) { h.locationID = locationID || null; moved++; }
    });
    save();
    return moved;
  }
  function updateSet(id, fields) {
    var s = data.sets.find(function (x) { return x.id === id; });
    if (s) { Object.assign(s, fields); save(); }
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
  function getSetting(name, fallback) {
    try {
      var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      return name in s ? s[name] : fallback;
    } catch (e) { return fallback; }
  }
  function setSetting(name, value) {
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
    addLocation: addLocation, renameLocation: renameLocation, deleteLocation: deleteLocation, location: location,
    importSet: importSet, deleteSet: deleteSet, moveSetParts: moveSetParts, updateSet: updateSet,
    exportJSON: exportJSON, importJSON: importJSON,
    getSetting: getSetting, setSetting: setSetting,
    onError: null
  };
})();
