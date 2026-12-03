import type { MachinePreset, MachineProfile } from './types';

const MAC = { os: 'mac', platformVersion: '15.1.0', architecture: 'arm', bitness: '64', scrollbars: 'overlay' } as const;
const WINDOWS = { os: 'windows', platformVersion: '15.0.0', architecture: 'x86', bitness: '64', scrollbars: 'classic' } as const;

/**
 * Built-in machine presets: typical laptops with their default display scaling (PLAN §5.3).
 * Starting values; capturing real team machines (M3) replaces them with measured numbers.
 * Viewport = page area of a maximised Chrome window (screen minus menu bar/taskbar and browser UI).
 *
 * Chrome's reduced UA string is the same for every macOS version ("Intel Mac OS X 10_15_7") and every
 * Windows version ("Windows NT 10.0; Win64; x64"); the real OS version is only exposed through
 * UA Client Hints (platformVersion). Windows: platformVersion >= 13 means Windows 11.
 */
export const MACHINE_PRESETS: MachinePreset[] = [
  { ...MAC, id: 'mbp-14', name: 'MacBook Pro 14″ · macOS 15', geometry: { screen: { width: 1512, height: 982 }, viewport: { width: 1512, height: 855 }, dpr: 2 } },
  { ...MAC, id: 'mba-13', name: 'MacBook Air 13″ · macOS 15', geometry: { screen: { width: 1470, height: 956 }, viewport: { width: 1470, height: 830 }, dpr: 2 } },
  { ...MAC, id: 'mbp-16', name: 'MacBook Pro 16″ · macOS 15', geometry: { screen: { width: 1728, height: 1117 }, viewport: { width: 1728, height: 990 }, dpr: 2 } },
  { ...WINDOWS, id: 'win-14-fhd-150', name: 'Windows laptop 14″ FHD · 150% · Windows 11', geometry: { screen: { width: 1280, height: 720 }, viewport: { width: 1280, height: 590 }, dpr: 1.5 } },
  { ...WINDOWS, id: 'win-15-fhd-125', name: 'Windows laptop 15.6″ FHD · 125% · Windows 11', geometry: { screen: { width: 1536, height: 864 }, viewport: { width: 1536, height: 735 }, dpr: 1.25 } },
  { ...WINDOWS, id: 'win-14-2k8-200', name: 'Windows laptop 14″ 2.8K · 200% · Windows 11', geometry: { screen: { width: 1440, height: 900 }, viewport: { width: 1440, height: 770 }, dpr: 2 } },
];

/** Built-ins as profiles: they keep this machine's per-machine settings (regional, display). */
export const BUILT_IN_PROFILES: MachineProfile[] = MACHINE_PRESETS.map((p) => ({ ...p, regional: null, display: null }));

export function findPreset(id: string | null | undefined): MachinePreset | null {
  if (!id) return null;
  return MACHINE_PRESETS.find((p) => p.id === id) ?? null;
}
