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
import { mkdir, writeFile } from 'node:fs/promises';
import { start } from '../server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dist = path.join(root, 'dist');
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
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--no-first-run', '--no-default-browser-check', '--no-sandbox'],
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
  check(hostPlatform !== 'MacIntel', "navigator.platform is the host's", hostPlatform);

  // ---------------------------------------------------------------- 2. macOS on the page, iframe, worker, headers
  console.log('\n2. macOS 14 (main page, cross-site iframe, worker, request headers)');
  const tabId = await tabIdOf(`${BASE}/env-probe.html`);
  const state = await apply(tabId, { identityPresetId: 'mac-14-arm', autoReload: false });
  check(Object.keys(state.errors).length === 0, 'applied without errors', JSON.stringify(state.errors));
  await page.reload({ waitUntil: 'load' });
  const probe = await page.evaluate(() => window.__probe);
  const m = probe.main;
  check(m.env.platform === 'MacIntel', 'navigator.platform = MacIntel', m.env.platform);
  check(m.env.earlyPlatform === 'MacIntel', 'inline <head> script already sees MacIntel (no race)', m.env.earlyPlatform);
  check(/Macintosh; Intel Mac OS X 10_15_7/.test(m.env.userAgent), 'navigator.userAgent is the macOS UA');
  check(m.env.uaDataPlatform === 'macOS', 'userAgentData.platform = macOS', m.env.uaDataPlatform);
  check(m.env.platformVersion === '14.5.0' && m.env.architecture === 'arm', 'high-entropy hints = 14.5.0 / arm', `${m.env.platformVersion}/${m.env.architecture}`);
  check(/Macintosh/.test(m.headers['user-agent']), 'User-Agent header is macOS');
  check(m.headers['sec-ch-ua-platform'] === '"macOS"', 'Sec-CH-UA-Platform header = "macOS"', m.headers['sec-ch-ua-platform']);
  const f = probe.frame;
  check(f.env.platform === 'MacIntel', 'cross-site iframe: navigator.platform = MacIntel', f.env.platform);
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

  // ---------------------------------------------------------------- 4. Re-apply as Windows
  console.log('\n4. Re-apply as Windows 11');
  const s2 = await apply(tabId, { identityPresetId: 'win-11-x64', autoReload: false });
  await page.reload({ waitUntil: 'load' });
  const p2 = (await page.evaluate(() => window.__probe)).main;
  check(p2.env.platform === 'Win32', 'navigator.platform = Win32', p2.env.platform);
  check(p2.env.platformVersion === '15.0.0', 'platformVersion = 15.0.0 (Windows 11)', p2.env.platformVersion);
  check(p2.headers['sec-ch-ua-platform'] === '"Windows"', 'Sec-CH-UA-Platform = "Windows"');
  check(Object.keys(s2.errors).length === 0, 'no errors on re-apply', JSON.stringify(s2.errors));

  // ---------------------------------------------------------------- 5. Profile with a regional layer
  // Captured/imported profiles (M3) carry the other machine's timezone, locale and clock.
  console.log('\n5. macOS profile with regional layer: Asia/Tokyo / en-GB / 12-hour');
  const s3 = await apply(tabId, { identityPresetId: 'mac-15-arm', regional: { timezone: 'Asia/Tokyo', locale: 'en-GB', hourCycle: 'h12' }, autoReload: false });
  check(Object.keys(s3.errors).length === 0, 'all layers applied without errors', JSON.stringify(s3.errors));
  await page.reload({ waitUntil: 'load' });
  const rp = await page.evaluate(() => window.__probe);
  check(rp.main.env.platform === 'MacIntel', 'identity still macOS', rp.main.env.platform);
  check(rp.main.env.timeZone === 'Asia/Tokyo', 'Intl timezone = Asia/Tokyo', rp.main.env.timeZone);
  check(rp.main.env.intlLocale === 'en-GB-u-hc-h12' && rp.main.env.hourCycle === 'h12', 'Intl locale en-GB with 12-hour clock', `${rp.main.env.intlLocale} ${rp.main.env.hourCycle}`);
  check(rp.main.env.sampleDate.startsWith('18/11/2026') && /3:30:00\s?pm/i.test(rp.main.env.sampleDate), 'dates format as en-GB 12-hour', rp.main.env.sampleDate);
  check(rp.main.env.language === 'en-GB', 'navigator.language = en-GB', rp.main.env.language);
  check(rp.main.headers['accept-language'] === 'en-GB,en;q=0.9', 'Accept-Language header = en-GB', rp.main.headers['accept-language']);
  check(rp.frame.env.timeZone === 'Asia/Tokyo', 'cross-site iframe: timezone = Asia/Tokyo', rp.frame.env.timeZone);
  check(rp.worker.env.timeZone === 'Asia/Tokyo' && String(rp.worker.env.intlLocale).startsWith('en-GB'), 'worker: timezone and locale applied', `${rp.worker.env.timeZone} ${rp.worker.env.intlLocale}`);

  // ---------------------------------------------------------------- 6. Stop restores the host
  console.log('\n6. Stop restores the host environment');
  await stop(tabId);
  await page.reload({ waitUntil: 'load' });
  const p3 = (await page.evaluate(() => window.__probe)).main;
  check(p3.env.platform === hostPlatform, 'navigator.platform back to host', p3.env.platform);
  check(p3.env.timeZone === p0.env.timeZone, 'timezone back to host', p3.env.timeZone);
  const after = await sw.evaluate((id) => globalThis.__crossos.getStatus(id), tabId);
  check(after.state === null, 'extension debugger session closed and state cleared');
} catch (e) {
  console.error(e);
  failures++;
} finally {
  await browser.close();
  server.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
