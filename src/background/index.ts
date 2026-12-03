// Service worker entry. All listeners are registered synchronously at top level (MV3 requirement).
import type { ApplyResponse, Message } from '../shared/types';
import { updateBadge } from './badge';
import { applySimulation, getStatus, onChildAttached, onDebuggerDetached, onWindowResized, stopSimulation } from './controller';
import { isAttached } from './engine-cdp';
import { allTabStates, getTabState, removeTabState } from './state';

chrome.runtime.onMessage.addListener((msg: Message, _sender, sendResponse) => {
  (async () => {
    switch (msg.type) {
      case 'getStatus':
        return getStatus(msg.tabId);
      case 'apply':
        try {
          return { ok: true, state: await applySimulation(msg.tabId, msg.request) } satisfies ApplyResponse;
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : String(e) } satisfies ApplyResponse;
        }
      case 'stop':
        await stopSimulation(msg.tabId, msg.reload);
        return { ok: true };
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

chrome.tabs.onRemoved.addListener((tabId) => {
  void removeTabState(tabId);
});

// Keep the per-tab badge in place across navigations.
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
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
})();

// Test hook used by the end-to-end tests (test/e2e). Harmless in normal use.
(globalThis as Record<string, unknown>).__crossos = { applySimulation, stopSimulation, getStatus };
