// Diagnostics side panel (FR-9.1): the environment report for the active tab, with ✅/⚠️ per field
// and "Copy as Markdown" for bug tickets.
import type { DiagnoseResponse, Message } from '../shared/types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let markdown = '';

function send<T>(msg: Message): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

async function currentTabId(): Promise<number | undefined> {
  // ?tabId= lets tests open the panel as a normal page for a specific tab.
  const forced = Number(new URLSearchParams(location.search).get('tabId'));
  if (forced) return forced;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id;
}

async function render() {
  const tabId = await currentTabId();
  const res: DiagnoseResponse = tabId === undefined ? { ok: false, error: 'No active tab.' } : await send<DiagnoseResponse>({ type: 'diagnose', tabId });
  const error = $('error');
  error.hidden = res.ok;
  $('report').hidden = !res.ok;
  $<HTMLButtonElement>('copy').disabled = !res.ok;
  $('copied').hidden = true;
  if (!res.ok) {
    error.textContent = res.error;
    $('profile').textContent = '';
    return;
  }
  markdown = res.markdown;
  const problems = res.rows.filter((r) => r.ok === false).length;
  $('profile').textContent = `Profile "${res.profileName}" · ${problems ? `${problems} field(s) differ` : 'everything matches'}${res.fallbacks.includes('regional') ? ' · Date/Intl emulated in JavaScript' : ''}`;
  const tbody = $('report').querySelector('tbody')!;
  tbody.innerHTML = '';
  for (const r of res.rows) {
    const tr = document.createElement('tr');
    tr.dataset.ok = String(r.ok);
    for (const text of [r.ok === null ? 'ℹ️' : r.ok ? '✅' : '⚠️', r.label, r.expected, r.actual]) {
      const td = document.createElement('td');
      td.textContent = text;
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
}

$('refresh').addEventListener('click', () => void render());
$('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(markdown);
  $('copied').hidden = false;
});

// Follow the user across tabs and reloads.
chrome.tabs.onActivated.addListener(() => void render());
chrome.tabs.onUpdated.addListener((_id, info) => { if (info.status === 'complete') void render(); });

render().catch((e) => { $('error').textContent = String(e); $('error').hidden = false; });
