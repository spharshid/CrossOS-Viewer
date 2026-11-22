import { describe, expect, it } from 'vitest';
import { acceptLanguageFor, canonicalLocale, isValidTimezone, toIcuLocale } from '../../src/shared/locale';
import { findPreset } from '../../src/shared/presets';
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

describe('User-Agent override', () => {
  it('builds reduced UA strings with the real major version', () => {
    expect(buildUserAgent('mac', '153')).toBe('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36');
    expect(buildUserAgent('windows', '153')).toContain('(Windows NT 10.0; Win64; x64)');
  });
  it('spoofs OS fields but keeps real brands', () => {
    const o = buildOverride(info, findPreset('mac-14-arm')!);
    expect(o.platform).toBe('MacIntel');
    expect(o).not.toHaveProperty('acceptLanguage');
    expect(o.userAgentMetadata).toMatchObject({ platform: 'macOS', platformVersion: '14.5.0', architecture: 'arm', bitness: '64', mobile: false });
    expect(o.userAgentMetadata.brands).toEqual(info.brands);
    expect(o.userAgentMetadata.fullVersion).toBe(info.fullVersion);
    const w = buildOverride(info, findPreset('win-11-x64')!);
    expect(w.platform).toBe('Win32');
    expect(w.userAgentMetadata).toMatchObject({ platform: 'Windows', platformVersion: '15.0.0', architecture: 'x86' });
  });
});

describe('request resolution', () => {
  it('resolves an OS preset', () => {
    expect(resolveRequest({ identityPresetId: 'win-11-x64', autoReload: true }).identity.os).toBe('windows');
  });
  it('keeps host regional settings when the profile has none', () => {
    expect(resolveRequest({ identityPresetId: 'mac-15-arm', autoReload: true }).regional).toBeNull();
    expect(resolveRequest({ identityPresetId: 'mac-15-arm', regional: { timezone: ' ', locale: null, hourCycle: null }, autoReload: true }).regional).toBeNull();
  });
  it('validates and canonicalises a profile regional layer', () => {
    const r = resolveRequest({ identityPresetId: 'mac-15-arm', regional: { timezone: ' Asia/Kolkata ', locale: 'en-gb', hourCycle: 'h12' }, autoReload: true });
    expect(r.regional).toEqual({ timezone: 'Asia/Kolkata', locale: 'en-GB', hourCycle: 'h12' });
    expect(() => resolveRequest({ identityPresetId: 'mac-15-arm', regional: { timezone: 'Nope/Zone', locale: null, hourCycle: null }, autoReload: true })).toThrow(/unknown timezone/);
  });
  it('maps the regional layer to CDP overrides', () => {
    const mac = findPreset('mac-15-arm')!;
    const none = overrideSetFor({ identity: mac, regional: null }, info, 'en-US');
    expect(none).toMatchObject({ timezone: null, icuLocale: null });
    expect(none.ua).not.toHaveProperty('acceptLanguage');
    const full = overrideSetFor({ identity: mac, regional: { timezone: 'Asia/Kolkata', locale: 'en-GB', hourCycle: null } }, info, 'en-US');
    expect(full).toMatchObject({ timezone: 'Asia/Kolkata', icuLocale: 'en_GB' });
    expect(full.ua.acceptLanguage).toBe('en-GB,en');
    const clockOnly = overrideSetFor({ identity: mac, regional: { timezone: null, locale: null, hourCycle: 'h23' } }, info, 'en-US');
    expect(clockOnly.icuLocale).toBe('en_US@hours=h23');
    expect(clockOnly.ua).not.toHaveProperty('acceptLanguage');
  });
  it('rejects an unknown preset', () => {
    expect(() => resolveRequest({ identityPresetId: 'linux', autoReload: true })).toThrow(/Pick an operating system/);
  });
  it('refuses browser-internal pages', () => {
    expect(cannotAttachReason('chrome://extensions')).toBeTruthy();
    expect(cannotAttachReason('https://chromewebstore.google.com/x')).toBeTruthy();
    expect(cannotAttachReason('http://localhost:3000/')).toBeUndefined();
  });
});

describe('badge', () => {
  it('shows the simulated OS', () => {
    const state = { tabId: 1, request: { identityPresetId: 'mac-15-arm', autoReload: true }, resolved: { identity: findPreset('mac-15-arm')!, regional: null }, appliedAt: 0, errors: {}, children: { attached: {}, failures: {} } };
    expect(badgeFor(state)).toMatchObject({ text: 'MAC' });
    expect(badgeFor(null).text).toBe('');
  });
});
