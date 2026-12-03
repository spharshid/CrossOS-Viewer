// "Capture this machine": records everything that makes this machine's browser behave the way it does.
// Runs in the extension popup, which is never simulated, so every value is the real one.
import { FONT_CANDIDATES, resolveBrowser } from '../shared/browser-settings';
import { collectPageEnvironment } from '../shared/diagnostics';
import type { BrowserSettings, MachineProfile, ScrollbarMode } from '../shared/types';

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
const safe = async <T>(f: () => Promise<T>): Promise<T | null> => { try { return await f(); } catch { return null; } };

/** Chrome settings of this machine (M5). Each part is optional: a missing permission or API just leaves it out. */
async function captureBrowser(tabId: number | null): Promise<BrowserSettings | null> {
  const env = collectPageEnvironment(FONT_CANDIDATES);
  const font = async (genericFamily: 'standard' | 'serif' | 'sansserif' | 'fixed') =>
    (await safe(() => chrome.fontSettings.getFont({ genericFamily })))?.fontId || null;
  const privacy = async (s: chrome.types.ChromeSetting<boolean>) => ((await safe(() => s.get({}))) as { value?: boolean } | null)?.value ?? null;
  const extensions = await safe(() => chrome.management.getAll());
  return resolveBrowser({
    zoom: tabId !== null ? await safe(() => chrome.tabs.getZoom(tabId)) : null,
    languages: [...navigator.languages],
    fonts: {
      defaultSize: (await safe(() => chrome.fontSettings.getDefaultFontSize()))?.pixelSize ?? null,
      defaultFixedSize: (await safe(() => chrome.fontSettings.getDefaultFixedFontSize()))?.pixelSize ?? null,
      minimumSize: (await safe(() => chrome.fontSettings.getMinimumFontSize()))?.pixelSize ?? null,
      families: { standard: await font('standard'), serif: await font('serif'), sansSerif: await font('sansserif'), fixed: await font('fixed') },
    },
    hardware: { cores: env.cores, memoryGb: env.memoryGb },
    privacy: {
      doNotTrack: await privacy(chrome.privacy.websites.doNotTrackEnabled),
      thirdPartyCookies: await privacy(chrome.privacy.websites.thirdPartyCookiesAllowed),
    },
    extensions: extensions
      ?.filter((e) => e.type === 'extension' && e.enabled && e.id !== chrome.runtime.id)
      .map((e) => ({ id: e.id, name: e.name })) ?? null,
    gpu: env.gpu,
    installedFonts: env.installedFonts,
  });
}

/**
 * @param tabId the active tab: its page area is this machine's viewport, its zoom the zoom in use
 */
export async function captureThisMachine(tabId: number | null): Promise<Omit<MachineProfile, 'id'>> {
  const uaData = (navigator as Navigator & { userAgentData?: UADataHE }).userAgentData;
  const platform = uaData?.platform ?? '';
  const os = platform === 'macOS' ? 'mac' : platform === 'Windows' ? 'windows' : null;
  if (!os) throw new Error(`Capture works on macOS and Windows; this machine reports "${platform || navigator.platform}".`);
  const hints = await uaData!.getHighEntropyValues(['platformVersion', 'architecture', 'bitness', 'uaFullVersion']);

  const ro = Intl.DateTimeFormat().resolvedOptions();
  const hc = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle;
  // Not chrome.system.display: its getInfo() crashes the extension page in Chrome 158 (SPIKES finding 18).
  const screenSize = { width: screen.width, height: screen.height };
  const tab = tabId !== null ? await safe(() => chrome.tabs.get(tabId)) : null;
  const viewport = tab?.width && tab.height ? { width: tab.width, height: tab.height } : null;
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
    browser: await captureBrowser(tabId),
    captured: { at: Date.now(), chromeVersion: hints.uaFullVersion ?? '' },
  };
}
