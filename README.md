# Brick Catalog

An app for cataloging a family LEGO collection: parts, colors, quantities, and which bin they're in, plus whole sets added by number. It also shows how much of a set you could build from the parts you own.

There are two versions in this repo:

- **`web/`**: a web app for Windows (or any computer). This is the one being developed first.
- **`BrickCatalog.swiftpm`**: the iPad app, built in [Swift Playgrounds](https://apps.apple.com/app/id908519492) with SwiftUI and SwiftData. Features get ported here from the web app.

Both use the same records (parts, storage locations, sets), so a backup from one can later be loaded into the other.

## Open the web app

The web app is published with GitHub Pages at **https://drfredrick73.github.io/brick-catalog/**. Open it in Edge, Chrome, or Safari (on the iPad too) and bookmark it. Every change pushed to `main` republishes it within a minute or two; refresh to get it. You can follow each publish in the repo's **Actions** tab.

One-time setup (already done if the link works): in the repo's **Settings › Pages**, set **Source** to **GitHub Actions**. Pages on a private repo needs a paid GitHub plan; otherwise the repo has to be public.

You can also run it without the internet address: open `web/index.html` from a copy of the repo.

Your collection is saved in the browser you use, separately for each device and for each address (the Pages link and a local copy don't share data). Use **Settings › Download backup** now and then: clearing browsing data erases the collection, and the backup file restores it or moves it to another browser or device.

### Online collections

Signed in with Google (**Settings › Online collections**), your collections are saved online and open on any computer. You can have several, such as one of your own and one shared with family, and choose who's in each. This uses a free [Firebase](https://firebase.google.com) project, set in `web/firebase-config.js` (`null` turns it off). Only addresses listed in the project's Firestore rules can sign in; `firestore.rules` is a template for them. The backup file works as before, one collection at a time.

## Open the iPad app

1. Install **Swift Playgrounds** and **Working Copy** from the App Store.
2. In Working Copy, sign in to GitHub and clone this repo.
3. In the Files app, open Working Copy's copy of the repo and tap **BrickCatalog.swiftpm**. It opens in Swift Playgrounds.
   - If tapping doesn't open it, copy the `BrickCatalog.swiftpm` folder to *iCloud Drive > Playgrounds* and open it from Playgrounds.
4. Tap the ▶ Run button.

To get updates later, pull in Working Copy and reopen the project.

## Rebrickable API key (for adding sets)

Adding a set by number downloads its parts list from Rebrickable, which needs a free API key:

1. Make an account at [rebrickable.com](https://rebrickable.com).
2. Go to your account's **Settings › API** and generate a key.
3. In the app, open **Settings**, paste the key, and click **Check key**.

In the web app, the key is saved to your sign-in, or only in that browser if you aren't signed in. It's never in this repo or in backups.

## Milestones

1. **Skeleton**: parts list, add a part by hand, storage locations.
2. **Sets** (this version): add a set by number, importing its full inventory from Rebrickable.
3. Where things are: one line per part with a breakdown by bin and set, sets kept complete or in pieces, bins described in your own words; search the Rebrickable catalog by name or number and pick colors from a grid (done in the web app).
4. Identify a part from a photo with Brickognize.
5. CSV import and export, plus a backup file.
6. "What can I build": percentage owned and missing parts for any set (done in the web app, under **Can I build it?**).
7. Sets in pieces: add a set you own without knowing where its pieces are. They count as "not located" until you log them, without counting twice, and you choose which set gets found pieces first (done in the web app).
8. Moving and quick adding: move part of a count between bins or in and out of a complete set, add one part after another in the same bin, and use element numbers, which also give the color (done in the web app).
9. Build lists: parts to build with or wish for, from a set, picked one by one, or from a CSV parts file; shows what's in bins, not located, inside complete sets, and to buy (done in the web app).
10. Add many pieces at once from a CSV file, or from a photo that Claude turned into a list, with every row checked first and a way to undo a whole upload (done in the web app; reading photos is being tested).

## Data

Part numbers and colors follow [Rebrickable](https://rebrickable.com). LEGO® is a trademark of the LEGO Group, which does not sponsor or endorse this project.
