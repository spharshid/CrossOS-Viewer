// End-to-end test: loads the built extension into a real Chrome and checks Milestone 1 behaviour.
//
//   npm run test:e2e
//
// Needs a Chrome that allows --load-extension. Branded Google Chrome 137+ ignores that flag, so use
// Chrome for Testing or Chromium:  npx @puppeteer/browsers install chrome@stable
// then point CHROME_PATH at it (defaults: /usr/bin/google-chrome on Linux).
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { start } from '../server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dist = path.join(root, 'dist');
const dummyExtension = path.join(root, 'test/fixtures/dummy-extension');
const outDir = path.join(root, 'test/e2e/output');
const PORT = 5174;
const BASE = `http://localhost:${PORT}`;

let failures = 0;
const check = (cond, label, extra = '') => {
  console.log(`${cond ? '  ✔' : '  ✘'} ${label}${extra ? `  (${extra})` : ''}`);
  if (!cond) failures++;
};

const server = start(PORT);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: process.env.HEADFUL ? false : true,
  defaultViewport: null,
  // Puppeteer hides scrollbars by default; keep the host's real (classic) scrollbars so they can be measured.
  ignoreDefaultArgs: ['--hide-scrollbars'],
  args: [`--disable-extensions-except=${dist},${dummyExtension}`, `--load-extension=${dist},${dummyExtension}`, '--no-first-run', '--no-default-browser-check', '--no-sandbox'],
});

try {
  await mkdir(outDir, { recursive: true });
  const swTarget = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('/background.js'), { timeout: 15000 });
  const sw = await swTarget.worker();
  const extensionId = new URL(swTarget.url()).host;
  const tabIdOf = (prefix) => sw.evaluate(async (p) => (await chrome.tabs.query({})).find((t) => t.url?.startsWith(p))?.id, prefix);
  const apply = (tabId, request) => sw.evaluate((id, r) => globalThis.__crossos.applySimulation(id, r).then((s) => s), tabId, request);
  const stop = (tabId) => sw.evaluate((id) => globalThis.__crossos.stopSimulation(id, false), tabId);

  // ---------------------------------------------------------------- 1. Host baseline
  console.log('\n1. Host baseline (no simulation)');
  const page = await browser.newPage();
  await page.goto(`${BASE}/env-probe.html`, { waitUntil: 'load' });
  const p0 = (await page.evaluate(() => window.__probe)).main;
  const hostPlatform = p0.env.platform;
  console.log(`  ℹ host: ${p0.env.innerWidth}×${p0.env.innerHeight} @${p0.env.devicePixelRatio}x, scrollbar ${p0.env.scrollbarWidth}px, Chrome ${(await browser.version())}`);
  check(hostPlatform !== 'MacIntel', "navigator.platform is the host's", hostPlatform);

  // ---------------------------------------------------------------- 2. MacBook Pro 14 on the page, iframe, worker, headers
  console.log('\n2. MacBook Pro 14 (main page, cross-site iframe, worker, request headers, geometry)');
  const tabId = await tabIdOf(`${BASE}/env-probe.html`);
  const state = await apply(tabId, { profileId: 'mbp-14', autoReload: false });
  check(Object.keys(state.errors).length === 0, 'applied without errors', JSON.stringify(state.errors));
  await page.reload({ waitUntil: 'load' });
  const probe = await page.evaluate(() => window.__probe);
  const m = probe.main;
  check(m.env.platform === 'MacIntel', 'navigator.platform = MacIntel', m.env.platform);
  check(m.env.earlyPlatform === 'MacIntel', 'inline <head> script already sees MacIntel (no race)', m.env.earlyPlatform);
  check(/Macintosh; Intel Mac OS X 10_15_7/.test(m.env.userAgent), 'navigator.userAgent is the macOS UA');
  check(m.env.uaDataPlatform === 'macOS', 'userAgentData.platform = macOS', m.env.uaDataPlatform);
  check(m.env.platformVersion === '15.1.0' && m.env.architecture === 'arm', 'high-entropy hints = 15.1.0 / arm', `${m.env.platformVersion}/${m.env.architecture}`);
  check(m.env.innerWidth === 1512 && m.env.innerHeight === state.fit.viewport.height, 'viewport = machine width 1512 × window-following height', `${m.env.innerWidth}×${m.env.innerHeight}`);
  check(m.env.screenWidth === 1512 && m.env.screenHeight === 982, 'screen = 1512×982', `${m.env.screenWidth}×${m.env.screenHeight}`);
  check(m.env.devicePixelRatio === 2, 'devicePixelRatio = 2', m.env.devicePixelRatio);
  check(m.env.mqMinWidth1440 === true, '@media (min-width: 1440px) matches');
  check(m.env.scrollbarWidth === 0, 'overlay scrollbars take no layout space (S2)', m.env.scrollbarWidth);
  console.log(`  ℹ fit: ${JSON.stringify(state.fit)}`);
  // A window wider than the machine (e.g. a 1920 px monitor): the page must zoom in to fill it, still laying out at 1512.
  const cdp = await page.createCDPSession();
  const { windowId, bounds: original } = await cdp.send('Browser.getWindowForTarget');
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { width: 1920, height: 900 } });
  await new Promise((r) => setTimeout(r, 1500)); // windows.onBoundsChanged → re-fit
  const wide = (await sw.evaluate((id) => globalThis.__crossos.getStatus(id), tabId)).state.fit;
  const wideEnv = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  check(wide.scale > 1 && wideEnv.w === 1512 && wideEnv.h === wide.viewport.height, 'wide window: zoomed in to fill it, still 1512 px wide', `${JSON.stringify(wide)} page ${wideEnv.w}×${wideEnv.h}`);
  await page.screenshot({ path: path.join(outDir, 'wide-window-mac.png') });
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { width: original.width, height: original.height } });
  await new Promise((r) => setTimeout(r, 1500));
  await cdp.detach();
  const hostIsMac = hostPlatform === 'MacIntel';
  if (!hostIsMac) {
    check(m.env.macFontAliased === true, 'Mac system font (-apple-system) resolves to the bundled Inter stand-in', m.env.macFontAliased);
    await page.keyboard.down('Control');
    await page.keyboard.press('KeyK');
    await page.keyboard.up('Control');
    await page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', code: 'ControlLeft', ctrlKey: true })));
    const keys = await page.evaluate(() => window.__keys);
    const down = keys.find((k) => k.trusted && k.code.endsWith('Left'));
    const combo = keys.find((k) => k.trusted && k.key === 'k');
    const synthetic = keys.find((k) => !k.trusted);
    check(down?.key === 'Meta' && down?.code === 'MetaLeft', 'real Ctrl key reports as ⌘ (key "Meta", code "MetaLeft")', JSON.stringify(down));
    check(combo?.meta === true && combo?.ctrl === false && combo?.metaState === true, 'Ctrl+K reports metaKey, not ctrlKey (isTrusted kept)', JSON.stringify(combo));
    check(synthetic?.ctrl === true && synthetic?.key === 'Control', 'events created by the page are not remapped', JSON.stringify(synthetic));
  }
  check(/Macintosh/.test(m.headers['user-agent']), 'User-Agent header is macOS');
  check(m.headers['sec-ch-ua-platform'] === '"macOS"', 'Sec-CH-UA-Platform header = "macOS"', m.headers['sec-ch-ua-platform']);
  const f = probe.frame;
  check(f.env.platform === 'MacIntel', 'cross-site iframe: navigator.platform = MacIntel', f.env.platform);
  check(f.env.scrollbarWidth === 0, 'cross-site iframe: scrollbars take no layout space', f.env.scrollbarWidth);
  check(f.headers?.['sec-ch-ua-platform'] === '"macOS"', 'cross-site iframe: request header platform = "macOS"', f.headers?.['sec-ch-ua-platform']);
  const w = probe.worker;
  check(w.env.platform === 'MacIntel', 'worker: navigator.platform = MacIntel', w.env.platform);
  check(w.env.uaDataPlatform === 'macOS', 'worker: userAgentData.platform = macOS', w.env.uaDataPlatform);
  check(/Macintosh/.test(w.headers?.['user-agent'] ?? ''), 'worker: User-Agent header is macOS');
  await writeFile(path.join(outDir, 'probe-mac.json'), JSON.stringify(probe, null, 2));
  await page.screenshot({ path: path.join(outDir, 'env-probe-mac.png'), fullPage: true });

  // ---------------------------------------------------------------- 3. Popup renders for the tab
  console.log('\n3. Popup');
  const popup = await browser.newPage();
  await popup.setViewport({ width: 360, height: 640 });
  const popupErrors = [];
  popup.on('pageerror', (e) => popupErrors.push(String(e)));
  await popup.goto(`chrome-extension://${extensionId}/popup.html?tabId=${tabId}`, { waitUntil: 'networkidle0' });
  const pill = await popup.$eval('#status', (el) => el.textContent);
  check(pill === 'macOS', 'popup status pill shows "macOS"', pill);
  check(popupErrors.length === 0, 'popup has no script errors', popupErrors.join('; '));
  await popup.screenshot({ path: path.join(outDir, 'popup-active.png'), fullPage: true });
  await popup.close();

  // ---------------------------------------------------------------- 4. Re-apply as a Windows laptop
  console.log('\n4. Re-apply as Windows laptop 14" FHD @150%');
  const s2 = await apply(tabId, { profileId: 'win-14-fhd-150', autoReload: false });
  await page.reload({ waitUntil: 'load' });
  const p2 = (await page.evaluate(() => window.__probe)).main;
  check(p2.env.platform === 'Win32', 'navigator.platform = Win32', p2.env.platform);
  check(p2.env.platformVersion === '15.0.0', 'platformVersion = 15.0.0 (Windows 11)', p2.env.platformVersion);
  check(p2.headers['sec-ch-ua-platform'] === '"Windows"', 'Sec-CH-UA-Platform = "Windows"');
  check(p2.env.innerWidth === 1280 && p2.env.screenWidth === 1280 && p2.env.devicePixelRatio === 1.5, 'viewport 1280, screen 1280, DPR 1.5', `${p2.env.innerWidth} ${p2.env.screenWidth} ${p2.env.devicePixelRatio}`);
  check(p2.env.mqMinWidth1440 === false, '@media (min-width: 1440px) no longer matches');
  check(p2.env.scrollbarWidth > 0, 'classic scrollbars take layout space', p2.env.scrollbarWidth);
  const f2 = (await page.evaluate(() => window.__probe)).frame;
  check(f2.env.scrollbarWidth > 0, 'cross-site iframe: classic scrollbars again (no stale hidden state)', f2.env.scrollbarWidth);
  check(Object.keys(s2.errors).length === 0, 'no errors on re-apply', JSON.stringify(s2.errors));
  if (hostPlatform.startsWith('Win')) {
    await page.keyboard.down('Control');
    await page.keyboard.press('KeyK');
    await page.keyboard.up('Control');
    const k2 = (await page.evaluate(() => window.__keys)).find((k) => k.key === 'k');
    check(k2?.ctrl === true && k2?.meta === false, 'same OS as the host: Ctrl stays Ctrl', JSON.stringify(k2));
    check(p2.env.macFontAliased === false, 'no Mac font alias for a Windows machine', p2.env.macFontAliased);
  }

  // ---------------------------------------------------------------- 5. Share this machine (popup UI)
  console.log('\n5. Share this machine');
  const downloads = path.join(outDir, 'downloads');
  await rm(downloads, { recursive: true, force: true });
  await mkdir(downloads, { recursive: true });
  const browserCdp = await browser.target().createCDPSession();
  await browserCdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  const popup2 = await browser.newPage();
  await popup2.goto(`chrome-extension://${extensionId}/popup.html?tabId=${tabId}`, { waitUntil: 'networkidle0' });
  check(await popup2.$eval('#capture', (el) => el.textContent) === 'Share this machine', 'popup offers "Share this machine"');
  await popup2.click('#capture');
  await popup2.waitForFunction(() => !document.getElementById('info').hidden || !document.getElementById('error').hidden, { timeout: 5000 });
  const captureError = await popup2.$eval('#error', (el) => (el.hidden ? '' : el.textContent));
  check(!captureError, 'capture succeeded', captureError);
  const capturedList = (await sw.evaluate(() => globalThis.__crossos.getAllProfiles())).filter((x) => x.captured);
  const cap = capturedList[0];
  check(capturedList.length === 1 && cap.os === (hostPlatform.startsWith('Win') ? 'windows' : 'mac'), 'captured profile has this machine\'s OS', cap?.os);
  check(cap?.regional?.timezone === p0.env.timeZone && cap?.scrollbars === (p0.env.scrollbarWidth > 0 ? 'classic' : 'overlay'), 'captured timezone and scrollbar mode match this machine', `${cap?.regional?.timezone} ${cap?.scrollbars}`);
  check(await popup2.$eval('#machine', (el, id) => el.value === id, cap?.id), 'popup selects the captured profile');
  const cb = cap?.browser;
  check(cb?.languages?.length > 0 && cb?.fonts?.defaultSize > 0 && cb?.hardware?.cores > 0 && typeof cb?.privacy?.doNotTrack === 'boolean', 'capture records languages, font settings, hardware and privacy settings', JSON.stringify({ languages: cb?.languages, fonts: cb?.fonts, hardware: cb?.hardware, privacy: cb?.privacy }));
  check(cb?.extensions?.some((e) => e.name === 'CrossOS Test Dummy') && !cb.extensions.some((e) => e.name === 'CrossOS Viewer'), 'capture lists the other extensions (not itself)', JSON.stringify(cb?.extensions));
  check(typeof cb?.zoom === 'number', 'capture records the tab zoom', cb?.zoom);
  // The shared file: downloaded in the same click, and importable as-is.
  let shared = [];
  for (let i = 0; i < 20 && !shared.length; i++) {
    shared = (await readdir(downloads)).filter((f) => /^crossos-profile-.*\.json$/.test(f));
    if (!shared.length) await new Promise((r) => setTimeout(r, 250));
  }
  check(shared.length === 1, 'the profile file was downloaded', shared.join(', '));
  const sharedJson = shared.length ? JSON.parse(await readFile(path.join(downloads, shared[0]), 'utf8')) : null;
  check(sharedJson?.format === 'crossos-viewer-profile' && sharedJson.profile?.id === cap?.id && sharedJson.profile?.browser?.languages?.length > 0, 'the file holds the full captured profile', sharedJson?.profile?.name);
  await browserCdp.detach();
  await popup2.close();

  // ---------------------------------------------------------------- 6. Import a teammate's profile (options page)
  console.log('\n6. Import a teammate\'s profile on the Manage profiles page');
  const teammate = {
    format: 'crossos-viewer-profile', version: 1,
    profile: {
      id: 'cap-teammate', name: "Teammate's MacBook (Tokyo)", os: 'mac', platformVersion: '15.1.0', architecture: 'arm', bitness: '64',
      geometry: { screen: { width: 1512, height: 982 }, viewport: { width: 1512, height: 855 }, dpr: 2 }, scrollbars: 'overlay',
      regional: { timezone: 'Asia/Tokyo', locale: 'en-GB', hourCycle: 'h12' },
      display: { colorScheme: 'dark', reducedMotion: 'reduce', forcedColors: 'active' },
      browser: {
        zoom: 1.25, languages: ['en-GB', 'hi'],
        fonts: { defaultSize: 20, defaultFixedSize: 15, minimumSize: 11, families: { standard: null, serif: null, sansSerif: null, fixed: null } },
        hardware: { cores: 10, memoryGb: 8 }, privacy: { doNotTrack: true, thirdPartyCookies: false },
        extensions: [{ id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', name: 'Grammarly' }], gpu: 'Apple M2', installedFonts: ['Helvetica Neue'],
      },
      captured: { at: 1764000000000, chromeVersion: '157.0.0.0' },
    },
  };
  const options = await browser.newPage();
  const optionErrors = [];
  options.on('pageerror', (e) => optionErrors.push(String(e)));
  await options.goto(`chrome-extension://${extensionId}/options.html`, { waitUntil: 'networkidle0' });
  await options.$eval('#paste', (el, text) => { el.value = text; }, JSON.stringify(teammate));
  await options.click('#import');
  await options.waitForSelector('tr[data-id="cap-teammate"]', { timeout: 5000 });
  const rows = await options.$$eval('#profiles tbody tr', (trs) => trs.length);
  check(rows === 8, 'options page lists 6 built-in + captured + imported profiles', rows);
  await options.$eval('#paste', (el) => { el.value = '{"os":"linux"}'; });
  await options.click('#import');
  await options.waitForFunction(() => !document.getElementById('error').hidden, { timeout: 5000 });
  check(/"os"/.test(await options.$eval('#error', (el) => el.textContent)), 'invalid import is rejected with a clear message');
  check(optionErrors.length === 0, 'options page has no script errors', optionErrors.join('; '));
  await options.screenshot({ path: path.join(outDir, 'options.png'), fullPage: true });
  await options.close();

  // ---------------------------------------------------------------- 7. Apply the imported profile: regional + display layers
  console.log('\n7. Apply the teammate\'s profile: Asia/Tokyo / en-GB / 12-hour, dark, reduced motion, forced colors');
  const s3 = await apply(tabId, { profileId: 'cap-teammate', autoReload: false });
  check(Object.keys(s3.errors).length === 0, 'all layers applied without errors', JSON.stringify(s3.errors));
  console.log(`  ℹ regional layer applied via ${s3.fallbacks.includes('regional') ? 'JavaScript Date/Intl patch (Chrome refused the CDP override)' : 'CDP override'}`);
  await page.reload({ waitUntil: 'load' });
  const rp = await page.evaluate(() => window.__probe);
  check(rp.main.env.platform === 'MacIntel', 'identity is macOS', rp.main.env.platform);
  check(rp.main.env.language === 'en-GB', 'navigator.language = en-GB', rp.main.env.language);
  check(/^en-GB\b/.test(rp.main.headers['accept-language']), 'Accept-Language header starts with en-GB', rp.main.headers['accept-language']);
  check(rp.main.env.timeZone === 'Asia/Tokyo', 'Intl timezone = Asia/Tokyo', rp.main.env.timeZone);
  check(String(rp.main.env.intlLocale).startsWith('en-GB') && rp.main.env.hourCycle === 'h12', 'Intl locale en-GB with 12-hour clock', `${rp.main.env.intlLocale} ${rp.main.env.hourCycle}`);
  check(rp.main.env.sampleDate.startsWith('18/11/2026') && /3:30:00\s?pm/i.test(rp.main.env.sampleDate), 'dates format as en-GB 12-hour', rp.main.env.sampleDate);
  check(rp.main.env.utcOfLocal === '2026-11-18T06:30:00.000Z' && rp.main.env.utcOfLocalString === '2026-11-18T06:30:00.000Z', 'local 15:30 converts to 06:30Z (the UTC payload case)', `${rp.main.env.utcOfLocal} ${rp.main.env.utcOfLocalString}`);
  check(rp.main.env.tzOffset === -540, 'getTimezoneOffset() = -540', rp.main.env.tzOffset);
  check(rp.frame.env.timeZone === 'Asia/Tokyo' && rp.frame.env.utcOfLocal === '2026-11-18T06:30:00.000Z', 'cross-site iframe: Tokyo time', `${rp.frame.env.timeZone} ${rp.frame.env.utcOfLocal}`);
  check(rp.worker.env.timeZone === 'Asia/Tokyo' && rp.worker.env.utcOfLocal === '2026-11-18T06:30:00.000Z' && String(rp.worker.env.intlLocale).startsWith('en-GB'), 'worker: Tokyo time and en-GB locale', `${rp.worker.env.timeZone} ${rp.worker.env.utcOfLocal} ${rp.worker.env.intlLocale}`);
  check(rp.main.env.prefersDark && rp.main.env.prefersReducedMotion && rp.main.env.forcedColors, 'media queries: dark, reduced motion, forced colors', JSON.stringify({ dark: rp.main.env.prefersDark, motion: rp.main.env.prefersReducedMotion, forced: rp.main.env.forcedColors }));
  check(rp.frame.env.prefersDark === true, 'cross-site iframe: prefers-color-scheme dark', rp.frame.env.prefersDark);
  const popup3 = await browser.newPage();
  await popup3.goto(`chrome-extension://${extensionId}/popup.html?tabId=${tabId}`, { waitUntil: 'networkidle0' });
  check((await popup3.$eval('#fallback', (el) => !el.hidden)) === s3.fallbacks.includes('regional'), 'popup explains the JavaScript fallback when it is used');
  const warningsShown = await popup3.$eval('#warnings', (el) => (el.hidden ? '' : el.textContent));
  check(!warningsShown, 'no warnings after re-apply + reload (iframes replaced mid-setup are not failures)', warningsShown);
  const globalsNote = await popup3.$eval('#globals', (el) => (el.hidden ? '' : el.textContent));
  check(/minimum font size/.test(globalsNote) && /CrossOS Test Dummy/.test(globalsNote) && /Grammarly/.test(globalsNote), 'popup lists browser-wide changes, disabled and missing extensions', globalsNote);

  console.log('\n7a. Browser layer of the teammate\'s profile');
  check(rp.main.env.languages === 'en-GB,hi' && rp.worker.env.languages === 'en-GB,hi', 'navigator.languages = en-GB, hi (page and worker)', `${rp.main.env.languages} / ${rp.worker.env.languages}`);
  check(/^en-GB,hi;q=0\.9/.test(rp.main.headers['accept-language']), 'Accept-Language lists both languages', rp.main.headers['accept-language']);
  check(rp.main.env.cores === 10 && rp.main.env.memoryGb === 8 && rp.worker.env.cores === 10, 'hardwareConcurrency 10, deviceMemory 8 (page and worker)', `${rp.main.env.cores} ${rp.main.env.memoryGb} ${rp.worker.env.cores}`);
  check(rp.main.env.defaultFontSize === 20, 'default font size 20 px (per tab)', rp.main.env.defaultFontSize);
  check(rp.main.headers.dnt === '1', 'DNT: 1 request header', rp.main.headers.dnt);
  const live = await sw.evaluate(async () => ({
    minFont: await chrome.fontSettings.getMinimumFontSize(),
    dnt: await chrome.privacy.websites.doNotTrackEnabled.get({}),
    cookies: await chrome.privacy.websites.thirdPartyCookiesAllowed.get({}),
    dummy: (await chrome.management.getAll()).find((e) => e.name === 'CrossOS Test Dummy')?.enabled,
  }));
  check(rp.main.env.innerWidth === 1210 && rp.main.env.devicePixelRatio === 2.5, 'teammate\'s 125% zoom: page is 1210 CSS px wide at DPR 2.5', `${rp.main.env.innerWidth} ${rp.main.env.devicePixelRatio}`);
  check(live.minFont.pixelSize === 11 && live.minFont.levelOfControl === 'controlled_by_this_extension', 'minimum font size 11 px (browser-wide)', JSON.stringify(live.minFont));
  check(live.dnt.value === true && live.cookies.value === false, 'Do Not Track on, third-party cookies blocked (browser-wide)', `${live.dnt.value} ${live.cookies.value}`);
  check(live.dummy === false, 'an extension the teammate doesn\'t have is disabled', live.dummy);
  await popup3.close();

  // ---------------------------------------------------------------- 7b. Diagnostics side panel
  console.log('\n7b. Diagnostics (environment report)');
  const report = await sw.evaluate((id) => globalThis.__crossos.diagnoseTab(id), tabId);
  check(report.ok, 'report generated', report.error);
  const differing = (report.rows ?? []).filter((r) => r.ok === false).map((r) => r.label);
  // Expected differences only: the probe page's `font: system-ui` (can't be aliased), and what the teammate's machine has
  // that can't be reproduced here (Chrome 157, an Apple GPU, Grammarly). Everything emulated must match.
  const expectedDiffs = ['Page font', 'Chrome version (not changeable)', "Teammate's extensions you don't have", 'GPU (not changeable)'];
  check(JSON.stringify(differing) === JSON.stringify(expectedDiffs), 'every emulated field matches; only unchangeable differences are flagged', JSON.stringify(differing));
  check(/\| ✅ \| Timezone \| Asia\/Tokyo \| Asia\/Tokyo \|/.test(report.markdown ?? ''), 'Markdown report has the timezone row');
  const panel = await browser.newPage();
  const panelErrors = [];
  panel.on('pageerror', (e) => panelErrors.push(String(e)));
  await panel.goto(`chrome-extension://${extensionId}/panel.html?tabId=${tabId}`, { waitUntil: 'networkidle0' });
  await panel.waitForSelector('#report:not([hidden]) tbody tr', { timeout: 5000 });
  const panelRows = await panel.$$eval('#report tbody tr', (trs) => trs.map((tr) => tr.dataset.ok));
  check(panelRows.length === report.rows.length && panelRows.filter((x) => x === 'false').length === expectedDiffs.length, 'side panel renders the report', JSON.stringify(panelRows));
  check(panelErrors.length === 0, 'side panel has no script errors', panelErrors.join('; '));
  await panel.screenshot({ path: path.join(outDir, 'diagnostics.png'), fullPage: true });
  await panel.close();

  // ---------------------------------------------------------------- 8. Popups inherit the profile
  console.log('\n8. A popup opened from the simulated tab inherits the profile');
  const popupTarget = browser.waitForTarget((t) => t.url().includes('env-probe.html?popup'), { timeout: 10000 });
  await page.evaluate((url) => { window.open(url, 'oauth', 'width=600,height=500'); }, `${BASE}/env-probe.html?popup`);
  const child = await (await popupTarget).page();
  await child.waitForFunction(async () => (await window.__probe)?.main?.env?.platform === 'MacIntel', { timeout: 10000, polling: 300 }).catch(() => {});
  const cp = (await child.evaluate(() => window.__probe)).main;
  check(cp.env.platform === 'MacIntel' && cp.env.timeZone === 'Asia/Tokyo', 'popup window: macOS + Tokyo time', `${cp.env.platform} ${cp.env.timeZone}`);
  await child.close();

  // ---------------------------------------------------------------- 9. Stop restores the host
  console.log('\n9. Stop restores the host environment');
  await stop(tabId);
  await page.reload({ waitUntil: 'load' });
  const p3 = (await page.evaluate(() => window.__probe)).main; // { env, headers }
  check(p3.env.platform === hostPlatform, 'navigator.platform back to host', p3.env.platform);
  check(p3.env.timeZone === p0.env.timeZone, 'timezone back to host', p3.env.timeZone);
  check(p3.env.innerWidth === p0.env.innerWidth && p3.env.devicePixelRatio === p0.env.devicePixelRatio, 'viewport and DPR back to host', `${p3.env.innerWidth} ${p3.env.devicePixelRatio}`);
  check(p3.env.prefersDark === p0.env.prefersDark, 'colour scheme back to host');
  check(p3.env.utcOfLocal === p0.env.utcOfLocal, 'Date conversion back to host', p3.env.utcOfLocal);
  const after = await sw.evaluate((id) => globalThis.__crossos.getStatus(id), tabId);
  check(after.state === null, 'extension debugger session closed and state cleared');
  const restored = await sw.evaluate(async () => ({
    minFont: await chrome.fontSettings.getMinimumFontSize(),
    dnt: await chrome.privacy.websites.doNotTrackEnabled.get({}),
    cookies: await chrome.privacy.websites.thirdPartyCookiesAllowed.get({}),
    dummy: (await chrome.management.getAll()).find((e) => e.name === 'CrossOS Test Dummy')?.enabled,
    globals: (await chrome.storage.local.get('globalChanges')).globalChanges ?? null,
  }));
  check(restored.minFont.levelOfControl !== 'controlled_by_this_extension' && restored.dnt.levelOfControl !== 'controlled_by_this_extension' && restored.cookies.levelOfControl !== 'controlled_by_this_extension', 'browser-wide Chrome settings handed back to the user', JSON.stringify(restored));
  check(restored.dummy === true && restored.globals === null, 'disabled extension re-enabled, nothing left to undo', `${restored.dummy} ${JSON.stringify(restored.globals)}`);
  check(p3.headers?.dnt === undefined, 'no DNT header after Stop', p3.headers?.dnt);
} catch (e) {
  console.error(e);
  failures++;
} finally {
  await browser.close();
  server.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
