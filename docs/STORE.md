# Chrome Web Store submission

Everything to paste into the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole), tab by tab.

## Before the first upload

1. Developer account (one time): sign in with **sp.harshid@gmail.com**, turn on 2-Step Verification, pay the registration fee.
2. Account settings: **Publisher name** `S P Harshid Dev`, **contact email** `sp.harshid@gmail.com` (verify it). Trader / non-trader: a free tool published as an individual is usually **non-trader**; choosing trader shows your legal name, phone number and address on the listing.
3. Build the package: `npm install`, then `npm run release` → `release/crossos-viewer-<version>.zip`.
4. Screenshots and promo tile: `npm run store-assets` (needs `CHROME_PATH`, see README) → `release/store/`.
5. Privacy policy URL: the repository must be **public** for this link to work:
   `https://github.com/spharshid/CrossOS-Viewer/blob/main/docs/PRIVACY.md`

Every later update: raise `version` in `public/manifest.json` (and `package.json`), run `npm run release`, upload the new zip.

## Package tab

Upload `release/crossos-viewer-<version>.zip`.

## Store listing tab

**Name:** CrossOS Viewer

**Summary** (max 132 characters):
> View your web app as it behaves on macOS or Windows: OS, screen size and scaling, scrollbars, fonts, keyboard, timezone and more.

**Category:** Developer Tools · **Language:** English

**Description:**
> Check that your web app works on both macOS and Windows without the other machine, and reproduce a teammate's exact environment without their help.
>
> Pick a machine (MacBook Air 13″, MacBook Pro 14″/16″, or a typical Windows laptop at 125/150/200% scaling) and the tab behaves like it:
> • OS identity: User-Agent, navigator.platform, userAgentData and client-hint headers
> • Screen size and display scaling: viewport, screen, devicePixelRatio, media queries
> • Scrollbars: Mac overlay (no layout space) vs Windows classic (~15 px)
> • System fonts: Mac and Windows system-font names use metric-compatible stand-ins (Inter, Selawik)
> • ⌘ ⇄ Ctrl: real key presses report the other OS's shortcut modifier
>
> Share this machine: one click records your OS, screen, scaling, scrollbars, timezone, language, clock, display preferences and Chrome settings into a file. A teammate imports it and their tab behaves like your machine, including timezone and date formats, zoom, fonts, languages and extensions. Ideal for "works on my machine" bugs.
>
> Diagnostics: a side panel shows what the page sees versus what the machine should produce, and copies it as a Markdown table for bug tickets. Profiles also export as Playwright settings for automated tests.
>
> Each tab is independent: put a Mac tab and a Windows tab side by side. Stop restores everything.
>
> Chrome shows "started debugging this browser" while a tab is simulated: that is how the extension applies these changes accurately. Safari's engine and the OS's own drawing (font smoothing, native date pickers) cannot be simulated.
>
> Everything stays in your browser: no servers, no analytics, no data collection. Open source: https://github.com/spharshid/CrossOS-Viewer

**Graphics:** icon 128×128 (`public/icons/icon128.png`, already in the package), screenshots 1280×800 and small promo tile 440×280 from `release/store/`.

**Homepage URL:** https://github.com/spharshid/CrossOS-Viewer
**Support URL:** https://github.com/spharshid/CrossOS-Viewer/issues

## Privacy practices tab

**Single purpose:**
> Make a browser tab behave like a different computer (macOS or Windows, its screen, fonts, keyboard, regional and Chrome settings) so web developers can test and reproduce OS- and machine-specific behaviour.

**Permission justifications:**

| Permission | Justification |
|---|---|
| `debugger` | Core of the extension. Applies the selected machine to the tab the user chooses through the Chrome DevTools Protocol (User-Agent and client hints, screen metrics, scrollbars, media features, timezone/locale, default fonts) and reads the page's environment back for the Diagnostics report. Only attached to tabs where the user clicks Apply, and to pop-ups those tabs open; detached on Stop. |
| `tabs` | Finds the active tab to apply to, skips pages Chrome doesn't allow (chrome://, Web Store), re-fits the emulated screen when the window is resized, and gives pop-ups opened from a simulated tab the same machine. |
| `storage` | Stores the user's saved machine profiles, last selection and per-tab simulation state locally. |
| `sidePanel` | Shows the Diagnostics report next to the page. |
| `fontSettings` | "Share this machine" records the user's Chrome font sizes and default fonts; applying a profile sets the minimum font size until Stop. |
| `privacy` | "Share this machine" records the Do Not Track and third-party-cookie settings; applying a profile sets them until Stop, then hands them back. |
| `management` | "Share this machine" records which extensions are enabled (name and ID only), because other extensions change how pages behave. Applying a profile turns off extensions the other machine doesn't have until Stop, then turns them back on. |
| `web_accessible_resources` (fonts, all sites) | Bundled stand-in fonts (Inter, Selawik; SIL OFL 1.1) must be loadable by the simulated page to replace the other OS's system fonts. |

**Remote code:** No, I am not using remote code. All scripts are in the package.

**Data usage:** the extension does not collect or transmit user data. Nothing leaves the browser except a profile file the user downloads and shares themselves. Certify that data is not sold, not used for unrelated purposes, and not used for creditworthiness or lending.

**Privacy policy URL:** `https://github.com/spharshid/CrossOS-Viewer/blob/main/docs/PRIVACY.md`

## Distribution tab

Choose **Public**, **Unlisted** (installable by anyone with the link, not in search) or **Private** (only specified testers). All regions.

## Review notes

The `debugger`, `management` and `privacy` permissions get a closer review, which can take longer than for simple extensions. If the reviewer asks, point to the justifications above and the source repository.
