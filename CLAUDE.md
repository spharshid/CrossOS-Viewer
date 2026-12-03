# CLAUDE.md: CrossOS Viewer

Context for AI coding sessions (Claude Code in VS Code, claude.ai, etc.). Read this first, then `docs/PLAN.md` for requirements and `docs/SPIKES.md` for verified findings.

## What this is
A general-purpose Manifest V3 Chrome extension that makes one tab behave as if it were running on another machine: macOS or Windows identity, screen geometry and scaling, scrollbars, system fonts, ⌘/Ctrl modifiers, plus per-machine layers (timezone, locale, clock, display modes) carried by captured profiles. For any frontend developer or QA who needs to check that functionality, CSS, animation and UI work on both macOS and Windows, and to reproduce a teammate's machine without that teammate. Keep features general: the timezone bug in PLAN §1 is background, not the focus.

## Key decisions (don't undo without discussing)
- **Zero configuration (PLAN §5.0):** the popup is a profile list + Apply/Stop, never value fields. Built-in presets set only what the OS decides; per-machine settings (timezone, locale, clock, …) come only from captured/imported profiles (`SimulationRequest.regional`).
- **Engine = Chrome DevTools Protocol via `chrome.debugger`**, per tab. Not declarativeNetRequest + content scripts: CDP keeps headers, `navigator`, client hints, `Intl` and (later) media queries consistent and avoids document_start races. Accepted cost: the "started debugging this browser" infobar.
- One `setUserAgentOverride` call drives the UA header, `navigator.userAgent/platform`, `userAgentData` and `Sec-CH-UA-*`. Brands/versions always come from the **real** browser (`ua.ts`), and only OS fields change.
- Re-apply = detach + attach, so no stale override survives.
- Child targets (cross-site iframes, workers) use flat auto-attach (`Target.setAutoAttach {flatten, waitForDebuggerOnStart}`, Chrome 125+). Auto-attach is **not recursive**, so it is re-enabled on each iframe child. Children always get `Runtime.runIfWaitingForDebugger` in a `finally`.
- Workers ignore the UA override's `platform` → patched with `Runtime.evaluate` while paused (verified, SPIKES S3).
- Locale → ICU format (`en_GB`). Clock = ICU keyword `@hours=h12|h23` (verified, S1). `acceptLanguage` is a plain list (`en-GB,en`); Chrome adds the q-values. **Chrome 158 rejects `setTimezoneOverride`/`setLocaleOverride` from extensions** (SPIKES 8): the engine then injects a JavaScript `Date`/`Intl` patch (`src/shared/regional-patch.ts`, self-contained because it is serialised) and records `state.fallbacks = ['regional']`.
- Document scripts need `Page.enable` first, or they vanish on reload (SPIKES 12). Use `injectScript()` in `engine-cdp.ts`. Page scripts (classic-scrollbar CSS, font aliases, ⌘/Ctrl swap) are combined into one `documentScript` joined with `;` (SPIKES 16). Serialised patches (`regional-patch.ts`, `keyboard-patch.ts`, `collectPageEnvironment`) must stay self-contained.
- Browser-wide settings (`background/globals.ts`): Chrome-setting overrides are undone with `clear()`, disabled extensions are persisted and re-enabled on Stop or at startup (`reconcileGlobals`). Owner tabs are reference-counted per profile and **every operation goes through `serial()`** (SPIKES 22). Zoom is folded into the geometry (`zoomedGeometry`) because Chrome ignores real zoom under emulation (SPIKES 19). Don't use `chrome.system.display` (SPIKES 18). Never capture cookies/site data.
- Fonts: Inter comes from `@fontsource-variable/inter` (copied by `scripts/build.mjs`), Selawik lives in `public/fonts`; both SIL OFL 1.1, exposed via `web_accessible_resources`. Aliases only when the target OS's fonts are missing on the host.
- Profiles: built-ins (`BUILT_IN_PROFILES`) + captured/imported ones in `chrome.storage.local['profiles']`, validated by `parseProfile` (imported JSON is untrusted). `SimulationRequest` carries only `profileId`; `resolveRequest` snapshots and re-validates the profile. Import lives on the options page because a file dialog closes the popup.
- Built-in presets are **machine presets** (`src/shared/presets.ts`): identity + geometry (screen, viewport, DPR) + scrollbar mode. Geometry always applies, with a fit-to-window `scale`; display modes (`DisplaySettings`) are a profile layer like regional.
- Scrollbars: overlay via `setDeviceMetricsOverride.scrollbarType`; cross-site iframes don't inherit it, so they get `setScrollbarsHidden`; classic on a macOS host = injected CSS (`src/shared/layout.ts`).
- `isAttached()` checks *our* session via a no-op command, because `getTargets().attached` is true for DevTools/Puppeteer too.
- State: `chrome.storage.session` (per tab) + in-memory cache. Service-worker listeners are registered synchronously at top level.
- Build: esbuild (`scripts/build.mjs`), TypeScript strict, no UI framework. `minimum_chrome_version` 125.

## Commands
- `npm run build` / `npm run dev` (watch) → `dist/` (Load unpacked)
- `npm test` (Vitest, `test/unit`), `npm run typecheck`. On Windows, run from `D:\…` with an uppercase drive letter: from `d:\…` Vitest loads twice and every suite fails with "Cannot read properties of undefined (reading 'config')".
- `npm run test:e2e`: real Chrome + extension (needs Chrome for Testing; branded Chrome 137+ ignores `--load-extension`). Must stay green.

## Conventions
- Pure logic goes in `src/shared/` with unit tests. Chrome-API code goes in `src/background/`.
- Every override layer fails independently: record the error in `state.errors` / `state.children.failures`, never abort the whole apply.
- New CDP methods: check they exist in `devtools-protocol` and that the domain is allowed for `chrome.debugger`. Wrap experimental ones in try/catch with a fallback.
- Add an E2E check in `test/e2e/run.mjs` for every user-visible behaviour, and record new findings in `docs/SPIKES.md`.

## Roadmap status
- ✅ **M1**: OS identity, regional layer in the engine (profile-driven, no popup fields), popup, badge, iframes + workers, E2E.
- **Scope rule:** the extension switches the environment; the developer inspects the result in DevTools. No value fields in the popup, no bug-hunting modes (Trap Mode was removed), no demo/comparison pages: `test/fixtures` exists only for E2E.
- ✅ **M2**: machine presets with screen geometry + fit-to-window, overlay/classic scrollbars (S2; Mac-host CSS fallback unverified), display-mode layer (`setEmulatedMedia`, profile-driven).
- ✅ **M3**: capture this machine (popup), Manage profiles page (import file/paste, export, copy, rename, delete), captured profiles in the popup list, regional JS fallback, popups/`window.open`/OAuth windows inherit the profile.
- ✅ **M4 (v1.0)**: ⌘/Ctrl mapping, font aliasing (Inter/Selawik), diagnostics side panel (main frame) + Markdown copy, Playwright export.
- ✅ **M5 (v1.1)**: browser layer in captured profiles (PLAN §7 M5): zoom, languages, fonts, hardware per tab; minimum font size, DNT, third-party cookies, extensions browser-wide until Stop; Chrome version/GPU/fonts reported.
- Open: verify on a real Mac host (classic-scrollbar CSS, Selawik); diagnostics for iframes; shared/service workers (S3).
