import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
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

  const resetForm = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setUsername('');
    setDisplayName('');
    setPassword('');
    setError('');
    setBusy(false);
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
          await loginWithGoogle(credential);
          showToast('Signed in with Google!', 'success');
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

  if (!authModalOpen) return null;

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
            <div className="google-signin-slot" aria-busy={!googleReady}>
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

          {error && <div className="error-banner">{error}</div>}

          <button
            type="submit"
            id="auth-submit-btn"
            className="btn btn-primary"
            disabled={busy}
            style={{ width: '100%' }}
          >
            {busy ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>
    </Modal>
  );
}
