// Builds the UA string + UA Client Hints metadata for Emulation.setUserAgentOverride.
// Browser version info always comes from the real browser so the spoofed environment never
// mismatches the real Chrome version; only OS-related fields change.
import type { IdentityPreset, OsKind } from '../shared/types';

export interface Brand { brand: string; version: string }

export interface BrowserInfo {
  userAgent: string;
  platform: string; // navigator.platform of the host
  major: string;
  fullVersion: string;
  brands: Brand[];
  fullVersionList: Brand[];
  host: {
    platform: string; // UA-CH platform of the host ("Windows", "macOS", "Linux")
    platformVersion: string;
    architecture: string;
    bitness: string;
    model: string;
    wow64: boolean;
  };
}

export interface UserAgentOverride {
  userAgent: string;
  platform: string;
  acceptLanguage?: string;
  userAgentMetadata: {
    brands: Brand[];
    fullVersionList: Brand[];
    fullVersion: string;
    platform: string;
    platformVersion: string;
    architecture: string;
    model: string;
    mobile: boolean;
    bitness: string;
    wow64: boolean;
    formFactors: string[];
  };
}

interface UADataLike {
  brands: Brand[];
  platform: string;
  getHighEntropyValues(hints: string[]): Promise<Record<string, unknown>>;
}

/** Reads the real browser's version + host OS info (works in the extension service worker). */
export async function readBrowserInfo(nav: Navigator = navigator): Promise<BrowserInfo> {
  const uaData = (nav as Navigator & { userAgentData?: UADataLike }).userAgentData;
  const majorFromUa = nav.userAgent.match(/Chrome\/(\d+)/)?.[1] ?? '0';
  if (!uaData) {
    return {
      userAgent: nav.userAgent,
      platform: nav.platform,
      major: majorFromUa,
      fullVersion: `${majorFromUa}.0.0.0`,
      brands: [{ brand: 'Google Chrome', version: majorFromUa }],
      fullVersionList: [{ brand: 'Google Chrome', version: `${majorFromUa}.0.0.0` }],
      host: { platform: '', platformVersion: '', architecture: '', bitness: '', model: '', wow64: false },
    };
  }
  const hev = await uaData.getHighEntropyValues([
    'platformVersion', 'architecture', 'bitness', 'model', 'wow64', 'fullVersionList', 'uaFullVersion',
  ]);
  const fullVersionList = (hev.fullVersionList as Brand[] | undefined) ?? uaData.brands;
  const fullVersion = (hev.uaFullVersion as string | undefined) ?? `${majorFromUa}.0.0.0`;
  return {
    userAgent: nav.userAgent,
    platform: nav.platform,
    major: fullVersion.split('.')[0] ?? majorFromUa,
    fullVersion,
    brands: uaData.brands,
    fullVersionList,
    host: {
      platform: uaData.platform,
      platformVersion: String(hev.platformVersion ?? ''),
      architecture: String(hev.architecture ?? ''),
      bitness: String(hev.bitness ?? ''),
      model: String(hev.model ?? ''),
      wow64: Boolean(hev.wow64),
    },
  };
}

/** Chrome's reduced User-Agent string for the given OS (OS tokens are frozen by Chrome's UA reduction). */
export function buildUserAgent(os: OsKind, major: string): string {
  const osToken = os === 'mac' ? 'Macintosh; Intel Mac OS X 10_15_7' : 'Windows NT 10.0; Win64; x64';
  return `Mozilla/5.0 (${osToken}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

export function navigatorPlatformFor(os: OsKind): string {
  return os === 'mac' ? 'MacIntel' : 'Win32';
}

export function uaChPlatformFor(os: OsKind): string {
  return os === 'mac' ? 'macOS' : 'Windows';
}

/**
 * Builds the full override: OS fields from the preset, brands/versions from the real browser.
 * `acceptLanguage` (from a profile's locale) drives `navigator.language(s)` and the Accept-Language header.
 */
export function buildOverride(info: BrowserInfo, identity: IdentityPreset, acceptLanguage?: string): UserAgentOverride {
  const override: UserAgentOverride = {
    userAgent: buildUserAgent(identity.os, info.major),
    platform: navigatorPlatformFor(identity.os),
    userAgentMetadata: {
      brands: info.brands,
      fullVersionList: info.fullVersionList,
      fullVersion: info.fullVersion,
      platform: uaChPlatformFor(identity.os),
      platformVersion: identity.platformVersion,
      architecture: identity.architecture,
      model: '',
      mobile: false,
      bitness: identity.bitness,
      wow64: false,
      formFactors: ['Desktop'],
    },
  };
  if (acceptLanguage) override.acceptLanguage = acceptLanguage;
  return override;
}
