import type { TabState } from '../shared/types';

const COLORS = { mac: '#4b5563', windows: '#2563eb' } as const;

export function badgeFor(state: TabState | null): { text: string; color: string; title: string } {
  if (!state) return { text: '', color: COLORS.mac, title: 'CrossOS Viewer: off' };
  const { preset, regional, display } = state.resolved;
  const { screen, dpr } = preset.geometry;
  const lines = ['CrossOS Viewer: on', preset.name, `Screen: ${screen.width}×${screen.height} · ${Math.round(dpr * 100)}% scaling · ${preset.scrollbars} scrollbars`];
  if (state.scale < 1) lines.push(`Shown at ${Math.round(state.scale * 100)}% to fit this window`);
  if (regional?.timezone) lines.push(`Timezone: ${regional.timezone}`);
  if (regional?.locale) lines.push(`Locale: ${regional.locale}`);
  if (regional?.hourCycle) lines.push(`Clock: ${regional.hourCycle === 'h12' ? '12-hour' : '24-hour'}`);
  if (display?.colorScheme) lines.push(`Colour scheme: ${display.colorScheme}`);
  if (display?.reducedMotion) lines.push(`Reduced motion: ${display.reducedMotion}`);
  if (display?.forcedColors) lines.push(`Forced colours: ${display.forcedColors}`);
  return {
    text: preset.os === 'mac' ? 'MAC' : 'WIN',
    color: COLORS[preset.os],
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
