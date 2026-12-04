# CrossOS Viewer: Privacy Policy

_Last updated: 4 December 2026_

CrossOS Viewer is a developer tool that makes a browser tab behave like another computer (macOS or Windows): its operating system, screen, scrollbars, fonts, keyboard, timezone, language and selected Chrome settings. It is published by S P Harshid Dev.

**In short: everything stays in your browser. CrossOS Viewer does not send any data anywhere, has no servers, no analytics and no tracking.** It does handle some data locally, inside your browser, to do its job; this policy lists all of it.

## Data handled (Chrome Web Store categories)

| Category | What exactly | Leaves your browser? |
|---|---|---|
| Location | Your timezone and language/region settings, only when you click **Share this machine** (part of the profile) | Only inside the profile file you choose to send |
| Web history | The address of the current tab (not your history list), to skip pages Chrome doesn't allow and to show it in a Diagnostics report you copy | Only inside a report you choose to copy |
| Website content | What the simulated page reports about its environment (screen size, fonts in use, language, …), read to apply the machine and for Diagnostics | No |

No personally identifiable information, health, financial, authentication or personal-communication data is handled, and no record of your activity (clicks, key presses, scrolling) is kept.

## What the extension accesses, and why

| What | Why | Where it goes |
|---|---|---|
| The tab you apply a machine to (through Chrome's debugging interface) | To change what that tab reports (operating system, screen size, timezone, language…) and, when you open Diagnostics, to read those values back and compare them | Nowhere. Used in the tab, kept only while the simulation runs |
| The address (URL) of the current tab | To skip pages Chrome doesn't allow extensions to change, and to show the page address in the Diagnostics report you can copy | Nowhere. Not stored, except inside a report you choose to copy |
| Tabs opened from a simulated tab (pop-ups, new tabs) | So they get the same machine (e.g. a sign-in pop-up) | Nowhere |
| Your machine's settings, when **you** click **Share this machine**: OS version, screen size, display scaling, scrollbar type, timezone, language list, clock format, dark mode / reduced motion / contrast preferences, Chrome zoom, font sizes and default fonts, Do Not Track and third-party cookie settings, the names and IDs of your enabled extensions, your graphics card name, and which common fonts are installed | To build a profile that a teammate can apply to reproduce your environment | Saved in your browser's extension storage and downloaded as a file to **your** computer. It leaves your computer only if you send that file to someone |
| Profiles you import | To apply them | Kept in your browser's extension storage until you delete them |

CrossOS Viewer never reads or stores cookies, passwords, login sessions, your browsing history list, form contents or page text, and never includes them in a profile. Profiles do not contain any page addresses.

## Changes to your browser, and how they are undone

When you apply a captured profile, a few Chrome settings can only be changed for the whole browser: minimum font size, Do Not Track, third-party cookies, and which extensions are turned on (extensions the other machine doesn't have are turned off). These changes last only until you press **Stop** (or close the tab). Your own values come back automatically, also after a browser crash or restart.

## Data sharing and selling

None. No data is sold, shared with third parties, used for advertising, used to determine creditworthiness or for lending, or used for any purpose other than the tool's single purpose described above. The developer receives no data at all.

## Removing your data

Delete profiles in **Manage profiles…**, or uninstall the extension: Chrome then removes everything it stored.

## Contact

S P Harshid Dev: [sp.harshid@gmail.com](mailto:sp.harshid@gmail.com)
Source code: <https://github.com/spharshid/CrossOS-Viewer>
