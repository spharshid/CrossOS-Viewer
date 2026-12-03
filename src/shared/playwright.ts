// Export a machine profile as a Playwright `use` block (FR-9.4), so automated tests run in the same
// environment a developer reproduced by hand. Pure function (unit-tested).
import type { MachineProfile } from './types';

const OS_TOKEN = { mac: 'Macintosh; Intel Mac OS X 10_15_7', windows: 'Windows NT 10.0; Win64; x64' } as const;

/**
 * @param chromeMajor major version of the Chrome that will run the tests (UA strings must match it)
 */
export function playwrightConfig(profile: MachineProfile, chromeMajor: string): string {
  const { geometry: g, regional: r, display: d } = profile;
  const lines = [
    `// CrossOS Viewer profile: ${profile.name.replace(/\n/g, ' ')}`,
    `// Chromium only: Playwright cannot set navigator.platform / userAgentData; use CrossOS Viewer for those.`,
    `use: {`,
    `  viewport: { width: ${g.viewport.width}, height: ${g.viewport.height} },`,
    `  screen: { width: ${g.screen.width}, height: ${g.screen.height} },`,
    `  deviceScaleFactor: ${g.dpr},`,
    `  isMobile: false,`,
    `  hasTouch: false,`,
    `  userAgent: ${JSON.stringify(`Mozilla/5.0 (${OS_TOKEN[profile.os]}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor}.0.0.0 Safari/537.36`)},`,
  ];
  if (r?.locale) lines.push(`  locale: ${JSON.stringify(r.locale)},`);
  if (r?.timezone) lines.push(`  timezoneId: ${JSON.stringify(r.timezone)},`);
  if (d?.colorScheme) lines.push(`  colorScheme: ${JSON.stringify(d.colorScheme)},`);
  if (d?.reducedMotion) lines.push(`  reducedMotion: ${JSON.stringify(d.reducedMotion)},`);
  if (d?.forcedColors) lines.push(`  forcedColors: ${JSON.stringify(d.forcedColors)},`);
  if (r?.hourCycle) lines.push(`  // Clock: ${r.hourCycle === 'h12' ? '12-hour' : '24-hour'} (no Playwright option; set it via the locale, e.g. "${r.locale ?? 'en-US'}-u-hc-${r.hourCycle}")`);
  lines.push('},');
  return lines.join('\n');
}
