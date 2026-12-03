import type { ApplyResponse, GlobalChanges, MachineProfile, Message, ProfileResponse, SimulationRequest, StatusResponse, TabState } from '../shared/types';
import { exportProfile, profileFileName } from '../shared/profile';
import { captureThisMachine } from './capture';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const PREFS_KEY = 'prefs';
const DEFAULT_REQUEST: SimulationRequest = { profileId: 'mbp-14', autoReload: true };

let tabId = -1;
let status: StatusResponse;

function send<T>(msg: Message): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

function show(el: HTMLElement, visible: boolean) { el.hidden = !visible; }

function readForm(): SimulationRequest {
  return {
    profileId: $<HTMLSelectElement>('machine').value,
    autoReload: $<HTMLInputElement>('reload').checked,
  };
}

function fillForm(req: SimulationRequest) {
  const select = $<HTMLSelectElement>('machine');
  select.value = req.profileId;
  if (!select.value) select.value = DEFAULT_REQUEST.profileId; // saved profile no longer exists
  $<HTMLInputElement>('reload').checked = req.autoReload;
}

/** Built-in machines grouped by OS, then the team's captured/imported profiles. */
function renderProfiles(profiles: MachineProfile[]) {
  const select = $<HTMLSelectElement>('machine');
  const selected = select.value;
  select.innerHTML = '';
  const groups: [string, MachineProfile[]][] = [
    ['macOS', profiles.filter((p) => !p.captured && p.os === 'mac')],
    ['Windows', profiles.filter((p) => !p.captured && p.os === 'windows')],
    ['Captured & imported', profiles.filter((p) => p.captured)],
  ];
  for (const [label, list] of groups) {
    if (!list.length) continue;
    const group = document.createElement('optgroup');
    group.label = label;
    for (const p of list) group.appendChild(new Option(p.name, p.id));
    select.appendChild(group);
  }
  if (selected) select.value = selected;
}

function renderState(state: TabState | null) {
  const pill = $('status');
  if (!state) {
    pill.textContent = 'Off';
    pill.className = 'pill pill-off';
  } else {
    const { preset } = state.resolved;
    pill.textContent = preset.os === 'mac' ? 'macOS' : 'Windows';
    pill.className = `pill pill-${preset.os}`;
  }
  const scale = $('scale');
  const fit = state?.fit;
  const machineHeight = state?.resolved.preset.geometry.viewport.height;
  scale.textContent = fit
    ? `Page width is the machine's ${fit.viewport.width} px, zoomed to ${Math.round(fit.scale * 100)}% to fill this window. ` +
      `Height follows your window (${fit.viewport.height} px; on the real machine ~${machineHeight} px).`
    : '';
  show(scale, Boolean(scale.textContent));
  const fallback = $('fallback');
  show(fallback, Boolean(state?.fallbacks.includes('regional')));
  renderGlobals(state ? status?.globals ?? null : null);
  $<HTMLButtonElement>('stop').disabled = !state;
  $<HTMLButtonElement>('apply').textContent = state ? 'Re-apply to this tab' : 'Apply to this tab';

  const warnings = $('warnings');
  const entries = state ? [...Object.entries(state.errors), ...Object.entries(state.children.failures).filter(([k]) => !k.startsWith('worker') && !k.startsWith('service_worker'))] : [];
  if (entries.length) {
    warnings.innerHTML = '<strong>Some settings could not be applied:</strong><ul></ul>';
    const ul = warnings.querySelector('ul')!;
    for (const [layer, err] of entries) {
      const li = document.createElement('li');
      li.textContent = `${layer}: ${err}`;
      ul.appendChild(li);
    }
  }
  show(warnings, entries.length > 0);
}

/** Browser-wide changes in effect until Stop (M5): settings, disabled extensions, missing extensions. */
function renderGlobals(g: GlobalChanges | null) {
  const el = $('globals');
  const labels: Record<string, string> = { minimumFontSize: 'minimum font size', doNotTrack: 'Do Not Track', thirdPartyCookies: 'third-party cookies' };
  const parts: string[] = [];
  if (g?.settings.length) parts.push(`Chrome settings changed for all tabs until Stop: ${g.settings.map((s) => labels[s] ?? s).join(', ')}.`);
  if (g?.disabledExtensions.length) parts.push(`Extensions turned off until Stop (the captured machine doesn't have them): ${g.disabledExtensions.map((e) => e.name).join(', ')}.`);
  if (g?.missingExtensions.length) parts.push(`The captured machine also has: ${g.missingExtensions.map((e) => e.name).join(', ')}. Install them to match.`);
  el.textContent = parts.join(' ');
  show(el, parts.length > 0);
}

function showError(msg: string | null) {
  const el = $('error');
  el.textContent = msg ?? '';
  show(el, Boolean(msg));
}

function showInfo(msg: string | null) {
  const el = $('info');
  el.textContent = msg ?? '';
  show(el, Boolean(msg));
}

async function init() {
  // ?tabId= lets tests (and the popup opened as a normal page) target a specific tab.
  const forced = Number(new URLSearchParams(location.search).get('tabId'));
  if (forced) {
    tabId = forced;
  } else {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    tabId = tab.id;
  }
  status = await send<StatusResponse>({ type: 'getStatus', tabId });
  if (!Array.isArray(status?.profiles)) {
    // The popup is reloaded on every open, the service worker is not: after an update, an old background
    // still answers with an older message format until the extension is reloaded.
    $<HTMLButtonElement>('apply').disabled = true;
    return showError('CrossOS Viewer was updated but Chrome is still running the old version in the background. Open chrome://extensions and click the reload ↻ icon on CrossOS Viewer.');
  }
  renderProfiles(status.profiles);

  $('host').textContent = `This machine: ${status.host.uaPlatform || status.host.platform} · Chrome ${status.host.chromeMajor}`;

  const prefs = (await chrome.storage.local.get(PREFS_KEY))[PREFS_KEY] as SimulationRequest | undefined;
  fillForm(status.state?.request ?? (prefs?.profileId ? prefs : DEFAULT_REQUEST));
  renderState(status.state);

  if (!status.canAttach) {
    $('blocked').textContent = status.cannotAttachReason ?? 'This page cannot be simulated.';
    show($('blocked'), true);
    $<HTMLButtonElement>('apply').disabled = true;
  }
  if (status.lastStop && !status.state) {
    const why = status.lastStop.reason === 'canceled_by_user' ? 'the debugging bar was closed' : status.lastStop.reason;
    $('stopped').textContent = `Simulation stopped because ${why}. Reload the tab to see the real values again, or Apply to restart.`;
    show($('stopped'), true);
  }
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  showError(null);
  showInfo(null);
  const request = readForm();
  await chrome.storage.local.set({ [PREFS_KEY]: request });
  const btn = $<HTMLButtonElement>('apply');
  btn.disabled = true;
  try {
    const res = await send<ApplyResponse>({ type: 'apply', tabId, request });
    if (!res.ok) return showError(res.error);
    show($('stopped'), false);
    status = await send<StatusResponse>({ type: 'getStatus', tabId });
    renderState(res.state);
  } finally {
    btn.disabled = !status.canAttach;
  }
});

$('stop').addEventListener('click', async () => {
  showError(null);
  await send({ type: 'stop', tabId, reload: $<HTMLInputElement>('reload').checked });
  renderState(null);
});

$('capture').addEventListener('click', async () => {
  showError(null);
  showInfo(null);
  try {
    const res = await send<ProfileResponse>({ type: 'saveProfile', profile: await captureThisMachine(tabId) });
    if (!res.ok) return showError(res.error);
    renderProfiles(await send<MachineProfile[]>({ type: 'getProfiles' }));
    $<HTMLSelectElement>('machine').value = res.profile.id;
    // One click for the person sharing: the file lands in Downloads and the text is on the clipboard.
    const json = exportProfile(res.profile);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: profileFileName(res.profile) }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    let copied = false;
    try { await navigator.clipboard.writeText(json); copied = true; } catch { /* clipboard blocked */ }
    showInfo(`Saved ${profileFileName(res.profile)} to Downloads${copied ? ' and copied it' : ''}. Send it to your teammate: they import it in Manage profiles… and pick it here.`);
  } catch (e) {
    showError(e instanceof Error ? e.message : String(e));
  }
});

$('diagnostics').addEventListener('click', async (e) => {
  e.preventDefault();
  try {
    // Must run directly in the click handler: sidePanel.open needs the user gesture.
    await chrome.sidePanel.open({ tabId });
    window.close();
  } catch (err) {
    showError(err instanceof Error ? err.message : String(err));
  }
});

$('manage').addEventListener('click', (e) => {
  e.preventDefault();
  void chrome.runtime.openOptionsPage();
});

init().catch((e) => showError(String(e)));
