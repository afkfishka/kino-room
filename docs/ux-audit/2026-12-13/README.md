# Kino Room — UX audit, 13 December 2026

Baseline: public release 2.3.0. Screenshots were captured during this audit in isolated Chromium sessions; the live flow used public film 689 and the library/popup checks used synthetic local records.

## Flow and evidence

| Step | Screenshot | Result |
|---|---|---|
| 1. Open a supported KinoKino film page from Kinopoisk | Verified by tests/live-smoke.js; Kinopoisk returned HTTP 200, the Kino Room link appeared and the redirect reached the current playback host. No separate accepted screenshot of the Kinopoisk card was captured in this run. | Good; entry worked |
| 2. Arrive at the watch page on desktop | [01-watch-desktop.png](01-watch-desktop.png) | Good layout; player is visually dominant |
| 3. Use the same page at 390 px | [02-watch-mobile.png](02-watch-mobile.png) | No horizontal overflow; actions and recommendations remain available |
| 4. Open the library with test history | [03-library-desktop.png](03-library-desktop.png) | Modal preserves the player, but the history tab does not surface unfinished titles as a distinct task |
| 5. Open the library at mobile width | [04-library-mobile.png](04-library-mobile.png) | Dialog fits the viewport; with one record most of the content area is empty |
| 6. Open the toolbar popup | [05-popup.png](05-popup.png) | Useful quick list, but only History and Watch Later are exposed; no direct Continue Watching view |
| 7. Observe the initial/blocked player state | [06-player-waiting.png](06-player-waiting.png) | Player shell and source choices are visible; the external source had not supplied playable media |

## Findings

### P1 — Make unfinished viewing a first-class destination

History is currently the primary library entry point. The user must understand the progress label and scan a mixed list to find what to continue. Add a dedicated **Continue** view with a count, sorted by most recently watched, and a clear “Continue from 01:38” label. Keep the full history and completed filter in a separate tab.

### P1 — Explain player/source state in plain language

The status “HTML5 • ожидаем видео” and generic “плеер занят” message expose implementation details rather than the next useful action. Use distinct copy for waiting, external content occupying the player, unsupported controls and actual playback failure. Show the selected provider label rather than only “Источник 1 из 3”.

### P1 — Remove transient-message obstruction on mobile

The fixed toast overlaps the next-section heading in the 390 px screenshot. Render notifications in the page flow near the watch actions, while keeping library notifications inside the dialog.

### P2 — Give the title a visual identity and use available metadata

The title area is text-only. Add a small poster beside the title. Do not display “Год неизвестен” or a generic “Кино” tag when the metadata is absent. Re-check the page title after the site finishes updating it, because a year can arrive after the extension is mounted.

### P2 — Improve library density and quick access

The dialog is functional, but sparse collections leave a large unhelpful blank area. Give empty states a clear explanation, make the search/filter controls reflect the selected view, and use a clearer action label on unfinished cards. Preserve the current modal so the embedded player continues running.

### P2 — Accessibility and responsive polish

- Keep all primary controls at least 44 px high.
- Keep keyboard focus visible and restore focus after the library closes.
- Give the library tabs proper selected/controlled semantics.
- Keep the mobile header labels short enough for 320–390 px widths.
- Test 320, 360, 390, 768, 1280 and 1920 px, not just one mobile width.

## What was observed, and what was not

- Live checks confirmed the Kinopoisk handoff, current host redirect, three source choices, library navigation, same-film return and no horizontal overflow at 390 px.
- A separate live playback attempt could not prove playback because the external player was occupied by third-party content. This does not establish that the Kino Room bridge itself failed.
- Screenshots do not prove full screen-reader accessibility, contrast compliance, keyboard operation inside a cross-origin video player, or playback reliability for every provider.
- Direct independent user feedback specifically about KinoKino was scarce. Category research used Kinopoisk reviews, streaming UX discussions and competing local-first video extensions; these are directional evidence, not KinoKino-specific defect reports.

## Research references

- Kinopoisk user reviews (playback, ads, discoverability): https://www.rustore.ru/catalog/app/ru.kinopoisk/reviews
- Streaming-app complaints about Continue Watching and watched-episode state: https://www.reddit.com/r/appletv/comments/1qtgizb/hbo_and_amazon_prime_apps_fail_on_simplest_ux/
- Continue Watching list semantics: https://www.reddit.com/r/Serializd/comments/1mid6gz
- Bynji local-first progress and searchable library benchmark: https://chromewebstore.google.com/detail/bynji/bficoegaabaomkpamgkogghmghdmhdac
- QueueDeck Watch Later and resume benchmark: https://chromewebstore.google.com/detail/queuedeck/pfbkjofaohbcfipdmkohcgpngbkfgjkk
- 2025 study of keyboard, contrast, responsive and screen-reader gaps in video platforms: https://link.springer.com/article/10.1007/s10209-025-01219-1
