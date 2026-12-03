# Plan: stop UI regressions from reaching the user

Status: phases 0–2 and the CI step done (section 12); phases 3–6 open. Revised after Gemini's review (section 11), 2026-12-03.
Branch: `inventory-bulk-and-stat-picker`.

## 1. Context for the reviewer

DragonSword Awakening Companion is a desktop save editor for the game DragonSword Awakening.
Saves are SQLCipher-encrypted SQLite databases.

| Layer   | What it is                                                                                                        |
| ------- | ----------------------------------------------------------------------------------------------------------------- |
| Shell   | Tauri 2 (`apps/desktop/src-tauri`, crate `dsa-desktop`); Windows is the target platform (WebView2)                |
| Core    | Rust crate `dsa-core` (`crates/core`): opens saves, reads and edits game data, undo history; all logic lives here |
| UI      | React 19, Vite 8, Tailwind 4, shadcn components (Radix), zustand store, TypeScript 7 (`apps/desktop/src`)         |
| Bridge  | ~100 Tauri commands in `src-tauri/src/lib.rs`, mirrored by hand in `src/lib/api.ts` and `src/lib/types.ts`        |
| Tooling | pnpm, Biome, Vitest 5, mise; CI on ubuntu-latest and windows-latest (`.github/workflows/ci.yml`)                  |

What is tested today:
- 78 Rust tests: synthetic fixture saves built in code (`crates/core/tests/phase0.rs`), mutations against local real saves (`domain_mutations.rs`, `real_save.rs`, skipped when no save is present), and unit tests on game tables.
- 31 Vitest tests: number formatting, ids, icons, consistency helpers. Nothing renders a component.
- No test renders a screen, clicks anything, or checks layout.

A browser preview already exists: `pnpm preview:ui` builds `preview.html`, which runs the real UI against command answers recorded from one save by `cargo run -p dsa-core --example preview_fixture`. Read commands replay the recording. Write commands do nothing (World map edits excepted). URL parameters select the screen, hero, tab and theme.

How UI changes have been verified so far: the agent builds the Windows exe, sometimes takes a headless Chrome screenshot of the preview, and looks at it. The user then finds what was missed.

## 2. The problem

In one working session the user reported nine UI bugs, each found by eye after a change was declared done:

| #   | Bug                                                                                                     | Root-cause class             | Would have been caught by                                                         |
| --- | ------------------------------------------------------------------------------------------------------- | ---------------------------- | --------------------------------------------------------------------------------- |
| 1   | Shift-click left the clicked tile without its selection ring (focus ring overrode it)                   | State styling conflict       | Behaviour test: after Shift-click every selected tile has the selected style      |
| 2   | Add-items dialog resized as items were picked, moving its buttons                                       | Layout instability           | Stability test: dialog and button rects unchanged while picking                   |
| 3   | Skill +/− buttons jumped down when spam-clicked (cost block vanished at the cap)                        | Layout instability           | Stability test: click + to the cap, button rect unchanged                         |
| 4   | Skill levels allowed 9 when the game caps at 7                                                          | Wrong game rule (core)       | Rust test (added since)                                                           |
| 5   | Gear detail card squashed to a thin strip (flex shrink in a scrolling column)                           | Overflow / sizing            | Layout invariant: card height at least its aspect-ratio height                    |
| 6   | Card "bumped" when switching pieces (scrollbar appeared after async load)                               | Layout instability           | Stability test: card rect identical across piece switches, after loads settle     |
| 7   | Karma at level 70 with cap 20 labelled "At the level cap"                                               | Wrong copy for an edge state | Behaviour test on fixture data with an over-cap item                              |
| 8   | Costume worn by another hero shown as "Not worn"                                                        | Data-to-UI mapping           | Behaviour test: tile label and panel select agree                                 |
| 9   | Gear side panel cut off on the right (Radix ScrollArea's `display: table` grew to a long stat name)     | Overflow / sizing            | Layout invariant: nothing inside a side panel extends past its column             |
| 10  | Break through offered below the level cap (Lv. 2 / 20 could break through)                              | Wrong game rule (core + UI)  | Rust test and behaviour test: button disabled below the cap                       |
| 11  | Icons slow to appear on every screen switch (all drawn from one 4096×2944 sprite, re-decoded each time) | Performance / asset shape    | Behaviour test: no screen draws from the sheet; each icon is its own ≤128 px file |
| 12  | Quest category tabs wrap onto a second row that overlaps the search field                               | Layout (fixed-height list)   | Behaviour test at 1000 px: tabs stay inside the list, list above the search       |
| 13  | Quest names show "&amp;amp;" instead of "&"                                                             | Data (entity not decoded)    | Rust test: no XML entity in growth.json; behaviour test on the quest name         |

Every one of them is mechanical to detect.
Six of nine are layout problems that unit tests cannot see and a click-only end-to-end test also misses unless it asserts geometry.

There is also a process problem: the agent kept declaring work done on the strength of type checks and a single screenshot.

## 3. Goals and non-goals

Goals:
1. A UI change cannot be called done, and no build is handed to the user, until an automated suite that renders the real screens has passed.
2. Every bug the user reports gets a regression test before or with its fix.
3. Layout bugs (overflow, collapse, instability) are caught by generic checks that run on every screen, not only by tests written after the fact.
4. Tests run in CI on every push and locally in well under five minutes.
5. No private save data in the repository.

Non-goals:
- No rewrite of the UI or the shell. Tauri 2, React and Rust stay (see section 9).
- No pixel-perfect design review by tests; screenshots back up the geometric checks, they do not replace judgement.
- No test of the game itself.

## 4. Approach overview

Three layers, cheapest first:

| Layer           | Runs                                         | Backend                                                                 | Catches                                                               |
| --------------- | -------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------- |
| A. Screen tests | Vitest browser mode, Chromium via Playwright | Recorded fixture (read-only)                                            | Layout invariants, stability, selection, copy, visual snapshots       |
| B. Flow tests   | Same runner                                  | Real `dsa-core` over a local bridge, on a temp copy of a synthetic save | Edits round-trip: unlock, max out, equip, undo                        |
| C. App smoke    | `tauri-driver` (WebDriver) on CI             | The real app                                                            | Shell and WebView2/WebKitGTK differences, startup, every screen opens |

Why Vitest browser mode rather than standalone Playwright Test: the project already runs Vitest 5; browser mode has been stable since Vitest 4, uses Playwright underneath as the browser provider, shares config and `expect` with the existing unit tests, and has screenshot assertions. Playwright's own component testing is still experimental. Flashwright (a Playwright fork the user suggested) was considered and rejected for now: a single-maintainer fork with no releases, and it changes defaults (skips animation waits, reuses pages between tests) in ways that hide exactly the instability bugs above. It installs under the same package name, so switching later is a one-line change.

## 5. Phases

### Phase 0: definition of done (immediate, no code)

Written into a new `AGENTS.md` at the repository root (there is none yet), so every agent session follows it:
- Before saying a UI change works or building the exe: `pnpm check` and `pnpm test:ui` pass.
- A reported bug gets a failing test first, then the fix.
- A change that touches a screen runs that screen's tests and looks at its fresh screenshots; the agent reports what it looked at.
- Builds for the user are launched as one window, after closing the previous one.
- One canonical Windows build command, `pnpm desktop:win` (cargo-xwin, `--features tauri/custom-protocol`, LLVM on `PATH`), so no agent builds an exe that points at the dev server URL by mistake.
- Resource limits on the WSL machine (about 15 GiB shared with the editor): browser tests capped at two workers, heavy builds under a `systemd-run` memory limit with about four jobs.

### Phase 1: a synthetic test save

The tests need a save that exercises edge cases and contains nothing private.
- Add a generator (Rust, `crates/core/examples/test_save.rs` or a test helper) that builds a save from scratch, reusing the schema the phase-0 tests already create. It writes a plaintext database for tests and can encrypt it for the app smoke test.
- Contents chosen for coverage: every screen non-empty; items at 0, mid and max enchant; the longest stat and item names in the catalog; a karma above its level cap; a costume worn by a hero it was not made for; a hero at a breakthrough cap with skills one below it; locked items; enough tiles to scroll.
- More coverage: French as the UI language (labels run 20–40% longer than English); raw-table edge cases (a NULL cell, a REAL, a BLOB, an `ITEM_DBID` above 2^53); at least one consistency warning (for example a broken gem link) so the consistency panel and the status bar's warning state render; filters that match nothing, so every empty state renders.
- The fixture is generated, not committed: Vitest's `globalSetup` runs the `preview_fixture` example against the synthetic save and caches the result under `target/` keyed by a hash of the generator and core sources. A committed recording would go stale whenever a Rust struct changes and cause merge conflicts.
- Tests must not depend on the user's saves.
- The real-save Rust tests stay, skipped when no save is present.

### Phase 2: screen tests (layer A)

Setup:
- Add `vitest` browser mode with the Playwright provider and Chromium (exact packages and versions checked against current release notes at install time; latest stable, pinned).
- A test entry that mounts the app the way `preview.html` does (the existing `mockIPC` replay in `src/preview.ts`, factored so tests can import it with a chosen fixture and section).
- Fixed viewports: 1280×800 and 1920×1080, device scale factor 1 and 1.5 (the user's display scales). Fonts are bundled (Geist via fontsource), animations disabled in tests.
- Each screen runs in English and French.
- At most two browser workers (see Phase 0).

Generic layout checks, a helper run on every screen and every opened panel or dialog. Radix renders menus, popovers, dialogs and tooltips in portals on `document.body`, outside the screen's container, so the checks also cover every open `[data-radix-popper-content-wrapper]`, `[role="dialog"]`, `[role="alertdialog"]` and `[role="listbox"]`:
- `noHorizontalOverflow(container)`: no descendant's right edge exceeds the container's content box (catches #9).
- `noCollapsedChildren(container)`: elements with an aspect ratio or a declared minimum keep it (catches #5). It skips `sr-only` and `aria-hidden` elements, zero-size SVG definitions (such as the World map's marker filters) and closed collapsible or tab panels, to avoid false positives.
- `scrollsWhenOverflowing(scrollArea)`: a scroll area whose content is taller than it can scroll its last child into view. Radix's ScrollArea viewport is `height: 100%`, so a root with only `max-h-*` and no definite height silently stops scrolling; six such roots exist today (`raw.tsx`, `characters.tsx` twice, `world.tsx` twice, `quests-dialog.tsx`).
- `insideViewport(dialog)`: dialogs and popovers fit the window.
- `noConsoleErrors()`: `pageerror`, unhandled rejections, `console.error` and React's `console.warn` (missing keys, Radix accessibility warnings) fail the test.

Stability checks, a helper that records the bounding rects of named elements, performs actions, waits for pending commands to settle, and compares:
- Switching between tiles keeps the detail card's rect (#6).
- Spam-clicking a stepper to its cap keeps the stepper's rect (#3).
- Picking items in a dialog keeps the dialog's and its buttons' rects (#2).

Behaviour checks, per screen:
- Selection: click, Ctrl-click, Shift-click ranges; every selected tile carries the selected state, checked by attribute (`data-active`) and by computed style (#1).
- Panels agree with tiles: wearer, rider, owner, enchant, level (#8).
- Edge copy: over-cap, at-cap and below-cap labels (#7).

Visual snapshots:
- One screenshot per screen per viewport, plus each detail panel in its main states, compared to committed baselines with a small threshold.
- Baselines are made with Linux Chromium, which matches both WSL and the ubuntu-latest CI runner. Linux and Windows rasterise text differently even with the same fonts, so pixel comparisons run only on Linux; geometry and behaviour checks run everywhere.
- A failing comparison writes the diff image; CI uploads diffs as an artifact.
- Baselines are updated only deliberately (`pnpm test:ui --update`), and the agent states which baselines changed and why.

Regression tests for bugs #1–#9 land in this phase.

### Phase 3: flow tests against the real core (layer B)

The preview ignores writes, so it cannot test that "Unlock 3" adds three tiles or that Undo restores them. Re-implementing game logic in a JavaScript mock would drift from the Rust code. Instead:
- Move each command's body out of the Tauri wrappers into typed Rust functions in a small `dsa-commands` crate, each with typed argument and return structs (no `serde_json::Value` dispatcher, which would hide the types from Phase 5).
- One declarative macro lists the commands once and generates both the `#[tauri::command]` wrappers (later also `#[specta::specta]`) and the bridge's routes, so a command cannot exist in one and not the other.
- The Tauri side keeps what it has now: blocking work offloaded with `spawn_blocking`, and the lock-free `AtomicU8` session status the close guard reads.
- Add `dsa-bridge`, a small local HTTP server (dev-only binary) that opens a temp copy of the synthetic save and serves `POST /invoke/{command}` through the same functions.
- In tests, `mockIPC` forwards every command to the bridge. The UI then runs against the real core, without Tauri or a GUI toolkit (the WSL machine cannot build the Tauri crate for Linux).
- Flow tests: unlock one and many, max out a hero, enchant and reroll gear, equip and unequip, undo (the app has no redo), save and reopen, the unsaved-changes guard.

### Phase 4: real-app smoke tests (layer C)

- `tauri-driver` with WebKitWebDriver on the Linux CI runner (WebKitGTK is already installed there), run under `xvfb-run` since the runner has no display, and with `msedgedriver` on the Windows runner, matched to the exact WebView2 version installed there.
- A handful of tests: the app starts, opens the encrypted synthetic save, every sidebar section renders without an error toast, one edit and Save work, closing with unsaved changes prompts.
- Purpose: catch differences between Chromium in tests and WebView2/WebKitGTK in the app, and shell-level breakage. Not a place for detailed UI assertions.

### Phase 5: generated bindings

- `tauri-specta` (still a release candidate, around rc.26; pin the exact version) generates the TypeScript commands and types from the Rust signatures, replacing the hand-written `api.ts` and `types.ts` mirrors. A Rust change that the UI does not follow then fails to compile.
- After Phase 3. With typed command functions and the macro in place, this is mostly adding `#[specta::specta]` to the generated wrappers.

### Phase 6: server state with TanStack Query (optional, decided later)

- Data that comes from the core would move from hand-written `load…()` calls in the zustand store to TanStack Query, with invalidation after each edit. zustand would keep UI state (section, settings, selection).
- Only if stale-screen bugs keep appearing once Phases 2 and 3 guard the store. For a single-user app over one local session, the invalidation code may cost more than it saves; the decision waits for evidence.

## 6. Component policy

- The app stays entirely on Radix (`components.json` style `radix-vega`, about 25 components). shadcn now scaffolds with Base UI by default, but Radix is still supported and maintained.
- No mixing: Radix and Base UI each run their own focus trapping, dismissal and portal stacking, and a popup from one inside a dialog from the other breaks Escape, click-outside and scroll locking. If the app ever moves to Base UI, it moves in one dedicated pull request.
- The Radix ScrollArea's content wrapper is forced to `display: block` (fix for #9) so fixed-width columns cannot be widened by their content. The layout helper keeps this from regressing.
- The six `max-h-*`-only ScrollArea roots listed in Phase 2 are audited when `scrollsWhenOverflowing` lands.
- No router for now; reconsider if back/forward navigation or links into a specific item are wanted (TanStack Router).

## 7. CI

- New job step on ubuntu-latest: install Chromium for Playwright (`playwright install --with-deps chromium`), run `pnpm test:ui`, upload screenshot diffs on failure.
- Layer B starts the bridge as part of the test setup; layer C runs on both runners.
- `pnpm check` gains `test:ui` so local and CI gates match.

## 8. Risks and open questions

1. Uncommitted work (resolved): the 55 changed files are Gemini's audit pass (SQLCipher key caching, an undo panic fix, N+1 query removal, `spawn_blocking` and a lock-free close guard, store race fixes, React 19 render-phase fixes, shadcn upgrades on all screens). It lands first, on its own branch and pull request, after Gemini removes the unused `cn` package and audits its ScrollArea height caps. Two fixes for #9 sit inside that diff and go into the same pull request: the ScrollArea `display: block` change and truncated stat names in the gear roll menus.
2. Browser tests on WSL (resolved): every shared library Playwright's Chromium needs is already installed (checked with `ldconfig -p`); only GTK and WebKitGTK development headers are missing, which the browser does not need. `pnpm exec playwright install chromium` works without `sudo`, and WSL renders like the CI runner.
3. Screenshot flakiness: mitigated by bundled fonts, fixed viewports and scale factors, disabled animations, waiting for pending commands, and a tolerance threshold. Snapshot tests that flake get fixed or removed, never retried blindly.
4. Chromium versus WebView2: close but not identical; layer C exists for this. WebView2 is Chromium-based, so differences should be rare.
5. Git LFS art: tests need the game art for realistic layout; CI already checks out LFS.
6. Effort: Phases 0–2 are the bulk of the value and come first. Phase 3 is a refactor of the command layer and should be its own pull request.
7. Version claims in this plan (Vitest browser mode status, tauri-specta release, shadcn's Base UI default) come partly from third-party articles; each is checked against the official release notes when installing.

## 9. Stack assessment (why no rewrite)

- Tauri 2 with a Rust core suits encrypted SQLite saves and keeps the app small; Tauri 3 is still alpha, Electrobun is young and its benchmarks conflict, Electron would add ~150 MB and a harder SQLCipher story.
- React, Vite, Tailwind, shadcn, Biome and Vitest are current and well supported.
- The bugs came from missing tests, not from the stack.

## 10. Order of work

1. Gemini's audit pass lands as its own pull request (question 1), with green CI.
2. Phase 0, then Phase 1 and Phase 2 together, landing the nine regression tests.
3. CI step for layer A.
4. Phase 3 (one PR for the dispatcher refactor, one for the bridge and flow tests).
5. Phase 4.
6. Phase 5, then Phase 6 if still wanted.

Each step is a separate pull request with its own green CI.

## 11. Review log

Gemini reviewed the first draft. Its factual claims were checked against the repository before adopting them (no redo command exists; `components.json` is `radix-vega`; `spawn_blocking` and the `AtomicU8` status are in `lib.rs`; all 15 Chromium libraries are present; six `max-h`-only ScrollArea roots exist). Changes made:
- Component policy: stay entirely on Radix instead of adding Base UI components (section 6).
- Phase 3: typed command functions and one macro feeding Tauri, the bridge and later specta, instead of a `serde_json::Value` dispatcher; keep `spawn_blocking` and the lock-free close status; undo only.
- Phase 1: generate and cache the fixture in `globalSetup` instead of committing it; add French, raw-table edge cases, a consistency warning and empty states.
- Phase 2: scan Radix portals; add `scrollsWhenOverflowing`; scope `noCollapsedChildren`; Linux-only pixel baselines; two workers; `pageerror` and `console.warn` fail tests.
- Phase 0: one canonical Windows build command and the WSL resource limits.
- Phase 4: `xvfb-run` on Linux and a version-matched `msedgedriver` on Windows.
- Phase 6: kept optional, decided on evidence after Phases 2 and 3.
- Open questions 1 and 2 resolved (section 8).

## 12. Progress

Done on 2026-12-03:
- Phase 0: `AGENTS.md` (definition of done, regression test first, `pnpm desktop:win` as the only build for the user, resource limits, Radix only) and `scripts/build-windows.sh`.
- Phase 1: `dsa_core::testing::write_test_save` builds the synthetic save from `crates/core/tests/data/save-schema.sql` (the game's 106 tables, no rows, written by the `dump_schema` example). Rows the editor can write go through its own functions; the rest are inserted directly. Ids, stat rolls and every timestamp are fixed, and a Rust test checks two builds hold the same rows. It covers the longest stat names, a karma above its cap, a costume on the wrong hero, gear at every enchant step, a broken gem link (a consistency warning) and ids above 2^53. The recorder now also records each owned piece's stat rolls at every enchant level, so the gear panel's menus render in the preview and the tests.
- Phase 2: 53 tests in Vitest browser mode (Chromium via Playwright), about 11 s: every screen at 1280×800 and 1920×1080 and in French, each with the generic layout checks, no console errors or warnings, and a screenshot; and one regression test per reported bug.
- CI: the UI tests run on the Linux runner; `pnpm check` runs them too.

Each regression test was checked by putting its bug back and seeing it fail: #1 (focus ring over the selection ring), #2 (picked list growing), #3 (a cost line vanishing at the cap), #7 (over-cap label), #8 (wearer missing from the menu), #9 (ScrollArea's table box). #5's exact cause cannot recur since the panels moved into ScrollArea; the collapse check was proven with a fixed-height column instead. #6's cause (a scrollbar taking width) cannot recur with Radix's overlay scrollbars; its test still guards the card's size and place. #4 is covered by the Rust tests.

Found by the new tests: the add-items dialog nested a button (the Radix checkbox) inside each row's button, which is invalid HTML and made React warn; the checkbox is now drawn.

Not done yet: device scale 1.5 runs, scanning open menus on every screen (only the gear stat menu is opened today), screenshot diffs uploaded from CI (needs `actions/upload-artifact` added to `actions.lock`), and phases 3–6.
