// Collects what the current realm (window or worker) can see about its environment.
// Shared by env-probe.html, frame.html and probe-worker.js.
self.collectEnvironment = async function collectEnvironment() {
  const nav = self.navigator;
  const ro = Intl.DateTimeFormat().resolvedOptions();
  let highEntropy = null;
  if (nav.userAgentData) {
    try {
      highEntropy = await nav.userAgentData.getHighEntropyValues(['platformVersion', 'architecture', 'bitness']);
    } catch (e) { highEntropy = { error: String(e) }; }
  }
  // Screen, scrollbars and media queries only exist in documents (not in workers).
  const doc = typeof window === 'undefined' ? {} : {
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    screenWidth: screen.width,
    screenHeight: screen.height,
    devicePixelRatio: window.devicePixelRatio,
    defaultFontSize: (() => { const s = document.createElement('span'); s.style.fontSize = 'medium'; document.documentElement.appendChild(s); const v = parseFloat(getComputedStyle(s).fontSize); s.remove(); return v; })(),
    // Layout space taken by the vertical scrollbar (0 = overlay); the page must overflow.
    scrollbarWidth: window.innerWidth - document.documentElement.clientWidth,
    mqMinWidth1440: matchMedia('(min-width: 1440px)').matches,
    prefersDark: matchMedia('(prefers-color-scheme: dark)').matches,
    prefersReducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    forcedColors: matchMedia('(forced-colors: active)').matches,
  };
  // A loaded @font-face for the Mac system-font name means the Inter stand-in is active.
  if (typeof document !== 'undefined') doc.macFontAliased = (await document.fonts.load('16px -apple-system')).length > 0;
  return {
    ...doc,
    platform: nav.platform,
    languages: [...(nav.languages ?? [])].join(','),
    cores: nav.hardwareConcurrency ?? null,
    memoryGb: nav.deviceMemory ?? null,
    userAgent: nav.userAgent,
    uaDataPlatform: nav.userAgentData?.platform ?? null,
    platformVersion: highEntropy?.platformVersion ?? null,
    architecture: highEntropy?.architecture ?? null,
    bitness: highEntropy?.bitness ?? null,
    timeZone: ro.timeZone,
    intlLocale: ro.locale,
    hourCycle: new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle ?? null,
    language: nav.language,
    sampleDate: new Date(2026, 10, 18, 15, 30).toLocaleString(),
    // The UTC payload case: a wall-clock time picked by the user, converted to UTC ISO.
    utcOfLocal: new Date(2026, 10, 18, 15, 30).toISOString(),
    utcOfLocalString: new Date('2026-11-18T15:30').toISOString(),
    tzOffset: new Date(2026, 10, 18).getTimezoneOffset(),
  };
};
