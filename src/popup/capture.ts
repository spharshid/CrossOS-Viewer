// "Capture this machine": records everything that makes this machine's browser behave the way it does.
// Runs in the extension popup, which is never simulated, so every value is the real one.
import type { MachineProfile, ScrollbarMode, Size } from '../shared/types';

interface UADataHE {
  platform: string;
  getHighEntropyValues(hints: string[]): Promise<Record<string, string>>;
}

/** Layout width of a scrollbar on this machine: 0 = overlay (Mac with trackpad), ~15 px = classic. */
function measureScrollbars(): ScrollbarMode {
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;top:-9999px;width:100px;height:100px;overflow:scroll';
  document.body.appendChild(box);
  const width = box.offsetWidth - box.clientWidth;
  box.remove();
  return width > 0 ? 'classic' : 'overlay';
}

const media = (q: string) => matchMedia(q).matches;

/**
 * @param viewport the real page area of the current tab (what this machine's browser window shows)
 */
export async function captureThisMachine(viewport: Size | null): Promise<Omit<MachineProfile, 'id'>> {
  const uaData = (navigator as Navigator & { userAgentData?: UADataHE }).userAgentData;
  const platform = uaData?.platform ?? '';
  const os = platform === 'macOS' ? 'mac' : platform === 'Windows' ? 'windows' : null;
  if (!os) throw new Error(`Capture works on macOS and Windows; this machine reports "${platform || navigator.platform}".`);
  const hints = await uaData!.getHighEntropyValues(['platformVersion', 'architecture', 'bitness', 'uaFullVersion']);

  const ro = Intl.DateTimeFormat().resolvedOptions();
  const hc = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle;
  const screenSize = { width: screen.width, height: screen.height };
  const label = os === 'mac' ? 'Mac' : 'Windows';
  const date = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  return {
    name: `${label} · ${screenSize.width}×${screenSize.height} · ${ro.timeZone} (captured ${date})`,
    os,
    platformVersion: hints.platformVersion || '15.0.0',
    architecture: hints.architecture === 'arm' ? 'arm' : 'x86',
    bitness: hints.bitness === '32' ? '32' : '64',
    geometry: {
      screen: screenSize,
      // Fall back to the screen minus typical browser chrome if the tab size is unknown.
      viewport: viewport ?? { width: screenSize.width, height: Math.round(screenSize.height * 0.87) },
      dpr: Math.round(devicePixelRatio * 100) / 100,
    },
    scrollbars: measureScrollbars(),
    regional: {
      timezone: ro.timeZone,
      locale: ro.locale.split('-u-')[0]!,
      hourCycle: hc === 'h11' || hc === 'h12' ? 'h12' : 'h23',
    },
    display: {
      colorScheme: media('(prefers-color-scheme: dark)') ? 'dark' : 'light',
      reducedMotion: media('(prefers-reduced-motion: reduce)') ? 'reduce' : 'no-preference',
      forcedColors: media('(forced-colors: active)') ? 'active' : 'none',
    },
    captured: { at: Date.now(), chromeVersion: hints.uaFullVersion ?? '' },
  };
}
