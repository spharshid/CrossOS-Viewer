// Manage profiles: import (file or paste), export, rename, delete. Import lives here and not in the
// popup because Chrome closes the popup as soon as a file dialog opens.
import { playwrightConfig } from '../shared/playwright';
import { exportProfile, profileFileName } from '../shared/profile';
import type { MachineProfile, Message, ProfileResponse } from '../shared/types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function send<T>(msg: Message): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

function notice(id: 'error' | 'info', msg: string | null) {
  const el = $(id);
  el.textContent = msg ?? '';
  el.hidden = !msg;
}

function download(profile: MachineProfile) {
  const url = URL.createObjectURL(new Blob([exportProfile(profile)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: profileFileName(profile) });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function button(label: string, onClick: () => void, className = 'secondary') {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label, className });
  b.addEventListener('click', onClick);
  return b;
}

async function save(profile: unknown): Promise<MachineProfile | null> {
  const res = await send<ProfileResponse>({ type: 'saveProfile', profile });
  if (!res.ok) {
    notice('error', res.error);
    return null;
  }
  return res.profile;
}

async function render() {
  const profiles = await send<MachineProfile[]>({ type: 'getProfiles' });
  const tbody = $('profiles').querySelector('tbody')!;
  tbody.innerHTML = '';
  for (const p of profiles) {
    const tr = document.createElement('tr');
    tr.dataset.id = p.id;
    const cell = (content: string | Node) => {
      const td = document.createElement('td');
      td.append(content);
      tr.appendChild(td);
      return td;
    };
    if (p.captured) {
      const input = Object.assign(document.createElement('input'), { value: p.name, ariaLabel: 'Profile name' });
      input.addEventListener('change', async () => {
        if (await save({ ...p, name: input.value })) notice('info', 'Renamed.');
      });
      cell(input);
    } else {
      const name = cell(p.name);
      name.append(Object.assign(document.createElement('span'), { className: 'builtin', textContent: 'built-in' }));
    }
    cell(p.os === 'mac' ? 'macOS' : 'Windows');
    cell(`${p.geometry.screen.width}×${p.geometry.screen.height} · ${Math.round(p.geometry.dpr * 100)}%`);
    cell(p.scrollbars);
    cell(p.regional ? [p.regional.timezone, p.regional.locale].filter(Boolean).join(' · ') : 'This machine');
    const actions = cell('');
    actions.className = 'actions';
    actions.append(button('Export', () => download(p)));
    actions.append(button('Copy', async () => {
      await navigator.clipboard.writeText(exportProfile(p));
      notice('info', `Copied "${p.name}" to the clipboard.`);
    }));
    actions.append(button('Playwright', async () => {
      const major = navigator.userAgent.match(/Chrome\/(\d+)/)?.[1] ?? '0';
      await navigator.clipboard.writeText(playwrightConfig(p, major));
      notice('info', `Copied a Playwright "use" block for "${p.name}". Paste it into a project in playwright.config.ts.`);
    }));
    if (p.captured) {
      actions.append(button('Delete', async () => {
        await send({ type: 'deleteProfile', id: p.id });
        notice('info', `Deleted "${p.name}".`);
        await render();
      }));
    }
    tbody.appendChild(tr);
  }
}

$('import').addEventListener('click', async () => {
  notice('error', null);
  notice('info', null);
  const file = $<HTMLInputElement>('file').files?.[0];
  const text = file ? await file.text() : $<HTMLTextAreaElement>('paste').value.trim();
  if (!text) return notice('error', 'Choose a profile file or paste its JSON first.');
  const profile = await save(text);
  if (!profile) return;
  $<HTMLInputElement>('file').value = '';
  $<HTMLTextAreaElement>('paste').value = '';
  notice('info', `Imported "${profile.name}". Pick it in the popup to apply it to a tab.`);
  await render();
});

render().catch((e) => notice('error', String(e)));
