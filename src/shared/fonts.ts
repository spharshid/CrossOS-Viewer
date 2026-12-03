// Font approximation (FR-8). The other OS's system fonts are not installed (and SF Pro cannot be
// bundled), so the font names pages use for them are aliased to bundled metric-compatible stand-ins
// (both SIL OFL 1.1): Mac system font → Inter, Segoe UI → Selawik (designed by Microsoft as a
// metric-compatible Segoe UI fallback). Text then wraps and truncates close to the other machine.
// Pure functions (unit-tested).
import type { OsKind } from './types';

/** Font names that mean "the Mac system font" in real-world CSS. `system-ui` is a keyword and cannot be aliased. */
export const MAC_SYSTEM_FAMILIES = ['-apple-system', 'BlinkMacSystemFont', 'SF Pro', 'SF Pro Text', 'SF Pro Display', 'Helvetica Neue'];
/** Font names that mean "the Windows system font". */
export const WINDOWS_SYSTEM_FAMILIES = ['Segoe UI', 'Segoe UI Variable', 'Segoe UI Variable Text', 'Segoe UI Variable Display'];

const RANGES = {
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext': 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
} as const;

/** Inter variable-weight files, copied to dist/fonts from @fontsource-variable/inter by the build. */
export const INTER_FILES = (['latin', 'latin-ext'] as const).flatMap((subset) =>
  (['normal', 'italic'] as const).map((style) => ({ subset, style, file: `inter-${subset}-wght-${style}.woff2` })));

/** Selawik static weights (public/fonts, from github.com/microsoft/Selawik release 1.01). */
export const SELAWIK_FILES = [
  { weight: 300, file: 'selawkl.woff2' },
  { weight: 350, file: 'selawksl.woff2' },
  { weight: 400, file: 'selawk.woff2' },
  { weight: 600, file: 'selawksb.woff2' },
  { weight: 700, file: 'selawkb.woff2' },
];

const HOST_PLATFORM: Record<OsKind, string> = { mac: 'macOS', windows: 'Windows' };

/** Whether the target OS's system font is missing on this host and must be aliased. */
export function needsFontAlias(target: OsKind, hostPlatform: string): boolean {
  return hostPlatform !== HOST_PLATFORM[target];
}

/**
 * @font-face rules that make the target OS's system-font names resolve to the bundled stand-in.
 * @param fontBase URL of the extension's fonts/ folder (chrome.runtime.getURL('fonts/'))
 */
export function fontAliasCss(target: OsKind, fontBase: string): string {
  const face = (family: string, file: string, descriptors: string) =>
    `@font-face { font-family: ${JSON.stringify(family)}; src: url(${JSON.stringify(fontBase + file)}) format("woff2"); ${descriptors} font-display: block; }`;
  if (target === 'mac') {
    return MAC_SYSTEM_FAMILIES.flatMap((family) => INTER_FILES.map((f) =>
      face(family, f.file, `font-weight: 100 900; font-style: ${f.style}; unicode-range: ${RANGES[f.subset]};`))).join('\n');
  }
  return WINDOWS_SYSTEM_FAMILIES.flatMap((family) => SELAWIK_FILES.map((f) =>
    face(family, f.file, `font-weight: ${f.weight}; font-style: normal;`))).join('\n');
}
