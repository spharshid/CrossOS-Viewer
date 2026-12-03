// Browser layer of a captured profile (M5): Chrome settings of the captured machine. Pure functions
// (unit-tested). How each setting is applied: see background/globals.ts (browser-wide, until Stop)
// and controller.overrideSetFor (per tab).
import type { ReportRow } from './diagnostics';
import type { BrowserSettings, FontFamilies, GlobalChanges } from './types';

/** Common UI and document fonts checked by "Capture this machine" (installed fonts can't be listed without a prompt). */
export const FONT_CANDIDATES = [
  'Arial', 'Helvetica', 'Helvetica Neue', 'Segoe UI', 'SF Pro', 'SF Pro Text', 'SF Mono', 'Roboto', 'Inter', 'Calibri', 'Cambria',
  'Times New Roman', 'Georgia', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Courier New', 'Consolas', 'Menlo', 'Monaco', 'Lucida Grande',
  'Avenir', 'Avenir Next', 'Futura', 'Gill Sans', 'Open Sans', 'Noto Sans', 'Lato', 'Montserrat', 'Poppins', 'Source Sans Pro',
  'Ubuntu', 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji',
];

const str = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
const bool = (v: unknown) => (typeof v === 'boolean' ? v : null);

/** Validates a profile's browser layer (it may come from an imported file); null when it holds nothing. */
export function resolveBrowser(raw: unknown): BrowserSettings | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, any>;
  const languages = Array.isArray(b.languages)
    ? b.languages.filter((l: unknown) => typeof l === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(l)).slice(0, 20)
    : null;
  const f = b.fonts && typeof b.fonts === 'object' ? b.fonts : null;
  const families: FontFamilies | null = f?.families && typeof f.families === 'object'
    ? { standard: str(f.families.standard, 80), serif: str(f.families.serif, 80), sansSerif: str(f.families.sansSerif, 80), fixed: str(f.families.fixed, 80) }
    : null;
  const exts = Array.isArray(b.extensions)
    ? b.extensions
      .filter((e: any) => e && typeof e.id === 'string' && /^[a-p]{32}$/.test(e.id) && typeof e.name === 'string')
      .map((e: any) => ({ id: e.id, name: e.name.slice(0, 80) }))
      .slice(0, 200)
    : null;
  const browser: BrowserSettings = {
    zoom: num(b.zoom, 0.25, 5),
    languages: languages?.length ? languages : null,
    fonts: f ? { defaultSize: num(f.defaultSize, 6, 72), defaultFixedSize: num(f.defaultFixedSize, 6, 72), minimumSize: num(f.minimumSize, 0, 24), families } : null,
    hardware: b.hardware ? { cores: num(b.hardware.cores, 1, 256), memoryGb: num(b.hardware.memoryGb, 0.25, 1024) } : null,
    privacy: b.privacy ? { doNotTrack: bool(b.privacy.doNotTrack), thirdPartyCookies: bool(b.privacy.thirdPartyCookies) } : null,
    extensions: exts,
    gpu: str(b.gpu),
    installedFonts: Array.isArray(b.installedFonts) ? b.installedFonts.filter((x: unknown) => FONT_CANDIDATES.includes(x as string)) : null,
  };
  return Object.values(browser).some((v) => v !== null) ? browser : null;
}

/** Accept-Language / navigator.languages list. Chrome adds the q-values itself. */
export function languageList(languages: string[] | null | undefined): string | undefined {
  return languages?.length ? languages.join(',') : undefined;
}

/** navigator.hardwareConcurrency / deviceMemory as the captured machine reports them (pages and workers). */
export function installNavigatorPatch(cfg: { cores: number | null; memoryGb: number | null }): void {
  const G = globalThis as Record<string, any>;
  if (G.__crossosNavigator) return;
  Object.defineProperty(G, '__crossosNavigator', { value: true });
  const protos = [G.Navigator?.prototype, G.WorkerNavigator?.prototype].filter(Boolean);
  for (const proto of protos) {
    for (const [name, value] of [['hardwareConcurrency', cfg.cores], ['deviceMemory', cfg.memoryGb]] as const) {
      if (value === null || !Object.getOwnPropertyDescriptor(proto, name)) continue;
      Object.defineProperty(proto, name, { get: () => value, configurable: true, enumerable: true });
    }
  }
}

export function navigatorPatchScript(hardware: BrowserSettings['hardware']): string | null {
  if (!hardware || (hardware.cores === null && hardware.memoryGb === null)) return null;
  return `(${installNavigatorPatch.toString()})(${JSON.stringify(hardware)});`;
}

/** Live values the difference report compares against (read in the page and in the service worker). */
export interface BrowserLive {
  chromeVersion: string;
  zoom: number | null;
  languages: string[];
  defaultFontSize: number | null;
  minimumFontSize: number | null;
  cores: number | null;
  memoryGb: number | null;
  doNotTrack: boolean | null;
  thirdPartyCookies: boolean | null;
  gpu: string | null;
  installedFonts: string[] | null;
}

const major = (v: string) => v.split('.')[0] ?? '';
const yesNo = (v: boolean | null) => (v === null ? '?' : v ? 'on' : 'off');

/**
 * Teammate-vs-this-browser rows for the environment report. ok=false means a difference that remains
 * (either it can't be applied, or applying it failed).
 */
export function browserRows(b: BrowserSettings, capturedChrome: string, live: BrowserLive, globals: GlobalChanges | null): ReportRow[] {
  const rows: ReportRow[] = [];
  const row = (label: string, expected: string, actual: string, ok: boolean | null) => rows.push({ label, expected, actual, ok });
  if (capturedChrome) row('Chrome version (not changeable)', capturedChrome, live.chromeVersion, major(capturedChrome) === major(live.chromeVersion));
  if (b.zoom !== null) row('Page zoom', `${Math.round(b.zoom * 100)}%`, live.zoom === null ? '?' : `${Math.round(live.zoom * 100)}%`, live.zoom !== null && Math.abs(live.zoom - b.zoom) < 0.01);
  if (b.languages) row('navigator.languages', b.languages.join(', '), live.languages.join(', '), b.languages.join() === live.languages.join());
  if (b.fonts?.defaultSize) row('Default font size', `${b.fonts.defaultSize}px`, live.defaultFontSize === null ? '?' : `${live.defaultFontSize}px`, live.defaultFontSize === b.fonts.defaultSize);
  if (b.fonts?.minimumSize !== null && b.fonts?.minimumSize !== undefined) row('Minimum font size (browser-wide)', `${b.fonts.minimumSize}px`, `${live.minimumFontSize ?? '?'}px`, live.minimumFontSize === b.fonts.minimumSize);
  if (b.hardware?.cores) row('navigator.hardwareConcurrency', String(b.hardware.cores), String(live.cores), live.cores === b.hardware.cores);
  if (b.hardware?.memoryGb) row('navigator.deviceMemory', String(b.hardware.memoryGb), String(live.memoryGb), live.memoryGb === b.hardware.memoryGb);
  if (b.privacy?.doNotTrack !== null && b.privacy?.doNotTrack !== undefined) row('Do Not Track (browser-wide)', yesNo(b.privacy.doNotTrack), yesNo(live.doNotTrack), live.doNotTrack === b.privacy.doNotTrack);
  if (b.privacy?.thirdPartyCookies !== null && b.privacy?.thirdPartyCookies !== undefined) row('Third-party cookies (browser-wide)', b.privacy.thirdPartyCookies ? 'allowed' : 'blocked', live.thirdPartyCookies === null ? '?' : live.thirdPartyCookies ? 'allowed' : 'blocked', live.thirdPartyCookies === b.privacy.thirdPartyCookies);
  if (b.extensions) {
    const disabled = globals?.disabledExtensions ?? [];
    row('Your extensions the teammate doesn\'t have', 'none', disabled.length ? `disabled until Stop: ${disabled.map((e) => e.name).join(', ')}` : 'none', true);
    const missing = globals?.missingExtensions ?? [];
    row('Teammate\'s extensions you don\'t have', 'none', missing.length ? missing.map((e) => e.name).join(', ') : 'none', missing.length === 0);
  }
  if (b.gpu) row('GPU (not changeable)', b.gpu, live.gpu ?? '?', live.gpu === b.gpu);
  if (b.installedFonts && live.installedFonts) {
    const missing = b.installedFonts.filter((f) => !live.installedFonts!.includes(f));
    row('Teammate\'s fonts you don\'t have', 'none', missing.length ? missing.join(', ') : 'none', missing.length === 0);
  }
  return rows;
}
