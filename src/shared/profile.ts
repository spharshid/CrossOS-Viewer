// Machine profiles: validation of profile layers and of imported JSON. Pure functions (unit-tested).
import { resolveBrowser } from './browser-settings';
import { canonicalLocale, isValidTimezone } from './locale';
import { BUILT_IN_PROFILES } from './presets';
import type { DisplaySettings, MachineProfile, RegionalSettings, Size } from './types';

/** Marker of an exported profile file. */
export const PROFILE_FORMAT = 'crossos-viewer-profile';
export const PROFILE_FORMAT_VERSION = 1;

/** Validates and canonicalises a profile's regional layer; null when it changes nothing. */
export function resolveRegional(r: Partial<RegionalSettings> | null | undefined): RegionalSettings | null {
  if (!r) return null;
  const timezone = typeof r.timezone === 'string' ? r.timezone.trim() || null : null;
  if (timezone && !isValidTimezone(timezone)) throw new Error(`Profile has an unknown timezone "${timezone}".`);
  let locale: string | null = null;
  if (typeof r.locale === 'string' && r.locale.trim()) {
    try {
      locale = canonicalLocale(r.locale);
    } catch {
      throw new Error(`Profile has an invalid locale "${r.locale}".`);
    }
  }
  const hourCycle = r.hourCycle === 'h12' || r.hourCycle === 'h23' ? r.hourCycle : null;
  return timezone || locale || hourCycle ? { timezone, locale, hourCycle } : null;
}

/** Keeps only valid display values from a profile; null when it changes nothing. */
export function resolveDisplay(d: Partial<DisplaySettings> | null | undefined): DisplaySettings | null {
  if (!d) return null;
  const pick = <T extends string>(v: unknown, allowed: readonly T[]): T | null => (allowed.includes(v as T) ? (v as T) : null);
  const display: DisplaySettings = {
    colorScheme: pick(d.colorScheme, ['light', 'dark'] as const),
    reducedMotion: pick(d.reducedMotion, ['reduce', 'no-preference'] as const),
    forcedColors: pick(d.forcedColors, ['active', 'none'] as const),
  };
  return display.colorScheme || display.reducedMotion || display.forcedColors ? display : null;
}

function fail(message: string): never {
  throw new Error(`Not a valid CrossOS Viewer profile: ${message}`);
}

function size(v: unknown, field: string): Size {
  const s = v as Partial<Size> | null;
  const ok = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 200 && n <= 10000;
  if (!s || !ok(s.width) || !ok(s.height)) fail(`${field} must be whole CSS pixels between 200 and 10000.`);
  return { width: s.width!, height: s.height! };
}

/**
 * Validates an imported or captured profile (untrusted input) and returns a clean copy.
 * Accepts the export envelope ({ format, version, profile }) or a bare profile. Built-in ids are
 * never overwritten: such a profile gets a new id.
 */
export function parseProfile(input: unknown, newId: () => string): MachineProfile {
  let raw = typeof input === 'string' ? (() => { try { return JSON.parse(input); } catch { return fail('the text is not JSON.'); } })() : input;
  if (raw && typeof raw === 'object' && (raw as { format?: unknown }).format === PROFILE_FORMAT) raw = (raw as { profile?: unknown }).profile;
  if (!raw || typeof raw !== 'object') fail('expected a JSON object.');
  const p = raw as Record<string, any>;

  if (p.os !== 'mac' && p.os !== 'windows') fail('"os" must be "mac" or "windows".');
  const name = typeof p.name === 'string' ? p.name.trim().slice(0, 80) : '';
  if (!name) fail('"name" is missing.');
  if (typeof p.platformVersion !== 'string' || !/^\d{1,3}(\.\d{1,4}){0,2}$/.test(p.platformVersion)) fail('"platformVersion" must look like "15.1.0".');
  if (p.architecture !== 'arm' && p.architecture !== 'x86') fail('"architecture" must be "arm" or "x86".');
  if (p.bitness !== '64' && p.bitness !== '32') fail('"bitness" must be "64" or "32".');
  if (p.scrollbars !== 'overlay' && p.scrollbars !== 'classic') fail('"scrollbars" must be "overlay" or "classic".');
  const g = p.geometry ?? {};
  const screen = size(g.screen, 'geometry.screen');
  const viewport = size(g.viewport, 'geometry.viewport');
  if (typeof g.dpr !== 'number' || !(g.dpr >= 0.5 && g.dpr <= 5)) fail('"geometry.dpr" must be between 0.5 and 5.');

  let regional: RegionalSettings | null;
  try {
    regional = resolveRegional(p.regional);
  } catch (e) {
    return fail((e as Error).message);
  }
  const id = typeof p.id === 'string' && /^[\w-]{1,64}$/.test(p.id) && !BUILT_IN_PROFILES.some((b) => b.id === p.id) ? p.id : newId();
  const capturedAt = Number(p.captured?.at);
  return {
    id,
    name,
    os: p.os,
    platformVersion: p.platformVersion,
    architecture: p.architecture,
    bitness: p.bitness,
    geometry: { screen, viewport, dpr: g.dpr },
    scrollbars: p.scrollbars,
    regional,
    display: resolveDisplay(p.display),
    browser: resolveBrowser(p.browser),
    captured: {
      at: Number.isFinite(capturedAt) && capturedAt > 0 ? capturedAt : Date.now(),
      chromeVersion: typeof p.captured?.chromeVersion === 'string' ? p.captured.chromeVersion.slice(0, 40) : '',
    },
  };
}

/** The JSON file people share: an envelope so imports can recognise it. */
export function exportProfile(profile: MachineProfile): string {
  return JSON.stringify({ format: PROFILE_FORMAT, version: PROFILE_FORMAT_VERSION, profile }, null, 2);
}

/** File name for an exported profile, e.g. "crossos-profile-priyas-macbook.json". */
export function profileFileName(profile: MachineProfile): string {
  const slug = profile.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || profile.id;
  return `crossos-profile-${slug}.json`;
}

export function newProfileId(): string {
  return `cap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
