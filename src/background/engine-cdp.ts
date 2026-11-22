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
}

export function send<T = unknown>(target: Target, method: string, params?: object): Promise<T> {
  return chrome.debugger.sendCommand(target, method, params) as Promise<T>;
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Applies every override layer to one target. Each layer is independent: a failure is recorded and
 * the remaining layers still apply (NFR: never fail silently, never fail everything).
 */
export async function applyOverrides(target: Target, set: OverrideSet, targetType = 'page'): Promise<Record<string, string>> {
  const errors: Record<string, string> = {};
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
      errors.timezone = message(e);
    }
  }
  if (set.icuLocale) {
    try {
      await send(target, 'Emulation.setLocaleOverride', { locale: set.icuLocale });
    } catch (e) {
      errors.locale = message(e);
    }
  }
  if (targetType !== 'page' && Object.keys(errors).length) {
    console.debug(`[CrossOS] ${targetType} target: some overrides unsupported`, errors);
  }
  return errors;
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
