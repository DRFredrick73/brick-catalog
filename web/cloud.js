// Online collections: Google sign-in, and keeping everyone's copy the same through Firestore.
// Off until firebase-config.js has a project.
//
// Collections: catalog/<id> holds a collection's name, owner and members (email addresses); only
// members can open it (firestore.rules). "main" is the first one, from before there were several: it
// has no such document until someone sets its members, and until then everyone who can sign in can open it.
// users/<uid> holds a person's own Rebrickable key.
// presence/<uid> holds when a person last used the app. Only the app's owner can read it: the first
// address in the rules. The app isn't told who that is; it asks for the list and is refused, or not.
//
// How parts are stored: every record (part entry, location, set, part a set needs, build list, set in a list, part a list needs, upload) is one item in the map "r" of one of
// SHARDS documents, catalog/<id>/shards/00 to 63, picked by the record's id. Opening the app then
// reads at most 64 documents however many parts there are (the free plan counts documents).
//
// How changes merge: a save sends only the fields that changed. For counts, each opened page keeps its
// own running total of what it added or took away, in the record's "add" map: { quantity: { <page>: n } }.
// The count is "quantity" plus all of those. So two people can add to the same bin at once and both
// additions count, and a save that's sent twice (Firestore does that when a page closes before it hears
// back) counts once. Don't use FieldValue.increment for this: sent twice, it counts twice.
// If one person deletes an entry while another edits it, it stays deleted.
//
// The browser's own collection (from before sign-in) is never overwritten here: joinPlan says what
// adding it would do, and afterwards Store.setAsideLocal keeps a copy.

var Cloud = (function () {
  var SHARDS = 64;
  var COUNTS = { quantity: true, copies: true, lost: true };
  // A page still open on an older version ignores kinds it doesn't know, and leaves them alone.
  var KINDS = { h: "holdings", l: "locations", s: "sets", n: "needs", b: "lists", c: "listSets", w: "wants", u: "uploads" };
  var SDK = ["vendor/firebase-app-compat.js", "vendor/firebase-auth-compat.js", "vendor/firebase-firestore-compat.js"];

  var config = typeof FIREBASE_CONFIG === "undefined" ? null : FIREBASE_CONFIG;
  var auth = null, db = null, user = null, slowTimer = null;
  var MAIN = "main", MAIN_NAME = "Shared collection";
  var stopPerson = [];     // listeners for this person: their collections and their key
  var stopParts = null;    // listener for the open collection's parts
  var confirmed = false;   // has the server said which collections this person has?
  var refused = "";        // a collection the server wouldn't open
  var shared = null;       // what the cloud has, as records by key; saves are compared with this
  var PAGE = "p" + Math.random().toString(36).slice(2, 10); // this opened page, for its running totals
  var added = {};          // this page's running totals, by record key: { quantity: n, copies: n }
  var belowZero = {};      // counts that two people took below zero between them, by record key
  var leftover = {};       // keys of deleted entries that someone's late edit left a trace of
  var serverSeen = false;  // has the server (not just this browser's cache) answered yet?
  var lastSnap = null;     // the latest news about the open collection
  var waiting = null;      // the latest news that arrived while it had to wait (see hold)
  var settling = 0;        // saves that Firestore hasn't taken in yet
  var lastWrite = Promise.resolve();
  var listeners = [];

  var api = {
    // off: not set up. signedOut. loading: signed in, waiting for the collection.
    // none: this person isn't in any collection yet.
    // deciding: this browser has its own parts too. joining: uploading them. ready.
    state: "off",
    sync: "",      // when ready: saved, saving, or offline
    slow: false,   // loading is taking suspiciously long
    email: "",
    error: "",
    plan: null,    // when deciding: what adding this browser's parts would do
    projects: [],  // this person's collections: { id, name, owner, members }; members is null when open to everyone
    project: "",   // the open one's id
    keyVersion: 0, // goes up when the Rebrickable key arrives from this person's account
    people: null,  // for the app's owner: everyone who has used the app, { email, seen (ms) }, latest first
    oldRules: false, // the Firebase console still has the rules from before there were several collections
    get current() { return find(api.project) || { id: api.project, name: MAIN_NAME, owner: "", members: null }; },
    get active() { return api.state === "ready"; },
    get blocking() { return api.state === "none" || api.state === "loading" || api.state === "deciding" || api.state === "joining"; },
    onChange: function (f) { listeners.push(f); },
    start: start, signIn: signIn, signOut: signOut, join: join,
    open: openProject, peek: peek, create: createProject, update: updateProject, leave: leaveProject, remove: removeProject,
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

  // Turns changes into what's written: like changes(), but with counts as this page's running totals.
  // Plain data, so it can be noted down first; writing it twice does no harm.
  function toItems(diff) {
    var items = {};
    Object.keys(diff).forEach(function (key) {
      var item = diff[key];
      if (item === null) { delete added[key]; items[key] = null; return; }
      var value = items[key] = {};
      if (item.id) { // a new record
        delete added[key];
        if (leftover[key]) value.add = null; // cleared
        delete leftover[key];
      }
      Object.keys(item).forEach(function (f) {
        var v = item[f];
        if (!v || typeof v !== "object") { value[f] = v; return; }
        var mine = added[key] || (added[key] = {});
        mine[f] = (mine[f] || 0) + v.add - (belowZero[key] || 0);
        value.add = value.add || {};
        value.add[f] = {};
        value.add[f][PAGE] = mine[f];
      });
      delete belowZero[key];
    });
    return items;
  }

  function write(items) {
    var gone = firebase.firestore.FieldValue.delete();
    var byShard = {};
    Object.keys(items).forEach(function (key) {
      var item = items[key], s = shardOf(key);
      var group = byShard[s] || (byShard[s] = { r: {}, size: 0 });
      group.r[key] = item === null ? gone : item.add === null ? Object.assign({}, item, { add: gone }) : item;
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

  // Firestore needs a moment to store a save, and a page closed before that would lose it. So each
  // save is first noted in localStorage, which is instant, and crossed off once Firestore has it.
  // Notes left by a closed page are sent when the collection is next opened.
  var NOTE = "brickcatalog.unsent.", noteCount = 0;
  var TAB = sessionValue("brickcatalog.tab"); // stays the same when this tab is reloaded
  function sessionValue(name) {
    try {
      var v = sessionStorage.getItem(name) || Math.random().toString(36).slice(2);
      sessionStorage.setItem(name, v);
      return v;
    } catch (e) { return PAGE; }
  }
  function note(items) {
    var key = NOTE + Date.now() + "." + PAGE + "." + String(noteCount++).padStart(6, "0");
    try {
      localStorage.setItem(key, JSON.stringify({ place: user.uid + "/" + api.project, page: PAGE, tab: TAB, at: Date.now(), items: items }));
    } catch (e) { return ""; } // no room: Firestore still gets it, just not instantly
    return key;
  }
  function sendNotes() {
    var place = user.uid + "/" + api.project, later = false;
    Object.keys(localStorage).filter(function (k) { return k.indexOf(NOTE) === 0; }).sort().forEach(function (key) {
      var n = null;
      try { n = JSON.parse(localStorage.getItem(key)); } catch (e) { /* unreadable */ }
      if (!n) { localStorage.removeItem(key); return; }
      if (n.place !== place || n.page === PAGE) return;
      // A fresh note from another tab: that tab is probably open and about to cross it off itself.
      if (n.tab !== TAB && Date.now() - n.at < 10000) { later = true; return; }
      write(n.items).catch(function (e) { console.error("Couldn't send an earlier change", e); });
      settle(key);
    });
    if (later) setTimeout(function () { if (user && user.uid + "/" + api.project === place) sendNotes(); }, 11000);
  }

  function shards() { return db.collection("catalog").doc(api.project).collection("shards"); }

  // Called by Store on every save while the shared collection is open.
  function saveShared(data) {
    var now = records(Store.normalize(data)); // every field filled in; Firestore refuses undefined
    var diff = changes(shared, now);
    if (!Object.keys(diff).length) return;
    var items = toItems(diff), noted = note(items);
    lastWrite = write(items);
    shared = now;
    settle(noted);
    if (api.state === "ready") set({ sync: navigator.onLine ? "saving" : "offline" });
    lastWrite.catch(function (e) {
      console.error("Couldn't save to the shared collection", e);
      if (Store.onError) Store.onError("That change couldn't be saved to the shared collection (" + (e.code || e.message) + ").");
    });
  }

  // ---- Reading ----
  function readSnapshot(snap) {
    belowZero = {}; leftover = {}; added = {};
    return parse(snap, belowZero, leftover, added);
  }
  // What's in another of this person's collections, without opening it.
  function peek(id) {
    return db.collection("catalog").doc(id).collection("shards").get().then(function (snap) {
      if (snap.empty && snap.metadata.fromCache) throw new Error("offline, and never opened here"); // not the same as having nothing
      return parse(snap, {}, {}, {});
    });
  }
  function parse(snap, belowZero, leftover, added) {
    var raw = {};
    Object.keys(KINDS).forEach(function (k) { raw[KINDS[k]] = []; });
    snap.forEach(function (doc) {
      var r = doc.data().r || {};
      Object.keys(r).forEach(function (key) {
        var kind = KINDS[key[0]], rec = r[key];
        // Leftovers of an entry that one person deleted while another edited it.
        if (!kind || !rec || !rec.id || (!rec.partNumber && !rec.name && !rec.setNumber)) { leftover[key] = true; return; }
        rec = Object.assign({}, rec);
        Object.keys(rec.add || {}).forEach(function (f) {
          Object.keys(rec.add[f]).forEach(function (page) {
            rec[f] = (rec[f] || 0) + rec.add[f][page];
            if (page === PAGE) (added[key] || (added[key] = {}))[f] = rec.add[f][page];
          });
        });
        if (rec.quantity < 0) belowZero[key] = rec.quantity;
        raw[kind].push(rec);
      });
    });
    var byAge = function (a, b) {
      return a.addedAt < b.addedAt ? -1 : a.addedAt > b.addedAt ? 1 : a.id < b.id ? -1 : 1;
    };
    raw.holdings.sort(byAge); raw.sets.sort(byAge); raw.lists.sort(byAge);
    raw.needs.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
    raw.wants.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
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
  function settle(noted) {
    settling++;
    var done = function () {
      if (noted) localStorage.removeItem(noted);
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
    var synced = Store.getSetting("synced", {}), place = user.uid + "/" + api.project;
    if (!serverSeen && !fromServer && !synced[place]) return;
    var data = readSnapshot(snap), recs = records(data);
    var known = records(Store.data);
    var differs = Object.keys(changes(known, recs)).length > 0;
    shared = recs;
    if (fromServer) { serverSeen = true; if (!synced[place]) { synced[place] = true; Store.setSetting("synced", synced); } }
    var sync = snap.metadata.hasPendingWrites ? (fromServer || navigator.onLine ? "saving" : "offline") : fromServer ? "saved" : "offline";

    if (api.state !== "ready") {
      // Parts from before sharing are only looked at next to the server's answer, never a saved copy.
      var local = Store.localCopy();
      if (!isEmpty(local)) {
        if (!fromServer || !confirmed) return;
        Store.setShared(data);
        var plan = joinPlan(local, data);
        // Nothing to ask when there's only one place they could go.
        if (isEmpty(data) && api.projects.length === 1) { set({ state: "deciding", plan: plan }); join(true); return; }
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

  function isEmpty(d) { return !d.holdings.length && !d.locations.length && !d.sets.length && !d.lists.length; }

  function onListenError(e) {
    console.error("Online collections", e);
    var message = e.code === "permission-denied"
      ? "Signed in as " + (user ? user.email : "?") + ", but that account isn't allowed to use the app's online collections. " +
        "Check the addresses in the Firebase rules, or sign in with another account."
      : "The collection couldn't be opened (" + (e.code || e.message) + ").";
    auth.signOut().then(function () { set({ error: message }); });
  }

  // ---- Collections ----
  function find(id) { return api.projects.find(function (p) { return p.id === id; }) || null; }
  function projectDoc(id) { return db.collection("catalog").doc(id); }

  function watchProjects() {
    var mine = null, main; // main: undefined until the server has answered
    var update = function () {
      if (!mine || main === undefined) return;
      var list = mine.slice();
      if (main && !list.some(function (p) { return p.id === MAIN; })) list.push(main);
      list.sort(function (a, b) { return a.id === MAIN ? -1 : b.id === MAIN ? 1 : a.name.localeCompare(b.name); });
      gotProjects(list);
    };
    var read = function (doc) {
      var d = doc.data();
      return { id: doc.id, name: String(d.name || "Collection"), owner: String(d.owner || ""), members: d.members || [] };
    };
    var live = { includeMetadataChanges: true };
    stopPerson.push(db.collection("catalog").where("members", "array-contains", user.email).onSnapshot(live, function (snap) {
      if (snap.metadata.fromCache) return;
      mine = snap.docs.map(read);
      update();
    }, onListenError));
    stopPerson.push(projectDoc(MAIN).onSnapshot(live, function (doc) {
      if (doc.metadata.fromCache) return;
      main = !doc.exists ? { id: MAIN, name: MAIN_NAME, owner: "", members: null }
        : (doc.data().members || []).indexOf(user.email) >= 0 ? read(doc) : null;
      update();
    }, function () { main = null; update(); })); // it has members, and this person isn't one
  }

  function gotProjects(list) {
    confirmed = true;
    var before = find(api.project);
    if (JSON.stringify(list) !== JSON.stringify(api.projects)) set({ projects: list });
    rememberProjects();
    if (api.state === "joining") return;
    if (find(api.project) && refused !== api.project) {
      if (waiting === null && lastSnap && api.state === "loading") onSnapshot(lastSnap); // it was waiting for this answer
      return;
    }
    if (before && !find(api.project)) say("You're no longer in “" + before.name + "”.");
    openFirst();
  }
  function rememberProjects() { Store.setSetting("projects", { uid: user.uid, list: api.projects }); }

  function openFirst() {
    var last = Store.getSetting("project", {})[user.uid];
    var next = find(last) || api.projects[0];
    if (next) { openProject(next.id); return; }
    stopReading();
    Store.useShared(function () {});
    Store.setShared(Store.normalize({}));
    set({ state: "none", project: "", sync: "", plan: null, slow: false });
  }

  function stopReading() {
    clearTimeout(slowTimer);
    if (stopParts) stopParts();
    stopParts = null; waiting = null; lastSnap = null; serverSeen = false; refused = "";
    shared = {}; belowZero = {}; leftover = {}; added = {};
  }

  function openProject(id) {
    if (!user || api.state === "joining" || (id === api.project && stopParts)) return;
    stopReading();
    Store.useShared(saveShared);
    set({ state: "loading", project: id, sync: "", plan: null, slow: false, error: "" });
    var last = Store.getSetting("project", {});
    last[user.uid] = id;
    Store.setSetting("project", last);
    slowTimer = setTimeout(function () { if (api.state === "loading") set({ slow: true }); }, 12000);
    sendNotes();
    stopParts = shards().onSnapshot({ includeMetadataChanges: true }, function (snap) { lastSnap = snap; onSnapshot(snap); }, function (e) {
      stopParts = null;
      if (e.code !== "permission-denied") { onListenError(e); return; }
      // Taken off this collection. The list of collections says what's left, or that nothing is allowed.
      refused = id;
      if (!confirmed) { set({ state: "loading" }); return; }
      var name = api.current.name;
      set({ projects: api.projects.filter(function (p) { return p.id !== id; }) });
      say("You're no longer in “" + name + "”.");
      openFirst();
    });
  }

  function say(message) { if (Store.onError) Store.onError(message); }

  // These need the server's answer, so they don't work offline.
  function online() {
    return navigator.onLine ? Promise.resolve() : Promise.reject(new Error("This needs an internet connection."));
  }
  function createProject(name) {
    var ref = db.collection("catalog").doc();
    var p = { name: name, owner: user.email, members: [user.email] };
    return online().then(function () { return ref.set(p); }).then(function () {
      if (!find(ref.id)) set({ projects: api.projects.concat(Object.assign({ id: ref.id }, p)) });
      rememberProjects();
      openProject(ref.id);
    });
  }
  // fields: { name, members }. Setting them on the first collection makes this person its owner.
  function updateProject(id, fields) {
    var p = find(id);
    return online().then(function () {
      return p.members ? projectDoc(id).update(fields)
        : projectDoc(id).set(Object.assign({ name: p.name, owner: user.email, members: [user.email] }, fields));
    });
  }
  function leaveProject(id) {
    return online().then(function () {
      return projectDoc(id).update({ members: firebase.firestore.FieldValue.arrayRemove(user.email) });
    });
  }
  function removeProject(id) {
    return online().then(function () {
      var batch = db.batch();
      for (var i = 0; i < SHARDS; i++) batch.delete(projectDoc(id).collection("shards").doc(String(i).padStart(2, "0")));
      batch.delete(projectDoc(id));
      return batch.commit();
    });
  }

  // ---- Each person's Rebrickable key ----
  function watchKey() {
    var ref = db.collection("users").doc(user.uid), current = null;
    var save = function (key) { current = key; return ref.set({ apiKey: key }, { merge: true }); };
    var use = function (key) {
      if (key === current) return;
      current = key;
      Store.useAccountKey(key, function (k) {
        save(k).catch(function (e) { say("The key couldn't be saved to your account (" + (e.code || e.message) + ")."); });
      });
      set({ keyVersion: api.keyVersion + 1 });
    };
    stopPerson.push(ref.onSnapshot({ includeMetadataChanges: true }, function (doc) {
      set({ oldRules: false });
      if (doc.metadata.hasPendingWrites || (doc.metadata.fromCache && !doc.exists)) return;
      var inBrowser = Store.browserKey();
      if (!doc.exists && inBrowser) {
        // First sign-in with a key already typed in here: it moves to the account.
        save(inBrowser).then(function () {
          current = null;
          Store.forgetBrowserKey();
          use(inBrowser);
          say("Your Rebrickable key is now saved to your sign-in.");
        }, function (e) { console.warn("Couldn't move the key", e); });
        return;
      }
      var key = doc.exists ? String(doc.data().apiKey || "") : "";
      if (key && key === inBrowser) Store.forgetBrowserKey();
      use(key);
    }, function (e) {
      if (e.code === "permission-denied") set({ oldRules: true }); // the key stays in this browser
    }));
  }

  // ---- Who's using the app ----
  var BEAT = 2 * 60000;       // how often to say "still here"
  var IDLE = 15 * 60000;      // not a click or key for this long: not using it, even if it's open
  var lastInput = Date.now();
  ["pointerdown", "keydown", "wheel"].forEach(function (ev) {
    window.addEventListener(ev, function () { lastInput = Date.now(); }, { passive: true, capture: true });
  });

  function watchPresence() {
    var ref = db.collection("presence").doc(user.uid), email = user.email, last = 0, stopped = false;
    var beat = function () {
      var now = Date.now();
      if (stopped || document.hidden || !navigator.onLine || now - lastInput > IDLE || now - last < BEAT - 1000) return;
      last = now;
      ref.set({ email: email, seen: firebase.firestore.FieldValue.serverTimestamp() })
        .catch(function () { stopped = true; }); // the rules don't have this yet
    };
    // Opening the app, or coming back to it, counts as using it.
    var back = function () { if (!document.hidden) { lastInput = Date.now(); beat(); } };
    back();
    var timer = setInterval(beat, 20000);
    document.addEventListener("visibilitychange", back);
    stopPerson.push(function () {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    });
    stopPerson.push(db.collection("presence").onSnapshot(function (snap) {
      var people = snap.docs.map(function (doc) {
        var d = doc.data({ serverTimestamps: "estimate" });
        return { email: String(d.email || "?"), seen: d.seen ? d.seen.toMillis() : 0 };
      });
      set({ people: people.sort(function (a, b) { return b.seen - a.seen; }) });
    }, function () { set({ people: null }); })); // not the app's owner
  }

  // ---- Bringing in the parts this browser already had ----
  // merged: the shared collection with them added. The rest says what that changes.
  // The same entry in both (from the same backup) is left as it is in the shared collection.
  function joinPlan(local, base) {
    var merged = JSON.parse(JSON.stringify(base));
    var plan = { merged: merged, pieces: 0, sets: 0, locations: 0, lists: 0, setsInBoth: 0, different: 0, nothingNew: true };
    var locationFor = {}, setsBefore = {}, skipped = {}, brought = {};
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
        skipped[Store.tagOf(s)] = true;
        return;
      }
      brought[s.id] = true;
      merged.sets.push(Object.assign({}, s, { locationID: locationFor[s.locationID] || null }));
      plan.sets++;
    });
    local.needs.forEach(function (n) { if (brought[n.setID]) merged.needs.push(Object.assign({}, n)); });
    local.lists.forEach(function (l) {
      if (merged.lists.some(function (x) { return x.id === l.id; })) return;
      merged.lists.push(Object.assign({}, l));
      local.listSets.forEach(function (s) { if (s.listID === l.id) merged.listSets.push(Object.assign({}, s)); });
      local.wants.forEach(function (w) { if (w.listID === l.id) merged.wants.push(Object.assign({}, w)); });
      plan.lists++;
    });
    var byID = {}, loose = {};
    var looseKey = function (h) { return h.locationID + "|" + Store.groupKey(h); };
    merged.holdings.forEach(function (h) {
      byID[h.id] = h;
      if (h.source === "loose") loose[looseKey(h)] = h;
    });
    local.holdings.forEach(function (h) {
      if (byID[h.id]) { if (byID[h.id].quantity !== h.quantity) plan.different++; return; }
      if (skipped[h.source]) return;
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
      say("This browser's parts are now in “" + api.current.name + "”.");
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
    confirmed = false;
    Store.setSetting("sharedSignedIn", true);
    var known = Store.getSetting("projects", {});
    set({ state: "loading", email: u.email || "", error: "", oldRules: false, projects: known.uid === u.uid ? known.list : [] });
    // The collections from last time open right away, offline too; the server's list follows.
    if (api.projects.length) openFirst();
    else slowTimer = setTimeout(function () { if (api.state === "loading") set({ slow: true }); }, 12000);
    watchProjects();
    watchKey();
    watchPresence();
  }

  function close() {
    stopReading();
    stopPerson.forEach(function (stop) { stop(); });
    stopPerson = []; user = null; shared = null;
    Store.setSetting("sharedSignedIn", false);
    Store.useAccountKey(null);
    Store.leaveShared();
    set({ state: "signedOut", email: "", sync: "", plan: null, slow: false, projects: [], project: "", people: null, oldRules: false });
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
