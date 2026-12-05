# Grist Speedrun: the mouse is lava

A game to learn [Grist](https://www.getgrist.com) against the clock, played in the real Grist: [grist-static](https://github.com/gristlabs/grist-static) runs Grist and its Python formula engine entirely in the browser, with no server. Nothing is sent and nothing is saved.

The mouse works, but every click inside Grist costs 5 seconds. The keyboard is free.

Inspired by [mouse-is-lava](https://github.com/virgile-dev/mouse-is-lava), the same idea for Docs.

## What's inside

- **7 short levels**, unlocked in order (34 missions), each one shortcut or one short formula:
  - **Moving around** (6): last row, end and start of a row, first cell, search, record card;
  - **Selecting** (5): extend a range, select to the bottom, to the end of the row, everything, then clear a range;
  - **Typing** (5): replace a wrong value by typing, append with Enter, today's date, tick a checkbox, clear a cell;
  - **Rows** (5): insert below and above, duplicate, delete, fill down;
  - **Undo and switch pages** (4): undo, undo twice, redo, next page;
  - **Columns** (5): insert right and left, rename, delete, hide;
  - **First formulas** (4): `=$Prix * $Quantite`, `* 1.2`, a comparison, `.upper()`.
- **Stars** for each level: one for finishing without skipping, one for no mouse click, one for beating the target time.
- **Hints**: the fastest way, shown on demand or after 8 seconds, with the right keys for Mac or PC.
- **Random challenge**: one random mission from each level, with a 🟩 🟨 🟥 grid and a personal best.
- **Keyboard all the way**, with the same keys as mouse-is-lava: on the home screen, Enter starts the next level, 1 to 7 pick a level, A the random challenge; on the results screen, Enter goes to the next level, R replays, Escape goes back to the levels. Missions follow one another on their own.
- **French and English**: the browser's language decides, the header link changes it and remembers the choice, `?lang=fr` or `?lang=en` forces it. Grist's own interface follows the browser's language.

Each mission checks the state of the document, not the method: keyboard, menus or mouse, everything counts, only the time changes.

## Commands

```bash
npm install
npm run build        # out/site: the game plus a copy of grist-static (about 100 MB, no source maps)
npm run serve        # http://localhost:8000
npm test             # plays all 7 levels with the keyboard, in French then English (Chromium)
npx tsc -p .         # type check
```

`npm test -- --lang=fr --level=formulas --headed` plays one level in one language, in a visible browser.

`.github/workflows/pages.yml` publishes `out/site` on GitHub Pages on every push to `main` (once: Settings → Pages → Source "GitHub Actions").

## How a mission works

1. `bootstrapGrist` loads the mission's CSV into a fresh Grist in an iframe.
2. The setup is sent as ordinary Grist actions: rename the table, column labels and types, extra columns, extra tables shown on the same page.
3. The undo history is cleared, so the player cannot undo the setup. Then the optional sabotage runs (the "undo" mission), which the player *can* undo.
4. The cursor is placed, focus goes to Grist, and the timer starts.
5. After every key or click (and every 150 ms), the mission's `check` reads the document through `G` (rows, columns, visible fields, cursor, selection, filters, open record card).

A mission's `steps` are both the hint shown to the player and the solution replayed by the tests, so every hint is proven to work.

## Code layout

| File | Role |
|---|---|
| `src/levels.ts` | Levels and missions: data, setup, steps (hint and solution), check |
| `src/grist.ts` | Loads a mission into grist-static, clears undo, places the cursor, counts clicks, exposes `G` |
| `src/main.ts` | Screens, timer, penalties, stars, random challenge, keyboard navigation |
| `src/i18n.ts` | Language of the page and `t(fr, en)` |
| `src/style.css`, `src/index.html` | Page |
| `build.mjs` | esbuild bundle and copy of grist-static into `out/site` |
| `tests/play.cjs` | Keyboard playthrough of every level (Playwright) |

## Notes

- grist-static uses Grist internals (`gristDocPageModel`, `_undoStack`) that may move between versions: its version is pinned in `package.json`, and `npm test` tells you if an upgrade breaks something.
- Grist remembers the last cursor position of a document in `localStorage`, and every grist-static document shares one id: `src/grist.ts` clears it before each mission.
- Not ported yet from mouse-is-lava: the shared leaderboard (its Scaleway function and Grist document could be reused as is) and the PostHog statistics.
