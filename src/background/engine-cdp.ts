// Precise engine: applies overrides through the Chrome DevTools Protocol via chrome.debugger.
// One debugger session per tab; child targets (cross-origin iframes, workers) are auto-attached
// as flat sessions (Chrome 125+) and receive the same overrides.
import type { UserAgentOverride } from './ua';

export const PROTOCOL_VERSION = '1.3';

export type Target = chrome.debugger.DebuggerSession;

/** The concrete CDP overrides for one tab. A null field means "leave the host value". */
export interface OverrideSet {
  ua: UserAgentOverride;
  timezone: string | null;
  icuLocale: string | null;
  /** Date/Intl patch used when Chrome refuses the timezone/locale override (SPIKES finding 8). */
  regionalFallback: string | null;
  /** navigator.hardwareConcurrency/deviceMemory patch (pages and workers). */
  navigatorPatch: string | null;
  /** Page.setFontSizes / Page.setFontFamilies: Chrome's default fonts of the captured machine, per tab. */
  fontSizes: { standard?: number; fixed?: number } | null;
  fontFamilies: { standard?: string; serif?: string; sansSerif?: string; fixed?: string } | null;
  /** Emulation.setDeviceMetricsOverride params; only for the top-level page (iframes inherit it). */
  metrics: object | null;
  /** Emulation.setEmulatedMedia features. */
  media: { name: string; value: string }[] | null;
  /** Script injected into every new document: classic-scrollbar CSS, system-font stand-ins, ⌘/Ctrl mapping. */
  documentScript: string | null;
  /**
   * Overlay scrollbars for cross-site iframes: they don't inherit the page's scrollbarType, so their
   * scrollbars are hidden instead (same 0 px layout, but not drawn while scrolling).
   */
  hideFrameScrollbars: boolean;
}

const DOCUMENT_TARGETS = new Set(['page', 'iframe']);

export function send<T = unknown>(target: Target, method: string, params?: object): Promise<T> {
  return chrome.debugger.sendCommand(target, method, params) as Promise<T>;
}

/** chrome.debugger errors are JSON ({"code":…,"message":…}); keep just the message. */
function message(e: unknown): string {
  let raw = e instanceof Error ? e.message : String(e);
  try { raw = (JSON.parse(raw) as { message?: string }).message ?? raw; } catch { /* plain text */ }
  // Chrome 158 (and possibly earlier) restricts some Emulation commands to DevTools itself (SPIKES finding 8).
  if (/only available to trusted clients/i.test(raw)) return 'This Chrome version does not let extensions change this setting.';
  return raw;
}

/**
 * The target went away while it was being configured (a reload or navigation replaced the iframe or
 * worker). Nothing is lost: its replacement is attached and configured again (SPIKES finding 23).
 */
export function isTargetGone(error: string): boolean {
  return /Session with given id not found|No target with given id|Target closed|Cannot find context/i.test(error);
}

/** Runs a script before any page/worker script: on every new document, or right away in a paused worker. */
async function injectScript(target: Target, source: string, targetType: string): Promise<void> {
  if (DOCUMENT_TARGETS.has(targetType)) {
    // Without Page.enable the script only runs in the current document and is lost on reload (SPIKES finding 12).
    await send(target, 'Page.enable');
    await send(target, 'Page.addScriptToEvaluateOnNewDocument', { source, runImmediately: true });
  } else {
    await send(target, 'Runtime.evaluate', { expression: source });
  }
}

export interface LayerReport {
  /** Layers that could not be applied, with a readable reason. */
  errors: Record<string, string>;
  /** Layers applied through a lower-fidelity fallback. */
  fallbacks: string[];
}

/**
 * Applies every override layer to one target. Each layer is independent: a failure is recorded and
 * the remaining layers still apply (NFR: never fail silently, never fail everything).
 */
export async function applyOverrides(target: Target, set: OverrideSet, targetType = 'page'): Promise<LayerReport> {
  const errors: Record<string, string> = {};
  const fallbacks: string[] = [];
  const regionalFailures: Record<string, string> = {};
  try {
    await send(target, 'Emulation.setUserAgentOverride', set.ua);
  } catch (e) {
    // Worker targets don't expose the Emulation domain; Network has the same command there.
    try {
      await send(target, 'Network.setUserAgentOverride', set.ua);
    } catch {
      errors.identity = message(e);
    }
  }
  if (set.timezone) {
    try {
      await send(target, 'Emulation.setTimezoneOverride', { timezoneId: set.timezone });
    } catch (e) {
      regionalFailures.timezone = message(e);
    }
  }
  if (set.icuLocale) {
    try {
      await send(target, 'Emulation.setLocaleOverride', { locale: set.icuLocale });
    } catch (e) {
      regionalFailures.locale = message(e);
    }
  }
  // Chrome 158+ refuses these for extensions, and workers lack the Emulation domain: patch Date/Intl instead.
  if (Object.keys(regionalFailures).length) {
    try {
      if (!set.regionalFallback) throw new Error('no fallback');
      await injectScript(target, set.regionalFallback, targetType);
      fallbacks.push('regional');
    } catch {
      Object.assign(errors, regionalFailures);
    }
  }
  if (set.navigatorPatch) {
    try {
      await injectScript(target, set.navigatorPatch, targetType);
    } catch (e) {
      errors.hardware = message(e);
    }
  }
  if (DOCUMENT_TARGETS.has(targetType) && (set.fontSizes || set.fontFamilies)) {
    try {
      if (set.fontSizes) await send(target, 'Page.setFontSizes', { fontSizes: set.fontSizes });
      if (set.fontFamilies) await send(target, 'Page.setFontFamilies', { fontFamilies: set.fontFamilies });
    } catch (e) {
      errors.fonts = message(e);
    }
  }
  if (set.metrics && targetType === 'page') {
    try {
      await send(target, 'Emulation.setDeviceMetricsOverride', set.metrics);
    } catch (e) {
      errors.geometry = message(e);
    }
  }
  if (set.hideFrameScrollbars && targetType === 'iframe') {
    try {
      await send(target, 'Emulation.setScrollbarsHidden', { hidden: true });
    } catch (e) {
      errors.scrollbars = message(e);
    }
  }
  // Workers have no documents: media queries and page scripts only apply to pages and frames.
  if (set.media && DOCUMENT_TARGETS.has(targetType)) {
    try {
      await send(target, 'Emulation.setEmulatedMedia', { features: set.media });
    } catch (e) {
      errors.display = message(e);
    }
  }
  if (set.documentScript && DOCUMENT_TARGETS.has(targetType)) {
    try {
      await injectScript(target, set.documentScript, targetType);
    } catch (e) {
      errors.pageScripts = message(e);
    }
  }
  if (targetType !== 'page' && Object.keys(errors).length) {
    console.debug(`[CrossOS] ${targetType} target: some overrides unsupported`, errors);
  }
  return { errors, fallbacks };
}

export async function enableAutoAttach(target: Target): Promise<void> {
  await send(target, 'Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
}

/**
 * True if *this extension* holds a debugger session on the tab. (chrome.debugger.getTargets()
 * reports `attached` for any client, e.g. open DevTools, so a no-op command is used instead:
 * it only succeeds on our own session.)
 */
export async function isAttached(tabId: number): Promise<boolean> {
  try {
    await chrome.debugger.sendCommand({ tabId }, 'Target.getTargetInfo');
    return true;
  } catch {
    return false;
  }
}

export async function attach(tabId: number): Promise<void> {
  await chrome.debugger.attach({ tabId }, PROTOCOL_VERSION);
}

export async function detach(tabId: number): Promise<void> {
  try {
    await chrome.debugger.detach({ tabId });
  } catch {
    // Not attached (already detached / tab closed) — nothing to do.
  }
}
