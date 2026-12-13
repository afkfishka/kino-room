# Kino Room 2.4 — UX/UI refresh

## Product and intended outcome

Kino Room is a Chromium/Brave Manifest V3 extension that reshapes supported KinoKino film pages and connects them to Kinopoisk. The primary user job is to start or resume a film with as little friction as possible, then return to it later without losing progress.

The 2.4 update should make **Continue Watching** obvious, make the player state understandable, and make the watch page feel more like a coherent cinema product while preserving the existing brand and playback architecture.

## Evidence from the 2.3 audit

- Live Kinopoisk handoff, KinoKino redirect, player shell, source selection, library navigation and 390 px layout were exercised.
- The library exposes History and Watch Later but no dedicated Continue view. Unfinished progress is visible only as secondary card metadata.
- A mobile toast obscures the next-section heading.
- The title header has no poster and displays generic metadata when year/genre are unavailable.
- Source status uses technical wording and the source button reports an index rather than the active provider label.
- Public streaming UX discussions repeatedly identify buried Continue Watching, incorrect watched state and difficult navigation as friction. Competing local-first extensions foreground resume, Watch Later and searchable history.

Full screenshots and audit notes: docs/ux-audit/2026-12-13/README.md.

## Design direction

Use an incremental, product-led refresh rather than a radical redesign:

- Keep the graphite/near-black surfaces and coral accent.
- Keep the existing 16:9 player-first layout and right recommendation rail.
- Keep the library as a modal so opening it does not destroy or reload the active player.
- Open right-rail recommendations and the next-franchise card in a new tab so the current watch tab and iframe remain intact; keep library film navigation in the current tab.
- Keep local-only history and saved items, the current storage keys, the Kinopoisk handoff and current player bridge.
- Improve information hierarchy, labels, empty states, responsive spacing and accessible semantics.

## User experience changes

### 1. Continue Watching becomes a primary destination

- Replace the top-level History shortcut with **Continue**, including the number of unfinished titles.
- The library has three views in this order: Continue, History, Watch Later.
- Continue contains only unfinished records with a saved position, ordered by most recently watched.
- Cards state “Continue from 01:38” and retain a visible progress indicator.
- History remains complete and searchable, with All / Unfinished / Watched filtering.
- Watch Later remains independent from viewing history.
- The toolbar popup mirrors the same three destinations and opens on Continue.
- Empty states explain what will appear and do not imply that the extension is broken.

### 2. Improve film identity and metadata

- Add a compact poster beside the title; use a neutral fallback when the image is unavailable.
- Hide missing year/genre instead of showing “Year unknown” or a generic “Cinema” label.
- Re-read the page title when the host changes it after the extension mounts; use a year from the page title when the catalog does not have one.
- Update the current history/saved record metadata only when it is missing, without changing its progress or timestamps.

### 3. Make player/source status understandable

- Show the active provider label in the source button, with a safe text-only DOM insertion.
- Keep technical HTML5/bridge status out of the main user-facing message where possible.
- Explain waiting, a third-party player being occupied, unsupported controls and playback failure as separate states, with the next useful action.
- Never claim playback or seeking succeeded unless the bridge reports the resulting state.

### 4. Improve feedback and responsive behavior

- Move ordinary toast messages into the watch-page flow near the action area so they do not cover recommendations or controls.
- Keep dialog notifications inside the dialog.
- Keep focus-visible states, Escape/back behavior and focus restoration.
- Give library tabs explicit tab semantics, roving `tabindex`, ArrowLeft/ArrowRight navigation and Home/End shortcuts.
- Preserve 44 px minimum touch targets and test narrow widths down to 320 px.
- Keep reduced-motion behavior.

## Non-goals and constraints

- Do not change the local storage schema or clear/migrate user data.
- Do not add permissions, accounts, telemetry, cloud sync or new remote data services.
- Do not change the Kinopoisk/KinoKino handoff or third-party source URLs.
- Do not attempt to remove ads, bypass DRM, extract streams or control cross-origin players outside the existing safe bridge.
- Do not promise episode-level progress for series; the current model remains title-level.

## Acceptance criteria

1. A user can open Continue from the top bar and popup in one action.
2. Continue shows only unfinished records with positions, newest first; History still shows all records; Watch Later remains separate.
3. Resume cards explicitly state the saved timestamp and retain progress bars.
4. Existing history and Watch Later records survive reload and a 2.3 → 2.4 update.
5. Unknown metadata is omitted; late page-title updates can populate a missing year without resetting progress.
6. Source button identifies the active source; waiting/ad/unsupported/error states use distinct actionable copy.
7. Toasts do not overlay page content.
8. No horizontal overflow at 320, 360, 390, 768, 1280 or 1920 px.
9. Browser regression tests cover Continue/History/Watch Later, popup and library keyboard navigation, focus/Escape/Back, resume and existing player continuity.
10. Next-franchise and recommendation cards open in a separate tab and preserve the original watch iframe.
11. Existing storage, Kinopoisk, live smoke and packaging tests remain green; no new permissions or external services are introduced.
