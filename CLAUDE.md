# Working notes for Claude

More than one person works on this, each with their own Claude. Before changing anything, read "Start here" in `README.md` and the newest entries in `CHANGELOG.md`.

## Change log (required)
Every change gets a detailed entry at the top of `CHANGELOG.md`, in the same commit or pull request: who, what, why, files, tests, and anything others must do. The template is at the top of that file. Never drop someone else's entry when merging. Keep `README.md` and this file up to date with the change too.

## Project
Brick Catalog: a family LEGO collection catalog. Two versions:
- `web/`: the main app for now. Plain HTML/JS/CSS, no build step, no modules (it must also work opened from disk).
  The look (chosen by the owner, Dec 2026): bins in a dark sidebar, totals and bin cards over the parts list, and the selected part's places
  docked on the right (1100px and wider; a dialog below that). The cards, totals and sidebar are the location filter.
  Bars and percents are always a share of the whole (all pieces, or all of that part), never compared with the biggest bin: the owner found that arbitrary.
  Published to https://drfredrick73.github.io/brick-catalog/ by `.github/workflows/pages.yml` on every push to `main` that touches `web/`.
- `BrickCatalog.swiftpm`: the iPad app (Swift Playgrounds, SwiftUI + SwiftData). Web features get ported here later.
  It can't be compiled in a cloud session; only Foundation-only files can be checked with the `swift` Docker image.

Both use the same records (Holding, StorageLocation, LegoSet in `Models.swift` / `web/store.js`), so backups can move between them.
Milestones are listed in README.md.

## How the owner works
- Sessions of about 1 hour.
- The owner tests on the live Pages site, on Windows (and iPad Safari).
- **Dan's sessions push tested changes straight to `main`**: no feature branches and no asking before merging. Pushing to `main` publishes the site. Pull first: a collaborator's work may have been merged.
- **Anyone else's sessions work on a branch and open a pull request** for Dan to merge, and never push to `main`. If you can't tell whose session this is, ask.
- Explain things in plain language; the owner isn't a developer.
- The owner organizes the bins themselves. Never suggest or pick a location automatically (not by Rebrickable theme or anything else); bins have a name and the owner's own "what goes in it" text.

## Data model notes
- The parts list shows one line per part and color (`Store.groupKey`); each Holding is one place: a location, or inside a complete set.
- A set is `complete` (its pieces stay with it, `Store.placeOf` says "in set") or `parted`, shown as "In pieces" (the owner has its pieces, mixed in with others).
- A set in pieces keeps its parts list as `needs` records. Logged pieces are matched with what those sets need, in the owner's set order; what's left is "not located". This is worked out each time (`tally` in `store.js`), never saved. The owner decided that pieces already in bins count toward a set added later.
  So a part's total is the larger of what's logged and what sets in pieces need, plus what's in complete sets. `web/test/pieces.js` checks that, with the example from the plan.
- A build list (`lists`, its parts in `wants`) is something to build or wish for; nothing on it counts as owned. What it has and what's left to buy is worked out each time (`Store.matchStock`), in this order: bins, not located, and complete sets only when the list says so. Lists don't hold pieces back; `Store.sharedParts` finds where two count on the same ones.
  The sets added to a list are remembered in `listSets`, to show them (names, collage) and to take them off again; their parts are pooled in `wants`. `parts` in a ListSet is what one copy added.
  A list's picture (`cover` in `app.js`) is the one chosen (`picture`), or up to nine of its sets, or without sets a pile of its pieces. An uploaded one is shrunk and saved inside the record: keep it small.
  A list can also look in the owner's other online collections: `Cloud.peek` reads one without opening it. That's 64 reads each time, so `peeks` in `app.js` keeps it for 2 minutes.
- To count or list what's owned, use `Store.entries()`, not `Store.data.holdings`: it includes the "not located" pieces.
- "Not located" is one thing: pieces that sets in pieces still miss, and loose pieces logged without a location. Neither counts as found for a set, and the two are never added up twice (`compute`, `takeNowhere` in `store.js`).
- Adding or moving parts to a bin that already has that part and color adds to that entry (`Store.addLoose`, `Store.movePieces`).
- Add part (`addPart` in `app.js`) follows the owner's wireframe (Dec 2026): one field after another (Element ID, color, quantity, location). The first takes a number or words like "red 2x2 brick"; a color that's typed is filled in, and only parts in that color are suggested. Rebrickable's own search matches loose words in part-number order, so `rankParts` and `sizeFits` in `rebrickable.js` put the plain part first and leave other sizes out; `everyday()` in `web/test/search.js` imitates that search. Suggestions and colors are drop-downs over the form (`.float`, `placeFloats`), closed once one is chosen. Colors are limited to the ones the part comes in. Quantities are exact: no estimates (old records may still have `isEstimate`).
  Unticked "Location known" saves as not located, and so does what's left over when pieces are split over locations.
- "Batch" in Add part takes a CSV file and shows every row to check before adding (`reviewUpload`). A row with a mistake is never added until it's fixed. Its Name column is compared with what the part number really is. `docs/photo-instructions.md` is what to give Claude with a photo to get such a file.
  Each upload is remembered in `uploads` (which entries got how many), only so it can be undone (`Store.undoUpload`); the last 30 are kept.
- "Save and add another" keeps the location the owner chose; a fresh Add part starts with none.

## Sharing (Google sign-in, Firebase)
- `web/cloud.js` syncs through Firestore. The project is set in `web/firebase-config.js` (`null` turns sharing off).
- There can be several collections, each with a name, an owner and members (Gmail addresses); only members can open it. The first one (`main`) is open to everyone who can sign in until someone sets its members in the app. Before adding anyone else to the list in the rules, make sure that has been done.
- Who can sign in at all is the list in the Firebase rules (two people for now). Each person's Rebrickable key is in `users/<uid>`, readable only by them.
- The first address in the rules is the app's owner, who alone can see who's using the app and when they last did (`presence/<uid>`).
- The repository is public: never commit the real addresses or any collection data. The real rules are in the Firebase console; `firestore.rules` is the copy with placeholders. A change to the rules has to be pasted into the console by the owner.
- Records are packed into 64 documents (the free plan counts document reads), and saves send only changed fields. Read the notes at the top of `cloud.js` before changing how it stores things, because real data depends on it.
- `Store.normalize` also runs on shared data, so new record fields need a default there. Someone may still have the older version open.

## Before pushing web changes
- Add the `CHANGELOG.md` entry.
- Run the end-to-end test: `NODE_PATH=$(npm root -g) node web/test/e2e.js <screenshot folder>`. Every line must be `ok:`.
  Also run `web/test/search.js` the same way (the Add part form). `web/test/build.js` covers "Can I build it?", `web/test/pieces.js` sets in pieces, `web/test/moving.js` moving pieces, `web/test/lists.js` build lists, and `web/test/uploads.js` adding many pieces at once. All are independent, so run them at the same time.
  It mocks Rebrickable (the API host isn't reachable from cloud sessions), so real API behavior is confirmed by the owner.
- After changing `store.js`, `cloud.js` or `firestore.rules`, also run `web/test/cloud.js` and `web/test/collections.js` (the command is at the top of `cloud.js`). They use Firebase's local emulators, so real Google sign-in is confirmed by the owner.
- `web/test/update.js` checks that a published update arrives with an ordinary refresh. Run it after changing `index.html`'s scripts or `.github/build-site.sh`, which puts the version in their addresses.
- After pushing, check the publish run (`gh run list -R DRFredrick73/brick-catalog -L 1`) and that the site loads.
- Keep saved data loading: don't rename localStorage keys (`brickcatalog.v1`, `brickcatalog.settings`) or record fields without converting old data in `Store.normalize`.

## Rebrickable
API v3, each person's own key (saved to their sign-in, or in the browser when signed out; never in the repo or backups). About one request a second; the client retries on 429.
