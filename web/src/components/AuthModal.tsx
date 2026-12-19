import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { renderGoogleSignInButton } from '../lib/googleAuth';
import { Modal } from './Modal';

export function AuthModal() {
  const {
    user,
    authModalOpen,
    authModalMode,
    authModalSession,
    closeAuthModal,
    googleClientId,
    loginWithGoogle,
    login,
    register,
  } = useAuth();
  const { showToast } = useToast();
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  // PIN sign-in throttling feedback (the Worker enforces the actual lockout).
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [lockedUsername, setLockedUsername] = useState('');
  const googleSlotRef = useRef<HTMLDivElement | null>(null);
  // Read by the Google callback, which is registered once per modal open.
  const usernameRef = useRef('');
  const modeRef = useRef<'login' | 'register'>('login');
  usernameRef.current = username;
  modeRef.current = mode;

  const resetForm = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setUsername('');
    setDisplayName('');
    setPassword('');
    setError('');
    setBusy(false);
    setFailedAttempts(0);
    setLockedUntil(null);
    setLockedUsername('');
  };

  // Start every open from a clean form on the requested tab, and wipe the fields
  // when the modal closes or the signed-in user changes (e.g. logout).
  useEffect(() => {
    resetForm(authModalMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authModalOpen, authModalSession, authModalMode, user?.id]);

  useEffect(() => {
    if (!authModalOpen || !googleClientId || !googleBtnRef.current) return;
    let cleanup: (() => void) | undefined;
    let active = true;
    setGoogleReady(false);

    void renderGoogleSignInButton({
      container: googleBtnRef.current,
      clientId: googleClientId,
      onCredential: async (credential) => {
        if (!active) return;
        setError('');
        setBusy(true);
        try {
          // A username typed on the Sign In tab makes this a recovery of that account.
          const typed = modeRef.current === 'login' ? usernameRef.current.trim() : '';
          const { recovered } = await loginWithGoogle(credential, typed || undefined);
          showToast(
            recovered ? 'You’re back in! Set a new PIN below.' : 'Signed in with Google!',
            'success'
          );
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
        } finally {
          if (active) setBusy(false);
        }
      },
      onError: (msg) => {
        if (active) setError(msg);
      },
    }).then((fn) => {
      if (active) setGoogleReady(true);
      if (!active) {
        fn();
      } else {
        cleanup = fn;
      }
    });

    return () => {
      active = false;
      cleanup?.();
    };
  }, [authModalOpen, googleClientId, loginWithGoogle, showToast]);

  // Re-enable the form once the lockout expires.
  useEffect(() => {
    if (lockedUntil === null) return;
    const ms = lockedUntil - Date.now();
    if (ms <= 0) {
      setLockedUntil(null);
      return;
    }
    // setTimeout overflows past ~24.8 days; lockouts are at most 24 hours.
    const id = window.setTimeout(() => setLockedUntil(null), ms);
    return () => window.clearTimeout(id);
  }, [lockedUntil]);

  const suggestGoogle = mode === 'login' && (failedAttempts >= 2 || lockedUntil !== null);

  // Draw attention to the Google button as soon as we start suggesting it.
  useEffect(() => {
    if (suggestGoogle && googleClientId) {
      googleSlotRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [suggestGoogle, googleClientId]);

  if (!authModalOpen) return null;

  const isLocked =
    mode === 'login' &&
    lockedUntil !== null &&
    username.trim().toLowerCase() === lockedUsername;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim()) {
      setError('Enter your username.');
      return;
    }
    if (mode === 'register' && !displayName.trim()) {
      setError('Enter a display name your friends will see.');
      return;
    }
    if (password.length < 4) {
      setError(
        password.length === 0
          ? 'Enter your PIN or password.'
          : 'Your PIN or password must be at least 4 characters.'
      );
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(username, password);
        showToast('Welcome back!', 'success');
      } else {
        await register(username, displayName, password);
        showToast('Account created — welcome to JamClan!', 'success');
      }
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
      if (mode === 'login' && err instanceof ApiError) {
        if (err.status === 429) {
          const until = Date.parse(String(err.details.lockedUntil ?? ''));
          setLockedUntil(Number.isFinite(until) ? until : Date.now() + 60 * 60 * 1000);
          setLockedUsername(username.trim().toLowerCase());
          setFailedAttempts((n) => Math.max(n, 5));
        } else if (err.status === 401) {
          const serverCount = Number(err.details.failedAttempts);
          setFailedAttempts((n) => (Number.isFinite(serverCount) ? serverCount : n + 1));
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={authModalOpen} labelledBy="auth-modal-title" onClose={closeAuthModal}>
        <div className="modal-header">
          <h2 id="auth-modal-title" className="modal-title">
            {mode === 'login' ? 'Sign In to JamClan' : 'Create Your Player Profile'}
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={closeAuthModal}
            aria-label="Close modal"
          >
            <X size={16} />
          </button>
        </div>

        <div className="stack-md" style={{ marginBottom: 18 }}>
          {googleClientId ? (
            <div
              ref={googleSlotRef}
              className={
                suggestGoogle ? 'google-signin-slot google-signin-slot--suggested' : 'google-signin-slot'
              }
              aria-busy={!googleReady}
            >
              {!googleReady && (
                <div className="google-signin-placeholder" aria-hidden="true">
                  Loading Google Sign-In…
                </div>
              )}
              <div
                ref={googleBtnRef}
                id="google-signin-btn-container"
                className="google-signin-mount"
              />
            </div>
          ) : (
            <div className="info-banner" style={{ fontSize: '0.84rem' }}>
              <strong>Google Sign-In ready to enable:</strong> add a free Google OAuth Web Client
              ID (<code>GOOGLE_CLIENT_ID</code>) allowing{' '}
              <code>https://majorminus66.github.io</code> and <code>http://127.0.0.1:5173</code>.
            </div>
          )}

          <div className="auth-divider">
            <span>or continue with username &amp; PIN</span>
          </div>
        </div>

        {/* Keyed on the mode so the tab buttons remount on switch: no hover / focus /
            transition state from the previously selected tab can linger. */}
        <div
          key={mode}
          className="neu-tabs auth-tabs"
          role="tablist"
          aria-label="Sign in or create an account"
          style={{ marginBottom: 18 }}
        >
          <button
            type="button"
            id="auth-tab-login"
            role="tab"
            aria-selected={mode === 'login'}
            className={mode === 'login' ? 'neu-tab active' : 'neu-tab'}
            onClick={() => {
              setMode('login');
              setError('');
            }}
          >
            Sign In
          </button>
          <button
            type="button"
            id="auth-tab-register"
            role="tab"
            aria-selected={mode === 'register'}
            className={mode === 'register' ? 'neu-tab active' : 'neu-tab'}
            onClick={() => {
              setMode('register');
              setError('');
            }}
          >
            Create Account
          </button>
        </div>

        <form
          key={authModalSession}
          onSubmit={handleSubmit}
          className="stack-md"
          // Inline validation messages instead of the browser's
          // "Please fill out this field." bubbles.
          noValidate
        >
          <div className="field-group">
            <label htmlFor="auth-username" className="field-label">
              Username
            </label>
            <input
              id="auth-username"
              className="neu-input"
              type="text"
              autoComplete="username"
              placeholder="e.g. maya"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>

          {mode === 'register' && (
            <div className="field-group">
              <label htmlFor="auth-displayname" className="field-label">
                Display Name (shown to friends)
              </label>
              <input
                id="auth-displayname"
                className="neu-input"
                type="text"
                placeholder="e.g. Maya Lin"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
            </div>
          )}

          <div className="field-group">
            <label htmlFor="auth-password" className="field-label">
              PIN or Password (4+ characters)
            </label>
            <input
              id="auth-password"
              className="neu-input"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder="At least 4 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={4}
            />
          </div>

          {error && (
            <div className="error-banner" role="alert">
              {error}
            </div>
          )}

          {suggestGoogle && (
            <div className="info-banner" style={{ fontSize: '0.84rem' }}>
              {googleClientId ? (
                <>
                  <strong>Forgot your PIN?</strong> Keep your username above and tap{' '}
                  <strong>Continue with Google</strong>. This works if you linked Google to your
                  account from the profile menu.
                </>
              ) : (
                <>
                  <strong>Can&apos;t remember your PIN?</strong> Too many wrong guesses will lock
                  this username for a while, so double-check it before trying again.
                </>
              )}
            </div>
          )}

          <button
            type="submit"
            id="auth-submit-btn"
            className="btn btn-primary"
            disabled={busy || isLocked}
            style={{ width: '100%' }}
          >
            {busy
              ? 'Please wait...'
              : isLocked
                ? 'Sign-in locked'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create Account'}
          </button>
        </form>
    </Modal>
  );
}
