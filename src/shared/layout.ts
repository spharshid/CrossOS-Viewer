// Screen geometry, scrollbar and display-mode helpers. Pure functions (unit-tested).
import type { DisplaySettings, Geometry, ScrollbarMode, Size } from './types';

/**
 * Browser zoom as the page experiences it: a narrower CSS viewport and a higher device pixel ratio.
 * Applied through the emulated geometry because Chrome ignores page zoom on a tab under device
 * emulation (SPIKES finding 19).
 */
export function zoomedGeometry(g: Geometry, zoom: number | null | undefined): Geometry {
  if (!zoom || zoom === 1) return g;
  return {
    screen: g.screen,
    viewport: { width: Math.round(g.viewport.width / zoom), height: Math.round(g.viewport.height / zoom) },
    dpr: Math.round(g.dpr * zoom * 100) / 100,
  };
}

/** How the emulated page is shown in the real tab. */
export interface Fit {
  /** Zoom from emulated CSS px to the real tab (can be above 1). */
  scale: number;
  /** Emulated viewport: the machine's exact width; the height follows the real window. */
  viewport: Size;
}

/**
 * Fills the real tab with the emulated page (FR-3.2). The width is the machine's exact viewport width,
 * because width drives layout (breakpoints, wrapping, columns); the page is zoomed to fill the tab's
 * width and the height follows the window, capped at the machine's screen height. Fitting both sides
 * instead would letterbox the page on any window with a different aspect ratio.
 */
export function fitToWindow(g: Geometry, available: Size | null | undefined): Fit {
  if (!available?.width || !available.height) return { scale: 1, viewport: g.viewport };
  // Rounded down to whole percent so the page never overflows the tab horizontally.
  const scale = Math.max(0.1, Math.floor((available.width / g.viewport.width) * 100) / 100);
  const height = Math.min(g.screen.height, Math.floor(available.height / scale));
  return { scale, viewport: { width: g.viewport.width, height } };
}

/** Parameters for Emulation.setDeviceMetricsOverride. */
export function deviceMetricsFor(g: Geometry, scrollbars: ScrollbarMode, fit: Fit) {
  const scale = fit.scale;
  return {
    width: fit.viewport.width,
    height: fit.viewport.height,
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
