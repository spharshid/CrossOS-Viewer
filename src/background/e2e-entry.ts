// Service worker entry for the end-to-end tests only (test/e2e): the real extension plus a hook the
// tests drive it through. The Chrome Web Store build (`npm run release`) uses index.ts instead.
import './index';
import { applySimulation, diagnoseTab, getStatus, stopSimulation } from './controller';
import { getAllProfiles, saveProfile } from './profiles';

(globalThis as Record<string, unknown>).__crossos = { applySimulation, stopSimulation, getStatus, saveProfile, getAllProfiles, diagnoseTab };
