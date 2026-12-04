// Orchestrates applying / stopping a simulation on a tab.
import { acceptLanguageFor, toIcuLocale } from '../shared/locale';
import { type BrowserLive, browserRows, languageList, navigatorPatchScript, resolveBrowser } from '../shared/browser-settings';
import { collectExpression, diagnose, type PageEnvironment, reportMarkdown } from '../shared/diagnostics';
import { fontAliasCss, needsFontAlias } from '../shared/fonts';
import { modifierSwapScript } from '../shared/keyboard-patch';
import { CLASSIC_SCROLLBAR_CSS, deviceMetricsFor, type Fit, fitToWindow, mediaFeaturesFor, styleInjectionScript, zoomedGeometry } from '../shared/layout';
import { resolveDisplay, resolveRegional } from '../shared/profile';
import { regionalPatchScript } from '../shared/regional-patch';
import type { DiagnoseResponse, HostInfo, MachineProfile, ResolvedSimulation, SimulationRequest, StatusResponse, TabState } from '../shared/types';
import { updateBadge } from './badge';
import { type OverrideSet, applyOverrides, attach, detach, enableAutoAttach, isAttached, isTargetGone, send, type Target } from './engine-cdp';
import { applyGlobals, getGlobals, releaseGlobals } from './globals';
import { getAllProfiles } from './profiles';
import { clearLastStop, getLastStop, getTabState, recordStop, removeTabState, setTabState } from './state';
import { type BrowserInfo, buildOverride, navigatorPlatformFor, readBrowserInfo } from './ua';

export function workerPlatformPatch(platform: string): string {
  return `(() => { try { const P = self.WorkerNavigator && WorkerNavigator.prototype; if (P) Object.defineProperty(P, 'platform', { get() { return ${JSON.stringify(platform)}; }, configurable: true, enumerable: true }); } catch {} })()`;
}

let browserInfo: Promise<BrowserInfo> | null = null;
export function getBrowserInfo(): Promise<BrowserInfo> {
  browserInfo ??= readBrowserInfo();
  return browserInfo;
}

export async function getHostInfo(): Promise<HostInfo> {
  const info = await getBrowserInfo();
  const ro = Intl.DateTimeFormat().resolvedOptions();
  return { timezone: ro.timeZone, locale: ro.locale, platform: info.platform, uaPlatform: info.host.platform, chromeMajor: info.major };
}

const BLOCKED_URL = /^(chrome|chrome-extension|chrome-search|chrome-untrusted|devtools|edge|about|view-source):|^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i;

export function cannotAttachReason(url: string | undefined): string | undefined {
  if (!url) return 'This tab has no page loaded yet.';
  if (BLOCKED_URL.test(url) && !url.startsWith('about:blank')) return 'Chrome does not allow extensions to debug this kind of page (browser pages, the Web Store, other extensions).';
  return undefined;
}

/** Snapshot of the chosen profile, re-validated (a stored profile may come from an imported file). */
export function resolveRequest(request: SimulationRequest, profiles: MachineProfile[]): ResolvedSimulation {
  const profile = profiles.find((p) => p.id === request.profileId);
  if (!profile) throw new Error('Pick a machine (macOS or Windows), or use Stop.');
  const { regional, display, browser: rawBrowser, captured, ...machine } = profile;
  const browser = resolveBrowser(rawBrowser);
  // The captured page zoom is part of what the page sees: fold it into the geometry.
  const preset = { ...machine, geometry: zoomedGeometry(machine.geometry, browser?.zoom) };
  return {
    preset, regional: resolveRegional(regional), display: resolveDisplay(display),
    browser, capturedChrome: captured?.chromeVersion ?? '',
  };
}

/**
 * @param fontBase URL of the extension's fonts/ folder, for the system-font stand-ins
 */
export function overrideSetFor(resolved: ResolvedSimulation, info: BrowserInfo, hostLocale: string, fit?: Fit, fontBase = 'fonts/'): OverrideSet {
  const { preset, regional: r, browser: b } = resolved;
  const families = b?.fonts?.families;
  const needsLocale = Boolean(r?.locale || r?.hourCycle);
  const hostIsMac = info.host.platform === 'macOS';
  const pageScripts: string[] = [];
  // CDP can force overlay scrollbars but not classic ones; a macOS host needs the CSS fallback.
  if (preset.scrollbars === 'classic' && hostIsMac) pageScripts.push(styleInjectionScript(CLASSIC_SCROLLBAR_CSS));
  if (needsFontAlias(preset.os, info.host.platform)) pageScripts.push(styleInjectionScript(fontAliasCss(preset.os, fontBase)));
  // The primary shortcut modifier differs (Ctrl on Windows/Linux, ⌘ on Mac): swap them for real key presses.
  if (hostIsMac !== (preset.os === 'mac')) pageScripts.push(modifierSwapScript());
  return {
    // The captured language list wins (it is what navigator.languages showed there); else the locale.
    ua: buildOverride(info, preset, languageList(b?.languages) ?? (r?.locale ? acceptLanguageFor(r.locale) : undefined)),
    timezone: r?.timezone ?? null,
    // A clock-only change keeps the host locale and just adds the @hours keyword.
    icuLocale: needsLocale ? toIcuLocale(r?.locale ?? hostLocale, r?.hourCycle) : null,
    regionalFallback: r ? regionalPatchScript(r) : null,
    navigatorPatch: navigatorPatchScript(b?.hardware ?? null),
    fontSizes: b?.fonts && (b.fonts.defaultSize || b.fonts.defaultFixedSize)
      ? { ...(b.fonts.defaultSize ? { standard: b.fonts.defaultSize } : {}), ...(b.fonts.defaultFixedSize ? { fixed: b.fonts.defaultFixedSize } : {}) }
      : null,
    fontFamilies: families && Object.values(families).some(Boolean)
      ? Object.fromEntries(Object.entries(families).filter(([, v]) => v)) as OverrideSet['fontFamilies']
      : null,
    metrics: deviceMetricsFor(preset.geometry, preset.scrollbars, fit ?? fitToWindow(preset.geometry, null)),
    media: mediaFeaturesFor(resolved.display),
    // ';' matters: the scripts are (…)() expressions, and a bare newline would make one call the next.
    documentScript: pageScripts.length ? pageScripts.join(';\n') : null,
    hideFrameScrollbars: preset.scrollbars === 'overlay',
  };
}

function tabSize(tab: chrome.tabs.Tab) {
  return tab.width && tab.height ? { width: tab.width, height: tab.height } : null;
}

export async function applySimulation(tabId: number, request: SimulationRequest): Promise<TabState> {
  const tab = await chrome.tabs.get(tabId);
  const blocked = cannotAttachReason(tab.url ?? tab.pendingUrl);
  if (blocked) throw new Error(blocked);

  const resolved = resolveRequest(request, await getAllProfiles());

  // Re-applying starts from a clean session so no stale override survives.
  if (await isAttached(tabId)) await detach(tabId);
  try {
    await attach(tabId);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(/already attached/i.test(msg)
      ? 'Another debugger (another extension or tool) is attached to this tab. Close it and try again.'
      : msg);
  }

  // Measure the tab only now: attaching shows Chrome's "started debugging" bar, which takes ~56 px
  // off the page area. Measured before, the bottom of the emulated page was hidden (SPIKES finding 24).
  const fit = fitToWindow(resolved.preset.geometry, tabSize(await chrome.tabs.get(tabId)));
  const set = overrideSetFor(resolved, await getBrowserInfo(), (await getHostInfo()).locale, fit, chrome.runtime.getURL('fonts/'));
  const { errors, fallbacks } = await applyOverrides({ tabId }, set);
  // Settings Chrome only allows browser-wide: in effect until Stop.
  for (const [name, err] of Object.entries(await applyGlobals(tabId, request.profileId, resolved.browser))) errors[`browser.${name}`] = err;
  const state: TabState = {
    tabId, request, resolved, appliedAt: Date.now(), fit, errors, fallbacks,
    children: { attached: {}, failures: {} },
  };
  await setTabState(state); // before auto-attach: child events read this state
  await clearLastStop(tabId);
  try {
    await enableAutoAttach({ tabId });
  } catch (e) {
    state.errors.children = e instanceof Error ? e.message : String(e);
    await setTabState(state);
  }
  await updateBadge(tabId, state);
  if (request.autoReload) await chrome.tabs.reload(tabId, { bypassCache: true });
  return state;
}

/** Undoes what detaching the debugger doesn't: the browser-wide settings. */
async function undoNonCdp(tabId: number): Promise<void> {
  await releaseGlobals(tabId);
}

export async function stopSimulation(tabId: number, reload: boolean): Promise<void> {
  await detach(tabId); // detaching clears every CDP override and injected script automatically
  await undoNonCdp(tabId);
  await removeTabState(tabId);
  await updateBadge(tabId, null);
  if (reload) {
    try { await chrome.tabs.reload(tabId, { bypassCache: true }); } catch { /* tab gone */ }
  }
}

/** A cross-origin iframe / worker / popup-in-tab was auto-attached: give it the same environment. */
export async function onChildAttached(source: Target, params: { sessionId: string; targetInfo: { type: string; url: string }; waitingForDebugger: boolean }): Promise<void> {
  const tabId = source.tabId;
  const child: Target = { ...source, sessionId: params.sessionId };
  const type = params.targetInfo.type;
  try {
    if (tabId === undefined) return;
    const state = await getTabState(tabId);
    if (!state) return;
    const set = overrideSetFor(state.resolved, await getBrowserInfo(), (await getHostInfo()).locale, state.fit, chrome.runtime.getURL('fonts/'));
    const { errors: errs } = await applyOverrides(child, set, type);
    if (type === 'worker' || type === 'shared_worker') {
      // Workers ignore the `platform` field of the UA override (verified in Chrome 153), so patch
      // WorkerNavigator.platform while the worker is still paused, before its script runs.
      try {
        await send(child, 'Runtime.evaluate', { expression: workerPlatformPatch(navigatorPlatformFor(state.resolved.preset.os)) });
      } catch (e) {
        errs.workerPlatform = e instanceof Error ? e.message : String(e);
      }
    }
    if (type === 'iframe' || type === 'page') {
      // Auto-attach is not recursive: each child frame must enable it for its own children.
      try { await enableAutoAttach(child); } catch { /* target has no Target domain */ }
    }
    state.children.attached[type] = (state.children.attached[type] ?? 0) + 1;
    for (const [layer, err] of Object.entries(errs)) if (!isTargetGone(err)) state.children.failures[`${type}.${layer}`] = err;
    await setTabState(state);
  } catch (e) {
    console.warn('[CrossOS] child attach failed', type, e);
  } finally {
    if (params.waitingForDebugger) {
      try { await send(child, 'Runtime.runIfWaitingForDebugger'); } catch { /* target gone */ }
    }
  }
}

/**
 * Re-fits the emulated page to the tab's current page area (FR-3.2). Called on window resize, and when
 * the page area can change without a resize: Chrome's debugging bar appearing or going away (another
 * tab started or stopped), the tab being activated or finishing a load.
 */
export async function refitTab(tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id === undefined) return;
  const state = await getTabState(tab.id);
  if (!state) return;
  const { preset } = state.resolved;
  const fit = fitToWindow(preset.geometry, tabSize(tab));
  if (fit.scale === state.fit.scale && fit.viewport.height === state.fit.viewport.height) return;
  try {
    await send({ tabId: tab.id }, 'Emulation.setDeviceMetricsOverride', deviceMetricsFor(preset.geometry, preset.scrollbars, fit));
    state.fit = fit;
    await setTabState(state);
    await updateBadge(tab.id, state);
  } catch {
    // Debugger detached in the meantime.
  }
}

/** The browser window was resized: re-fit every simulated tab in it. */
export async function onWindowResized(windowId: number): Promise<void> {
  for (const tab of await chrome.tabs.query({ windowId })) await refitTab(tab);
}

// ---------------------------------------------------------------- popups inherit the profile (FR-1.4)
// Tabs opened from a simulated tab (window.open, OAuth popups, target=_blank links) get the opener's
// profile as soon as they start loading a real URL. Best effort: the first request may have raced,
// which is why applying reloads the new tab.
const inheriting = new Map<number, SimulationRequest>();

export async function onTabCreated(tab: chrome.tabs.Tab): Promise<void> {
  if (tab.id === undefined || tab.openerTabId === undefined) return;
  const opener = await getTabState(tab.openerTabId);
  if (!opener) return;
  inheriting.set(tab.id, opener.request);
  await inheritIfReady(tab.id, tab.pendingUrl ?? tab.url);
}

export async function onTabUpdatedForInherit(tabId: number, changeInfo: { status?: string; url?: string }, tab: chrome.tabs.Tab): Promise<void> {
  if (!inheriting.has(tabId) || (changeInfo.status !== 'loading' && !changeInfo.url)) return;
  await inheritIfReady(tabId, changeInfo.url ?? tab.pendingUrl ?? tab.url);
}

async function inheritIfReady(tabId: number, url: string | undefined): Promise<void> {
  const request = inheriting.get(tabId);
  // window.open starts on about:blank before navigating; wait for the real URL.
  if (!request || !url || url === 'about:blank' || cannotAttachReason(url)) return;
  inheriting.delete(tabId);
  try {
    await applySimulation(tabId, { ...request, autoReload: true });
  } catch (e) {
    console.warn('[CrossOS] popup could not inherit the profile', e);
  }
}

export function forgetTab(tabId: number): void {
  inheriting.delete(tabId);
}

export async function onDebuggerDetached(source: chrome.debugger.Debuggee, reason: string): Promise<void> {
  if (source.tabId === undefined) return;
  await undoNonCdp(source.tabId);
  await removeTabState(source.tabId);
  await updateBadge(source.tabId, null);
  if (reason !== 'target_closed') await recordStop(source.tabId, reason);
}

/** Environment report for a simulated tab: what the page sees vs what the profile should produce. */
export async function diagnoseTab(tabId: number): Promise<DiagnoseResponse> {
  const state = await getTabState(tabId);
  if (!state || !(await isAttached(tabId))) return { ok: false, error: 'This tab is not simulated. Apply a machine in the popup first.' };
  try {
    const res = await send<{ result?: { value?: PageEnvironment }; exceptionDetails?: unknown }>({ tabId }, 'Runtime.evaluate', { expression: collectExpression(), returnByValue: true });
    const env = res.result?.value;
    if (res.exceptionDetails || !env) return { ok: false, error: 'Could not read the page. Wait for it to finish loading and refresh.' };
    const chromeVersion = (await getBrowserInfo()).fullVersion;
    const rows = diagnose(env, state.resolved, state.fit.viewport);
    if (state.resolved.browser) rows.push(...browserRows(state.resolved.browser, state.resolved.capturedChrome, await browserLive(state, env, chromeVersion), await getGlobals()));
    return { ok: true, rows, profileName: state.resolved.preset.name, url: env.url, fallbacks: state.fallbacks, markdown: reportMarkdown(rows, state.resolved.preset.name, env.url, chromeVersion) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Current values of the browser layer for the difference report. */
async function browserLive(state: TabState, env: PageEnvironment, chromeVersion: string): Promise<BrowserLive> {
  const safe = async <T>(f: () => Promise<T>): Promise<T | null> => { try { return await f(); } catch { return null; } };
  // Zoom is emulated through the pixel ratio: the page's ratio over the unzoomed machine's gives it back.
  const zoom = state.resolved.browser?.zoom ?? 1;
  return {
    chromeVersion,
    zoom: Math.round((env.dpr / (state.resolved.preset.geometry.dpr / zoom)) * 100) / 100,
    languages: env.languages,
    defaultFontSize: env.defaultFontSize,
    minimumFontSize: (await safe(() => chrome.fontSettings.getMinimumFontSize()))?.pixelSize ?? null,
    cores: env.cores,
    memoryGb: env.memoryGb,
    doNotTrack: ((await safe(() => chrome.privacy.websites.doNotTrackEnabled.get({}))) as { value?: boolean } | null)?.value ?? null,
    thirdPartyCookies: ((await safe(() => chrome.privacy.websites.thirdPartyCookiesAllowed.get({}))) as { value?: boolean } | null)?.value ?? null,
    gpu: env.gpu,
    installedFonts: env.installedFonts,
  };
}

export async function getStatus(tabId: number): Promise<StatusResponse> {
  const host = await getHostInfo();
  let state = await getTabState(tabId);
  if (state && !(await isAttached(tabId))) {
    await removeTabState(tabId);
    state = null;
  }
  let url: string | undefined;
  try { const tab = await chrome.tabs.get(tabId); url = tab.url ?? tab.pendingUrl; } catch { /* closed */ }
  const reason = cannotAttachReason(url);
  return {
    state,
    host,
    profiles: await getAllProfiles(),
    globals: await getGlobals(),
    lastStop: await getLastStop(tabId),
    canAttach: !reason,
    ...(reason ? { cannotAttachReason: reason } : {}),
  };
}
