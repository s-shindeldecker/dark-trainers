import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  type AppUser,
  type IdentifiedUserProfile,
  STANDARD_DEMO_USER,
  VIP_DEMO_USER,
  newAnonymousKey,
} from '../types/darktrainers';
import { getOrCreateLdSessionKey, rotateLdSessionKey } from '../lib/ldSessionKey';
import { clearPersistedPersona, persistPersona, readPersistedPersona } from '../lib/personaStorage';

export type AuthState = {
  user: AppUser;
};

interface UserContextType {
  user: AppUser;
  /** Combined slice — updates atomically; used by LDContext. */
  authState: AuthState;
  /** Persisted browser-session key for LD `kind: "session"` (pre- and post-login). */
  sessionKey: string;
  /** True when browsing as anonymous Guest (not Standard/VIP). */
  isAnonymousGuest: boolean;
  /** True when identified Standard or VIP. */
  isIdentified: boolean;
  /** Called by CartProvider to wire persona transitions to clearCart(). */
  registerClearCart: (fn: () => void) => void;
  setUser: (user: AppUser) => void;
  resetToGuest: () => void;
  setIdentifiedStandard: () => void;
  setIdentifiedVip: () => void;
  /** Identified → random Standard user (UUID key); guest → identified preserves cart. */
  setRandomStandard: (userData: IdentifiedUserProfile) => void;
  /** Identified → random VIP user (UUID key); guest → identified preserves cart. */
  setRandomVip: (userData: IdentifiedUserProfile) => void;
  /** Standard → VIP; same session key, updated user in LD multi-context. */
  upgradeIdentifiedToVip: () => void;
  /** Guest → Standard; LD identifies with multi(session + user). */
  transitionGuestToStandard: () => void;
  /** Guest → VIP; LD identifies with multi(session + user). */
  transitionGuestToVip: () => void;
  /** Same as resetToGuest — for header “Log out”. Rotates session key. */
  logout: () => void;
  /** Start a genuine new session: rotate the session key and reload the page (resets to Guest). */
  newSession: () => void;
}

const UserContext = createContext<UserContextType | undefined>(undefined);

const anonymousProfile = (): AppUser => ({
  anonymous: true,
  key: newAnonymousKey(),
});

export const UserProvider = ({ children }: { children: ReactNode }) => {
  const clearCartRef = useRef<(() => void) | null>(null);
  const [sessionKey, setSessionKey] = useState(() => getOrCreateLdSessionKey());
  // A refresh restores the persisted persona (same tab/browser session only —
  // see lib/personaStorage.ts); otherwise start as Guest.
  const [authState, setAuthState] = useState<AuthState>(() => ({
    user: readPersistedPersona() ?? anonymousProfile(),
  }));

  const { user } = authState;

  // Mirror the current persona to storage: identified → persist, Guest → clear.
  // Every persona transition (roster, random, upgrade, Guest/logout) goes
  // through authState, so this one effect covers them all.
  useEffect(() => {
    if (user.anonymous) clearPersistedPersona();
    else persistPersona(user);
  }, [user]);

  const registerClearCart = useCallback((fn: () => void) => {
    clearCartRef.current = fn;
  }, []);

  const clearCartIfDifferentIdentifiedUser = useCallback((prev: AppUser, next: IdentifiedUserProfile) => {
    if (!prev.anonymous && prev.key !== next.key) {
      clearCartRef.current?.();
    }
  }, []);

  const setUser = useCallback((next: AppUser) => {
    setAuthState((prev) => {
      const prevUser = prev.user;
      if (!prevUser.anonymous && next.anonymous) {
        clearCartRef.current?.();
      } else if (!prevUser.anonymous && !next.anonymous && prevUser.key !== next.key) {
        clearCartRef.current?.();
      }
      return { ...prev, user: next };
    });
  }, []);

  const resetToGuest = useCallback(() => {
    setAuthState((prev) => {
      if (!prev.user.anonymous) {
        clearCartRef.current?.();
      }
      return { user: anonymousProfile() };
    });
    setSessionKey(rotateLdSessionKey());
  }, []);

  // Fresh session key + full reload = a genuine new LaunchDarkly session
  // context. The reload also resets the persona to anonymous Guest (persona
  // isn't persisted), which is the intended "brand-new visitor" behavior for
  // re-rolling session-randomized experiments. rotateLdSessionKey persists the
  // new key synchronously, so the reloaded page reads it back on init. The
  // persisted persona is cleared first so the reload still lands on Guest.
  const newSession = useCallback(() => {
    clearPersistedPersona();
    rotateLdSessionKey();
    window.location.reload();
  }, []);

  const setIdentifiedStandard = useCallback(() => {
    setAuthState((prev) => {
      if (!prev.user.anonymous) {
        clearCartIfDifferentIdentifiedUser(prev.user, STANDARD_DEMO_USER);
      }
      return { user: { ...STANDARD_DEMO_USER } };
    });
  }, [clearCartIfDifferentIdentifiedUser]);

  const setIdentifiedVip = useCallback(() => {
    setAuthState((prev) => {
      if (!prev.user.anonymous) {
        clearCartIfDifferentIdentifiedUser(prev.user, VIP_DEMO_USER);
      }
      return { user: { ...VIP_DEMO_USER } };
    });
  }, [clearCartIfDifferentIdentifiedUser]);

  const setRandomStandard = useCallback(
    (userData: IdentifiedUserProfile) => {
      setAuthState((prev) => {
        if (!prev.user.anonymous) {
          clearCartIfDifferentIdentifiedUser(prev.user, userData);
        }
        return { user: { ...userData } };
      });
    },
    [clearCartIfDifferentIdentifiedUser],
  );

  const setRandomVip = useCallback(
    (userData: IdentifiedUserProfile) => {
      setAuthState((prev) => {
        if (!prev.user.anonymous) {
          clearCartIfDifferentIdentifiedUser(prev.user, userData);
        }
        return { user: { ...userData } };
      });
    },
    [clearCartIfDifferentIdentifiedUser],
  );

  const upgradeIdentifiedToVip = useCallback(() => {
    setAuthState({
      user: { ...VIP_DEMO_USER },
    });
  }, []);

  const transitionGuestToStandard = useCallback(() => {
    setAuthState((prev) => {
      if (!prev.user.anonymous) return prev;
      return {
        user: { ...STANDARD_DEMO_USER },
      };
    });
  }, []);

  const transitionGuestToVip = useCallback(() => {
    setAuthState((prev) => {
      if (!prev.user.anonymous) return prev;
      return {
        user: { ...VIP_DEMO_USER },
      };
    });
  }, []);

  const isAnonymousGuest = user.anonymous === true;
  const isIdentified = user.anonymous === false;

  return (
    <UserContext.Provider
      value={{
        user,
        authState,
        sessionKey,
        isAnonymousGuest,
        isIdentified,
        registerClearCart,
        setUser,
        resetToGuest,
        setIdentifiedStandard,
        setIdentifiedVip,
        setRandomStandard,
        setRandomVip,
        upgradeIdentifiedToVip,
        transitionGuestToStandard,
        transitionGuestToVip,
        logout: resetToGuest,
        newSession,
      }}
    >
      {children}
    </UserContext.Provider>
  );
};

export const useUser = () => {
  const ctx = useContext(UserContext);
  if (!ctx) throw new Error('useUser must be used within a UserProvider');
  return ctx;
};

/** @deprecated use IdentifiedUserProfile / AppUser from types/darktrainers */
export type UserProfile = IdentifiedUserProfile;
