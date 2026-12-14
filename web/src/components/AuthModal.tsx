import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { renderGoogleSignInButton } from '../lib/googleAuth';

export function AuthModal() {
  const { authModalOpen, closeAuthModal, googleClientId, loginWithGoogle, login, register } =
    useAuth();
  const { showToast } = useToast();
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authModalOpen || !googleClientId || !googleBtnRef.current) return;
    let cleanup: (() => void) | undefined;
    let active = true;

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
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title">
      <div className="modal-card glass-panel-strong">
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
            <div className="google-signin-slot">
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

        <div className="neu-tabs" style={{ marginBottom: 18 }}>
          <button
            type="button"
            id="auth-tab-login"
            className={`neu-tab ${mode === 'login' ? 'active' : ''}`}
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
            className={`neu-tab ${mode === 'register' ? 'active' : ''}`}
            onClick={() => {
              setMode('register');
              setError('');
            }}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack-md">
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
              placeholder="••••"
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
      </div>
    </div>
  );
}
