// Screen geometry, scrollbar and display-mode helpers. Pure functions (unit-tested).
import type { DisplaySettings, Geometry, ScrollbarMode, Size } from './types';

/**
 * Zoom that fits the emulated viewport into the real tab, like DevTools Device Mode (FR-3.2).
 * Never enlarges; rounded down to whole percent so the page never overflows the tab.
 */
export function fitScale(viewport: Size, available: Size | null | undefined): number {
  if (!available?.width || !available.height) return 1;
  const s = Math.min(1, available.width / viewport.width, available.height / viewport.height);
  return Math.floor(s * 100) / 100;
}

/** Parameters for Emulation.setDeviceMetricsOverride. */
export function deviceMetricsFor(g: Geometry, scrollbars: ScrollbarMode, scale: number) {
  return {
    width: g.viewport.width,
    height: g.viewport.height,
    deviceScaleFactor: g.dpr,
    mobile: false,
    screenWidth: g.screen.width,
    screenHeight: g.screen.height,
    scale,
    // CDP can only switch to overlay; "default" keeps the host's own scrollbars (classic on Windows/Linux).
    scrollbarType: scrollbars === 'overlay' ? 'overlay' : 'default',
  } as const;
}

/** Width of a classic Chrome scrollbar on Windows, in CSS px. */
export const CLASSIC_SCROLLBAR_WIDTH = 15;

/**
 * CSS that gives an overlay-scrollbar host (macOS) Windows-style scrollbars that take layout space.
 * CDP has no "classic" option, so this is the FR-5.2 fallback. Elements where the page itself sets
 * `scrollbar-width`/`scrollbar-color` keep their native behaviour (Chrome 121+ ignores ::-webkit-scrollbar there).
 */
export const CLASSIC_SCROLLBAR_CSS = `
::-webkit-scrollbar { width: ${CLASSIC_SCROLLBAR_WIDTH}px; height: ${CLASSIC_SCROLLBAR_WIDTH}px; }
::-webkit-scrollbar-track { background: #f1f1f1; }
::-webkit-scrollbar-thumb { background: #c1c1c1; border: 3px solid #f1f1f1; border-radius: 8px; }
::-webkit-scrollbar-thumb:hover { background: #a8a8a8; }
::-webkit-scrollbar-corner { background: #f1f1f1; }`;

/**
 * Script for Page.addScriptToEvaluateOnNewDocument that adds a stylesheet before any page script.
 * Uses a constructable stylesheet because <html> does not exist yet at that point.
 */
export function styleInjectionScript(css: string): string {
  return `(() => { try { const s = new CSSStyleSheet(); s.replaceSync(${JSON.stringify(css)}); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; } catch {} })()`;
}

/** Media features for Emulation.setEmulatedMedia; null when the display layer changes nothing. */
export function mediaFeaturesFor(d: DisplaySettings | null): { name: string; value: string }[] | null {
  if (!d) return null;
  const features: { name: string; value: string }[] = [];
  if (d.colorScheme) features.push({ name: 'prefers-color-scheme', value: d.colorScheme });
  if (d.reducedMotion) features.push({ name: 'prefers-reduced-motion', value: d.reducedMotion });
  if (d.forcedColors) features.push({ name: 'forced-colors', value: d.forcedColors });
  return features.length ? features : null;
}
