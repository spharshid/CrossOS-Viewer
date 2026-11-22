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
  return {
    platform: nav.platform,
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
  };
};
