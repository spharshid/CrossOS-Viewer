// Shared types between the service worker and the popup.

export type OsKind = 'mac' | 'windows';

/** An OS identity preset: what the page should believe the operating system is. */
export interface IdentityPreset {
  id: string;
  name: string;
  os: OsKind;
  /** Value reported by `userAgentData.getHighEntropyValues(['platformVersion'])` / `Sec-CH-UA-Platform-Version`. */
  platformVersion: string;
  architecture: 'arm' | 'x86';
  bitness: '64' | '32';
}

export type HourCycle = 'h12' | 'h23';

/**
 * Regional layer of a machine profile. These are per-machine user settings, not OS behaviour, so
 * they are never typed into the popup: they come from a captured/imported profile (M3).
 * A null field keeps this machine's value.
 */
export interface RegionalSettings {
  /** IANA timezone, e.g. "Asia/Kolkata". */
  timezone: string | null;
  /** BCP-47 locale, e.g. "en-GB". */
  locale: string | null;
  /** 12h/24h clock; applied as an ICU keyword on the locale (e.g. en_GB@hours=h12). */
  hourCycle: HourCycle | null;
}

/** What the popup asks the service worker to apply to a tab. */
export interface SimulationRequest {
  identityPresetId: string;
  /** From a machine profile; absent/null = keep this machine's regional settings. */
  regional?: RegionalSettings | null;
  autoReload: boolean;
}

/** Concrete values applied to a tab, after validation and canonicalisation. */
export interface ResolvedSimulation {
  identity: IdentityPreset;
  regional: RegionalSettings | null;
}

/** Per-tab state persisted in chrome.storage.session. */
export interface TabState {
  tabId: number;
  request: SimulationRequest;
  resolved: ResolvedSimulation;
  appliedAt: number;
  /** Errors per layer on the main page target, e.g. { identity: "..." }. Empty = all good. */
  errors: Record<string, string>;
  /** Child targets (OOPIF iframes, workers) that got the profile, and failures per type. */
  children: { attached: Record<string, number>; failures: Record<string, string> };
}

export interface HostInfo {
  timezone: string;
  locale: string;
  platform: string;
  uaPlatform: string;
  chromeMajor: string;
}

export interface StatusResponse {
  state: TabState | null;
  host: HostInfo;
  presets: IdentityPreset[];
  lastStop: { reason: string; at: number } | null;
  canAttach: boolean;
  cannotAttachReason?: string;
}

export type Message =
  | { type: 'getStatus'; tabId: number }
  | { type: 'apply'; tabId: number; request: SimulationRequest }
  | { type: 'stop'; tabId: number; reload: boolean };

export type ApplyResponse = { ok: true; state: TabState } | { ok: false; error: string };
