# Working notes for Claude

## Project
Brick Catalog: a family LEGO collection catalog. Two versions:
- `web/`: the main app for now. Plain HTML/JS/CSS, no build step, no modules (it must also work opened from disk).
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

## Before pushing web changes
- Run the end-to-end test: `NODE_PATH=$(npm root -g) node web/test/e2e.js <screenshot folder>`. Every line must be `ok:`.
  It mocks Rebrickable (the API host isn't reachable from cloud sessions), so real API behavior is confirmed by the owner.
- After pushing, check the publish run (`gh run list -R DRFredrick73/brick-catalog -L 1`) and that the site loads.
- Keep saved data loading: don't rename localStorage keys (`brickcatalog.v1`, `brickcatalog.settings`) or record fields without converting old data in `Store.normalize`.

## Rebrickable
API v3, key from the owner (stored only in the browser, never in the repo or backups). About one request a second; the client retries on 429.
