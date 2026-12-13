# Kino Room 2.4.0 — UX/UI verification captures

These captures document the updated interface after the 2.4.0 refresh. The live captures use the public Kinopoisk → KinoKino flow in an isolated Chromium test profile. Responsive captures and popup states are produced by the deterministic extension test with a local video fixture.

## Captures

| File | Scenario |
|---|---|
| `01-watch-live.png` | Live KinoKino watch page with the active source selector and recommendation rail. |
| `02-library-live.png` | Live library modal with the Watch Later view and a real film poster. |
| `03-watch-320.png` | Watch page at 320 px; compact icon navigation and wrapped actions. |
| `04-watch-360.png` | Watch page at 360 px. |
| `05-watch-390.png` | Watch page at 390 px, including the film identity header and player controls. |
| `06-watch-1280.png` | Desktop/tablet watch layout at 1280 px. |
| `07-watch-1920.png` | Wide desktop layout with the recommendation rail. |
| `08-library-390.png` | Library modal at 390 px. |
| `09-popup-continue.png` | Extension popup opened on Continue. |
| `10-popup-history.png` | Popup History view. |
| `11-popup-saved.png` | Popup Watch Later view. |
| `12-watch-mobile-live.png` | Live KinoKino page at a 390 px viewport. |

## Verified behavior

- Continue, History and Watch Later are separate library views; popup offers the same three destinations.
- The player iframe remains mounted when the library opens and closes.
- The next-franchise card and recommendation cards open in a separate tab; live smoke verified that the original watch tab retains the exact same iframe element.
- Film poster fallback, missing metadata and late page-title updates are covered by regression assertions.
- Ordinary notifications remain in document flow near watch actions; the 390 px test verifies that they do not overlap the next section.
- Deterministic layout checks pass at 320, 360, 390, 768, 1280 and 1920 px with no horizontal overflow.
- Narrow-screen navigation hides visual labels but retains explicit accessible names.
- Library tabs use roving keyboard focus: Tab enters the active tab, Left/Right move between tabs, Home/End jump to the first/last tab, and the focus ring remains visible.

## Live-site caveats

The live smoke run confirmed the Kinopoisk handoff, the KinoKino redirect, three source choices and library return without replacing the player iframe. At a 390 px live viewport, the document reports a 391 px scroll width, but no individual page element extends beyond the viewport by more than the one-pixel rounding boundary. The deterministic layout fixture reports no overflow at 390 px.

The live source page emitted a `removeChild` exception from a script hosted on `beebounder.com` while leaving the source chooser. This is a third-party page error, not an exception attributed to Kino Room. The live smoke run showed an embedded video element, but did not by itself prove sustained playback; see `docs/validation-2.4.md` for the separate playback test result.
