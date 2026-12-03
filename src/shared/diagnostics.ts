// Environment report (FR-9.1): what the page actually sees vs what the active profile should produce.
// collectPageEnvironment is serialised and evaluated in the page, so it must stay self-contained.
import { FONT_CANDIDATES } from './browser-settings';
import type { ResolvedSimulation, Size } from './types';

export interface PageEnvironment {
  url: string;
  platform: string;
  uaDataPlatform: string | null;
  viewport: string;
  screen: string;
  dpr: number;
  scrollbarWidth: number;
  timeZone: string;
  locale: string;
  hourCycle: string | null;
  language: string;
  dark: boolean;
  reducedMotion: boolean;
  forcedColors: boolean;
  bodyFont: string;
  languages: string[];
  /** Pixel size of `font-size: medium`, i.e. Chrome's default font size. */
  defaultFontSize: number | null;
  cores: number | null;
  memoryGb: number | null;
  /** WebGL renderer string. */
  gpu: string | null;
  /** Which of the candidate fonts are installed (measured, so it works without any permission). */
  installedFonts: string[] | null;
}

/** Also used by "Capture this machine" in the popup. */
export function collectPageEnvironment(fontCandidates: string[] = []): PageEnvironment {
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;top:-9999px;width:100px;height:100px;overflow:scroll';
  document.documentElement.appendChild(box);
  const scrollbarWidth = box.offsetWidth - box.clientWidth;
  box.remove();
  const ro = Intl.DateTimeFormat().resolvedOptions();
  const mq = (q: string) => matchMedia(q).matches;
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;top:-9999px;font-size:medium';
  document.documentElement.appendChild(probe);
  const defaultFontSize = parseFloat(getComputedStyle(probe).fontSize) || null;
  probe.remove();
  let gpu: string | null = null;
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    gpu = gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : null;
  } catch { /* no WebGL */ }
  let installedFonts: string[] | null = null;
  try {
    const ctx = document.createElement('canvas').getContext('2d')!;
    const width = (font: string) => { ctx.font = font; return ctx.measureText('mmmmmmmmmmlli1WwQ@#').width; };
    const bases = ['monospace', 'serif', 'sans-serif'];
    const baseWidths = bases.map((b) => width(`72px ${b}`));
    installedFonts = fontCandidates.filter((f) => bases.some((b, i) => width(`72px "${f}", ${b}`) !== baseWidths[i]));
  } catch { /* no canvas */ }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    url: location.href,
    platform: navigator.platform,
    uaDataPlatform: (navigator as Navigator & { userAgentData?: { platform: string } }).userAgentData?.platform ?? null,
    viewport: `${innerWidth}×${innerHeight}`,
    screen: `${screen.width}×${screen.height}`,
    dpr: devicePixelRatio,
    scrollbarWidth,
    timeZone: ro.timeZone,
    locale: ro.locale,
    hourCycle: new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle ?? null,
    language: navigator.language,
    dark: mq('(prefers-color-scheme: dark)'),
    reducedMotion: mq('(prefers-reduced-motion: reduce)'),
    forcedColors: mq('(forced-colors: active)'),
    bodyFont: document.body ? getComputedStyle(document.body).fontFamily : '',
    languages: [...navigator.languages],
    defaultFontSize,
    cores: nav.hardwareConcurrency ?? null,
    memoryGb: nav.deviceMemory ?? null,
    gpu,
    installedFonts,
  };
}

export function collectExpression(): string {
  return `(${collectPageEnvironment.toString()})(${JSON.stringify(FONT_CANDIDATES)})`;
}

export interface ReportRow {
  label: string;
  expected: string;
  actual: string;
  /** null = informational (nothing to compare). */
  ok: boolean | null;
}

const MAC_FONT_NAMES = /-apple-system|BlinkMacSystemFont|SF Pro/i;

/** @param viewport the emulated viewport actually set (machine width; height follows the window) */
export function diagnose(env: PageEnvironment, resolved: ResolvedSimulation, viewport: Size = resolved.preset.geometry.viewport): ReportRow[] {
  const { preset, regional: r, display: d } = resolved;
  const g = preset.geometry;
  const rows: ReportRow[] = [];
  const row = (label: string, expected: string, actual: string, ok = expected === actual) => rows.push({ label, expected, actual, ok });

  row('navigator.platform', preset.os === 'mac' ? 'MacIntel' : 'Win32', env.platform);
  row('userAgentData.platform', preset.os === 'mac' ? 'macOS' : 'Windows', env.uaDataPlatform ?? '(none)');
  row('Viewport (innerWidth×innerHeight)', `${viewport.width}×${viewport.height}`, env.viewport);
  row('Screen', `${g.screen.width}×${g.screen.height}`, env.screen);
  row('devicePixelRatio', String(g.dpr), String(env.dpr));
  row('Scrollbars', preset.scrollbars === 'overlay' ? 'overlay (0 px)' : 'classic (takes space)', env.scrollbarWidth > 0 ? `classic (${env.scrollbarWidth} px)` : 'overlay (0 px)',
    (env.scrollbarWidth > 0) === (preset.scrollbars === 'classic'));
  if (r?.timezone) row('Timezone', r.timezone, env.timeZone);
  if (r?.locale) {
    row('Intl locale', r.locale, env.locale, env.locale.split('-u-')[0] === r.locale);
    row('navigator.language', r.locale, env.language);
  }
  if (r?.hourCycle) row('Clock', r.hourCycle === 'h12' ? '12-hour' : '24-hour', env.hourCycle === 'h11' || env.hourCycle === 'h12' ? '12-hour' : '24-hour');
  if (d?.colorScheme) row('prefers-color-scheme', d.colorScheme, env.dark ? 'dark' : 'light');
  if (d?.reducedMotion) row('prefers-reduced-motion', d.reducedMotion, env.reducedMotion ? 'reduce' : 'no-preference');
  if (d?.forcedColors) row('forced-colors', d.forcedColors, env.forcedColors ? 'active' : 'none');
  if (/\bsystem-ui\b/.test(env.bodyFont)) {
    rows.push({ label: 'Page font', expected: 'named system fonts', actual: `${env.bodyFont} (system-ui can't be aliased, text uses this machine's font)`, ok: false });
  } else {
    rows.push({ label: 'Page font', expected: '', actual: env.bodyFont + (preset.os === 'mac' && MAC_FONT_NAMES.test(env.bodyFont) ? ' (Mac system font → Inter stand-in)' : ''), ok: null });
  }
  return rows;
}

export function reportMarkdown(rows: ReportRow[], profileName: string, url: string, chrome: string): string {
  const mark = (ok: boolean | null) => (ok === null ? 'ℹ️' : ok ? '✅' : '⚠️');
  const esc = (s: string) => s.replace(/\|/g, '\\|');
  return [
    `**Environment report** (CrossOS Viewer, profile "${profileName}")`,
    `Page: ${url} · Chrome ${chrome} · Chromium engine, Safari not simulated`,
    '',
    '| | Field | Expected | Page sees |',
    '|---|---|---|---|',
    ...rows.map((r) => `| ${mark(r.ok)} | ${esc(r.label)} | ${esc(r.expected)} | ${esc(r.actual)} |`),
  ].join('\n');
}
