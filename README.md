# CrossOS Viewer

Chrome extension to view your web app as it behaves on **macOS** or **Windows**, without the other machine.

Use it to:
- **Test OS-specific behaviour:** UI or logic that branches on the OS, OS-specific download links, shortcut hints (⌘ vs Ctrl), analytics and API payloads that include platform info.
- **Reproduce a teammate's or user's machine** without their help, per tab, side by side.

There is nothing to configure: pick a profile, apply, then use the app and DevTools as usual (Console, Network, Elements) to see what changes.

Coming next: screen size and density (why a 14" Windows laptop feels cramped next to a 14" MacBook), scrollbars and display modes (M2), then **Capture this machine + import** (M3): a teammate captures their Mac once, including its timezone and locale, and anyone can apply that exact machine. Later: keyboard modifiers and fonts. See the roadmap.

> **Status: Milestone 1 (v0.1).** OS identity. The timezone/locale/clock layer is built into the engine and will be set by captured profiles in M3. See [docs/PLAN.md](docs/PLAN.md) for the roadmap.

## What it does (v0.1)

Per tab, with one click:

| Layer | What the page sees |
|---|---|
| **OS identity** (macOS 14/15 Apple Silicon or Intel, Windows 10/11) | `User-Agent` header + `navigator.userAgent`, `navigator.platform` (`MacIntel` / `Win32`), `navigator.userAgentData` incl. high-entropy hints, `Sec-CH-UA-Platform*` headers |

It applies to the page, cross-site iframes and Web Workers, from the very first script on the page.

Built-in presets keep your own timezone, locale and clock, because those depend on the machine, not on the OS. A captured profile (M3) carries the other machine's values.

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
2. Pick an **Operating system** (macOS or Windows preset).
3. **Apply to this tab**. The tab reloads with the simulated environment and the badge shows `MAC` or `WIN`.
4. **Stop** restores your real environment.

While active, Chrome shows a *"CrossOS Viewer started debugging this browser"* bar. That's how the extension applies overrides accurately. Clicking **Cancel** on it stops the simulation.

Each tab is independent, so you can put a macOS tab and a Windows tab side by side.

To check what the page sees, open DevTools on the tab, for example:
- Console: `navigator.platform`, `navigator.userAgent`, `navigator.userAgentData.platform`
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
src/popup/        popup UI
src/shared/       types, OS presets, locale helpers (pure, unit-tested)
public/           manifest.json, icons
test/unit/        Vitest
test/e2e/         Puppeteer end-to-end run
test/fixtures/    probe page used by the E2E run
docs/             PLAN.md (requirements + roadmap), SPIKES.md (verified findings)
```
