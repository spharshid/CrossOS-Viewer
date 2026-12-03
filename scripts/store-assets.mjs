// Generates the Chrome Web Store graphics from the real extension UI: three 1280×800 screenshots and the
// 440×280 small promo tile, in release/store/. Uses the test build (its hook applies profiles quickly).
//   CHROME_PATH=<Chrome for Testing> npm run store-assets
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile } from 'node:fs/promises';
import { start } from '../test/server.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const out = path.join(root, 'release/store');
const PORT = 5174;

// A sample teammate profile (fictional values) so the screenshots show a captured machine.
const teammate = {
  id: 'cap-sample', name: "Teammate's MacBook Pro (Tokyo)", os: 'mac', platformVersion: '15.1.0', architecture: 'arm', bitness: '64',
  geometry: { screen: { width: 1512, height: 982 }, viewport: { width: 1512, height: 855 }, dpr: 2 }, scrollbars: 'overlay',
  regional: { timezone: 'Asia/Tokyo', locale: 'en-GB', hourCycle: 'h12' },
  display: { colorScheme: 'light', reducedMotion: 'no-preference', forcedColors: 'none' },
  browser: { zoom: 1, languages: ['en-GB', 'ja'], hardware: { cores: 10, memoryGb: 8 }, privacy: { doNotTrack: false, thirdPartyCookies: true } },
  captured: { at: Date.UTC(2026, 11, 1), chromeVersion: '158.0.0.0' },
};

const server = start(PORT);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
  defaultViewport: null,
  ignoreDefaultArgs: ['--hide-scrollbars'],
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--no-first-run', '--no-default-browser-check', '--no-sandbox', '--window-size=1400,900'],
});

const shot = async (page, opts = {}) => `data:image/png;base64,${Buffer.from(await page.screenshot({ ...opts })).toString('base64')}`;

/** Renders a store graphic: caption + composed screenshots, at an exact size. */
async function stage(file, width, height, body) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html><head><style>
    * { box-sizing: border-box; margin: 0; }
    body { width: ${width}px; height: ${height}px; overflow: hidden; font-family: "Segoe UI", system-ui, sans-serif;
      background: linear-gradient(135deg, #eef2ff 0%, #f8fafc 60%, #e0f2fe 100%); color: #0f172a; }
    .cap { position: absolute; left: 56px; top: 44px; right: 56px; }
    .cap h1 { font-size: 40px; font-weight: 700; letter-spacing: -0.5px; }
    .cap p { font-size: 20px; color: #475569; margin-top: 8px; }
    .shot { position: absolute; border-radius: 10px; box-shadow: 0 18px 50px rgba(15, 23, 42, .22); border: 1px solid #cbd5e1; background: #fff; overflow: hidden; }
    .shot img { display: block; width: 100%; }
  </style></head><body>${body}</body></html>`, { waitUntil: 'load' });
  await page.screenshot({ path: path.join(out, file) });
  await page.close();
  console.log(`  ${file} (${width}×${height})`);
}

try {
  await mkdir(out, { recursive: true });
  const swTarget = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('/background.js'), { timeout: 15000 });
  const sw = await swTarget.worker();
  const ext = new URL(swTarget.url()).host;
  await sw.evaluate((p) => globalThis.__crossos.saveProfile(p), teammate);

  // The simulated page and its tab id.
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(`http://localhost:${PORT}/env-probe.html`, { waitUntil: 'load' });
  const tabId = await sw.evaluate(async () => (await chrome.tabs.query({})).find((t) => t.url?.includes('env-probe'))?.id);
  await sw.evaluate((id) => globalThis.__crossos.applySimulation(id, { profileId: 'mbp-14', autoReload: false }), tabId);
  await page.reload({ waitUntil: 'load' });
  await page.evaluate(() => window.__probe);
  const probeMac = await shot(page);

  const popup = await browser.newPage();
  await popup.setViewport({ width: 360, height: 560, deviceScaleFactor: 2 });
  await popup.goto(`chrome-extension://${ext}/popup.html?tabId=${tabId}`, { waitUntil: 'networkidle0' });
  const popupMac = await shot(popup, { fullPage: true });

  // 1. Switch a tab to another machine.
  await stage('screenshot-1-machines.png', 1280, 800, `
    <div class="cap"><h1>Your web app on a Mac or a Windows laptop</h1><p>Pick a machine: OS, screen size, display scaling, scrollbars, fonts and ⌘/Ctrl switch for this tab.</p></div>
    <div class="shot" style="left:56px; top:170px; width:780px;"><img src="${probeMac}"></div>
    <div class="shot" style="left:870px; top:150px; width:354px;"><img src="${popupMac}"></div>`);

  // 2. Share and import a machine.
  await sw.evaluate((id) => globalThis.__crossos.applySimulation(id, { profileId: 'cap-sample', autoReload: false }), tabId);
  await page.reload({ waitUntil: 'load' });
  await page.evaluate(() => window.__probe);
  const probeTeam = await shot(page);
  const options = await browser.newPage();
  await options.setViewport({ width: 1100, height: 760, deviceScaleFactor: 1 });
  await options.goto(`chrome-extension://${ext}/options.html`, { waitUntil: 'networkidle0' });
  const optionsShot = await shot(options);
  await popup.goto(`chrome-extension://${ext}/popup.html?tabId=${tabId}`, { waitUntil: 'networkidle0' });
  await popup.select('#machine', 'cap-sample');
  const popupTeam = await shot(popup, { fullPage: true });
  await stage('screenshot-2-share.png', 1280, 800, `
    <div class="cap"><h1>Reproduce a teammate's exact machine</h1><p>"Share this machine" records everything into a file. Import it, apply it, and your tab behaves like their computer.</p></div>
    <div class="shot" style="left:56px; top:180px; width:800px;"><img src="${optionsShot}"></div>
    <div class="shot" style="left:890px; top:150px; width:334px;"><img src="${popupTeam}"></div>`);

  // 3. Diagnostics.
  const panel = await browser.newPage();
  await panel.setViewport({ width: 560, height: 900, deviceScaleFactor: 1 });
  await panel.goto(`chrome-extension://${ext}/panel.html?tabId=${tabId}`, { waitUntil: 'networkidle0' });
  await panel.waitForSelector('#report:not([hidden]) tbody tr', { timeout: 5000 });
  const panelShot = await shot(panel, { fullPage: true });
  await stage('screenshot-3-diagnostics.png', 1280, 800, `
    <div class="cap"><h1>See exactly what the page sees</h1><p>Diagnostics compares the page with the machine, field by field, and copies it as Markdown for bug tickets.</p></div>
    <div class="shot" style="left:56px; top:170px; width:640px;"><img src="${probeTeam}"></div>
    <div class="shot" style="left:730px; top:150px; width:494px; max-height:620px;"><img src="${panelShot}"></div>`);

  // Small promo tile.
  const icon = `data:image/png;base64,${(await readFile(path.join(root, 'public/icons/icon128.png'))).toString('base64')}`;
  await stage('promo-small-440x280.png', 440, 280, `
    <div style="display:flex; align-items:center; gap:18px; padding:46px 32px 0;">
      <img src="${icon}" width="84" height="84">
      <div><div style="font-size:32px; font-weight:700; letter-spacing:-0.5px;">CrossOS Viewer</div>
      <div style="font-size:16px; color:#475569; margin-top:4px;">macOS ⇄ Windows, in one tab</div></div>
    </div>
    <div style="position:absolute; left:32px; right:32px; bottom:36px; font-size:15px; color:#334155; line-height:1.45;">
      Screen &amp; scaling · scrollbars · fonts · ⌘/Ctrl · timezone · share a teammate's exact machine</div>`);

  await sw.evaluate((id) => globalThis.__crossos.stopSimulation(id, false), tabId);
  console.log(`Store graphics written to ${path.relative(root, out)}/`);
} finally {
  await browser.close();
  server.close();
}
