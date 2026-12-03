import type { ApplyResponse, Message, SimulationRequest, StatusResponse, TabState } from '../shared/types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const PREFS_KEY = 'prefs';
const DEFAULT_REQUEST: SimulationRequest = { presetId: 'mbp-14', autoReload: true };

let tabId = -1;
let status: StatusResponse;

function send<T>(msg: Message): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

function show(el: HTMLElement, visible: boolean) { el.hidden = !visible; }

function readForm(): SimulationRequest {
  return {
    presetId: $<HTMLSelectElement>('machine').value,
    autoReload: $<HTMLInputElement>('reload').checked,
  };
}

function fillForm(req: SimulationRequest) {
  const select = $<HTMLSelectElement>('machine');
  select.value = req.presetId;
  if (!select.value) select.value = DEFAULT_REQUEST.presetId; // saved preset no longer exists
  $<HTMLInputElement>('reload').checked = req.autoReload;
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
  scale.textContent = state && state.scale < 1
    ? `Shown at ${Math.round(state.scale * 100)}% to fit this window. The page still lays out at the machine's full size.`
    : '';
  show(scale, Boolean(scale.textContent));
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

function showError(msg: string | null) {
  const el = $('error');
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

  // Machine options
  const select = $<HTMLSelectElement>('machine');
  select.innerHTML = '';
  for (const [os, label] of [['mac', 'macOS'], ['windows', 'Windows']] as const) {
    const group = document.createElement('optgroup');
    group.label = label;
    for (const p of status.presets.filter((x) => x.os === os)) group.appendChild(new Option(p.name, p.id));
    select.appendChild(group);
  }

  $('host').textContent = `This machine: ${status.host.uaPlatform || status.host.platform} · Chrome ${status.host.chromeMajor}`;

  const prefs = (await chrome.storage.local.get(PREFS_KEY))[PREFS_KEY] as SimulationRequest | undefined;
  fillForm(status.state?.request ?? (prefs?.presetId ? prefs : DEFAULT_REQUEST));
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
  const request = readForm();
  await chrome.storage.local.set({ [PREFS_KEY]: request });
  const btn = $<HTMLButtonElement>('apply');
  btn.disabled = true;
  try {
    const res = await send<ApplyResponse>({ type: 'apply', tabId, request });
    if (!res.ok) return showError(res.error);
    show($('stopped'), false);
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

init().catch((e) => showError(String(e)));
