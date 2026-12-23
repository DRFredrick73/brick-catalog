# Working notes for Claude

## Project
Brick Catalog: a family LEGO collection catalog. Two versions:
- `web/`: the main app for now. Plain HTML/JS/CSS, no build step, no modules (it must also work opened from disk).
  Layout previews `web/layout-a.html`, `-b`, `-c`, `-d` (+ `web/layouts.css`, `LAYOUT` in app.js) are candidates for a new look;
  same app and data. `web/compare.html` shows D, A and C side by side, on the real collection or on made-up parts (`?sample`, from `web/sample.js`; also works on each layout, like `layout-d.html?sample`).
  The owner likes A, with the overview (totals and bin cards) from C: that mix is D, waiting for their verdict.
  Bars and percents are always a share of the whole (all pieces, or all of that part), never compared with the biggest bin: the owner found that arbitrary.
  When the owner picks one, fold it into index.html/styles.css and remove the previews, compare.html, sample.js, `web/test/compare.js` and `?sample`/`?compare`.
  Published to https://drfredrick73.github.io/brick-catalog/ by `.github/workflows/pages.yml` on every push to `main` that touches `web/`.
- `BrickCatalog.swiftpm`: the iPad app (Swift Playgrounds, SwiftUI + SwiftData). Web features get ported here later.
  It can't be compiled in a cloud session; only Foundation-only files can be checked with the `swift` Docker image.

Both use the same records (Holding, StorageLocation, LegoSet in `Models.swift` / `web/store.js`), so backups can move between them.
Milestones are listed in README.md.

## How the owner works
- Sessions of about 1 hour.
- The owner tests on the live Pages site, on Windows (and iPad Safari).
- **Push tested changes straight to `main`**: no feature branches and no asking before merging. Pushing to `main` publishes the site.
- Explain things in plain language; the owner isn't a developer.
- The owner organizes the bins themselves. Never suggest or pick a location automatically (not by Rebrickable theme or anything else); bins have a name and the owner's own "what goes in it" text.

## Data model notes
- The parts list shows one line per part and color (`Store.groupKey`); each Holding is one place: a location, or inside a complete set.
- A set is `complete` (its pieces stay with it, `Store.placeOf` says "in set") or `parted` (its pieces are in bins). A part can be in both kinds of place at once.
- Adding loose parts to a bin that already has that part and color adds to that entry (`Store.addLoose`).

## Before pushing web changes
- Run the end-to-end test: `NODE_PATH=$(npm root -g) node web/test/e2e.js <screenshot folder>`. Every line must be `ok:`.
  Also run `web/test/search.js` the same way (Add part: search and color grid). `web/test/build.js` covers "Can I build it?" and `web/test/compare.js` covers compare.html. All are independent, so run them at the same time.
  It mocks Rebrickable (the API host isn't reachable from cloud sessions), so real API behavior is confirmed by the owner.
- After pushing, check the publish run (`gh run list -R DRFredrick73/brick-catalog -L 1`) and that the site loads.
- Keep saved data loading: don't rename localStorage keys (`brickcatalog.v1`, `brickcatalog.settings`) or record fields without converting old data in `Store.normalize`.

## Rebrickable
API v3, key from the owner (stored only in the browser, never in the repo or backups). About one request a second; the client retries on 429.
