# Kino Room 2.4 UX/UI Refresh Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Make Continue Watching a first-class destination, improve film context and player-state clarity, and remove mobile feedback obstruction without changing stored data or permissions.

**Architecture:** Keep the existing content-script UI, modal library, local storage keys and player bridge. Add presentation-only views over the existing history/saved records; update the popup to use the same three destinations. Add small metadata and notification helpers in the existing content script rather than introducing a framework.

**Tech Stack:** Manifest V3, vanilla JavaScript, CSS, Node.js, Playwright, Python packaging script.

**Spec:** docs/superpowers/specs/2026-12-13-kino-room-ux-2.4.md

## Global Constraints

- Preserve the current kr-history-v2 and kr-saved-v2 storage schemas.
- Do not add browser permissions, accounts, telemetry, cloud sync or remote services.
- Do not change provider URLs, DRM behavior or cross-origin player boundaries.
- Preserve the player iframe while opening/closing the library.
- Keep minimum primary touch targets at 44 px and respect prefers-reduced-motion.
- Keep all library and playback records local to the browser.

## Review Focus

- Empty history, empty Continue and empty Watch Later views must have distinct, useful copy.
- Completed records must never appear in Continue, even when they retain stale position values.
- A record with a position but no duration must still be discoverable without inventing a percentage.
- Late title/year changes must not overwrite progress, seenAt, addedAt or manual completion.
- An unsupported/advertisement-occupied source must not be presented as a successful playback state.

---

### Task 1: Continue Watching navigation and library

**Files:**
- Modify: cinema.js
- Modify: cinema.css
- Modify: tests/test-extension.js

**Interfaces:**
- libraryRoute() recognizes #kr-continue, #kr-history and #kr-saved.
- setLibraryView(view) accepts continue, history or saved.
- renderLibrary(force) derives Continue from unfinished records with position > 0; History remains the full filtered collection.

- [x] **Step 1: Add failing integration assertions**
  - Top navigation exposes data-action="continue" and a count.
  - #kr-continue contains unfinished records only and labels their saved time.
  - #kr-history still contains completed and unfinished records.
  - Back, Forward and Escape still close the modal without replacing the player iframe.
- [x] **Step 2: Run node tests/test-extension.js and verify the new assertions fail because the Continue view is absent.**
- [x] **Step 3: Implement the three-view library in cinema.js and style the tab/Continue cards in cinema.css.**
- [x] **Step 4: Re-run node tests/test-extension.js; expect Continue, History, Watch Later and navigation assertions to pass.**

### Task 2: Popup parity and resume clarity

**Files:**
- Modify: popup.html
- Modify: popup.js
- Modify: popup.css
- Modify: tests/test-extension.js

**Interfaces:**
- Popup views are continue, history and saved.
- continue-count, history-count and saved-count display independent counts.
- Unfinished popup entries use a clear “Continue from …” label and progress bar.

- [x] **Step 1: Add failing popup assertions for three tabs, Continue filtering, independent counts and completed-history visibility.**
- [x] **Step 2: Run node tests/test-extension.js; verify the new popup assertions fail.**
- [x] **Step 3: Implement popup filtering, labels, accessible tab state and responsive spacing.**
- [x] **Step 4: Re-run node tests/test-extension.js; expect all popup assertions to pass.**

### Task 3: Film identity and player-state copy

**Files:**
- Modify: cinema.js
- Modify: cinema.css
- Modify: tests/test-extension.js

**Interfaces:**
- parsePageTitle() returns a best-effort title/year from the current document title.
- renderFilmMeta() hides unavailable metadata and keeps separators correct.
- syncFilmHeader() updates title, poster fallback and missing year without modifying playback fields.
- sourceLabel(item) returns a text-only provider label for the selected source.

- [x] **Step 1: Add failing assertions for late document-title year updates, hidden unknown metadata, title poster fallback, selected provider label and distinct external-player copy.**
- [x] **Step 2: Run node tests/test-extension.js; verify the new assertions fail.**
- [x] **Step 3: Implement title observation, metadata presentation, safe source labels and player-state wording.**
- [x] **Step 4: Re-run node tests/test-extension.js; expect all new assertions to pass.**

### Task 4: Non-obstructive feedback and visual polish

**Files:**
- Modify: cinema.js
- Modify: cinema.css
- Modify: tests/test-extension.js

- [x] **Step 1: Add a regression assertion that the watch-page toast is in normal document flow and does not overlap the next section at 390 px.**
- [x] **Step 2: Run the targeted browser test and verify the assertion fails with the current fixed-position toast.**
- [x] **Step 3: Move watch notifications beside the watch actions; refine title poster, card density, modal spacing and mobile navigation.**
- [x] **Step 4: Re-run node tests/test-extension.js and verify 320/360/390/768/1280/1920 px have no horizontal overflow or toast overlap.**
- [x] **Step 5: Add roving keyboard focus and ArrowLeft/ArrowRight/Home/End navigation to library tabs; verify the visible focus ring and selected state.**
- [x] **Step 6: Open next-franchise and recommendation cards in a separate tab so the original watch iframe is preserved; add local and live ZIP-installed assertions.**

### Task 5: Release and documentation

**Files:**
- Modify: manifest.json
- Modify: package.json
- Modify: README.md
- Modify: tools/package.py
- Create: docs/ux-audit/2.4.0 screenshots and notes
- Create: docs/validation-2.4.md

- [x] **Step 1: Update version metadata to 2.4.0 and README feature descriptions/installation notes.**
- [x] **Step 2: Run node tests/test-background.js, node tests/test-kinopoisk.js, node tests/test-extension.js, node tests/test-upgrade.js, node tests/live-smoke.js, syntax checks and python tools/package.py.**
- [x] **Step 3: Verify ZIP contents, manifest version, screenshot paths, whitespace checks and local CI-equivalent steps.**
- [ ] **Step 4: Commit and push main, create GitHub Release v2.4.0, upload KinoRoom-2.4.0.zip and verify anonymous download/hash.**

## Execution order

Tasks 1–4 are one UI subsystem and should be implemented in order with the same integration suite. Task 5 begins only after the UI and regressions are green.

The user explicitly authorized publication of the finished 2.4.0 update to the public repository and GitHub Release.
