# Spike results & findings

M1: measured with **Chrome for Testing 153.0.8010.12 on Linux** (host TZ=Asia/Kolkata, `--lang=en-US`) by `test/e2e/run.mjs`.
M2: measured with **Chrome for Testing 158.0.8127.107 on Windows 11** (headless, host 758×482 @1x, classic 15 px scrollbars).
Still to run on a real Mac host: S2 classic-scrollbar CSS fallback, S4.

| # | Question | Result | Decision |
|---|---|---|---|
| S1 | Does an ICU keyword in `Emulation.setLocaleOverride` change the clock? | ✅ `en_US@hours=h23` → `hourCycle: h23`, "15:30:00". `en_GB@hours=h12` → h12, "3:30:00 pm". `resolvedOptions().locale` then reports `en-GB-u-hc-h12`. | Shipped in M1 as part of the profile regional layer (no popup field; set by captured profiles). |
| S2 | Do `scrollbarType: "overlay"` / `setScrollbarsHidden` work from `chrome.debugger`? | ✅ Windows host: `setDeviceMetricsOverride { scrollbarType: "overlay" }` → page scrollbar takes 0 px (`innerWidth − clientWidth`). ❌ Cross-site iframes keep classic 15 px scrollbars (they don't inherit it); `setScrollbarsHidden { hidden: true }` on the iframe session → 0 px. Re-applying a classic preset restores 15 px in both. CDP has no "classic" option, so an overlay host (macOS) needs the injected-CSS fallback: **not verified yet, needs a Mac host.** | Shipped in M2: overlay via `scrollbarType`, hidden scrollbars in OOPIFs (same layout, not drawn while scrolling), CSS fallback for classic on macOS hosts. Page-set `scrollbar-width`/`scrollbar-color` are left alone (they behave the same on real Windows). |
| S3 | Which overrides reach dedicated workers via auto-attach? | ✅ UA string, `userAgentData` (incl. high-entropy), timezone, locale, Accept-Language: all applied. ❌ `navigator.platform` ignored the UA override's `platform` field. Fixed by `Runtime.evaluate` patching `WorkerNavigator.prototype.platform` while the worker is paused (`waitForDebuggerOnStart`). | Shipped in M1. Shared/service workers still to verify. |
| S4 | Can `@font-face` aliases shadow `BlinkMacSystemFont` on a Mac host? | Not run yet (M4, needs a Mac). | — |

## Other findings

1. **Timezone ID spelling is real.** With `TZ=Asia/Kolkata`, Chrome reports `Intl…timeZone === "Asia/Calcutta"` (the legacy alias). Code or libraries that compare against `"Asia/Kolkata"` will miss. This is one of the likely causes of the original bug (PLAN §1.2). Always canonicalise or compare by offset.
2. **Accept-Language:** CDP's `acceptLanguage` takes a plain list (`en-GB,en`). Chrome adds the q-values itself. Passing `;q=0.9` doubles it.
3. **No race at page start:** an inline `<head>` script already sees the spoofed `navigator.platform` (overrides are set on the target before reload), so frameworks reading at module-evaluation time are covered.
4. **Cross-site iframes (OOPIF)** get identity, timezone, locale and request headers through flat auto-attach sessions.
5. **Native `<input type="datetime-local">`** still renders in the browser UI language (e.g. `11/18/2026, 03:30 PM`), not the overridden locale. Native controls follow Chrome's UI language, so this is out of scope.
6. **Request headers from dedicated workers** carried the spoofed `User-Agent` but no `Sec-CH-UA-*` headers in this setup (plain-HTTP localhost). Check on a real host over HTTPS before relying on worker client-hint headers.
7. `chrome.debugger.getTargets()[].attached` is true for *any* client (DevTools, Puppeteer), so the extension checks its own session with a no-op command instead.
8. **Chrome 158 blocks timezone and locale overrides for extensions.** `Emulation.setTimezoneOverride` and `Emulation.setLocaleOverride` from `chrome.debugger` fail with *"… override is only available to trusted clients"* (they worked in 153). `navigator.language(s)` and `Accept-Language` (via `setUserAgentOverride.acceptLanguage`) still work. The layer fails on its own and the popup shows "This Chrome version does not let extensions change this setting." **Decision (M3):** try CDP first; when it is refused, inject a JavaScript `Date`/`Intl` patch (`src/shared/regional-patch.ts`) into pages, iframes and workers. Verified on 158: local 15:30 in an Asia/Tokyo profile → `06:30Z` in the page, a cross-site iframe, a worker and a `window.open` popup. Limits of the patch: native date pickers and `Temporal` keep the host zone; code holding a `Date` reference captured before the patch is unaffected (none can exist: it runs before page scripts).
9. **Geometry (M2):** `setDeviceMetricsOverride` from an extension sets `innerWidth/innerHeight`, `screen.width/height`, `devicePixelRatio` and media queries as requested (1512×855 @2x, screen 1512×982). `scale` (fit-to-window) does not change any of them. Detaching restores the host values.
10. **Display modes (M2):** `setEmulatedMedia` with `prefers-color-scheme`, `prefers-reduced-motion` and `forced-colors` works on the page and on cross-site iframe sessions.
11. **Test setup:** Puppeteer passes `--hide-scrollbars` by default, which makes every scrollbar 0 px. The E2E run removes that flag.
12. **`Page.addScriptToEvaluateOnNewDocument` needs `Page.enable` from `chrome.debugger`.** Without it the script runs once (`runImmediately`) in the current document and is gone after a reload, with no error. The engine enables the Page domain before registering any document script.
13. **Popup inheritance:** `window.open` from a simulated tab creates a tab with `openerTabId`, first on `about:blank`. Applying on the first real URL (with a reload) gives the popup the full profile, including the regional patch.
14. **Capture from the popup:** the extension popup is never simulated, so `screen`, `devicePixelRatio`, `Intl`, `matchMedia` and a scrollbar measurement there give the real machine values; the viewport comes from the active tab's size.
