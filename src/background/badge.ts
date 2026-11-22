import type { TabState } from '../shared/types';

const COLORS = { mac: '#4b5563', windows: '#2563eb' } as const;

export function badgeFor(state: TabState | null): { text: string; color: string; title: string } {
  if (!state) return { text: '', color: COLORS.mac, title: 'CrossOS Viewer: off' };
  const { identity, regional } = state.resolved;
  const lines = ['CrossOS Viewer: on', `OS: ${identity.name}`];
  if (regional?.timezone) lines.push(`Timezone: ${regional.timezone}`);
  if (regional?.locale) lines.push(`Locale: ${regional.locale}`);
  if (regional?.hourCycle) lines.push(`Clock: ${regional.hourCycle === 'h12' ? '12-hour' : '24-hour'}`);
  return {
    text: identity.os === 'mac' ? 'MAC' : 'WIN',
    color: COLORS[identity.os],
    title: lines.join('\n'),
  };
}

export async function updateBadge(tabId: number, state: TabState | null): Promise<void> {
  const { text, color, title } = badgeFor(state);
  try {
    await chrome.action.setBadgeText({ tabId, text });
    await chrome.action.setBadgeBackgroundColor({ tabId, color });
    await chrome.action.setBadgeTextColor?.({ tabId, color: '#ffffff' });
    await chrome.action.setTitle({ tabId, title });
  } catch {
    // Tab closed in the meantime.
  }
}
