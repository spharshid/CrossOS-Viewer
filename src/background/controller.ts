// Orchestrates applying / stopping a simulation on a tab.
import { acceptLanguageFor, canonicalLocale, isValidTimezone, toIcuLocale } from '../shared/locale';
import { CLASSIC_SCROLLBAR_CSS, deviceMetricsFor, fitScale, mediaFeaturesFor, styleInjectionScript } from '../shared/layout';
import { MACHINE_PRESETS, findPreset } from '../shared/presets';
import type { DisplaySettings, HostInfo, RegionalSettings, ResolvedSimulation, SimulationRequest, StatusResponse, TabState } from '../shared/types';
import { updateBadge } from './badge';
import { type OverrideSet, applyOverrides, attach, detach, enableAutoAttach, isAttached, send, type Target } from './engine-cdp';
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

export function resolveRequest(request: SimulationRequest): ResolvedSimulation {
  const preset = findPreset(request.presetId);
  if (!preset) throw new Error('Pick a machine (macOS or Windows), or use Stop.');
  return { preset, regional: resolveRegional(request.regional), display: resolveDisplay(request.display) };
}

/** Validates and canonicalises a profile's regional layer; null when it changes nothing. */
export function resolveRegional(r: RegionalSettings | null | undefined): RegionalSettings | null {
  if (!r) return null;
  const timezone = r.timezone?.trim() || null;
  if (timezone && !isValidTimezone(timezone)) throw new Error(`Profile has an unknown timezone "${timezone}".`);
  let locale: string | null = null;
  if (r.locale?.trim()) {
    try {
      locale = canonicalLocale(r.locale);
    } catch {
      throw new Error(`Profile has an invalid locale "${r.locale}".`);
    }
  }
  const hourCycle = r.hourCycle === 'h12' || r.hourCycle === 'h23' ? r.hourCycle : null;
  return timezone || locale || hourCycle ? { timezone, locale, hourCycle } : null;
}

/** Keeps only valid display values from a profile; null when it changes nothing. */
export function resolveDisplay(d: DisplaySettings | null | undefined): DisplaySettings | null {
  if (!d) return null;
  const pick = <T extends string>(v: unknown, allowed: readonly T[]): T | null => (allowed.includes(v as T) ? (v as T) : null);
  const display: DisplaySettings = {
    colorScheme: pick(d.colorScheme, ['light', 'dark'] as const),
    reducedMotion: pick(d.reducedMotion, ['reduce', 'no-preference'] as const),
    forcedColors: pick(d.forcedColors, ['active', 'none'] as const),
  };
  return display.colorScheme || display.reducedMotion || display.forcedColors ? display : null;
}

export function overrideSetFor(resolved: ResolvedSimulation, info: BrowserInfo, hostLocale: string, scale = 1): OverrideSet {
  const { preset, regional: r } = resolved;
  const needsLocale = Boolean(r?.locale || r?.hourCycle);
  // CDP can force overlay scrollbars but not classic ones; a macOS host needs the CSS fallback.
  const needsClassicCss = preset.scrollbars === 'classic' && info.host.platform === 'macOS';
  return {
    ua: buildOverride(info, preset, r?.locale ? acceptLanguageFor(r.locale) : undefined),
    timezone: r?.timezone ?? null,
    // A clock-only change keeps the host locale and just adds the @hours keyword.
    icuLocale: needsLocale ? toIcuLocale(r?.locale ?? hostLocale, r?.hourCycle) : null,
    metrics: deviceMetricsFor(preset.geometry, preset.scrollbars, scale),
    media: mediaFeaturesFor(resolved.display),
    documentScript: needsClassicCss ? styleInjectionScript(CLASSIC_SCROLLBAR_CSS) : null,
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

  const resolved = resolveRequest(request);
  const scale = fitScale(resolved.preset.geometry.viewport, tabSize(tab));
  const set = overrideSetFor(resolved, await getBrowserInfo(), (await getHostInfo()).locale, scale);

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

  const errors = await applyOverrides({ tabId }, set);
  const state: TabState = {
    tabId, request, resolved, appliedAt: Date.now(), scale, errors,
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

export async function stopSimulation(tabId: number, reload: boolean): Promise<void> {
  await detach(tabId); // detaching clears every CDP override automatically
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
    const set = overrideSetFor(state.resolved, await getBrowserInfo(), (await getHostInfo()).locale, state.scale);
    const errs = await applyOverrides(child, set, type);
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
    for (const [layer, err] of Object.entries(errs)) state.children.failures[`${type}.${layer}`] = err;
    await setTabState(state);
  } catch (e) {
    console.warn('[CrossOS] child attach failed', type, e);
  } finally {
    if (params.waitingForDebugger) {
      try { await send(child, 'Runtime.runIfWaitingForDebugger'); } catch { /* target gone */ }
    }
  }
}

/** The browser window was resized: re-fit the emulated viewport of every simulated tab in it (FR-3.2). */
export async function onWindowResized(windowId: number): Promise<void> {
  for (const tab of await chrome.tabs.query({ windowId })) {
    if (tab.id === undefined) continue;
    const state = await getTabState(tab.id);
    if (!state) continue;
    const { preset } = state.resolved;
    const scale = fitScale(preset.geometry.viewport, tabSize(tab));
    if (scale === state.scale) continue;
    try {
      await send({ tabId: tab.id }, 'Emulation.setDeviceMetricsOverride', deviceMetricsFor(preset.geometry, preset.scrollbars, scale));
      state.scale = scale;
      await setTabState(state);
      await updateBadge(tab.id, state);
    } catch {
      // Debugger detached in the meantime.
    }
  }
}

export async function onDebuggerDetached(source: chrome.debugger.Debuggee, reason: string): Promise<void> {
  if (source.tabId === undefined) return;
  await removeTabState(source.tabId);
  await updateBadge(source.tabId, null);
  if (reason !== 'target_closed') await recordStop(source.tabId, reason);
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
    presets: MACHINE_PRESETS,
    lastStop: await getLastStop(tabId),
    canAttach: !reason,
    ...(reason ? { cannotAttachReason: reason } : {}),
  };
}
