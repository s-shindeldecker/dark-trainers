import type { IdentifiedUserProfile } from '../types/darktrainers';

/**
 * Persists the selected identified persona so a page refresh restores it
 * instead of dropping to Guest.
 *
 * sessionStorage, not localStorage, on purpose: it has the same lifetime as the
 * LD session key (src/lib/ldSessionKey.ts), so a refresh keeps the same
 * multi{session,user} pair, while a new tab or browser session still starts as
 * a brand-new Guest — the existing "new visitor" behavior. localStorage would
 * outlive the session key and pair one user with many sessions across tabs.
 *
 * "Guest" and "New session" clear it (see UserContext), so both keep their
 * current behavior.
 */
const PERSONA_STORAGE_KEY = 'dt-persona';

export function readPersistedPersona(): IdentifiedUserProfile | null {
  try {
    const raw = sessionStorage.getItem(PERSONA_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as IdentifiedUserProfile;
    if (parsed?.anonymous !== false || typeof parsed.key !== 'string' || !parsed.key) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function persistPersona(user: IdentifiedUserProfile): void {
  try {
    sessionStorage.setItem(PERSONA_STORAGE_KEY, JSON.stringify(user));
  } catch {
    /* private mode — persona just won't survive a refresh */
  }
}

export function clearPersistedPersona(): void {
  try {
    sessionStorage.removeItem(PERSONA_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
