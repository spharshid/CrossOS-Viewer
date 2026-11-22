# Spike results & findings

Measured with **Chrome for Testing 153.0.8010.12 on Linux** (host TZ=Asia/Kolkata, `--lang=en-US`) by `test/e2e/run.mjs`.
Re-run on a real Windows and a real Mac host before M2 and add the results here.

| # | Question | Result | Decision |
|---|---|---|---|
| S1 | Does an ICU keyword in `Emulation.setLocaleOverride` change the clock? | ✅ `en_US@hours=h23` → `hourCycle: h23`, "15:30:00". `en_GB@hours=h12` → h12, "3:30:00 pm". `resolvedOptions().locale` then reports `en-GB-u-hc-h12`. | Shipped in M1 as part of the profile regional layer (no popup field; set by captured profiles). |
| S2 | Do `scrollbarType: "overlay"` / `setScrollbarsHidden` work from `chrome.debugger`? | Not run yet (M2). | — |
| S3 | Which overrides reach dedicated workers via auto-attach? | ✅ UA string, `userAgentData` (incl. high-entropy), timezone, locale, Accept-Language: all applied. ❌ `navigator.platform` ignored the UA override's `platform` field. Fixed by `Runtime.evaluate` patching `WorkerNavigator.prototype.platform` while the worker is paused (`waitForDebuggerOnStart`). | Shipped in M1. Shared/service workers still to verify. |
| S4 | Can `@font-face` aliases shadow `BlinkMacSystemFont` on a Mac host? | Not run yet (M4, needs a Mac). | — |

## Other findings during M1

1. **Timezone ID spelling is real.** With `TZ=Asia/Kolkata`, Chrome reports `Intl…timeZone === "Asia/Calcutta"` (the legacy alias). Code or libraries that compare against `"Asia/Kolkata"` will miss. This is one of the likely causes of the original bug (PLAN §1.2). Always canonicalise or compare by offset.
2. **Accept-Language:** CDP's `acceptLanguage` takes a plain list (`en-GB,en`). Chrome adds the q-values itself. Passing `;q=0.9` doubles it.
3. **No race at page start:** an inline `<head>` script already sees the spoofed `navigator.platform` (overrides are set on the target before reload), so frameworks reading at module-evaluation time are covered.
4. **Cross-site iframes (OOPIF)** get identity, timezone, locale and request headers through flat auto-attach sessions.
5. **Native `<input type="datetime-local">`** still renders in the browser UI language (e.g. `11/18/2026, 03:30 PM`), not the overridden locale. Native controls follow Chrome's UI language, so this is out of scope.
6. **Request headers from dedicated workers** carried the spoofed `User-Agent` but no `Sec-CH-UA-*` headers in this setup (plain-HTTP localhost). Check on a real host over HTTPS before relying on worker client-hint headers.
7. `chrome.debugger.getTargets()[].attached` is true for *any* client (DevTools, Puppeteer), so the extension checks its own session with a no-op command instead.
