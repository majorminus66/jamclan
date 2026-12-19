import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, getAuthToken, setAuthToken } from '../lib/api';
import { GOOGLE_CLIENT_ID } from '../lib/config';
import { disableGoogleAutoSelect } from '../lib/googleAuth';
import {
  disconnectSpotify as clearSpotifyStorage,
  getStoredSpotifySession,
  handleSpotifyCallback,
  startSpotifyLogin,
  type SpotifySession,
} from '../lib/spotifyPkce';
import type { User } from '../lib/types';
import { useToast } from './ToastContext';

export type AuthModalMode = 'login' | 'register';

const GOOGLE_REAUTH_WINDOW_MS = 9 * 60 * 1000;

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  googleClientId: string;
  spotifySession: SpotifySession | null;
  authModalOpen: boolean;
  /** Tab the auth modal should open on. */
  authModalMode: AuthModalMode;
  /** Increments on every open, so the modal can start from a clean form each time. */
  authModalSession: number;
  /** Opens the auth modal on the given tab (defaults to "Sign In"). Safe as an onClick handler. */
  openAuthModal: (mode?: AuthModalMode | unknown) => void;
  closeAuthModal: () => void;
  /**
   * Signs in with a Google ID token. With `username`, recovers that account (Google must
   * already be linked to it) and opens account settings so a new PIN can be set.
   */
  loginWithGoogle: (credential: string, username?: string) => Promise<{ recovered: boolean }>;
  accountModalOpen: boolean;
  /** Increments on every open, so the modal can start from a clean form each time. */
  accountModalSession: number;
  openAccountModal: () => void;
  closeAccountModal: () => void;
  /**
   * The latest Google ID token from this tab, while it is fresh enough for the Worker to accept
   * as proof for a PIN reset. Kept in memory only.
   */
  getFreshGoogleCredential: () => string | null;
  rememberGoogleCredential: (credential: string) => void;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, displayName: string, password: string) => Promise<void>;
  logout: () => void;
  connectSpotify: () => Promise<void>;
  disconnectSpotify: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [googleClientId, setGoogleClientId] = useState<string>(GOOGLE_CLIENT_ID);
  const [spotifySession, setSpotifySession] = useState<SpotifySession | null>(() =>
    getStoredSpotifySession()
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('login');
  const [authModalSession, setAuthModalSession] = useState(0);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountModalSession, setAccountModalSession] = useState(0);
  const googleReauthRef = useRef<{ credential: string; at: number } | null>(null);

  // Stable identities so effects that depend on these don't re-run on every render.
  const openAuthModal = useCallback((mode?: AuthModalMode | unknown) => {
    setAuthModalMode(mode === 'register' ? 'register' : 'login');
    setAuthModalSession((n) => n + 1);
    setAuthModalOpen(true);
  }, []);
  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);
  const openAccountModal = useCallback(() => {
    setAccountModalSession((n) => n + 1);
    setAccountModalOpen(true);
  }, []);
  const closeAccountModal = useCallback(() => {
    setAccountModalOpen(false);
  }, []);
  const rememberGoogleCredential = useCallback((credential: string) => {
    googleReauthRef.current = { credential, at: Date.now() };
  }, []);
  const getFreshGoogleCredential = useCallback(() => {
    const entry = googleReauthRef.current;
    // The Worker accepts Google proof up to 10 minutes old; leave a minute of slack.
    if (!entry || Date.now() - entry.at > GOOGLE_REAUTH_WINDOW_MS) return null;
    return entry.credential;
  }, []);
  const { showToast } = useToast();

  useEffect(() => {
    let active = true;

    async function init() {
      // 1. Handle Spotify PKCE callback if returning from accounts.spotify.com
      const cb = await handleSpotifyCallback();
      if (!active) return;
      if (cb.handled) {
        if (cb.session) {
          setSpotifySession(cb.session);
          showToast(`Connected Spotify as ${cb.session.profileName}`, 'success');
        } else if (cb.error) {
          showToast(cb.error, 'error');
        }
      }

      // 2. Discover Worker-configured GOOGLE_CLIENT_ID if VITE_GOOGLE_CLIENT_ID isn't baked in
      if (!GOOGLE_CLIENT_ID) {
        api
          .health()
          .then((h) => {
            if (active && h.googleClientId) {
              setGoogleClientId(h.googleClientId);
            }
          })
          .catch(() => {});
      }

      // 3. Restore JamClan JWT session
      const token = getAuthToken();
      if (!token) {
        setLoading(false);
        return;
      }

      try {
        const res = await api.me();
        if (active) setUser(res.user);
      } catch {
        setAuthToken(null);
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    }

    void init();
    return () => {
      active = false;
    };
  }, [showToast]);

  const loginWithGoogle = useCallback(
    async (credential: string, username?: string) => {
      const res = await api.loginWithGoogle(credential, username);
      setAuthToken(res.token);
      setUser(res.user);
      rememberGoogleCredential(credential);
      setAuthModalOpen(false);
      const recovered = Boolean(res.recovered);
      if (recovered) openAccountModal();
      return { recovered };
    },
    [openAccountModal, rememberGoogleCredential]
  );

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.login({ username, password });
    setAuthToken(res.token);
    setUser(res.user);
    setAuthModalOpen(false);
  }, []);

  const register = useCallback(
    async (username: string, displayName: string, password: string) => {
      const res = await api.register({ username, displayName, password });
      setAuthToken(res.token);
      setUser(res.user);
      setAuthModalOpen(false);
    },
    []
  );

  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    // Drop any auth form state left over from the previous session.
    setAuthModalOpen(false);
    setAuthModalMode('login');
    setAuthModalSession((n) => n + 1);
    setAccountModalOpen(false);
    googleReauthRef.current = null;
    disableGoogleAutoSelect();
  }, []);

  const connectSpotify = useCallback(async () => {
    await startSpotifyLogin();
  }, []);

  const disconnectSpotify = useCallback(() => {
    clearSpotifyStorage();
    setSpotifySession(null);
    showToast('Disconnected Spotify account', 'info');
  }, [showToast]);

  // Memoized so consumers only re-render when auth state actually changes.
  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      googleClientId,
      spotifySession,
      authModalOpen,
      authModalMode,
      authModalSession,
      openAuthModal,
      closeAuthModal,
      loginWithGoogle,
      accountModalOpen,
      accountModalSession,
      openAccountModal,
      closeAccountModal,
      getFreshGoogleCredential,
      rememberGoogleCredential,
      login,
      register,
      logout,
      connectSpotify,
      disconnectSpotify,
    }),
    [
      user,
      loading,
      googleClientId,
      spotifySession,
      authModalOpen,
      authModalMode,
      authModalSession,
      openAuthModal,
      closeAuthModal,
      loginWithGoogle,
      accountModalOpen,
      accountModalSession,
      openAccountModal,
      closeAccountModal,
      getFreshGoogleCredential,
      rememberGoogleCredential,
      login,
      register,
      logout,
      connectSpotify,
      disconnectSpotify,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
