// Per-tab simulation state. chrome.storage.session survives service-worker restarts (but not a
// browser restart, which also ends every debugger session, so the two stay consistent).
// An in-memory cache avoids a storage round-trip for every child-target event.
import type { TabState } from '../shared/types';

const key = (tabId: number) => `tab:${tabId}`;
const STOP_KEY = (tabId: number) => `stop:${tabId}`;
const cache = new Map<number, TabState>();

export async function getTabState(tabId: number): Promise<TabState | null> {
  const cached = cache.get(tabId);
  if (cached) return cached;
  const stored = (await chrome.storage.session.get(key(tabId)))[key(tabId)] as TabState | undefined;
  if (stored) cache.set(tabId, stored);
  return stored ?? null;
}

export async function setTabState(state: TabState): Promise<void> {
  cache.set(state.tabId, state);
  await chrome.storage.session.set({ [key(state.tabId)]: state });
}

export async function removeTabState(tabId: number): Promise<void> {
  cache.delete(tabId);
  await chrome.storage.session.remove(key(tabId));
}

export async function allTabStates(): Promise<TabState[]> {
  const all = await chrome.storage.session.get(null);
  return Object.entries(all)
    .filter(([k]) => k.startsWith('tab:'))
    .map(([, v]) => v as TabState);
}

export async function recordStop(tabId: number, reason: string): Promise<void> {
  await chrome.storage.session.set({ [STOP_KEY(tabId)]: { reason, at: Date.now() } });
}

export async function getLastStop(tabId: number): Promise<{ reason: string; at: number } | null> {
  return ((await chrome.storage.session.get(STOP_KEY(tabId)))[STOP_KEY(tabId)] as { reason: string; at: number } | undefined) ?? null;
}

export async function clearLastStop(tabId: number): Promise<void> {
  await chrome.storage.session.remove(STOP_KEY(tabId));
}

/** Persisted user choices so the popup reopens with the last selection. */
export const PREFS_KEY = 'prefs';
