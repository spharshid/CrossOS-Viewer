// Browser-wide part of a captured profile (M5): Chrome settings that can't be set for one tab only.
// They apply to the whole browser while a tab simulates that profile and are undone on Stop.
//
// - Chrome settings (minimum font size, Do Not Track, third-party cookies) are *extension overrides*:
//   clearing them restores the user's own value, so no backup of the old value is needed.
// - Extensions the captured machine doesn't have are disabled; the list is persisted so they are
//   re-enabled on Stop, and also after a crash or a service-worker restart (reconcileGlobals).
// - Several tabs may share one profile (e.g. an OAuth popup): the settings stay until the last stops.
import type { BrowserSettings, GlobalChanges } from '../shared/types';

const KEY = 'globalChanges';

// Every operation reads, changes and writes the stored record, and events arrive concurrently (e.g. a
// popup closing while its opener stops): run them one at a time or a stale write can lose an owner tab.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

interface Stored extends GlobalChanges {
  profileId: string;
  ownerTabIds: number[];
  /** Extensions enabled because the captured machine has them and they were installed but off here. */
  enabledExtensions: { id: string; name: string }[];
}

async function load(): Promise<Stored | null> {
  return ((await chrome.storage.local.get(KEY))[KEY] as Stored | undefined) ?? null;
}

async function save(s: Stored | null): Promise<void> {
  if (s) await chrome.storage.local.set({ [KEY]: s });
  else await chrome.storage.local.remove(KEY);
}

export async function getGlobals(): Promise<GlobalChanges | null> {
  return load();
}

const SETTINGS = {
  minimumFontSize: {
    apply: (b: BrowserSettings) => (b.fonts?.minimumSize != null ? chrome.fontSettings.setMinimumFontSize({ pixelSize: b.fonts.minimumSize }) : null),
    clear: () => chrome.fontSettings.clearMinimumFontSize(),
  },
  doNotTrack: {
    apply: (b: BrowserSettings) => (b.privacy?.doNotTrack != null ? chrome.privacy.websites.doNotTrackEnabled.set({ value: b.privacy.doNotTrack }) : null),
    clear: () => chrome.privacy.websites.doNotTrackEnabled.clear({}),
  },
  thirdPartyCookies: {
    apply: (b: BrowserSettings) => (b.privacy?.thirdPartyCookies != null ? chrome.privacy.websites.thirdPartyCookiesAllowed.set({ value: b.privacy.thirdPartyCookies }) : null),
    clear: () => chrome.privacy.websites.thirdPartyCookiesAllowed.clear({}),
  },
} as const;

/**
 * Applies the browser-wide settings of a profile for a tab. Returns errors per setting (never throws).
 * A different profile replaces the previous one's settings; the same profile just adds an owner tab.
 */
export function applyGlobals(tabId: number, profileId: string, b: BrowserSettings | null): Promise<Record<string, string>> {
  return serial(() => applyNow(tabId, profileId, b));
}

async function applyNow(tabId: number, profileId: string, b: BrowserSettings | null): Promise<Record<string, string>> {
  const errors: Record<string, string> = {};
  const current = await load();
  if (current && current.profileId === profileId && b) {
    if (!current.ownerTabIds.includes(tabId)) current.ownerTabIds.push(tabId);
    await save(current);
    return errors;
  }
  if (current) await restoreNow();
  if (!b) return errors;

  // Persist before changing anything, so a crash halfway through can still be undone.
  const state: Stored = { profileId, ownerTabIds: [tabId], settings: [], disabledExtensions: [], missingExtensions: [], enabledExtensions: [], ownerTabId: tabId };
  await save(state);
  for (const [name, s] of Object.entries(SETTINGS)) {
    try {
      const done = s.apply(b);
      if (!done) continue;
      state.settings.push(name);
      await save(state);
      await done;
    } catch (e) {
      errors[name] = e instanceof Error ? e.message : String(e);
    }
  }
  if (b.extensions) {
    try {
      const theirs = b.extensions;
      const has = (e: { id: string; name: string }) => theirs.some((t) => t.id === e.id || t.name === e.name);
      const mine = (await chrome.management.getAll()).filter((e) => e.type === 'extension' && e.id !== chrome.runtime.id);
      for (const e of mine) {
        if (e.enabled && e.mayDisable && !has(e)) {
          state.disabledExtensions.push({ id: e.id, name: e.name });
          await save(state);
          await chrome.management.setEnabled(e.id, false);
        } else if (!e.enabled && e.mayEnable !== false && has(e)) {
          state.enabledExtensions.push({ id: e.id, name: e.name });
          await save(state);
          await chrome.management.setEnabled(e.id, true);
        }
      }
      state.missingExtensions = theirs.filter((t) => !mine.some((m) => m.id === t.id || m.name === t.name));
      await save(state);
    } catch (e) {
      errors.extensions = e instanceof Error ? e.message : String(e);
    }
  }
  return errors;
}

/** Undoes every browser-wide change. Safe to call when nothing is applied. */
export function restoreGlobals(): Promise<void> {
  return serial(restoreNow);
}

async function restoreNow(): Promise<void> {
  const state = await load();
  if (!state) return;
  for (const name of state.settings) {
    try { await SETTINGS[name as keyof typeof SETTINGS].clear(); } catch { /* setting no longer exists */ }
  }
  for (const e of state.disabledExtensions) {
    try { await chrome.management.setEnabled(e.id, true); } catch { /* uninstalled meanwhile */ }
  }
  for (const e of state.enabledExtensions) {
    try { await chrome.management.setEnabled(e.id, false); } catch { /* uninstalled meanwhile */ }
  }
  await save(null);
}

/** A tab stopped (or closed): undo the browser-wide settings once no tab uses that profile any more. */
export function releaseGlobals(tabId: number): Promise<void> {
  return serial(async () => {
    const state = await load();
    if (!state || !state.ownerTabIds.includes(tabId)) return;
    state.ownerTabIds = state.ownerTabIds.filter((id) => id !== tabId);
    state.ownerTabId = state.ownerTabIds[0] ?? tabId;
    if (state.ownerTabIds.length) await save(state);
    else await restoreNow();
  });
}

/** After a browser crash or service-worker restart: undo settings whose tabs are no longer simulated. */
export function reconcileGlobals(isSimulated: (tabId: number) => Promise<boolean>): Promise<void> {
  return serial(async () => {
    const state = await load();
    if (!state) return;
    const alive: number[] = [];
    for (const id of state.ownerTabIds) if (await isSimulated(id)) alive.push(id);
    if (alive.length) await save({ ...state, ownerTabIds: alive, ownerTabId: alive[0]! });
    else await restoreNow();
  });
}
