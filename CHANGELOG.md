# Change log

What changed in this repository, newest first. **Every change gets an entry here, in the same commit or pull request as the change.** The rules are in [README.md](README.md#keep-a-detailed-change-log-required).

Copy this template to the top of the log, under today's date (add the date if it isn't there yet):

```
### Short title of the change
- **Who:** your name, and "with Claude" if it helped (pull request number, if there is one)
- **What:** what's different for the person using the app, and in the code if that matters
- **Why:** the reason, or who asked for it
- **Files:** the main files changed
- **Tested:** which tests were run and their result, what was tried by hand, and what wasn't tested
- **Others need to know:** changes to saved data, Firebase rules to paste, setup steps, unfinished parts; or "nothing"
```

To see the exact edits behind an entry, use its commit (the short code, such as `abaf557`): `git show abaf557`. A new entry can't name its own commit; `git log -- CHANGELOG.md` finds it.

---

## 2026-12-25

### Guide for collaborators, and this change log
- **Who:** Dan, with Claude
- **What:** README has a "Start here" section for a collaborator and their Claude: where things stand, how to work together, and the rule to keep this log. CLAUDE.md has the same rule, and now says that Dan's sessions push to `main` while anyone else opens a pull request. Milestones in the README were brought up to date. The app itself is unchanged.
- **Why:** someone else is going to help build the app, using their own Claude, which can't see earlier chats.
- **Files:** `README.md`, `CLAUDE.md`, `CHANGELOG.md`
- **Tested:** documents only, so no app tests were run.
- **Others need to know:** from here on, every change needs an entry.

---

## Before this log was kept

The entries below were put together on 2026-12-25 from the commit history, so they're shorter: they don't list test results or files. All of this work was done by Dan with Claude. `git show <commit>` has the details.

## 2026-12-24

- **App icon** for the browser tab and the iPad's home screen. `abaf557`
- **Add part, drop-downs:** part suggestions and colors open over the form instead of pushing it down. `73a61e9`
- **Add part, better search:** the plain part comes first, sizes match exactly, and the typed color is shown. `26bded4`
- **Add part, redesigned:** one step at a time, search by words such as "red 2x2 brick", pieces split over several locations, and "Batch" for a CSV file. Added `docs/photo-instructions.md`, for getting such a file from a photo with Claude. Pieces logged without a location now count as not located. `729bd7a`
- **Add many pieces at once** from a file, with every row checked first and undo for a whole upload. New saved records: `uploads`. (Pasting a list was also possible here; the redesign above replaced it.) `4e9eb22`
- **Updates arrive with an ordinary refresh,** and an open page says when there's a new version. Publishing now goes through `.github/build-site.sh`. `a08dd95`
- **Build lists, editing a set:** click its picture to edit it, with notes for each set. `273b11e`
- **Build lists, tidier page:** set menus, and everything else under Edit. `8698347`
- **Build lists, pictures:** a pile of the list's pieces, a collage of up to nine sets, or a picture of your own. `06f495e`
- **Build lists, safer adding:** confirm a set before it joins a list, and take a whole set off again. `7832510`

## 2026-12-23

- **Build lists show their sets,** with a collage. New saved records: `listSets`. `48582c9`
- **Build lists,** which double as wish lists: what you have, where it is, and what's left to buy. New saved records: `lists` and `wants`. `faf9393`
- **Moving and quick adding:** move part of a count, add one part after another, and use element numbers. `f2b9592`
- **A set's part** offers two buttons: add found pieces, or mark as lost. `5e3851d`
- **Sets in pieces:** their parts count as not located until they're found, without counting twice. New saved records: `needs`. `74fb2ba`
- **Who's using the app,** shown only to the app's owner. Also fixed: a save made just before the page closed could be lost. Changed `firestore.rules`. `ddcd89e`
- **Publishing fix:** wait for GitHub to list the upload before deploying. `e3bd828`
- **Several online collections,** each with its own members, and a Rebrickable key per person. Also fixed: a save could count twice when the page was reloaded right after it. Changed `firestore.rules`. `729aaac`
- **Shared collection turned on** by adding the Firebase project. Also fixed: a late message from the cloud could show an old count. `f5f3091`
- **Google sign-in and a shared collection** through Firebase, turned off at first. `ea51980`
- **New look made the main app:** bins in a dark sidebar, totals and bin cards on top, and a part's places docked on the right. The layout previews, comparison page and made-up collection were removed. `1c8b806`
- **Bin cards show their share of all pieces,** instead of a comparison with the fullest bin. `d8ebead`

## 2026-12-22

- **Layout previews:** a made-up collection to try them with `d6d665f`, a mix of layouts A and C `a88b697`, and a side-by-side comparison `0945d7d`. All were removed on 2026-12-23, once a look was chosen. The comparison also made open windows and tabs pick up each other's changes, which stayed.
- **"Can I build it?"** shows how much of a set you own, what's missing, and which bins to look in. `13bfe91`
- **Search Rebrickable for a part** and pick its color from a grid. `cd43e6e`

## 2026-12-21

- **Three layout previews** (removed on 2026-12-23). `6ccbfa6`
- **One line per part and color,** with a breakdown by place. Sets are kept complete or parted out, and bins have a "what goes in it" text. Older saved collections are converted. `ba223c1`

## 2026-12-17

- **CLAUDE.md added,** with working notes for Claude. `79cf334`
- **The web app is published** with GitHub Pages on every push to `main`. `738d8f7`
- **Colors:** only Rebrickable's colors are allowed `b77605b`, and parts added by hand show in their own color `cb01be5`.
- **Part details fill in** from the part number, all of a set's parts can be moved to one location, and spare parts are clearer. `feb8915`
- **First web app,** with parts, locations, sets by number, and backup. `9e3f518`
- **iPad app:** add a set by number and import its parts from Rebrickable. `ff2dd88`
- **iPad app, first version:** parts list, adding a part by hand, and storage locations. `a49f957`
