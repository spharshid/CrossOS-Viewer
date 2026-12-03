# CrossOS Viewer

Chrome extension to view your web app as it behaves on **macOS** or **Windows**, without the other machine.

Use it to:
- **Check that functionality, CSS, animation and UI work on both OSes:** layout at the other machine's screen size and scaling, scrollbars, system fonts, ⌘ vs Ctrl shortcuts, code that branches on the OS, OS fields in API payloads.
- **Reproduce a teammate's or user's machine** without their help, including their timezone, locale and display settings.

There is nothing to configure: pick a machine, apply, then use the app and DevTools as usual.

> **Status: v1.1.** All five milestones are done. See [docs/PLAN.md](docs/PLAN.md) for requirements and [docs/SPIKES.md](docs/SPIKES.md) for what was verified in real Chrome.

## What it does

Pick a machine, for example **MacBook Pro 14″** or **Windows laptop 14″ FHD · 150%**, and the tab behaves like it:

| Layer | What the page sees |
|---|---|
| **OS identity** (macOS 15 / Windows 11) | `User-Agent` header + `navigator.userAgent`, `navigator.platform` (`MacIntel` / `Win32`), `navigator.userAgentData` incl. high-entropy hints, `Sec-CH-UA-Platform*` headers |
| **Screen & scaling** | Viewport (`innerWidth/innerHeight`, `100vw/vh`), `screen.width/height`, `devicePixelRatio`, media queries, `srcset`. E.g. MacBook Pro 14″ = 1512 px wide @2x, Windows 14″ FHD @150% = 1280 px wide @1.5x. The page always lays out at the machine's exact **width** and is zoomed to fill your window; the **height** follows your window (the popup shows both). |
| **Scrollbars** | Mac: overlay (0 px, the page is wider). Windows: classic (~15 px, content narrower). |
| **System fonts** | On a Windows host, `-apple-system`, `BlinkMacSystemFont`, `SF Pro`, `Helvetica Neue` use **Inter**. On a Mac host, `Segoe UI` uses **Selawik**. Both are metric-compatible stand-ins, so text wraps and truncates close to the real machine. `font-family: system-ui` can't be aliased (the diagnostics panel flags it). |
| **⌘ ⇄ Ctrl** | When the host OS differs, a real Ctrl press reaches the page as ⌘ (`metaKey`, `key: "Meta"`), and vice versa, with `isTrusted` intact. The browser's own shortcuts are unchanged (Ctrl+C still copies on Windows). |

It applies to the page, cross-site iframes, Web Workers and popups opened from the tab (OAuth, `window.open`), from the very first script on the page.

Built-in machines keep your own timezone, locale, clock, dark mode, reduced motion and contrast settings, because those depend on the machine, not on the OS. A **captured profile** carries the other machine's values:

| Layer (captured profiles) | What the page sees |
|---|---|
| **Timezone, locale, clock** | `Date` (local time, `getTimezoneOffset()`, `toString()`, parsing), `Intl` defaults, `toLocaleString()`, `navigator.language(s)`, `Accept-Language` |
| **Display** | `prefers-color-scheme`, `prefers-reduced-motion`, `forced-colors` |

Chrome 158+ no longer lets extensions change the timezone or `Intl` locale directly, so on those versions the extension emulates `Date` and `Intl` in JavaScript (the popup says so).

A captured profile also carries the other machine's **Chrome settings**:

| Teammate's setting | Applied as | Undone on Stop |
|---|---|---|
| Page zoom | Part of the emulated screen: narrower CSS viewport, higher pixel ratio | Automatically |
| Language list | `navigator.languages`, `Accept-Language` | Automatically |
| Default font size and default fonts | This tab only | Automatically |
| CPU cores, device memory | `navigator.hardwareConcurrency`, `navigator.deviceMemory` (pages and workers) | Automatically |
| Minimum font size, Do Not Track, third-party cookies | **All of Chrome** (Chrome only has browser-wide switches for these) | Your own values come back |
| Extensions you have that they don't | **Turned off in all of Chrome** | Turned back on |
| Extensions they have that you don't, Chrome version, GPU, installed fonts | Listed in the popup and Diagnostics (can't be installed or changed) | n/a |

Browser-wide changes stay while any tab uses that profile (an OAuth popup closing doesn't undo them) and are undone even after a crash. Never captured: cookies, logins and site data (a profile would otherwise carry the teammate's login session), `chrome://flags` and company policies (no extension can read them).

**Not simulated:** your Chrome version, VPN/proxy/network location, Safari/WebKit engine behaviour (use Playwright WebKit or real Safari), native rendering (font smoothing, native date pickers and dropdowns), trackpad momentum scrolling.

## Install (development)

Requirements: **Node 20+**, **Chrome 125+** (or Edge).

```bash
git clone https://github.com/spharshid/CrossOS-Viewer.git
cd CrossOS-Viewer
npm install
npm run build          # or: npm run dev  (rebuilds on save)
```

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. **Load unpacked** → select the `dist/` folder
4. Pin **CrossOS Viewer** from the puzzle-piece menu

After `npm run dev` rebuilds, click the reload ↻ icon on the extension card (needed for background changes; popup changes apply the next time you open it).

## Use

1. Open your app tab, click the CrossOS Viewer icon.
2. Pick a **Machine**.
3. **Apply to this tab**. The tab reloads with the simulated environment and the badge shows `MAC` or `WIN`.
4. **Stop** restores your real environment.

While active, Chrome shows a *"CrossOS Viewer started debugging this browser"* bar. That's how the extension applies overrides accurately. Clicking **Cancel** on it stops the simulation.

Each tab is independent, so you can put a macOS tab and a Windows tab side by side.

### Reproduce a teammate's machine

1. The teammate opens the popup on their machine (on the tab where they saw the issue) and clicks **Share this machine**. Everything is recorded automatically: OS, screen, scaling, scrollbars, timezone, locale, clock, display settings and the Chrome settings above. The file lands in their Downloads and the text is copied, ready to send.
2. You open **Manage profiles…**, choose the file (or paste the text) and click **Import**.
3. Pick their profile in the popup and **Apply**.

Profiles can also be exported again later from **Manage profiles…** (Export / Copy).

Teams can keep a shared folder of their real machines' profiles.

### Check what the page sees

- **Diagnostics** (popup link) opens a side panel comparing what the page sees with what the profile should produce, field by field (✅/⚠️). **Copy as Markdown** pastes it into a bug ticket.
- Or use DevTools: `navigator.platform`, `innerWidth`, `devicePixelRatio`, `new Date().toString()`, `Intl.DateTimeFormat().resolvedOptions()` in the Console; `User-Agent` and `Sec-CH-UA-Platform` in Network.

### Automated tests

**Manage profiles… → Playwright** copies a Playwright `use` block (viewport, screen, scaling, user agent, locale, timezone, display settings) for any profile, so CI can run in the same environment. Playwright can't set `navigator.platform`/`userAgentData`, so OS checks still need the extension.

## Tests

```bash
npm test              # unit tests (Vitest)
npm run typecheck
npm run test:e2e      # loads the extension into a real Chrome and checks everything end to end
```
`test:e2e` needs a Chrome that still allows `--load-extension`. **Branded Google Chrome 137+ ignores that flag**, so install Chrome for Testing:
```bash
npx @puppeteer/browsers install chrome@stable
# then (path printed by the command above):
CHROME_PATH="<path-to-chrome>" npm run test:e2e
```
Screenshots and the probe JSON go to `test/e2e/output/`. On Windows, run the commands from a path with an uppercase drive letter (`D:\…`); from `d:\…` Vitest loads twice and every suite fails.

## Publish to the Chrome Web Store

```bash
npm run release        # store build (no test hook) → release/crossos-viewer-<version>.zip
CHROME_PATH="<path-to-chrome>" npm run store-assets   # screenshots + promo tile → release/store/
```
Listing texts, permission justifications and dashboard answers: [docs/STORE.md](docs/STORE.md). Privacy policy: [docs/PRIVACY.md](docs/PRIVACY.md). Raise `version` in `public/manifest.json` and `package.json` before every upload.

## Author

S P Harshid Dev · [sp.harshid@gmail.com](mailto:sp.harshid@gmail.com)

## Project layout

```
src/background/   service worker: controller, CDP engine, UA builder, profiles, browser-wide settings, state, badge
src/popup/        popup UI, Share this machine (capture + download)
src/options/      Manage profiles page (import, export, rename, delete, Playwright)
src/panel/        Diagnostics side panel
src/shared/       types, presets, profile validation, layout, fonts, diagnostics, Playwright export,
                  Date/Intl and ⌘/Ctrl page patches (pure, unit-tested)
public/           manifest.json, icons, fonts/ (Selawik, SIL OFL 1.1)
test/unit/        Vitest
test/e2e/         Puppeteer end-to-end run
test/fixtures/    probe page used by the E2E run
docs/             PLAN.md (requirements + roadmap), SPIKES.md (verified findings)
```

Inter (SIL OFL 1.1) is copied into `dist/fonts` from `@fontsource-variable/inter` at build time.
