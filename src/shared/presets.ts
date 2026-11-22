import type { IdentityPreset } from './types';

/**
 * Built-in OS identity presets (Milestone 1: identity only; screen geometry arrives in M2).
 * Chrome's reduced UA string is the same for every macOS version ("Intel Mac OS X 10_15_7") and every
 * Windows version ("Windows NT 10.0; Win64; x64"); the real OS version is only exposed through
 * UA Client Hints (platformVersion). Windows: platformVersion >= 13 means Windows 11.
 */
export const IDENTITY_PRESETS: IdentityPreset[] = [
  { id: 'mac-15-arm', name: 'macOS 15 Sequoia · Apple Silicon', os: 'mac', platformVersion: '15.1.0', architecture: 'arm', bitness: '64' },
  { id: 'mac-14-arm', name: 'macOS 14 Sonoma · Apple Silicon', os: 'mac', platformVersion: '14.5.0', architecture: 'arm', bitness: '64' },
  { id: 'mac-14-intel', name: 'macOS 14 Sonoma · Intel', os: 'mac', platformVersion: '14.5.0', architecture: 'x86', bitness: '64' },
  { id: 'win-11-x64', name: 'Windows 11 · x64', os: 'windows', platformVersion: '15.0.0', architecture: 'x86', bitness: '64' },
  { id: 'win-10-x64', name: 'Windows 10 · x64', os: 'windows', platformVersion: '10.0.0', architecture: 'x86', bitness: '64' },
];

export function findPreset(id: string | null | undefined): IdentityPreset | null {
  if (!id) return null;
  return IDENTITY_PRESETS.find((p) => p.id === id) ?? null;
}
