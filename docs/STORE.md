# Chrome Web Store submission guide

Field-by-field answers for the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole). Copy the text in the boxes as it is.

**Publisher:** S P Harshid Dev · **Contact:** sp.harshid@gmail.com · **Source:** https://github.com/spharshid/CrossOS-Viewer

## 0. Before you start

1. **Push the repository to GitHub and make it public.** The privacy policy link below only works for a public repo.
2. **Build the upload file:** `npm install`, then `npm run release` → `release\crossos-viewer-1.1.1.zip`.
3. **Make the images:** `npm run store-assets` (needs `CHROME_PATH` pointing to Chrome for Testing, see README) → `release\store\`.

## 1. Account (Settings, once)

| Field | Enter |
|---|---|
| Publisher name | `S P Harshid Dev` |
| Contact email | `sp.harshid@gmail.com`, then click the link in the verification email |
| Trader / non-trader declaration | **Non-trader**: a free extension published as an individual, not as a business. (Trader would show your legal name, phone number and address on the listing.) |
| Physical address | Only asked of traders or items that sell something: not needed |
| Verified publisher / website | Optional, leave empty |
| 2-Step Verification | Must be on for the Google account (the dashboard won't publish without it) |

## 2. New item → Package

Click **New item**, upload `release\crossos-viewer-1.1.1.zip`.

## 3. Store listing

**Description** (Product details):
```
Check that your web app works on both macOS and Windows without the other machine, and reproduce a teammate's exact environment without their help.

PICK A MACHINE
MacBook Air 13", MacBook Pro 14" and 16", or a typical Windows laptop at 125%, 150% or 200% display scaling. The tab then behaves like that machine:
• OS identity: User-Agent, navigator.platform, userAgentData and client-hint headers
• Screen and display scaling: viewport width, screen, devicePixelRatio, media queries
• Scrollbars: Mac overlay scrollbars (no layout space) vs Windows classic (~15 px)
• System fonts: Mac and Windows system-font names use metric-compatible stand-ins (Inter, Selawik)
• ⌘ ⇄ Ctrl: real key presses report the other OS's shortcut key
The page always lays out at the machine's exact width and is zoomed to fill your window.

SHARE A MACHINE
"Share this machine" records your OS, screen, scaling, scrollbars, timezone, language, clock, display preferences and Chrome settings into a file. A teammate imports it and their tab behaves like your computer: timezone and date formats, zoom, fonts, languages, even which extensions are on. Ideal for "works on my machine" bugs.

DIAGNOSTICS
A side panel compares what the page sees with what the machine should produce, field by field, and copies it as a Markdown table for bug tickets. Profiles also export as Playwright settings for automated tests.

GOOD TO KNOW
• Each tab is independent: put a Mac tab and a Windows tab side by side. Stop restores everything.
• While a tab is simulated, Chrome shows "started debugging this browser". That is how the extension applies these changes accurately.
• A captured profile can change a few Chrome settings for the whole browser (minimum font size, Do Not Track, third-party cookies, enabled extensions) until you press Stop; your own settings then come back.
• Not simulated: Safari's engine, and the OS's own drawing (font smoothing, native date pickers).

PRIVACY
Everything stays in your browser: no servers, no analytics, no tracking. Open source: https://github.com/spharshid/CrossOS-Viewer
```

| Field | Enter |
|---|---|
| Category | **Developer Tools** |
| Language | **English** |
| Store icon (128×128) | `public\icons\icon128.png` |
| Global promo video | Leave empty (optional) |
| Screenshots (1280×800, 1–5) | `release\store\screenshot-1-machines.png`, `screenshot-2-share.png`, `screenshot-3-diagnostics.png` |
| Small promo tile (440×280) | `release\store\promo-small-440x280.png` |
| Marquee promo tile (1400×560) | Leave empty (optional; only needed to be featured on the store's front page) |
| Official URL | **None** (it requires owning a verified website) |
| Homepage URL | `https://github.com/spharshid/CrossOS-Viewer` |
| Support URL | `https://github.com/spharshid/CrossOS-Viewer/issues` |
| Mature content | **No** |

## 4. Privacy

**Single purpose description:**
```
Make a browser tab behave like a different computer (macOS or Windows: its OS, screen, scrollbars, fonts, keyboard, regional and Chrome settings) so web developers can test and reproduce OS- and machine-specific behaviour.
```

**Permission justifications** (one box per permission):

| Permission | Paste |
|---|---|
| `debugger` | `Core of the extension. Applies the selected machine to the tab the user chooses through the Chrome DevTools Protocol (User-Agent and client hints, screen metrics, scrollbars, media features, timezone/locale, default fonts) and reads the page environment back for the Diagnostics report. Attached only to tabs where the user clicks Apply and to pop-ups those tabs open; detached on Stop.` |
| `tabs` | `Finds the active tab to apply to, skips pages Chrome does not allow (chrome://, Web Store), keeps the emulated screen fitted when the window or tab size changes, and gives pop-ups opened from a simulated tab the same machine.` |
| `storage` | `Stores the user's saved machine profiles, last selection and per-tab simulation state locally in the browser.` |
| `sidePanel` | `Shows the Diagnostics report next to the page.` |
| `fontSettings` | `"Share this machine" records the user's Chrome font sizes and default fonts so a teammate can reproduce them; applying such a profile sets the minimum font size until the user presses Stop.` |
| `privacy` | `"Share this machine" records the Do Not Track and third-party-cookie settings; applying such a profile sets them until the user presses Stop, then hands them back to the user.` |
| `management` | `"Share this machine" records which extensions are enabled (name and ID only), because other extensions change how pages behave. Applying such a profile turns off extensions the other machine does not have until the user presses Stop, then turns them back on.` |
| Host permissions / `web_accessible_resources` (if asked) | `No host permissions are requested. The bundled stand-in fonts (Inter and Selawik, SIL Open Font License) are web-accessible so a simulated page can load them in place of the other OS's system fonts.` |

**Remote code:** select **No, I am not using remote code**. All scripts are in the package; scripts injected into pages are built into the extension.

**Data usage**: what user data the extension handles. The store requires declaring data even when it never leaves the browser, so tick exactly these:

| Checkbox | Tick? | Why |
|---|---|---|
| Personally identifiable information | No | |
| Health information | No | |
| Financial and payment information | No | |
| Authentication information | No | |
| Personal communications | No | |
| **Location** | **Yes** | Timezone and language/region are part of a shared profile |
| **Web history** | **Yes** | The current tab's address is checked (skip chrome:// pages) and shown in the Diagnostics report |
| User activity | No | Key presses are only re-labelled (Ctrl ⇄ ⌘), never recorded |
| **Website content** | **Yes** | The page's environment (screen size, fonts, language) is read to apply the machine and for Diagnostics |

Then tick all three certifications: data is **not sold or transferred** to third parties, **not used or transferred for purposes unrelated** to the item's single purpose, and **not used or transferred to determine creditworthiness or for lending**.

**Privacy policy URL:**
```
https://github.com/spharshid/CrossOS-Viewer/blob/main/docs/PRIVACY.md
```

## 5. Distribution

| Field | Choose |
|---|---|
| Payments | **Free of charge** |
| Visibility | **Public** (in search), **Unlisted** (only people with the link), or **Private** (only listed testers) |
| Regions | **All regions** |

## 6. Test instructions (if the dashboard shows this tab)

```
No account or login needed.
1. Open any https web page and click the CrossOS Viewer toolbar icon.
2. Pick "MacBook Pro 14″ · macOS 15" and click "Apply to this tab". Chrome shows "started debugging this browser"; this is expected (the extension uses chrome.debugger).
3. Open DevTools → Console: navigator.platform is "MacIntel", innerWidth is 1512, devicePixelRatio is 2. Pick a Windows laptop and Re-apply: "Win32", 1280, 1.5.
4. Click "Diagnostics" for a field-by-field report. Click "Stop" to restore everything.
5. "Share this machine" downloads this computer's profile as a JSON file; "Manage profiles…" imports such files.
Source code: https://github.com/spharshid/CrossOS-Viewer
```

## 7. Submit

Click **Submit for review**. The `debugger`, `management` and `privacy` permissions get a closer look, so review can take longer than for simple extensions. If the reviewer asks questions, answer with the justifications above and the source link.

## Every update later

1. Raise `version` in `public\manifest.json` and `package.json` (e.g. 1.1.1 → 1.1.2).
2. `npm run release`, then upload the new zip under **Package** and submit again.
3. If the store listing or privacy answers changed, update them in the same submission.
