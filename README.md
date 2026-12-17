# Brick Catalog

An iPad app for cataloging a family LEGO collection: parts, colors, quantities, and which bin they're in. Later it will add whole sets by number and show "what can I build" from the parts you own.

Built entirely on iPad with [Swift Playgrounds](https://apps.apple.com/app/id908519492), using SwiftUI and SwiftData. No Mac needed.

## Open it on the iPad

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
3. In the app, open **Settings** in the sidebar, paste the key, and tap **Check key**.

The key is stored only on the iPad, not in this repo.

## Milestones

1. **Skeleton**: parts list, add a part by hand, storage locations.
2. **Sets** (this version): add a set by number, importing its full inventory from Rebrickable.
3. Search the Rebrickable catalog, use a color grid, and record rough bin estimates.
4. Identify a part from a photo with Brickognize.
5. CSV import and export, plus a backup file.
6. "What can I build": percentage owned and missing parts for any set.

## Data

Part numbers and colors follow [Rebrickable](https://rebrickable.com). LEGO® is a trademark of the LEGO Group, which does not sponsor or endorse this project.
