import { describe, expect, it } from 'vitest';
import { CLASSIC_SCROLLBAR_CSS, deviceMetricsFor, fitScale, mediaFeaturesFor, styleInjectionScript } from '../../src/shared/layout';
import { acceptLanguageFor, canonicalLocale, isValidTimezone, toIcuLocale } from '../../src/shared/locale';
import { MACHINE_PRESETS, findPreset } from '../../src/shared/presets';
import type { ResolvedSimulation, TabState } from '../../src/shared/types';
import { buildOverride, buildUserAgent, type BrowserInfo } from '../../src/background/ua';
import { resolveRequest, overrideSetFor, cannotAttachReason } from '../../src/background/controller';
import { badgeFor } from '../../src/background/badge';

const info: BrowserInfo = {
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36',
  platform: 'Linux x86_64',
  major: '153',
  fullVersion: '153.0.8010.12',
  brands: [{ brand: 'Google Chrome', version: '153' }, { brand: 'Not.A/Brand', version: '99' }],
  fullVersionList: [{ brand: 'Google Chrome', version: '153.0.8010.12' }],
  host: { platform: 'Linux', platformVersion: '6.8.0', architecture: 'x86', bitness: '64', model: '', wow64: false },
};
const macHost: BrowserInfo = { ...info, host: { ...info.host, platform: 'macOS' } };
const mbp = findPreset('mbp-14')!;
const win = findPreset('win-14-fhd-150')!;
const resolved = (preset = mbp, extra: Partial<ResolvedSimulation> = {}): ResolvedSimulation => ({ preset, regional: null, display: null, ...extra });

describe('locale helpers', () => {
  it('converts BCP-47 to ICU', () => {
    expect(toIcuLocale('en-GB')).toBe('en_GB');
    expect(toIcuLocale('zh-Hant-TW')).toBe('zh_Hant_TW');
    expect(toIcuLocale('en-GB', 'h12')).toBe('en_GB@hours=h12');
    expect(toIcuLocale('en-US-u-hc-h23')).toBe('en_US');
  });
  it('canonicalises and validates', () => {
    expect(canonicalLocale('en-gb')).toBe('en-GB');
    expect(() => canonicalLocale('not a locale!')).toThrow();
    expect(isValidTimezone('Asia/Kolkata')).toBe(true);
    expect(isValidTimezone('Mars/Olympus')).toBe(false);
  });
  it('builds Accept-Language', () => {
    expect(acceptLanguageFor('en-GB')).toBe('en-GB,en');
    expect(acceptLanguageFor('de')).toBe('de');
  });
});

describe('machine presets', () => {
  it('are consistent', () => {
    for (const p of MACHINE_PRESETS) {
      expect(p.geometry.viewport.width).toBeLessThanOrEqual(p.geometry.screen.width);
      expect(p.geometry.viewport.height).toBeLessThan(p.geometry.screen.height);
      expect(p.geometry.dpr).toBeGreaterThanOrEqual(1);
      expect(p.scrollbars).toBe(p.os === 'mac' ? 'overlay' : 'classic');
    }
    expect(new Set(MACHINE_PRESETS.map((p) => p.id)).size).toBe(MACHINE_PRESETS.length);
  });
});

describe('layout helpers', () => {
  it('fits the viewport into the tab without enlarging', () => {
    expect(fitScale({ width: 1512, height: 855 }, { width: 1920, height: 1000 })).toBe(1);
    expect(fitScale({ width: 1512, height: 855 }, { width: 1280, height: 600 })).toBe(0.7); // limited by height: 600/855
    expect(fitScale({ width: 1512, height: 855 }, null)).toBe(1);
  });
  it('builds device metrics with screen, DPR and scrollbar type', () => {
    expect(deviceMetricsFor(mbp.geometry, 'overlay', 0.8)).toEqual({
      width: 1512, height: 855, deviceScaleFactor: 2, mobile: false, screenWidth: 1512, screenHeight: 982, scale: 0.8, scrollbarType: 'overlay',
    });
    expect(deviceMetricsFor(win.geometry, 'classic', 1)).toMatchObject({ width: 1280, deviceScaleFactor: 1.5, scrollbarType: 'default' });
  });
  it('maps display settings to media features', () => {
    expect(mediaFeaturesFor(null)).toBeNull();
    expect(mediaFeaturesFor({ colorScheme: null, reducedMotion: null, forcedColors: null })).toBeNull();
    expect(mediaFeaturesFor({ colorScheme: 'dark', reducedMotion: null, forcedColors: 'active' })).toEqual([
      { name: 'prefers-color-scheme', value: 'dark' },
      { name: 'forced-colors', value: 'active' },
    ]);
  });
  it('builds a stylesheet injection script', () => {
    const script = styleInjectionScript('a { color: red }');
    expect(script).toContain('adoptedStyleSheets');
    expect(script).toContain(JSON.stringify('a { color: red }'));
  });
});

describe('User-Agent override', () => {
  it('builds reduced UA strings with the real major version', () => {
    expect(buildUserAgent('mac', '153')).toBe('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36');
    expect(buildUserAgent('windows', '153')).toContain('(Windows NT 10.0; Win64; x64)');
  });
  it('spoofs OS fields but keeps real brands', () => {
    const o = buildOverride(info, mbp);
    expect(o.platform).toBe('MacIntel');
    expect(o).not.toHaveProperty('acceptLanguage');
    expect(o.userAgentMetadata).toMatchObject({ platform: 'macOS', platformVersion: '15.1.0', architecture: 'arm', bitness: '64', mobile: false });
    expect(o.userAgentMetadata.brands).toEqual(info.brands);
    expect(o.userAgentMetadata.fullVersion).toBe(info.fullVersion);
    const w = buildOverride(info, win);
    expect(w.platform).toBe('Win32');
    expect(w.userAgentMetadata).toMatchObject({ platform: 'Windows', platformVersion: '15.0.0', architecture: 'x86' });
  });
});

describe('request resolution', () => {
  it('resolves a machine preset', () => {
    expect(resolveRequest({ presetId: 'win-14-fhd-150', autoReload: true }).preset.os).toBe('windows');
  });
  it('keeps host regional and display settings when the profile has none', () => {
    const r = resolveRequest({ presetId: 'mbp-14', autoReload: true });
    expect(r.regional).toBeNull();
    expect(r.display).toBeNull();
    expect(resolveRequest({ presetId: 'mbp-14', regional: { timezone: ' ', locale: null, hourCycle: null }, autoReload: true }).regional).toBeNull();
  });
  it('validates and canonicalises a profile regional layer', () => {
    const r = resolveRequest({ presetId: 'mbp-14', regional: { timezone: ' Asia/Kolkata ', locale: 'en-gb', hourCycle: 'h12' }, autoReload: true });
    expect(r.regional).toEqual({ timezone: 'Asia/Kolkata', locale: 'en-GB', hourCycle: 'h12' });
    expect(() => resolveRequest({ presetId: 'mbp-14', regional: { timezone: 'Nope/Zone', locale: null, hourCycle: null }, autoReload: true })).toThrow(/unknown timezone/);
  });
  it('keeps only valid display values from a profile', () => {
    const display = { colorScheme: 'dark', reducedMotion: 'sometimes', forcedColors: null } as never;
    expect(resolveRequest({ presetId: 'mbp-14', display, autoReload: true }).display).toEqual({ colorScheme: 'dark', reducedMotion: null, forcedColors: null });
  });
  it('maps the regional layer to CDP overrides', () => {
    const none = overrideSetFor(resolved(), info, 'en-US');
    expect(none).toMatchObject({ timezone: null, icuLocale: null, media: null });
    expect(none.ua).not.toHaveProperty('acceptLanguage');
    const full = overrideSetFor(resolved(mbp, { regional: { timezone: 'Asia/Kolkata', locale: 'en-GB', hourCycle: null } }), info, 'en-US');
    expect(full).toMatchObject({ timezone: 'Asia/Kolkata', icuLocale: 'en_GB' });
    expect(full.ua.acceptLanguage).toBe('en-GB,en');
    const clockOnly = overrideSetFor(resolved(mbp, { regional: { timezone: null, locale: null, hourCycle: 'h23' } }), info, 'en-US');
    expect(clockOnly.icuLocale).toBe('en_US@hours=h23');
    expect(clockOnly.ua).not.toHaveProperty('acceptLanguage');
  });
  it('always emulates the preset geometry, with the fit scale', () => {
    expect(overrideSetFor(resolved(), info, 'en-US', 0.6).metrics).toMatchObject({ width: 1512, scale: 0.6, scrollbarType: 'overlay' });
  });
  it('hides cross-site iframe scrollbars only for overlay presets', () => {
    expect(overrideSetFor(resolved(mbp), info, 'en-US').hideFrameScrollbars).toBe(true);
    expect(overrideSetFor(resolved(win), info, 'en-US').hideFrameScrollbars).toBe(false);
  });
  it('injects classic scrollbars only for Windows presets on a macOS host', () => {
    expect(overrideSetFor(resolved(win), info, 'en-US').documentScript).toBeNull();
    expect(overrideSetFor(resolved(mbp), macHost, 'en-US').documentScript).toBeNull();
    expect(overrideSetFor(resolved(win), macHost, 'en-US').documentScript).toContain(JSON.stringify(CLASSIC_SCROLLBAR_CSS));
  });
  it('rejects an unknown preset', () => {
    expect(() => resolveRequest({ presetId: 'linux', autoReload: true })).toThrow(/Pick a machine/);
  });
  it('refuses browser-internal pages', () => {
    expect(cannotAttachReason('chrome://extensions')).toBeTruthy();
    expect(cannotAttachReason('https://chromewebstore.google.com/x')).toBeTruthy();
    expect(cannotAttachReason('http://localhost:3000/')).toBeUndefined();
  });
});

describe('badge', () => {
  const state = (scale: number): TabState => ({
    tabId: 1, request: { presetId: 'mbp-14', autoReload: true }, resolved: resolved(), appliedAt: 0, scale, errors: {}, children: { attached: {}, failures: {} },
  });
  it('shows the simulated machine', () => {
    const b = badgeFor(state(1));
    expect(b.text).toBe('MAC');
    expect(b.title).toContain('1512×982 · 200% scaling · overlay scrollbars');
    expect(b.title).not.toContain('to fit');
    expect(badgeFor(state(0.7)).title).toContain('Shown at 70% to fit this window');
    expect(badgeFor(null).text).toBe('');
  });
});
