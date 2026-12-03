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

export interface Size { width: number; height: number }

/** Screen geometry in CSS px. `viewport` is the page area of a maximised Chrome window. */
export interface Geometry {
  screen: Size;
  viewport: Size;
  /** Device pixel ratio (display scaling): 2 on Retina, 1.25/1.5/2 for Windows 125/150/200%. */
  dpr: number;
}

/** `overlay` takes no layout space (Mac with trackpad); `classic` takes ~15 px (Windows). */
export type ScrollbarMode = 'overlay' | 'classic';

/**
 * A built-in machine profile: OS identity plus what the OS and typical hardware decide.
 * Per-machine user settings (regional, display) are not part of it; they come from captured profiles.
 */
export interface MachinePreset extends IdentityPreset {
  geometry: Geometry;
  scrollbars: ScrollbarMode;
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

/**
 * Display layer of a machine profile: per-machine accessibility/appearance settings, so like the
 * regional layer they come only from captured/imported profiles (M3). A null field keeps this machine's value.
 */
export interface DisplaySettings {
  colorScheme: 'light' | 'dark' | null;
  reducedMotion: 'reduce' | 'no-preference' | null;
  /** Windows high-contrast themes. */
  forcedColors: 'active' | 'none' | null;
}

/**
 * A machine profile: a built-in preset (regional/display null = keep this machine's values) or one
 * captured on a real machine with "Capture this machine" and shared as JSON.
 */
export interface MachineProfile extends MachinePreset {
  regional: RegionalSettings | null;
  display: DisplaySettings | null;
  /** Set for captured/imported profiles; absent for built-ins. */
  captured?: { at: number; chromeVersion: string };
}

/** What the popup asks the service worker to apply to a tab. */
export interface SimulationRequest {
  profileId: string;
  autoReload: boolean;
}

/** Concrete values applied to a tab: a snapshot of the profile at apply time. */
export interface ResolvedSimulation {
  preset: MachinePreset;
  regional: RegionalSettings | null;
  display: DisplaySettings | null;
}

/** Per-tab state persisted in chrome.storage.session. */
export interface TabState {
  tabId: number;
  request: SimulationRequest;
  resolved: ResolvedSimulation;
  appliedAt: number;
  /** How the emulated page fills the real tab: zoom and the emulated viewport (machine width, window height). */
  fit: { scale: number; viewport: Size };
  /** Errors per layer on the main page target, e.g. { identity: "..." }. Empty = all good. */
  errors: Record<string, string>;
  /** Layers applied through a lower-fidelity fallback, e.g. ["regional"] (JavaScript Date/Intl patch). */
  fallbacks: string[];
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
  profiles: MachineProfile[];
  lastStop: { reason: string; at: number } | null;
  canAttach: boolean;
  cannotAttachReason?: string;
}

export type Message =
  | { type: 'getStatus'; tabId: number }
  | { type: 'apply'; tabId: number; request: SimulationRequest }
  | { type: 'stop'; tabId: number; reload: boolean }
  | { type: 'getProfiles' }
  | { type: 'saveProfile'; profile: unknown }
  | { type: 'deleteProfile'; id: string }
  | { type: 'diagnose'; tabId: number };

export type ApplyResponse = { ok: true; state: TabState } | { ok: false; error: string };
export type ProfileResponse = { ok: true; profile: MachineProfile } | { ok: false; error: string };
export type DiagnoseResponse =
  | { ok: true; rows: import('./diagnostics').ReportRow[]; profileName: string; url: string; fallbacks: string[]; markdown: string }
  | { ok: false; error: string };
