// Service worker entry. All listeners are registered synchronously at top level (MV3 requirement).
import type { ApplyResponse, Message, ProfileResponse } from '../shared/types';
import { updateBadge } from './badge';
import {
  applySimulation, diagnoseTab, forgetTab, getStatus, onChildAttached, onDebuggerDetached, onTabCreated, onTabUpdatedForInherit, onWindowResized, refitTab, stopSimulation,
} from './controller';
import { isAttached } from './engine-cdp';
import { reconcileGlobals, releaseGlobals } from './globals';
import { deleteProfile, getAllProfiles, saveProfile } from './profiles';
import { allTabStates, getTabState, removeTabState } from './state';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

chrome.runtime.onMessage.addListener((msg: Message, _sender, sendResponse) => {
  (async () => {
    switch (msg.type) {
      case 'getStatus':
        return getStatus(msg.tabId);
      case 'apply':
        try {
          return { ok: true, state: await applySimulation(msg.tabId, msg.request) } satisfies ApplyResponse;
        } catch (e) {
          return { ok: false, error: errorText(e) } satisfies ApplyResponse;
        }
      case 'stop':
        await stopSimulation(msg.tabId, msg.reload);
        return { ok: true };
      case 'getProfiles':
        return getAllProfiles();
      case 'saveProfile':
        try {
          return { ok: true, profile: await saveProfile(msg.profile) } satisfies ProfileResponse;
        } catch (e) {
          return { ok: false, error: errorText(e) } satisfies ProfileResponse;
        }
      case 'deleteProfile':
        await deleteProfile(msg.id);
        return { ok: true };
      case 'diagnose':
        return diagnoseTab(msg.tabId);
      default:
        return { ok: false, error: 'Unknown message' };
    }
  })().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
  return true; // async response
});

chrome.debugger.onEvent.addListener((source, method, params) => {
  if (method === 'Target.attachedToTarget') {
    void onChildAttached(source, params as Parameters<typeof onChildAttached>[1]);
  }
});

chrome.debugger.onDetach.addListener((source, reason) => {
  void onDebuggerDetached(source, reason);
});

// Keep the emulated viewport fitted to the tab when the window is resized.
chrome.windows.onBoundsChanged.addListener((window) => {
  if (window.id !== undefined) void onWindowResized(window.id);
});

// Popups and tabs opened from a simulated tab inherit its profile.
chrome.tabs.onCreated.addListener((tab) => {
  void onTabCreated(tab);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  forgetTab(tabId);
  void removeTabState(tabId);
  void releaseGlobals(tabId);
});

// The page area also changes when Chrome's debugging bar comes or goes; re-check it when it matters.
chrome.tabs.onActivated.addListener(({ tabId }) => {
  void chrome.tabs.get(tabId).then(refitTab, () => undefined);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete') void refitTab(tab);
  void onTabUpdatedForInherit(tabId, changeInfo, tab);
  // Keep the per-tab badge in place across navigations.
  if (changeInfo.status !== 'loading') return;
  void getTabState(tabId).then((state) => { if (state) void updateBadge(tabId, state); });
});

// Reconcile after a service-worker restart: drop state for tabs we are no longer attached to.
void (async () => {
  for (const state of await allTabStates()) {
    if (!(await isAttached(state.tabId))) {
      await removeTabState(state.tabId);
      await updateBadge(state.tabId, null);
    }
  }
  // Browser-wide settings outlive a crash (they are Chrome settings): undo them if no tab uses them.
  await reconcileGlobals((tabId) => isAttached(tabId));
})();

