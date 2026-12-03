# CrossOS Viewer

Chrome extension to view your web app as it behaves on **macOS** or **Windows**, without the other machine.

Use it to:
- **Test OS-specific behaviour:** UI or logic that branches on the OS, OS-specific download links, shortcut hints (⌘ vs Ctrl), analytics and API payloads that include platform info.
- **Reproduce a teammate's or user's machine** without their help, per tab, side by side.

There is nothing to configure: pick a profile, apply, then use the app and DevTools as usual (Console, Network, Elements) to see what changes.

Coming next: keyboard modifiers (⌘ ⇄ Ctrl), stand-in system fonts and a diagnostics panel (M4). See the roadmap.

> **Status: Milestone 3 (v0.3).** Machine presets (OS identity, screen and scaling, scrollbars) plus **Capture this machine / import**: reproduce a teammate's exact machine, including their timezone, locale, clock and display settings. See [docs/PLAN.md](docs/PLAN.md) for the roadmap.

## What it does (v0.3)

Pick a machine, for example **MacBook Pro 14″** or **Windows laptop 14″ FHD · 150%**, and the tab behaves like it:

| Layer | What the page sees |
|---|---|
| **OS identity** (macOS 15 / Windows 11) | `User-Agent` header + `navigator.userAgent`, `navigator.platform` (`MacIntel` / `Win32`), `navigator.userAgentData` incl. high-entropy hints, `Sec-CH-UA-Platform*` headers |
| **Screen & scaling** | Viewport (`innerWidth/innerHeight`, `100vw/vh`), `screen.width/height`, `devicePixelRatio`, media queries, `srcset`. E.g. MacBook Pro 14″ = 1512×855 @2x, Windows 14″ FHD @150% = 1280×590 @1.5x. If your window is smaller, the page is zoomed out to fit but still lays out at full size (the badge tooltip shows the %). |
| **Scrollbars** | Mac: overlay (0 px, the page is wider). Windows: classic (~15 px, content narrower). |

It applies to the page, cross-site iframes and Web Workers, from the very first script on the page.

Built-in presets keep your own timezone, locale, clock, dark mode, reduced motion and contrast settings, because those depend on the machine, not on the OS. A **captured profile** carries the other machine's values:

| Layer (captured profiles) | What the page sees |
|---|---|
| **Timezone, locale, clock** | `Date` (local time, `getTimezoneOffset()`, `toString()`), `Intl` defaults, `toLocaleString()`, `navigator.language(s)`, `Accept-Language` |
| **Display** | `prefers-color-scheme`, `prefers-reduced-motion`, `forced-colors` |

Chrome 158+ no longer lets extensions change the timezone or `Intl` locale directly, so on those versions the extension emulates `Date` and `Intl` in JavaScript (the popup says so). Native date pickers still show your own format. Details in [docs/SPIKES.md](docs/SPIKES.md).

**Not simulated:** Safari/WebKit engine behaviour (use Playwright WebKit), native rendering (font smoothing, native date pickers and dropdowns).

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
2. Pick a **Machine** (macOS or Windows laptop).
3. **Apply to this tab**. The tab reloads with the simulated environment and the badge shows `MAC` or `WIN`.
4. **Stop** restores your real environment.

While active, Chrome shows a *"CrossOS Viewer started debugging this browser"* bar. That's how the extension applies overrides accurately. Clicking **Cancel** on it stops the simulation.

Each tab is independent, so you can put a macOS tab and a Windows tab side by side.

### Reproduce a teammate's machine

1. The teammate opens the popup on their machine and clicks **Capture this machine**. Everything is recorded automatically: OS, screen, scaling, scrollbars, timezone, locale, clock, display settings.
2. They open **Manage profiles…**, click **Export** (or **Copy**) and send you the file or text.
3. You open **Manage profiles…**, choose the file (or paste the text) and click **Import**.
4. Pick their profile in the popup and **Apply**. Popups and new tabs opened from that tab (OAuth, `window.open`) get the same profile.

Teams can keep a shared folder of their real machines' profiles.

### Check what the page sees

Open DevTools on the tab, for example:
- Console: `navigator.platform`, `navigator.userAgent`, `navigator.userAgentData.platform`, `innerWidth`, `devicePixelRatio`, `new Date().toString()`, `Intl.DateTimeFormat().resolvedOptions()`
- Network: the `User-Agent` and `Sec-CH-UA-Platform` request headers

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
Screenshots and the probe JSON go to `test/e2e/output/`.

## Project layout

```
src/background/   service worker: controller, CDP engine, UA builder, state, badge
src/popup/        popup UI, Capture this machine
src/options/      Manage profiles page (import, export, rename, delete)
src/shared/       types, machine presets, profile validation, locale + layout helpers, Date/Intl patch (pure, unit-tested)
public/           manifest.json, icons
test/unit/        Vitest
test/e2e/         Puppeteer end-to-end run
test/fixtures/    probe page used by the E2E run
docs/             PLAN.md (requirements + roadmap), SPIKES.md (verified findings)
```
