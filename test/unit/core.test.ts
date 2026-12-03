import { describe, expect, it } from 'vitest';
import { CLASSIC_SCROLLBAR_CSS, deviceMetricsFor, fitToWindow, mediaFeaturesFor, styleInjectionScript } from '../../src/shared/layout';
import { acceptLanguageFor, canonicalLocale, isValidTimezone, toIcuLocale } from '../../src/shared/locale';
import { BUILT_IN_PROFILES, MACHINE_PRESETS, findPreset } from '../../src/shared/presets';
import { exportProfile, parseProfile, profileFileName } from '../../src/shared/profile';
import { regionalPatchScript, type RegionalPatchConfig } from '../../src/shared/regional-patch';
import type { MachineProfile, ResolvedSimulation, TabState } from '../../src/shared/types';
import vm from 'node:vm';
import { diagnose, reportMarkdown, type PageEnvironment } from '../../src/shared/diagnostics';
import { MAC_SYSTEM_FAMILIES, WINDOWS_SYSTEM_FAMILIES, fontAliasCss, needsFontAlias } from '../../src/shared/fonts';
import { playwrightConfig } from '../../src/shared/playwright';
import { browserRows, languageList, navigatorPatchScript, resolveBrowser, type BrowserLive } from '../../src/shared/browser-settings';
import type { BrowserSettings } from '../../src/shared/types';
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
const winHost: BrowserInfo = { ...info, host: { ...info.host, platform: 'Windows' } };
const mbp = findPreset('mbp-14')!;
const win = findPreset('win-14-fhd-150')!;
const resolved = (preset = mbp, extra: Partial<ResolvedSimulation> = {}): ResolvedSimulation => ({ preset, regional: null, display: null, browser: null, capturedChrome: '', ...extra });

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
  it('fills the tab: exact machine width, zoomed to the tab width, height follows the window', () => {
    // A wide, short 1918×735 window (the case that showed the page at 86% with an empty band).
    expect(fitToWindow(mbp.geometry, { width: 1918, height: 735 })).toEqual({ scale: 1.26, viewport: { width: 1512, height: 583 } });
    // A small window zooms out instead.
    expect(fitToWindow(mbp.geometry, { width: 758, height: 482 })).toEqual({ scale: 0.5, viewport: { width: 1512, height: 964 } });
    // The height never exceeds the machine's screen.
    expect(fitToWindow(mbp.geometry, { width: 1512, height: 2000 }).viewport.height).toBe(982);
    expect(fitToWindow(mbp.geometry, null)).toEqual({ scale: 1, viewport: { width: 1512, height: 855 } });
  });
  it('builds device metrics with screen, DPR and scrollbar type', () => {
    expect(deviceMetricsFor(mbp.geometry, 'overlay', { scale: 0.8, viewport: { width: 1512, height: 700 } })).toEqual({
      width: 1512, height: 700, deviceScaleFactor: 2, mobile: false, screenWidth: 1512, screenHeight: 982, scale: 0.8, scrollbarType: 'overlay',
    });
    expect(deviceMetricsFor(win.geometry, 'classic', fitToWindow(win.geometry, null))).toMatchObject({ width: 1280, deviceScaleFactor: 1.5, scrollbarType: 'default' });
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
  const custom = (extra: Partial<MachineProfile>): MachineProfile[] => [...BUILT_IN_PROFILES, { ...BUILT_IN_PROFILES[0]!, id: 'cap-x', captured: { at: 1, chromeVersion: '' }, ...extra }];
  const req = (profileId: string) => ({ profileId, autoReload: true });
  it('resolves a built-in machine', () => {
    expect(resolveRequest(req('win-14-fhd-150'), BUILT_IN_PROFILES).preset.os).toBe('windows');
  });
  it('keeps host regional and display settings for built-ins', () => {
    const r = resolveRequest(req('mbp-14'), BUILT_IN_PROFILES);
    expect(r.regional).toBeNull();
    expect(r.display).toBeNull();
    expect(r.preset).not.toHaveProperty('regional');
  });
  it('takes regional and display layers from a captured profile, re-validated', () => {
    const r = resolveRequest(req('cap-x'), custom({ regional: { timezone: ' Asia/Kolkata ', locale: 'en-gb', hourCycle: 'h12' }, display: { colorScheme: 'dark', reducedMotion: 'sometimes', forcedColors: null } as never }));
    expect(r.regional).toEqual({ timezone: 'Asia/Kolkata', locale: 'en-GB', hourCycle: 'h12' });
    expect(r.display).toEqual({ colorScheme: 'dark', reducedMotion: null, forcedColors: null });
    expect(() => resolveRequest(req('cap-x'), custom({ regional: { timezone: 'Nope/Zone', locale: null, hourCycle: null } }))).toThrow(/unknown timezone/);
  });
  it('maps the regional layer to CDP overrides', () => {
    const none = overrideSetFor(resolved(), info, 'en-US');
    expect(none).toMatchObject({ timezone: null, icuLocale: null, media: null });
    expect(none.ua).not.toHaveProperty('acceptLanguage');
    expect(none.regionalFallback).toBeNull();
    const full = overrideSetFor(resolved(mbp, { regional: { timezone: 'Asia/Kolkata', locale: 'en-GB', hourCycle: null } }), info, 'en-US');
    expect(full).toMatchObject({ timezone: 'Asia/Kolkata', icuLocale: 'en_GB' });
    expect(full.regionalFallback).toContain('"timezone":"Asia/Kolkata"');
    expect(full.ua.acceptLanguage).toBe('en-GB,en');
    const clockOnly = overrideSetFor(resolved(mbp, { regional: { timezone: null, locale: null, hourCycle: 'h23' } }), info, 'en-US');
    expect(clockOnly.icuLocale).toBe('en_US@hours=h23');
    expect(clockOnly.ua).not.toHaveProperty('acceptLanguage');
  });
  it('always emulates the preset geometry, with the fit scale', () => {
    expect(overrideSetFor(resolved(), info, 'en-US', { scale: 0.6, viewport: { width: 1512, height: 900 } }).metrics).toMatchObject({ width: 1512, height: 900, scale: 0.6, scrollbarType: 'overlay' });
  });
  it('hides cross-site iframe scrollbars only for overlay presets', () => {
    expect(overrideSetFor(resolved(mbp), info, 'en-US').hideFrameScrollbars).toBe(true);
    expect(overrideSetFor(resolved(win), info, 'en-US').hideFrameScrollbars).toBe(false);
  });
  it('injects classic scrollbars only for Windows presets on a macOS host', () => {
    expect(overrideSetFor(resolved(win), winHost, 'en-US').documentScript).toBeNull();
    expect(overrideSetFor(resolved(mbp), macHost, 'en-US').documentScript).toBeNull();
    expect(overrideSetFor(resolved(win), macHost, 'en-US').documentScript).toContain(JSON.stringify(CLASSIC_SCROLLBAR_CSS));
  });
  it('rejects an unknown preset', () => {
    expect(() => resolveRequest(req('linux'), BUILT_IN_PROFILES)).toThrow(/Pick a machine/);
  });
  it('refuses browser-internal pages', () => {
    expect(cannotAttachReason('chrome://extensions')).toBeTruthy();
    expect(cannotAttachReason('https://chromewebstore.google.com/x')).toBeTruthy();
    expect(cannotAttachReason('http://localhost:3000/')).toBeUndefined();
  });
});

describe('badge', () => {
  const state = (scale: number): TabState => ({
    tabId: 1, request: { profileId: 'mbp-14', autoReload: true }, resolved: resolved(), appliedAt: 0, fit: { scale, viewport: { width: 1512, height: 583 } }, errors: {}, fallbacks: [], children: { attached: {}, failures: {} },
  });
  it('shows the simulated machine', () => {
    const b = badgeFor(state(1));
    expect(b.text).toBe('MAC');
    expect(b.title).toContain('1512×982 · 200% scaling · overlay scrollbars');
    expect(badgeFor(state(1.26)).title).toContain('Layout width 1512 px, height 583 px (follows this window), shown at 126%');
    expect(badgeFor(null).text).toBe('');
  });
});

describe('profile import', () => {
  const ids = () => 'new-id';
  const captured = (): Record<string, unknown> => ({
    id: 'cap-abc', name: "  Priya's MacBook  ", os: 'mac', platformVersion: '15.1.0', architecture: 'arm', bitness: '64',
    geometry: { screen: { width: 1512, height: 982 }, viewport: { width: 1512, height: 860 }, dpr: 2 }, scrollbars: 'overlay',
    regional: { timezone: 'Asia/Kolkata', locale: 'en-gb', hourCycle: 'h23' }, display: { colorScheme: 'dark', reducedMotion: 'no-preference', forcedColors: 'none' },
    captured: { at: 1764000000000, chromeVersion: '158.0.8127.107' },
  });
  it('round-trips an exported profile', () => {
    const p = parseProfile(captured(), ids);
    expect(p).toMatchObject({ id: 'cap-abc', name: "Priya's MacBook", regional: { locale: 'en-GB' } });
    expect(parseProfile(exportProfile(p), ids)).toEqual(p);
    expect(profileFileName(p)).toBe('crossos-profile-priya-s-macbook.json');
  });
  it('never overwrites a built-in', () => {
    expect(parseProfile({ ...captured(), id: 'mbp-14' }, ids).id).toBe('new-id');
  });
  it('rejects invalid input with a clear message', () => {
    expect(() => parseProfile('{nope', ids)).toThrow(/not JSON/);
    expect(() => parseProfile({ ...captured(), os: 'linux' }, ids)).toThrow(/"os"/);
    expect(() => parseProfile({ ...captured(), geometry: { screen: { width: 5, height: 5 }, viewport: { width: 1512, height: 860 }, dpr: 2 } }, ids)).toThrow(/geometry.screen/);
    expect(() => parseProfile({ ...captured(), regional: { timezone: 'Mars/Base' } }, ids)).toThrow(/unknown timezone/);
    expect(() => parseProfile({ ...captured(), name: '' }, ids)).toThrow(/name/);
  });
});

describe('regional fallback (Date/Intl patch)', () => {
  /** Runs code in a fresh realm (its own Date/Intl) after installing the patch. */
  const inRealm = (cfg: RegionalPatchConfig, code: string) => vm.runInNewContext(`${regionalPatchScript(cfg)}\n${code}`);
  const tokyo: RegionalPatchConfig = { timezone: 'Asia/Tokyo', locale: 'en-GB', hourCycle: 'h12' };

  it('interprets local wall-clock time in the profile timezone (the UTC payload case)', () => {
    expect(inRealm(tokyo, 'new Date(2026, 10, 18, 15, 30).toISOString()')).toBe('2026-11-18T06:30:00.000Z');
    expect(inRealm(tokyo, "new Date('2026-11-18T15:30').toISOString()")).toBe('2026-11-18T06:30:00.000Z');
    expect(inRealm(tokyo, "Date.parse('11/18/2026 3:30 PM')")).toBe(Date.UTC(2026, 10, 18, 6, 30));
  });
  it('leaves absolute times alone', () => {
    expect(inRealm(tokyo, "new Date('2026-11-18T15:30:00Z').toISOString()")).toBe('2026-11-18T15:30:00.000Z');
    expect(inRealm(tokyo, "new Date('2026-11-18').toISOString()")).toBe('2026-11-18T00:00:00.000Z');
    expect(inRealm(tokyo, "new Date('2026-11-18T15:30:00+05:30').toISOString()")).toBe('2026-11-18T10:00:00.000Z');
    expect(inRealm(tokyo, 'new Date(0).getTime() === 0 && typeof Date.now() === "number"')).toBe(true);
  });
  it('reports local fields, offset and strings in the profile timezone', () => {
    expect(inRealm(tokyo, 'const d = new Date(Date.UTC(2026, 10, 18, 6, 30)); [d.getHours(), d.getMinutes(), d.getDate(), d.getTimezoneOffset()]')).toEqual([15, 30, 18, -540]);
    expect(inRealm(tokyo, 'new Date(Date.UTC(2026, 10, 18, 6, 30)).toString()')).toBe('Wed Nov 18 2026 15:30:00 GMT+0900 (Japan Standard Time)');
    expect(inRealm(tokyo, 'Intl.DateTimeFormat().resolvedOptions().timeZone')).toBe('Asia/Tokyo');
  });
  it('applies the default locale and clock', () => {
    expect(inRealm(tokyo, 'new Date(Date.UTC(2026, 10, 18, 6, 30)).toLocaleString()')).toMatch(/^18\/11\/2026, 3:30:00\s?pm$/i);
    expect(inRealm(tokyo, 'new Intl.DateTimeFormat().resolvedOptions().locale')).toBe('en-GB');
    expect(inRealm({ timezone: null, locale: 'de-DE', hourCycle: null }, '(1234.5).toLocaleString()')).toBe('1.234,5');
    // An explicit locale or timezone from the page still wins.
    expect(inRealm(tokyo, "new Date(Date.UTC(2026, 10, 18, 6, 30)).toLocaleString('en-US', { timeZone: 'UTC' })")).toMatch(/^11\/18\/2026, 6:30:00\sAM$/);
  });
  it('handles DST and local setters', () => {
    const ny: RegionalPatchConfig = { timezone: 'America/New_York', locale: null, hourCycle: null };
    expect(inRealm(ny, 'new Date(2026, 6, 1, 12).toISOString()')).toBe('2026-07-01T16:00:00.000Z');
    expect(inRealm(ny, 'new Date(2026, 11, 1, 12).toISOString()')).toBe('2026-12-01T17:00:00.000Z');
    expect(inRealm(tokyo, 'const d = new Date(2026, 10, 18, 15, 30); d.setHours(1); d.toISOString()')).toBe('2026-11-17T16:30:00.000Z');
  });
  it('keeps Date and Intl usable, and installs only once per realm', () => {
    expect(inRealm(tokyo, 'new Date() instanceof Date && Date.prototype.constructor === Date && typeof Date() === "string"')).toBe(true);
    expect(inRealm(tokyo, 'new Intl.DateTimeFormat() instanceof Intl.DateTimeFormat')).toBe(true);
    // Installed twice (runImmediately + new document) must not double-shift.
    expect(vm.runInNewContext(`${regionalPatchScript(tokyo)}${regionalPatchScript(tokyo)} new Date(2026, 10, 18, 15, 30).toISOString()`)).toBe('2026-11-18T06:30:00.000Z');
  });
});

describe('M4: page scripts per host/target', () => {
  it('aliases Mac system fonts and swaps modifiers for a Mac machine on a Windows/Linux host', () => {
    const script = overrideSetFor(resolved(mbp), info, 'en-US', undefined, 'chrome-extension://x/fonts/').documentScript ?? '';
    expect(script).toContain('chrome-extension://x/fonts/inter-latin-wght-normal.woff2');
    expect(script).toContain('__crossosModifiers');
  });
  it('swaps modifiers and aliases Segoe UI for a Windows machine on a Mac host', () => {
    const script = overrideSetFor(resolved(win), macHost, 'en-US').documentScript ?? '';
    expect(script).toContain('__crossosModifiers');
    expect(script).toContain('selawk.woff2');
    expect(script).not.toContain('inter-latin');
  });
  it('injects nothing when host and target OS match', () => {
    expect(overrideSetFor(resolved(win), winHost, 'en-US').documentScript).toBeNull();
    expect(overrideSetFor(resolved(mbp), macHost, 'en-US').documentScript).toBeNull();
  });
  it('builds @font-face aliases for every system-font name of the target OS', () => {
    const mac = fontAliasCss('mac', 'F/');
    for (const family of MAC_SYSTEM_FAMILIES) expect(mac).toContain(`font-family: ${JSON.stringify(family)}`);
    expect(mac).toContain('url("F/inter-latin-wght-italic.woff2")');
    const windows = fontAliasCss('windows', 'F/');
    for (const family of WINDOWS_SYSTEM_FAMILIES) expect(windows).toContain(`font-family: ${JSON.stringify(family)}`);
    expect(windows).toContain('url("F/selawksb.woff2") format("woff2"); font-weight: 600;');
    expect(needsFontAlias('mac', 'Windows')).toBe(true);
    expect(needsFontAlias('mac', 'macOS')).toBe(false);
    expect(needsFontAlias('windows', 'Windows')).toBe(false);
    expect(needsFontAlias('windows', 'macOS')).toBe(true);
  });
});

describe('M4: ⌘/Ctrl swap', () => {
  // A minimal event model with prototype getters and an own isTrusted flag, like the DOM.
  const realm = `
    class Event { constructor(t) { this.isTrusted = t; } }
    class MouseEvent extends Event {
      constructor(t, m) { super(t); this.m = m; }
      get ctrlKey() { return this.m.ctrl; } get metaKey() { return this.m.meta; }
      getModifierState(k) { return k === 'Control' ? this.m.ctrl : k === 'Meta' ? this.m.meta : false; }
    }
    class KeyboardEvent extends MouseEvent {
      get key() { return this.m.key; } get code() { return this.m.code; }
    }
    Object.defineProperties(KeyboardEvent.prototype, {
      ctrlKey: { get() { return this.m.ctrl; }, configurable: true }, metaKey: { get() { return this.m.meta; }, configurable: true },
    });
    KeyboardEvent.prototype.getModifierState = function (k) { return k === 'Control' ? this.m.ctrl : k === 'Meta' ? this.m.meta : false; };
    // The script the engine really injects for a Mac machine on a Windows host: font CSS + swap, combined.
    ${overrideSetFor(resolved(mbp), info, 'en-US').documentScript}
    const ctrlK = new KeyboardEvent(true, { ctrl: true, meta: false, key: 'k', code: 'KeyK' });
    const ctrlDown = new KeyboardEvent(true, { ctrl: true, meta: false, key: 'Control', code: 'ControlLeft' });
    const synthetic = new KeyboardEvent(false, { ctrl: true, meta: false, key: 'Control', code: 'ControlLeft' });
    const click = new MouseEvent(true, { ctrl: true, meta: false });
    ({
      k: [ctrlK.ctrlKey, ctrlK.metaKey, ctrlK.getModifierState('Meta'), ctrlK.key],
      down: [ctrlDown.key, ctrlDown.code],
      synthetic: [synthetic.ctrlKey, synthetic.metaKey, synthetic.key],
      click: [click.ctrlKey, click.metaKey],
    })`;
  it('reports a real Ctrl press as ⌘ and leaves page-created events alone', () => {
    const r = vm.runInNewContext(realm);
    expect(r.k).toEqual([false, true, true, 'k']);
    expect(r.down).toEqual(['Meta', 'MetaLeft']);
    expect(r.synthetic).toEqual([true, false, 'Control']);
    expect(r.click).toEqual([false, true]);
  });
});

describe('M4: diagnostics', () => {
  const env: PageEnvironment = {
    url: 'http://localhost:3000/', platform: 'MacIntel', uaDataPlatform: 'macOS', viewport: '1512×855', screen: '1512×982', dpr: 2, scrollbarWidth: 0,
    timeZone: 'Asia/Tokyo', locale: 'en-GB', hourCycle: 'h12', language: 'en-GB', dark: true, reducedMotion: false, forcedColors: false, bodyFont: '-apple-system, sans-serif',
    languages: ['en-GB'], defaultFontSize: 16, cores: 8, memoryGb: 8, gpu: 'ANGLE (Intel)', installedFonts: ['Arial'],
  };
  const r = resolved(mbp, { regional: { timezone: 'Asia/Tokyo', locale: 'en-GB', hourCycle: 'h12' }, display: { colorScheme: 'dark', reducedMotion: null, forcedColors: null } });
  it('marks every matching field ✅', () => {
    const rows = diagnose(env, r);
    expect(rows.filter((x) => x.ok === false)).toEqual([]);
    expect(rows.map((x) => x.label)).toContain('Timezone');
    expect(rows.find((x) => x.label === 'Page font')?.actual).toContain('Inter stand-in');
  });
  it('flags differences and system-ui fonts', () => {
    const rows = diagnose({ ...env, timeZone: 'Asia/Calcutta', scrollbarWidth: 15, bodyFont: 'system-ui' }, r);
    expect(rows.filter((x) => x.ok === false).map((x) => x.label)).toEqual(['Scrollbars', 'Timezone', 'Page font']);
  });
  it('renders a Markdown table for bug tickets', () => {
    const md = reportMarkdown(diagnose(env, r), 'MacBook Pro 14″', env.url, '158.0.1');
    expect(md).toContain('| ✅ | navigator.platform | MacIntel | MacIntel |');
    expect(md).toContain('Safari not simulated');
  });
});

describe('M4: Playwright export', () => {
  it('exports geometry, UA and the captured layers', () => {
    const p: MachineProfile = { ...BUILT_IN_PROFILES[0]!, name: 'Teammate', regional: { timezone: 'Asia/Tokyo', locale: 'en-GB', hourCycle: 'h12' }, display: { colorScheme: 'dark', reducedMotion: null, forcedColors: null } };
    const out = playwrightConfig(p, '158');
    expect(out).toContain('viewport: { width: 1512, height: 855 }');
    expect(out).toContain('deviceScaleFactor: 2');
    expect(out).toContain('Macintosh; Intel Mac OS X 10_15_7');
    expect(out).toContain('Chrome/158.0.0.0');
    expect(out).toContain('timezoneId: "Asia/Tokyo"');
    expect(out).toContain('colorScheme: "dark"');
    expect(out).not.toContain('reducedMotion');
  });
  it('omits regional options for built-ins', () => {
    expect(playwrightConfig(BUILT_IN_PROFILES[3]!, '158')).not.toMatch(/locale|timezoneId/);
  });
});

describe('M5: browser layer', () => {
  const teammate: BrowserSettings = {
    zoom: 1.25, languages: ['en-GB', 'hi'],
    fonts: { defaultSize: 20, defaultFixedSize: 15, minimumSize: 10, families: { standard: 'Georgia', serif: null, sansSerif: 'Arial', fixed: null } },
    hardware: { cores: 10, memoryGb: 8 }, privacy: { doNotTrack: true, thirdPartyCookies: false },
    extensions: [{ id: 'a'.repeat(32), name: 'Grammarly' }], gpu: 'Apple M2', installedFonts: ['Helvetica Neue', 'Menlo'],
  };

  it('validates an imported browser block and drops junk', () => {
    expect(resolveBrowser(teammate)).toEqual(teammate);
    const dirty = resolveBrowser({
      zoom: 99, languages: ['en-GB', '<script>', 7], fonts: { defaultSize: 'big', minimumSize: 10 },
      extensions: [{ id: 'not-an-id', name: 'x' }, { id: 'b'.repeat(32), name: 'Ok' }], installedFonts: ['Arial', 'EvilFont'],
    });
    expect(dirty).toMatchObject({ zoom: null, languages: ['en-GB'], fonts: { defaultSize: null, minimumSize: 10 }, extensions: [{ id: 'b'.repeat(32), name: 'Ok' }], installedFonts: ['Arial'] });
    expect(resolveBrowser({})).toBeNull();
    expect(resolveBrowser('nope')).toBeNull();
  });
  it('travels with an exported profile', () => {
    const p = parseProfile({ ...BUILT_IN_PROFILES[0]!, id: 'cap-1', name: 'T', browser: teammate, captured: { at: 1, chromeVersion: '158.0.1' } }, () => 'x');
    expect(p.browser).toEqual(teammate);
  });
  it('maps to per-tab overrides: languages, fonts, hardware', () => {
    const set = overrideSetFor(resolved(mbp, { browser: teammate, regional: { timezone: null, locale: 'en-GB', hourCycle: null } }), info, 'en-US');
    expect(set.ua.acceptLanguage).toBe('en-GB,hi');
    expect(languageList(null)).toBeUndefined();
    expect(set.fontSizes).toEqual({ standard: 20, fixed: 15 });
    expect(set.fontFamilies).toEqual({ standard: 'Georgia', sansSerif: 'Arial' });
    expect(set.navigatorPatch).toContain('"cores":10');
    const none = overrideSetFor(resolved(), info, 'en-US');
    expect([none.fontSizes, none.fontFamilies, none.navigatorPatch]).toEqual([null, null, null]);
  });
  it('patches hardwareConcurrency/deviceMemory in pages and workers', () => {
    const realm = `
      // Like the DOM: interface objects are properties of the global object.
      globalThis.Navigator = class { get hardwareConcurrency() { return 4; } get deviceMemory() { return 2; } };
      globalThis.WorkerNavigator = class { get hardwareConcurrency() { return 4; } };
      ${navigatorPatchScript({ cores: 10, memoryGb: 8 })}
      [new Navigator().hardwareConcurrency, new Navigator().deviceMemory, new WorkerNavigator().hardwareConcurrency]`;
    expect(vm.runInNewContext(realm)).toEqual([10, 8, 10]);
    expect(navigatorPatchScript(null)).toBeNull();
  });
  it('reports what matches, what was changed browser-wide and what cannot be changed', () => {
    const live: BrowserLive = {
      chromeVersion: '158.0.8127.107', zoom: 1.25, languages: ['en-GB', 'hi'], defaultFontSize: 20, minimumFontSize: 10, cores: 10, memoryGb: 8,
      doNotTrack: true, thirdPartyCookies: false, gpu: 'Intel UHD', installedFonts: ['Arial', 'Menlo'],
    };
    const globals = { ownerTabId: 1, settings: ['minimumFontSize'], disabledExtensions: [{ id: 'c'.repeat(32), name: 'AdBlock' }], missingExtensions: [{ id: 'a'.repeat(32), name: 'Grammarly' }] };
    const rows = browserRows(teammate, '157.0.1', live, globals);
    const differing = rows.filter((r) => r.ok === false).map((r) => r.label);
    expect(differing).toEqual(['Chrome version (not changeable)', "Teammate's extensions you don't have", 'GPU (not changeable)', "Teammate's fonts you don't have"]);
    expect(rows.find((r) => r.label.startsWith('Your extensions'))?.actual).toBe('disabled until Stop: AdBlock');
    expect(rows.find((r) => r.label.startsWith("Teammate's fonts"))?.actual).toBe('Helvetica Neue');
  });
});
