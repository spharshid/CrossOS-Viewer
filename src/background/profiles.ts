// Captured/imported machine profiles, kept in chrome.storage.local (survive browser restarts).
import { newProfileId, parseProfile } from '../shared/profile';
import { BUILT_IN_PROFILES } from '../shared/presets';
import type { MachineProfile } from '../shared/types';

const KEY = 'profiles';

export async function getCustomProfiles(): Promise<MachineProfile[]> {
  return ((await chrome.storage.local.get(KEY))[KEY] as MachineProfile[] | undefined) ?? [];
}

/** Built-in machines first, then the team's captured/imported ones. */
export async function getAllProfiles(): Promise<MachineProfile[]> {
  return [...BUILT_IN_PROFILES, ...(await getCustomProfiles())];
}

/** Validates (input may come from an imported file) and adds or replaces a custom profile. */
export async function saveProfile(input: unknown): Promise<MachineProfile> {
  const profile = parseProfile(input, newProfileId);
  const list = (await getCustomProfiles()).filter((p) => p.id !== profile.id);
  list.push(profile);
  await chrome.storage.local.set({ [KEY]: list });
  return profile;
}

export async function deleteProfile(id: string): Promise<void> {
  await chrome.storage.local.set({ [KEY]: (await getCustomProfiles()).filter((p) => p.id !== id) });
}
