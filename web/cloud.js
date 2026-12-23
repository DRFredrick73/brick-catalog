// The shared collection: Google sign-in, and keeping everyone's copy the same through Firestore.
// Off until firebase-config.js has a project.
//
// How it's stored: every record (part entry, location, set) is one item in the map "r" of one of
// SHARDS documents, catalog/main/shards/00 to 63, picked by the record's id. Opening the app then
// reads at most 64 documents however many parts there are (the free plan counts documents).
//
// How changes merge: a save sends only the fields that changed, and counts go up or down by the
// difference. So two people can add to the same bin at once and both additions count. If one person
// deletes an entry while another edits it, it stays deleted.
//
// The browser's own collection (from before sign-in) is never overwritten here: joinPlan says what
// adding it would do, and afterwards Store.setAsideLocal keeps a copy.

var Cloud = (function () {
  var SHARDS = 64;
  var COUNTS = { quantity: true, copies: true };
  var KINDS = { h: "holdings", l: "locations", s: "sets" };
  var SDK = ["vendor/firebase-app-compat.js", "vendor/firebase-auth-compat.js", "vendor/firebase-firestore-compat.js"];

  var config = typeof FIREBASE_CONFIG === "undefined" ? null : FIREBASE_CONFIG;
  var auth = null, db = null, user = null, unsubscribe = null, slowTimer = null;
  var shared = null;       // what the cloud has, as records by key; saves are compared with this
  var belowZero = {};      // counts that two people took below zero between them
  var serverSeen = false;  // has the server (not just this browser's cache) answered yet?
  var waiting = null;      // the latest news that arrived while it had to wait (see hold)
  var settling = 0;        // saves that Firestore hasn't taken in yet
  var lastWrite = Promise.resolve();
  var listeners = [];

  var api = {
    // off: not set up. signedOut. loading: signed in, waiting for the collection.
    // deciding: this browser has its own parts too. joining: uploading them. ready.
    state: "off",
    sync: "",      // when ready: saved, saving, or offline
    slow: false,   // loading is taking suspiciously long
    email: "",
    error: "",
    plan: null,    // when deciding: what adding this browser's parts would do
    get active() { return api.state === "ready"; },
    get blocking() { return api.state === "loading" || api.state === "deciding" || api.state === "joining"; },
    onChange: function (f) { listeners.push(f); },
    start: start, signIn: signIn, signOut: signOut, join: join,
    joinPlan: joinPlan, records: records, changes: changes
  };

  function set(fields) {
    var changed = Object.keys(fields).some(function (k) { return api[k] !== fields[k]; });
    Object.assign(api, fields);
    if (changed) listeners.forEach(function (f) { f(); });
  }

  // ---- Records ----
  function records(data) {
    var out = {};
    Object.keys(KINDS).forEach(function (k) {
      data[KINDS[k]].forEach(function (r) { out[k + "_" + r.id] = Object.assign({}, r); });
    });
    return out;
  }

  function shardOf(key) {
    var h = 2166136261;
    for (var i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
    return String((h >>> 0) % SHARDS).padStart(2, "0");
  }

  // What to send to turn one set of records into another:
  // { key: null } deleted, { key: { field: value } } new or changed. Counts that changed are { add: n }.
  function changes(from, to) {
    var out = {};
    Object.keys(from).forEach(function (key) { if (!to[key]) out[key] = null; });
    Object.keys(to).forEach(function (key) {
      var a = from[key], b = to[key], diff = {};
      if (!a) { out[key] = Object.assign({}, b); return; }
      Object.keys(b).forEach(function (f) {
        if (a[f] === b[f]) return;
        diff[f] = COUNTS[f] && typeof a[f] === "number" ? { add: b[f] - a[f] } : b[f];
      });
      if (Object.keys(diff).length) out[key] = diff;
    });
    return out;
  }

  function send(diff) {
    var FieldValue = firebase.firestore.FieldValue;
    var byShard = {};
    Object.keys(diff).forEach(function (key) {
      var item = diff[key], value;
      if (item === null) {
        value = FieldValue.delete();
      } else {
        value = {};
        Object.keys(item).forEach(function (f) {
          var v = item[f];
          if (v && typeof v === "object") v = belowZero[key] ? v.add : FieldValue.increment(v.add);
          value[f] = v;
        });
        delete belowZero[key];
      }
      var s = shardOf(key);
      var group = byShard[s] || (byShard[s] = { r: {}, size: 0 });
      group.r[key] = value;
      group.size += JSON.stringify(item).length + key.length;
    });
    // One batch, so a save arrives whole. Only a huge one is split, to stay under Firestore's 10 MB.
    var batches = [], size = Infinity;
    Object.keys(byShard).forEach(function (s) {
      if (size + byShard[s].size > 4e6) { batches.push(db.batch()); size = 0; }
      size += byShard[s].size;
      batches[batches.length - 1].set(shards().doc(s), { r: byShard[s].r }, { merge: true });
    });
    return Promise.all(batches.map(function (b) { return b.commit(); }));
  }

  function shards() { return db.collection("catalog").doc("main").collection("shards"); }

  // Called by Store on every save while the shared collection is open.
  function saveShared(data) {
    var now = records(Store.normalize(data)); // every field filled in; Firestore refuses undefined
    var diff = changes(shared, now);
    if (!Object.keys(diff).length) return;
    lastWrite = send(diff);
    shared = now;
    settle();
    if (api.state === "ready") set({ sync: navigator.onLine ? "saving" : "offline" });
    lastWrite.catch(function (e) {
      console.error("Couldn't save to the shared collection", e);
      if (Store.onError) Store.onError("That change couldn't be saved to the shared collection (" + (e.code || e.message) + ").");
    });
  }

  // ---- Reading ----
  function readSnapshot(snap) {
    var raw = { holdings: [], locations: [], sets: [] };
    belowZero = {};
    snap.forEach(function (doc) {
      var r = doc.data().r || {};
      Object.keys(r).forEach(function (key) {
        var kind = KINDS[key[0]], rec = r[key];
        // Leftovers of an entry that one person deleted while another edited it.
        if (!kind || !rec || !rec.id || (!rec.partNumber && !rec.name && !rec.setNumber)) return;
        if (rec.quantity < 0) belowZero[key] = true;
        raw[kind].push(rec);
      });
    });
    var byAge = function (a, b) {
      return a.addedAt < b.addedAt ? -1 : a.addedAt > b.addedAt ? 1 : a.id < b.id ? -1 : 1;
    };
    raw.holdings.sort(byAge); raw.sets.sort(byAge);
    raw.locations.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    var data = Store.normalize(raw);
    // A location one person deleted while another was putting something there.
    var known = {};
    data.locations.forEach(function (l) { known[l.id] = true; });
    data.holdings.concat(data.sets).forEach(function (r) { if (!known[r.locationID]) r.locationID = null; });
    return data;
  }

  // News that was already on its way when something was saved here doesn't have that save in it yet,
  // and would show the old count for a moment. So it waits until Firestore has taken the save in.
  function hold() { return settling > 0 || api.state === "joining"; }
  function settle() {
    settling++;
    var done = function () {
      // A moment later, because Firestore hands over its news just after answering.
      setTimeout(function () { settling--; catchUp(); }, 10);
    };
    // Firestore works in order: this is answered after the save before it (offline too).
    shards().doc("00").get({ source: "cache" }).then(done, done);
  }
  function catchUp() {
    if (hold() || !waiting || !user) return;
    var snap = waiting;
    waiting = null;
    onSnapshot(snap);
  }

  function onSnapshot(snap) {
    if (hold()) { waiting = snap; return; }
    var fromServer = !snap.metadata.fromCache;
    // This browser's saved copy is only good enough if it was once complete, for this person.
    if (!serverSeen && !fromServer && Store.getSetting("sharedSynced", "") !== user.uid) return;
    var data = readSnapshot(snap), recs = records(data);
    var known = records(Store.data);
    var differs = Object.keys(changes(known, recs)).length > 0;
    shared = recs;
    if (fromServer) { serverSeen = true; Store.setSetting("sharedSynced", user.uid); }
    var sync = snap.metadata.hasPendingWrites ? (fromServer || navigator.onLine ? "saving" : "offline") : fromServer ? "saved" : "offline";

    if (api.state !== "ready") {
      // Parts from before sharing are only looked at next to the server's answer, never a saved copy.
      var local = Store.localCopy();
      if (!isEmpty(local)) {
        if (!fromServer) return;
        Store.setShared(data);
        var plan = joinPlan(local, data);
        if (isEmpty(data)) { set({ state: "deciding", plan: plan }); join(true); return; }
        if (plan.nothingNew) { Store.setAsideLocal(); } else { set({ state: "deciding", plan: plan, slow: false }); return; }
      }
      clearTimeout(slowTimer);
      Store.setShared(data);
      set({ state: "ready", sync: sync, slow: false, plan: null });
      return;
    }
    if (differs) Store.setShared(data);
    set({ sync: sync });
  }

  function isEmpty(d) { return !d.holdings.length && !d.locations.length && !d.sets.length; }

  function onListenError(e) {
    console.error("Shared collection", e);
    var message = e.code === "permission-denied"
      ? "Signed in as " + (user ? user.email : "?") + ", but that account isn't allowed to open the shared collection. " +
        "Check the addresses in the Firebase rules, or sign in with another account."
      : "The shared collection couldn't be opened (" + (e.code || e.message) + ").";
    auth.signOut().then(function () { set({ error: message }); });
  }

  // ---- Bringing in the parts this browser already had ----
  // merged: the shared collection with them added. The rest says what that changes.
  // The same entry in both (from the same backup) is left as it is in the shared collection.
  function joinPlan(local, base) {
    var merged = JSON.parse(JSON.stringify(base));
    var plan = { merged: merged, pieces: 0, sets: 0, locations: 0, setsInBoth: 0, different: 0, nothingNew: true };
    var locationFor = {}, setsBefore = {};
    var name = function (l) { return l.name.trim().toLowerCase(); };
    local.locations.forEach(function (l) {
      var same = merged.locations.find(function (x) { return x.id === l.id; }) ||
        merged.locations.find(function (x) { return name(x) === name(l); });
      if (!same) { same = Object.assign({}, l); merged.locations.push(same); plan.locations++; }
      locationFor[l.id] = same.id;
    });
    base.sets.forEach(function (s) { setsBefore[s.setNumber] = s; });
    local.sets.forEach(function (s) {
      if (setsBefore[s.setNumber]) {
        if (setsBefore[s.setNumber].id !== s.id) plan.setsInBoth++;
        return;
      }
      merged.sets.push(Object.assign({}, s, { locationID: locationFor[s.locationID] || null }));
      plan.sets++;
    });
    var byID = {}, loose = {};
    var looseKey = function (h) { return h.locationID + "|" + Store.groupKey(h); };
    merged.holdings.forEach(function (h) {
      byID[h.id] = h;
      if (h.source === "loose") loose[looseKey(h)] = h;
    });
    local.holdings.forEach(function (h) {
      if (byID[h.id]) { if (byID[h.id].quantity !== h.quantity) plan.different++; return; }
      if (h.source !== "loose" && setsBefore[h.source]) return;
      var add = Object.assign({}, h, { locationID: locationFor[h.locationID] || null });
      var same = add.source === "loose" ? loose[looseKey(add)] : null;
      if (same) {
        same.quantity += add.quantity;
        same.isEstimate = same.isEstimate || add.isEstimate;
        if (add.notes && same.notes.indexOf(add.notes) < 0) same.notes = same.notes ? same.notes + "\n" + add.notes : add.notes;
      } else {
        merged.holdings.push(add);
        if (add.source === "loose") loose[looseKey(add)] = add;
      }
      plan.pieces += add.quantity;
    });
    plan.nothingNew = !Object.keys(changes(records(base), records(merged))).length && !plan.setsInBoth && !plan.different;
    return plan;
  }

  // addMine: add this browser's own parts to the shared collection. Otherwise just open the shared one.
  function join(addMine) {
    if (api.state !== "deciding") return Promise.resolve();
    var done = function () {
      Store.setAsideLocal();
      clearTimeout(slowTimer);
      set({ state: "ready", sync: "saved", slow: false, plan: null });
      catchUp();
    };
    if (!addMine) { done(); return Promise.resolve(); }
    set({ state: "joining" });
    var plan = joinPlan(Store.localCopy(), Store.data);
    lastWrite = Promise.resolve();
    Store.replaceAll(plan.merged);
    // Only once the server has them is this browser's own copy put aside.
    return lastWrite.then(function () {
      done();
      if (Store.onError) Store.onError("This browser's parts are now in the shared collection.");
    }, function (e) { onListenError(e); });
  }

  // ---- Signing in ----
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src; s.onload = resolve;
      s.onerror = function () { reject(new Error("Couldn't load " + src)); };
      document.head.appendChild(s);
    });
  }

  function open(u) {
    user = u;
    serverSeen = false;
    waiting = null;
    shared = {};
    Store.setSetting("sharedSignedIn", true);
    Store.useShared(saveShared);
    set({ state: "loading", email: u.email || "", error: "", slow: false });
    clearTimeout(slowTimer);
    slowTimer = setTimeout(function () { if (api.state === "loading") set({ slow: true }); }, 12000);
    unsubscribe = shards().onSnapshot({ includeMetadataChanges: true }, onSnapshot, onListenError);
  }

  function close() {
    clearTimeout(slowTimer);
    if (unsubscribe) unsubscribe();
    unsubscribe = null; user = null; shared = null; waiting = null;
    Store.setSetting("sharedSignedIn", false);
    Store.leaveShared();
    set({ state: "signedOut", email: "", sync: "", plan: null, slow: false });
  }

  async function start() {
    // Google sign-in needs a web address, so a copy opened from disk stays on its own.
    if (!config || !/^https?:$/.test(location.protocol)) return;
    if (Store.getSetting("sharedSignedIn", false)) {
      Store.useShared(function () {}); // the shared collection is on its way; don't show the browser's own
      set({ state: "loading" });
    } else {
      set({ state: "signedOut" });
    }
    try {
      for (var i = 0; i < SDK.length; i++) await loadScript(SDK[i]);
      firebase.initializeApp(config);
      auth = firebase.auth();
      db = firebase.firestore();
      if (window.FIREBASE_TEST) window.FIREBASE_TEST(auth, db);
      // Keeps a copy in this browser, so the app opens offline and unsent changes aren't lost.
      await db.enablePersistence({ synchronizeTabs: true }).catch(function (e) { console.warn("No offline copy", e.code); });
      auth.onAuthStateChanged(function (u) {
        if (u && user && u.uid === user.uid) return;
        if (user || !u) close();
        if (u) open(u);
      });
    } catch (e) {
      console.error(e);
      if (api.state === "loading") set({ slow: true });
      else set({ error: "Sharing couldn't start: " + e.message + ". Reload the page to try again." });
    }
  }

  function signIn() {
    if (!auth) { set({ error: "Still getting ready. Try again in a few seconds." }); return Promise.resolve(); }
    set({ error: "" });
    var provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    return auth.signInWithPopup(provider).catch(function (e) {
      if (e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request") return;
      console.error(e);
      set({ error: {
        "auth/popup-blocked": "The browser blocked the sign-in window. Allow pop-ups for this site and try again.",
        "auth/network-request-failed": "Couldn't reach Google sign-in. This network may be blocking it.",
        "auth/unauthorized-domain": "Firebase doesn't allow sign-in from " + location.hostname + " yet. Add it under Authentication › Settings › Authorized domains.",
        "auth/operation-not-allowed": "Google sign-in isn't turned on in Firebase yet (Authentication › Sign-in method)."
      }[e.code] || "Sign-in didn't work (" + (e.code || e.message) + ")." });
    });
  }

  function signOut() { return auth ? auth.signOut() : Promise.resolve(); }

  return api;
})();
