# CrossOS Viewer (macOS ⇄ Windows): Requirements & Implementation Plan

**Type:** Chrome Extension (Manifest V3), internal developer tool
**Goal:** On a Windows machine, make our web app behave and lay out as closely as possible to how it does on a Mac, and vice versa, so environment-specific bugs are caught on the developer's own machine before deployment.
**Version:** v2.3 (2026-11-22). v2.3: **zero-config machine profiles** (§5.0). The popup never asks for values; per-machine settings (timezone, locale, clock, …) arrive through Capture this machine → share → import, moved forward to M3. Trap Mode and the tz-bug demo fixture dropped. v2 added the timezone case study, the feasibility matrix, codebase guardrails and the milestone plan. v2.1: project named CrossOS Viewer; build stack switched to esbuild; spike results from M1 recorded in [SPIKES.md](SPIKES.md) (12/24-hour clock moved into M1).

---

## 0. Summary

- **The root problem:** our code silently depends on values that come from the user's machine (timezone, locale, OS name, screen size, scrollbar width, fonts, modifier keys). Each developer's machine supplies one fixed set of those values, so bugs that depend on *other* values stay invisible until someone with a different machine hits them.
- **The extension:** lets any developer switch a tab to *another* machine's values, per tab, in one click, without knowing which values differ. Built-in profiles cover what the OS decides (typical Mac / Windows). A teammate's exact machine (including their timezone, locale, screen and scrollbar settings) is captured once on their machine and imported by anyone, so a Windows developer can reproduce a Mac-only issue without that teammate's help. The developer then checks functionality, CSS, animation and UI in the app and DevTools.
- **What it cannot do:** simulate Safari (a different JS/CSS engine) or the OS's native drawing (font rasterization, native dropdowns). Those need Safari/WebKit testing (§9).
- **Plan:** a usable MVP in about 2 weeks for one developer, covering OS identity. Capture/import (the "no other developer needed" feature) lands in M3, about 4.5 weeks in. The full tool takes about 6 weeks. Codebase guardrails (§8) run in parallel, cost about 2–3 days, and give the biggest return.

---

## 1. Example case study: the missing-timezone bug

> This is one illustrative example of an environment-dependent bug. The extension is general-purpose: OS identity, screen geometry, scrollbars, display modes, keyboard and fonts are all first-class (§2, §5).

### 1.1 What happened
- Rule: the date/time the user picks must be converted to **UTC ISO** before it is sent to the backend. Values from the backend are UTC and are converted to the user's timezone only for display.
- A shared helper does this: `toUtcIso(dateTimeString, userTimezone)`.
- One call site forgot the second argument.
- On the developer's **Windows + Chrome** machine the result looked correct. When `userTimezone` was missing, the helper or library fell back to the **browser's default timezone**, which was the same as the user's timezone on that machine. It also passed dev deployment.
- On a teammate's **Mac + Chrome**, in the same city and environment, the payload was wrong.

### 1.2 Why it hid
The code did not behave differently by OS. **It read an implicit input (browser timezone and/or locale) that happened to match on one machine and not on the other.** Chrome runs the same V8 engine on both OSes. The two machines supplied different environment values. The likely candidates, in order of how often they cause this:

| Likely cause | How it breaks |
|---|---|
| **Locale / region format differs** (e.g. Windows `en-US`, Mac `en-IN`/`en-GB`) | Any "format to string, then parse back" step (`toLocaleString()` → `new Date(str)`) swaps day and month or returns `Invalid Date` |
| **Timezone ID spelling differs** (`Asia/Calcutta` vs `Asia/Kolkata`) | Code or a library compares the ID against a list, finds no match, and falls back to UTC |
| **Different timezone actually set** (auto-timezone off, stale zone) | Fallback uses the wrong zone |
| **12h vs 24h preference** (macOS has a separate toggle) | Re-parsing `3:30 PM` vs `15:30`, or the narrow no-break space ICU puts before "PM" |

**To confirm which one it was**, run the "environment report" (§5.9 / Appendix A) on both machines and compare.

### 1.3 How each layer prevents it next time

| Layer | Prevention |
|---|---|
| Code (§8) | `userTimezone` is a **required** parameter with no fallback. A missing argument becomes a compile error. Never round-trip dates through locale strings. |
| Unit tests (§8) | Date tests run under timezones and locales that differ from the developer's own. |
| Extension: Capture + import (FR-9.2/9.3) | The teammate captures their Mac once. The profile carries its timezone and locale, so a Windows developer applies it and sees the same wrong payload, without knowing which value differed. |
| Extension: Capture (FR-9) | The teammate exports their exact Mac environment. Anyone reproduces it in one click. |
| Backend (§8) | Reject payloads without explicit timezone/offset instead of guessing. |

---

## 2. Where Mac vs Windows differences come from

| # | Source | Example | Extension? |
|---|---|---|---|
| 1 | **Different browser engine** (Safari/WebKit on Mac) | Date-string parsing, Intl gaps, CSS support | ❌ No. Use Playwright WebKit / real Safari (§9) |
| 2 | **Regional settings**: timezone, locale, 12/24h, language | §1 case study | ✅ Yes, via captured/imported profiles (per machine, not an OS default) |
| 3 | **Code branching on OS** (`navigator.platform`, UA, `userAgentData`) | `isMac ? metaKey : ctrlKey`, OS fields in payloads/analytics | ✅ Yes |
| 4 | **Screen geometry**: CSS viewport, DPR, screen, taskbar/dock | 14" MacBook ≈ 1512×982 CSS px vs 14" Windows FHD @150% ≈ 1280×720. This is why Windows feels "congested". | ✅ Yes |
| 5 | **Scrollbars**: overlay (0 px) vs persistent (~15–17 px) | Horizontal overflow, `100vw` overflow, misaligned sticky headers on Windows only | ✅ Yes |
| 6 | **System fonts and metrics** (SF Pro vs Segoe UI) | Text wraps on one OS only, button widths | 🟡 Approximate |
| 7 | **Modifier keys** (Cmd vs Ctrl) | Shortcut handlers | ✅ Event properties. ❌ OS-level shortcuts. |
| 8 | **OS display modes** (Windows High Contrast → `forced-colors`, dark mode, reduced motion) | Invisible borders/icons in contrast themes | ✅ Yes |
| 9 | **Native rendering** (font rasterization, native `<select>`/date pickers, trackpad momentum, P3 colour) | Text looks thinner on Mac | ❌ No |

---

## 3. Feasibility matrix (checked against real APIs)

APIs were checked against the current Chrome DevTools Protocol definitions (`devtools-protocol` npm package) and the `chrome.*` extension API. CDP domains available to `chrome.debugger` include **Emulation, Page, Target, Network, Runtime, Input**. Flat child sessions (`sessionId`) for iframes/workers are supported since **Chrome 125**.

| Capability | Mechanism | API status | Confidence |
|---|---|---|---|
| Timezone override | `Emulation.setTimezoneOverride` | Stable | ✅ High: same as DevTools Sensors |
| Locale override (Intl defaults) | `Emulation.setLocaleOverride` (ICU format `en_US`) | Experimental, but DevTools Sensors uses it | ✅ High |
| `navigator.language(s)`, `Accept-Language` | `acceptLanguage` param of `Emulation.setUserAgentOverride` | Stable | ✅ High |
| 12h/24h preference | ICU locale keyword (e.g. `en_US@hours=h23`) | Verified in Chrome 153 (S1) | ✅ High |
| UA header + `navigator.userAgent/platform` + `userAgentData` + `Sec-CH-UA-*` | `Emulation.setUserAgentOverride { userAgent, platform, userAgentMetadata }` | Stable | ✅ High: one source of truth for JS and headers |
| Viewport, screen, DPR, media queries | `Emulation.setDeviceMetricsOverride { width, height, deviceScaleFactor, screenWidth, screenHeight }` | Stable (screen fields experimental) | ✅ High: same as DevTools Device Mode |
| Scrollbars overlay vs classic | `setDeviceMetricsOverride.scrollbarType: "overlay"/"default"`, `Emulation.setScrollbarsHidden` | Experimental | 🟡 Spike S2. Fallback: injected CSS. |
| `forced-colors`, `prefers-color-scheme`, `prefers-reduced-motion` | `Emulation.setEmulatedMedia { features }` | Stable | ✅ High |
| Run our script before page scripts | `Page.addScriptToEvaluateOnNewDocument` | Stable | ✅ High |
| Cross-origin iframes (OOPIF) | `Target.setAutoAttach { flatten:true }` + child `sessionId`. Not recursive: re-issue on each child. | Stable (Chrome 125+) | ✅ High |
| Dedicated/shared workers | Auto-attach + per-session overrides; `navigator.platform` patched via `Runtime.evaluate` while paused | Verified in Chrome 153 (S3) | ✅ High for dedicated workers |
| Popups/OAuth windows | `tabs.onCreated` (openerTabId) → attach | Race on first request | 🟡 Best effort: re-apply and offer reload |
| Ctrl ⇄ Cmd mapping on trusted events | Override `ctrlKey`/`metaKey`/`getModifierState` getters on `KeyboardEvent.prototype` / `MouseEvent.prototype` | Plain JS | ✅ High |
| Font approximation | `@font-face` aliases (`"Segoe UI"`, `"SF Pro Text"`, `-apple-system`…) → bundled Inter / Selawik | Plain CSS | 🟡 Medium: `system-ui` keyword can't be aliased. `BlinkMacSystemFont` on a Mac host: spike S4. |
| Viewport without debugger | `chrome.tabs.setZoom` (CSS width = window width ÷ zoom) | Stable | ✅ Approximation (later) |
| Safari engine, native rendering | n/a | Not possible | ❌ |

**Practical constraints to accept:**
- While attached, Chrome shows the **"… started debugging this browser"** bar. Clicking *Cancel* detaches, and the extension must handle that (§6.4).
- If DevTools **Device Mode** or **Sensors** overrides are used on the same tab, they compete with ours. Diagnostics warns about this.
- Experimental CDP methods can change between Chrome versions. Mitigation: feature-detect each call (try/catch), fall back, show ⚠️ in diagnostics, and run CI on Chrome Stable + Beta.
- `debugger` + `<all_urls>` is a heavy permission set. Distribute internally (Load unpacked / private listing), not on the public Web Store.

---

## 4. Scope

**In scope (by milestone, see §7):** OS identity, regional settings (through profiles only), screen geometry, scrollbars, display modes, modifier mapping, font approximation, iframes/popups/workers propagation, profiles (presets, capture, import/export), diagnostics, Playwright export.

**Out of scope:** config fields developers must fill in, Safari/WebKit behaviour, native rendering, OS-level shortcuts/IME, anti-bot stealth (the spoofing does not need to be undetectable).

---

## 5. Functional requirements

Each FR has acceptance criteria (AC). **M#** = milestone that delivers it (§7).

### 5.0 Design principle: zero configuration
Developers don't know which values differ on the other machine, so the extension never asks them to type values.
- **Built-in profiles** ("MacBook Pro 14 (typical)", "Windows laptop 14\" FHD 150% (typical)") set only what the OS decides: identity, scrollbars, typical screen and scaling, system fonts, modifier keys, OS-specific media features. Per-machine settings keep the host value.
- **Captured profiles** record *everything* on a real machine in one click (FR-9.2), including per-machine settings like timezone and locale. Importing one reproduces that exact machine (FR-9.3).
- The UI is a list of profiles plus Apply / Stop. Advanced editing, if ever needed, lives in the options page, not the popup.

### 5.1 Activation (M1)
- **FR-1.1** Per-tab activation. The chosen profile follows the tab across navigations and reloads until turned off.
  - AC: Tab A = Mac 14", Tab B = Windows 14" @150%, Tab C = untouched. Each tab's environment report shows its own values.
- **FR-1.2** Turning off fully restores the host environment: clear overrides, detach, reload.
  - AC: The environment report after turning off is identical to a fresh tab.
- **FR-1.3** Auto-reload on apply/change (default on). Overrides are only guaranteed from the first byte of a fresh load.
- **FR-1.4** (M3) Popups opened from a simulated tab inherit its profile (best effort, with a one-click "re-apply & reload" if the first request raced).
- **FR-1.5** (M3) Same-origin and cross-origin iframes get the same profile.

### 5.2 OS identity (M1)
- **FR-2.1** UA string is the reduced Chrome UA with the **real** Chrome major version. Only OS tokens change:
  - macOS: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/<major>.0.0.0 Safari/537.36`
  - Windows: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/<major>.0.0.0 Safari/537.36`
- **FR-2.2** `navigator.platform` = `MacIntel` | `Win32`.
- **FR-2.3** `userAgentMetadata` (drives `navigator.userAgentData` and `Sec-CH-UA-*` headers):

  | Field | macOS (Apple Silicon) | Windows 11 x64 |
  |---|---|---|
  | platform | `macOS` | `Windows` |
  | platformVersion | `14.5.0` (profile) | `15.0.0` (≥13 = Win 11; `10.0.0` = Win 10) |
  | architecture / bitness | `arm` / `64` | `x86` / `64` |
  | model / mobile / wow64 | `""` / false / false | `""` / false / false |
  | brands, fullVersionList, fullVersion | **real** values (read from the browser at runtime) | real |

  - AC: A local echo server shows matching OS values in the headers of the document, XHR, fetch and image requests. `navigator.userAgentData.getHighEntropyValues([...])` matches the table.

### 5.3 Screen geometry (M2)
- **FR-3.1** Emulate viewport, `screen.width/height`, DPR, so that **media queries, `srcset`, `matchMedia`, `100vw/100vh`, `innerWidth`** all agree with the target device.
  - AC: With Mac 14" on a 1280-px-wide Windows laptop, `innerWidth === 1512` and `@media (min-width: 1440px)` rules apply.
- **FR-3.2** (revised after first use) The page lays out at the target's exact viewport **width** and is zoomed (up or down) to fill the tab's width; the viewport **height** follows the tab, capped at the target's screen height. Fitting both sides letterboxed the page on real monitors (a 1918×735 tab showed a MacBook 14″ at 86% with an empty band). Re-fitted on window resize; popup, badge and diagnostics show width, height and zoom.
- **FR-3.3** Presets. These are **starting values**, and M4 capture replaces them with measured numbers:

  | Preset | Screen (CSS px) | DPR | Viewport (approx.) |
  |---|---|---|---|
  | MacBook Air 13" default | 1470 × 956 | 2 | 1470 × ~830 |
  | MacBook Pro 14" default | 1512 × 982 | 2 | 1512 × ~855 |
  | MacBook Pro 16" default | 1728 × 1117 | 2 | 1728 × ~990 |
  | Windows 14" FHD @150% | 1280 × 720 | 1.5 | 1280 × ~590 |
  | Windows 14–15.6" FHD @125% | 1536 × 864 | 1.25 | 1536 × ~735 |
  | Windows 14" 2.8K @200% | 1440 × 900 | 2 | 1440 × ~770 |

### 5.4 Regional layer (engine M1, reachable through profiles M3)
Timezone, locale and clock are per-machine user settings, not OS behaviour, so built-in presets keep the host's values and the popup has **no fields** for them (§5.0). They are a layer of a captured/imported profile.
- **FR-4.1** Timezone override (IANA ID). Affects `Date`, `getTimezoneOffset()`, `Intl…resolvedOptions().timeZone`.
- **FR-4.2** Locale override. Affects the default locale of `Intl.*` and `toLocale*String()`, plus `navigator.language(s)` and `Accept-Language`. Profiles store BCP-47 (`en-GB`); the extension converts to ICU (`en_GB`) for CDP.
- **FR-4.3** Hour-cycle (12h/24h) via ICU keyword (S1 passed).
- **FR-4.4** A null field keeps the host value. Invalid values in an imported profile are rejected with a clear error.

### 5.5 Scrollbars (M2)
- **FR-5.1** Profile scrollbar mode: `overlay` (Mac default with trackpad, 0 px layout) | `classic` (Windows, or Mac set to "Show scroll bars: Always").
- **FR-5.2** Implementation: CDP `scrollbarType` / `setScrollbarsHidden`. If spike S2 fails: hide (overlay) or force-width (classic) via injected user-origin CSS with `!important`. Also neutralize page `scrollbar-width: none|thin` when classic is forced, because since Chrome 121 standard properties win over `::-webkit-scrollbar`.
  - AC: On an overflowing page, `document.documentElement.clientWidth` = viewport width (overlay) or viewport − captured classic width.

### 5.6 Display modes (M2)
- **FR-6.1** `forced-colors`, `prefers-color-scheme`, `prefers-reduced-motion` via `Emulation.setEmulatedMedia`. These are per-machine user settings (Windows only uses forced colours when the user turns on a high-contrast theme), so per §5.0 they are a **profile layer** set by captured profiles (M3), not by built-in presets. Engine shipped in M2.

### 5.7 Modifier-key mapping (M4, ✅)
- **FR-7.1** Option (default on when host OS ≠ target OS):
  - Windows host → Mac target: physical **Ctrl** reports `metaKey:true, ctrlKey:false`. The Ctrl key itself reports `key:"Meta"`, `code:"MetaLeft/Right"`.
  - Mac host → Windows target: physical **Cmd** reports `ctrlKey:true, metaKey:false`. The Cmd key itself reports `key:"Control"`, `code:"ControlLeft/Right"`.
  - `getModifierState()` is consistent with the above.
- **FR-7.2** Applies to Keyboard, Mouse, Pointer and Wheel events. `isTrusted` stays `true`, because getters are patched and events are not re-dispatched.
- **FR-7.3** Browser-native behaviour stays host-native (Ctrl+C still copies on Windows). Documented.
  - AC: Real keypresses sent via CDP `Input.dispatchKeyEvent` produce the mapped properties with `isTrusted === true`.

### 5.8 Font approximation (M4, ✅)
- **FR-8.1** Mac on Windows: alias `-apple-system`, `BlinkMacSystemFont`, `"SF Pro Text"`, `"SF Pro Display"`, `"Helvetica Neue"` → bundled **Inter** (OFL).
- **FR-8.2** Windows on Mac: alias `"Segoe UI"` → bundled **Selawik** (OFL, designed as a metric-compatible Segoe UI fallback). Try to shadow `-apple-system`/`BlinkMacSystemFont` (spike S4).
- **FR-8.3** ~~Optional "use local font" field~~ Dropped: it is a value field, which §5.0 rules out. SF Pro is never bundled (Apple licence).
- **FR-8.4** Diagnostics warns when the page's font stack resolves via the `system-ui` keyword (can't be aliased).

### 5.9 Profiles, capture, diagnostics (M3–M4)
- **FR-9.1** (M4, ✅ main frame) **Environment report**: a side panel shows what the page sees (Appendix A fields) per frame, with ✅/⚠️ against the active profile, plus "Copy as Markdown" for bug tickets.
- **FR-9.2** (M3, ✅) **Capture this machine**: one click runs the same probe on the *host* (no overrides) and saves it as a profile, including OS identity and UA-CH values, timezone, locale, hour cycle, measured viewport, screen/avail, DPR, scrollbar mode/width, display preferences and resolved fonts. The person capturing needs no knowledge of what matters.
- **FR-9.3** (M3, ✅) Import/export profile JSON (file and copy/paste), so a profile can travel in a bug ticket or chat. Teams can keep a shared folder of their real machines' profiles. Presets are read-only.
- **FR-9.4** (M4, ✅) Export a profile as a Playwright `use` block: `viewport`, `deviceScaleFactor`, `userAgent`, `locale`, `timezoneId`, `colorScheme`, `forcedColors`.

### 5.10 UI (M1 → M4)
- **Popup (M1):** profile list (built-in macOS / Windows presets) / Apply & reload / Stop. No value fields, ever (§5.0).
- **Popup (M3):** adds captured/imported profiles to the same list ("Priya's Mac") and a **Share this machine** button (captures, saves, downloads the file and copies it in one click).
- **Badge (M1):** `MAC` / `WIN` / empty. Tooltip shows the profile name, plus timezone/locale when the profile carries them (and scale % from M2).
- **Options page (M3):** manage, rename, delete, import/export profiles.
- **Side panel (M4):** environment report.

---

## 6. Technical design

### 6.1 Architecture

```
Popup / Side panel / Options ──messages──▶ Service worker (background)
                                             ├── state.ts      (storage.local: profiles; storage.session: tabId → active profile)
                                             ├── engine-cdp.ts (attach, apply, child sessions, detach handling)
                                             ├── ua.ts         (UA string + userAgentMetadata from real version + profile)
                                             └── badge.ts
                                                     │ chrome.debugger (CDP)
                                                     ▼
                                   Tab target ──auto-attach──▶ OOPIF iframes, workers (child sessionIds)
                                                     │ Page.addScriptToEvaluateOnNewDocument
                                                     ▼
                                   page/patch.js (MAIN world, before page scripts): keyboard mapping, font aliases, CSS fallbacks
```

### 6.2 Apply sequence (per tab, and repeated for each child session)
1. `chrome.debugger.attach({ tabId }, "1.3")`
2. `Emulation.setUserAgentOverride { userAgent, platform, acceptLanguage, userAgentMetadata }`
3. `Emulation.setTimezoneOverride`, `Emulation.setLocaleOverride` (if the profile has a regional layer)
4. `Emulation.setDeviceMetricsOverride` (if geometry layer on), with `scrollbarType`, falling back to `setScrollbarsHidden`
5. `Emulation.setEmulatedMedia { features }`
6. `Page.enable`, then `Page.addScriptToEvaluateOnNewDocument { source: patchBundle + JSON(profile), runImmediately: true }`
7. `Target.setAutoAttach { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }`. On each `Target.attachedToTarget`: run steps 2–7 on `{ tabId, sessionId }`, then `Runtime.runIfWaitingForDebugger`.
8. `Page.reload { ignoreCache: true }` (if auto-reload)

Every step is wrapped. Failures are recorded per layer and shown as ⚠️ instead of aborting the whole apply.

### 6.3 Real browser version
Read in the service worker at startup: `navigator.userAgentData.getHighEntropyValues(["fullVersionList","uaFullVersion"])`. Build `brands`/`fullVersionList` from the real values, so the spoofed environment never mismatches the real Chrome version.

### 6.4 Lifecycle & MV3 constraints
- The service worker can be killed at any time. All state lives in `chrome.storage`, and listeners are registered synchronously at the top level.
- `chrome.debugger.onDetach` (user clicked Cancel on the infobar, tab closed, DevTools conflict): mark the tab inactive, clear the badge, and show the reason in the side panel.
- On service-worker start: reconcile `storage.session` with `chrome.debugger.getTargets()`.
- `tabs.onRemoved`: clean up state.

### 6.5 Page patch bundle (`patch.js`, ≤15 KB)
Idempotent, installed once per realm:
- Keyboard: capture original `ctrlKey`/`metaKey`/`key`/`code`/`getModifierState` descriptors from `KeyboardEvent.prototype` and `MouseEvent.prototype`, then redefine the getters using the mapping.
- Fonts: inject `<style id="__ossim-fonts">` with `@font-face` aliases pointing to `chrome-extension://…/fonts/*.woff2` (`web_accessible_resources`, `use_dynamic_url: true`).
- CSS fallbacks for scrollbars when CDP scrollbar methods are unavailable.
- Exposes nothing on `window` (the profile is captured in a closure).

### 6.6 Profile model

```jsonc
{
  "id": "mbp14-default", "name": "MacBook Pro 14\" (default)", "os": "mac", "builtIn": true,
  "identity": { "platformVersion": "14.5.0", "architecture": "arm", "bitness": "64" },
  "geometry": { "enabled": true, "screen": {"width":1512,"height":982}, "viewport": {"width":1512,"height":855}, "dpr": 2 },
  "regional": { "timezone": null, "locale": null, "hourCycle": null },    // null = host value; set by capture
  "scrollbars": { "mode": "overlay", "classicWidth": 15 },
  "display": { "forcedColors": false, "colorScheme": null, "reducedMotion": null },
  "keyboard": { "mapModifiers": true },
  "fonts": { "alias": true, "localOverride": null },
  "captured": null                                                         // { at, from, chromeVersion } when captured
}
```

### 6.7 Manifest

```jsonc
{
  "manifest_version": 3,
  "name": "CrossOS Viewer",
  "version": "0.1.0",
  "minimum_chrome_version": "125",
  "permissions": ["debugger", "storage", "tabs", "sidePanel"],
  "host_permissions": ["<all_urls>"],
  "background": { "service_worker": "background.js", "type": "module" },
  "action": { "default_popup": "popup.html" },
  "side_panel": { "default_path": "sidepanel.html" },
  "options_page": "options.html",
  "web_accessible_resources": [{ "resources": ["fonts/*"], "matches": ["<all_urls>"], "use_dynamic_url": true }]
}
```
There is no `declarativeNetRequest`, `scripting` or `userScripts`: CDP covers headers, JS and injection in one consistent mechanism. Those permissions return only if the optional no-debugger mode is built (§7, Later).

### 6.8 Repository layout

```text
crossos-viewer/
├── manifest.json, package.json, tsconfig.json, vite.config.ts
├── src/background/  index.ts, state.ts, engine-cdp.ts, ua.ts, badge.ts
├── src/page/        patch.ts, probe.ts          # probe = environment report + capture
├── src/profiles/    presets.ts, schema.ts, playwright-export.ts
├── src/ui/          popup/, sidepanel/, options/
├── public/          fonts/ (Inter, Selawik + OFL.txt), icons/
└── test/            fixtures/env-probe.html, echo-server.ts, e2e/*.spec.ts
```
Stack (as built): TypeScript + **esbuild** (simpler than Vite for a 2-entry extension), no UI framework. Tests: Vitest (unit) and Puppeteer-core launching Chrome for Testing with `--load-extension` (E2E). The layout above is the target; see the repo for what exists today.

---

## 7. Realistic implementation plan

Assumes **one developer**, full-time. Estimates include tests. Each milestone ends in something the team can install and use.

### M0: Today, no code (½ day)
- Run the **environment report snippet** (Appendix A) on your machine and your teammate's Mac. Record which value differed in the timezone bug.
- Reproduce the bug on your Windows machine with **DevTools → ⋮ → More tools → Sensors → Location → Timezone ID / Locale**.
- Start the **codebase guardrails** (§8) in parallel. They are independent of the extension.

### M1: MVP: OS identity + profile engine (≈ 2 weeks)
| Days | Work |
|---|---|
| 1 | Scaffold: Vite + TS multi-entry build, manifest, Load-unpacked dev loop, storage schema |
| 2 | **Spikes** S1 (hour cycle), S2 (scrollbars), S3 (workers), S4 (font keyword); results recorded in §10 |
| 3–4 | `engine-cdp.ts`: attach/detach/onDetach, per-tab state, reload, error-per-layer |
| 5 | `ua.ts` + identity layer; echo server + header tests |
| 6 | Regional layer in the engine (timezone, locale, clock), driven by profiles only |
| 7 | Iframe + worker propagation |
| 8–9 | Popup UI, badge, built-in presets (identity only) |
| 10 | E2E tests, README, internal release v0.1 |

**Exit criteria:** FR-1.1–1.3, FR-2.x, FR-4.x (engine, verified by E2E) pass.
**Value:** this release alone catches the OS-check bug class (code branching on `navigator.platform`, UA, `userAgentData`, OS fields in payloads).

### M2: Layout: geometry, scrollbars, display modes (≈ 1 week)
| Days | Work |
|---|---|
| 1–2 | Device metrics + scale-to-fit + preset geometry |
| 3 | Scrollbars (CDP or CSS fallback, per S2) |
| 4 | Display modes (forced-colors, color scheme, reduced motion) |
| 5 | E2E media-query matrix, scrollbar-width probe, release v0.2 |

**Exit:** FR-3.x, FR-5.x, FR-6.1. On a Windows laptop the app lays out at Mac 14" widths, and on a Mac the "congested" Windows 150% layout and scrollbar overflow are visible.

### M3: Team workflow: capture, share, propagation (≈ 1.5 weeks)
| Days | Work |
|---|---|
| 1–2 | Capture this machine (all layers incl. regional); **capture real Mac + Windows team laptops and replace preset numbers** |
| 3–4 | Import/export (file + copy/paste), profile list in the popup, options page |
| 5–7 | Popup/OAuth windows inherit the profile, nested OOPIFs, shared/service workers per S3; release v0.3 |

**Exit:** FR-1.4, FR-1.5, FR-9.2, FR-9.3. A Windows dev imports a teammate's captured Mac profile and reproduces the §1 bug and a Mac-only layout bug without that teammate.

### M4: Keyboard, fonts, diagnostics (≈ 1.5 weeks)
| Days | Work |
|---|---|
| 1–2 | `patch.ts` keyboard mapping + trusted-input E2E |
| 3–4 | Font aliasing (Inter/Selawik) + `system-ui` warning |
| 5 | Side panel environment report per frame, ✅/⚠️, copy-as-Markdown, DevTools-conflict warning |
| 6 | Playwright export |
| 7 | Hardening on Chrome Beta + Edge, docs, release v1.0 |

**Exit:** FR-7.x, FR-8.x, FR-9.1, FR-9.4. ✅ Done (v1.0); FR-9.1 reports the main frame only.

### M5: Browser settings in captured profiles (✅ v1.1)
Asked for after v1.0: differences that come from Chrome's configuration, not the OS. Rule: apply to the tab where Chrome allows it; otherwise apply browser-wide until Stop (accepted by the product owner); otherwise report.
| Setting | Mechanism |
|---|---|
| Page zoom | Folded into the emulated geometry (viewport ÷ zoom, DPR × zoom): Chrome ignores real zoom under device emulation |
| Languages | `setUserAgentOverride.acceptLanguage` list |
| Default font size / families | `Page.setFontSizes`, `Page.setFontFamilies` (per tab) |
| CPU cores, device memory | `navigator` getter patch in pages and workers |
| Minimum font size | `chrome.fontSettings` (browser-wide, cleared on Stop) |
| Do Not Track, third-party cookies | `chrome.privacy` (browser-wide, cleared on Stop) |
| Extensions | `chrome.management`: turn off extensions the captured machine lacks, turn on installed-but-off ones it has; re-enabled on Stop. Missing ones are listed. |
| Chrome version, GPU, installed fonts | Reported only |
Never captured: cookies, logins and site data (credential leak), `chrome://flags` and enterprise policies (no API). Permissions added: `fontSettings`, `privacy`, `management` (the last two show install warnings).

### Later / optional (only if the debugger infobar becomes a real adoption problem)
- **No-debugger mode:** `declarativeNetRequest` headers + `chrome.userScripts` MAIN-world patches (config embedded in code, so the read is synchronous) + `tabs.setZoom` for viewport width. It is URL-scoped, not per-tab. It can't override timezone/locale for real (only JS-level patches of `Date`/`Intl`, which are fragile), so it is **lower fidelity**. Estimate: ~1.5 weeks.

**Total:** about 6 weeks to v1.0. **About 4.5 weeks (M3) to the version where a Windows developer reproduces the §1 bug from a teammate's captured profile.**

---

## 8. Codebase guardrails (parallel track, ≈ 2–3 days, highest return)

These don't need the extension and prevent the §1 class directly:

1. **Required timezone:** make the helper `toUtcIso(value: string, timeZone: string)` with no default and no fallback. Throw if it's falsy at runtime as well. Search for existing call sites without the argument.
2. **No locale round-trips:** forbid `new Date(someString)` on non-ISO strings and `toLocaleString()` → parse chains. Use a zone-aware parser (`date-fns-tz` `fromZonedTime`, Luxon `DateTime.fromISO(s, { zone })`, or Temporal where available).
3. **Lint rules:** ESLint `no-restricted-syntax` / `no-restricted-properties` for `new Date(<non-literal string>)`, `Date.parse`, and `toLocale*String` without an explicit `timeZone`/locale. Add a custom rule or comment-justified exceptions for the remaining cases.
4. **Test matrix:** run date unit tests under several environments, e.g. `TZ=America/St_Johns`, `TZ=Asia/Kolkata`, `TZ=UTC`, plus non-US locales (Node respects `TZ` on Windows, macOS and Linux). Add a CI job matrix.
5. **E2E matrix:** Playwright projects with `timezoneId`/`locale` that differ from the CI machine, plus a **WebKit** project for Safari.
6. **Backend contract:** reject date-time payloads without an explicit offset or zone (`400`), instead of assuming server or default time.

---

## 9. What still needs real Safari / devices
- Safari/WebKit engine differences → Playwright **WebKit** project (runs on Windows/Linux CI) + periodic real-Safari check (a team Mac or a cloud device lab).
- Native rendering, trackpad behaviour, native form controls → manual check on a real device before major UI releases.

---

## 10. Spikes (M1 day 2): record results here

| # | Question | Pass | Fallback |
|---|---|---|---|
| S1 | Does `setLocaleOverride("en_US@hours=h23")` (or similar ICU keyword) change `resolvedOptions().hourCycle`? | hourCycle changes | Hide the clock field from captured profiles. |
| S2 | Do `scrollbarType: "overlay"` / `setScrollbarsHidden` work from `chrome.debugger` on Windows and Mac hosts? | `clientWidth` matches expectation | Injected CSS (FR-5.2). Windows host passed (SPIKES S2); Mac host pending. |
| S3 | Which overrides (UA, timezone, locale) take effect in dedicated/shared workers via auto-attach? | Worker reports spoofed values | Document per-override support. Diagnostics shows ⚠️ for workers. |
| S4 | Does an `@font-face` named `BlinkMacSystemFont` / `-apple-system` shadow the system font on a Mac host? | Computed font = alias | Windows-host-only aliasing for those keywords |

---

## 11. Test strategy
- **`env-probe.html`:** prints every Appendix A value from the main frame, a same-origin iframe, a cross-origin iframe, a `srcdoc` iframe and a worker. It also includes a media-query matrix and a scrollbar-width probe.
- **Echo server:** logs request headers for the document, XHR, fetch, image and worker fetch.
- **E2E:** Playwright launches Chromium with the unpacked extension. For each preset, it asserts that probe output equals the profile, that headers match, that turning off restores the baseline exactly, and that trusted keyboard input is mapped.
- **Race test:** a fixture whose inline `<head>` script and module top level read `navigator.platform` and `Intl` defaults.
- **CI:** Chrome Stable + Beta.

---

## 12. Risks

| Risk | Mitigation |
|---|---|
| Experimental CDP methods change | Feature detection, per-layer ⚠️, CI on Chrome Beta, fallbacks listed in §10 |
| Debugger infobar is annoying | Per-tab only. Optional no-debugger mode later. |
| Team treats Safari bugs as "Mac" bugs | §2 triage, the diagnostics header states "Chromium engine. Safari not simulated", Playwright WebKit |
| Preset numbers inaccurate | M3 capture from real team laptops is the source of truth |
| **Chrome 158+ rejects timezone/locale overrides from extensions** (SPIKES finding 8) | Decided in M3: (c). CDP first; if refused, a JavaScript `Date`/`Intl` patch in pages, iframes and workers, with a note in the popup. Native date pickers keep the host format. |
| Over-reliance on the tool | §8 guardrails make the code independent of the environment in the first place |

---

## 13. Open questions
1. In the §1 bug, which value differed on the teammate's Mac: timezone ID, locale, or hour cycle? (Run Appendix A.)
2. Which date library does the helper use (native, date-fns-tz, Luxon, Day.js, Moment)? This affects the lint rules in §8.
3. Which laptops do the team and users actually use? (Choose 3–4 presets.)
4. Distribution: Load unpacked, or a private Chrome/Edge store listing?
5. Is the debugger infobar acceptable? (The plan assumes yes.)

---

## Appendix A: Environment report snippet
Run it in the DevTools console on each machine. The extension's side panel shows the same fields.

```js
(() => {
  const dtf = new Intl.DateTimeFormat();
  const r = dtf.resolvedOptions();
  const sb = (() => { const d = document.createElement('div');
    d.style.cssText = 'width:100px;height:100px;overflow:scroll;position:absolute;top:-999px';
    document.body.appendChild(d); const w = d.offsetWidth - d.clientWidth; d.remove(); return w; })();
  const report = {
    platform: navigator.platform,
    uaDataPlatform: navigator.userAgentData?.platform,
    userAgent: navigator.userAgent,
    timeZone: r.timeZone,
    offsetMinutes: new Date().getTimezoneOffset(),
    intlLocale: r.locale,
    hourCycle: new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle,
    languages: navigator.languages.join(','),
    sampleDate: new Date(2026, 10, 18, 15, 30).toLocaleString(),
    sampleNumber: (1234567.89).toLocaleString(),
    viewport: `${innerWidth}x${innerHeight}`,
    screen: `${screen.width}x${screen.height} (avail ${screen.availWidth}x${screen.availHeight})`,
    dpr: devicePixelRatio,
    scrollbarWidth: sb,
    bodyFont: getComputedStyle(document.body).fontFamily,
  };
  console.table(report);
  return report;
})();
```

## Appendix B: Glossary
- **CSS px / viewport:** layout pixels used by media queries and `innerWidth`. Physical px ÷ DPR.
- **DPR:** device pixel ratio. Mac Retina = 2. Windows 125/150/200% scaling = 1.25/1.5/2.
- **UA-CH:** User-Agent Client Hints (`Sec-CH-UA-*`, `navigator.userAgentData`).
- **CDP:** Chrome DevTools Protocol, used from extensions via `chrome.debugger`.
- **OOPIF:** out-of-process iframe (usually cross-origin), a separate debug target.
- **Machine profile:** everything that makes one machine's browser behave differently (OS identity, regional settings, screen, scrollbars, fonts, keyboard, display preferences), built in or captured from a real machine.
