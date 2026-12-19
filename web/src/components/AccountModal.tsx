import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { KeyRound, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../lib/api';
import type { AccountSecurity } from '../lib/types';
import { GoogleButton } from './GoogleButton';
import { Modal } from './Modal';

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/**
 * Account sign-in settings: link Google (needs the current PIN) and set or change the PIN
 * (needs the current PIN or a fresh sign-in with the linked Google account).
 */
export function AccountModal() {
  const {
    user,
    googleClientId,
    accountModalOpen,
    accountModalSession,
    closeAccountModal,
    getFreshGoogleCredential,
    rememberGoogleCredential,
  } = useAuth();
  const { showToast } = useToast();

  const [security, setSecurity] = useState<AccountSecurity | null>(null);
  const [loadError, setLoadError] = useState('');
  const loadSeq = useRef(0);

  const [linkPin, setLinkPin] = useState('');
  const [linkError, setLinkError] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);

  const [googleProof, setGoogleProof] = useState<string | null>(null);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinBusy, setPinBusy] = useState(false);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoadError('');
    try {
      const res = await api.getAccountSecurity();
      if (seq === loadSeq.current) setSecurity(res.security);
    } catch (err) {
      if (seq === loadSeq.current) setLoadError(errorMessage(err, 'Could not load your account.'));
    }
  }, []);

  // Fresh form on every open.
  useEffect(() => {
    if (!accountModalOpen || !user) return;
    setSecurity(null);
    setLinkPin('');
    setLinkError('');
    setLinkBusy(false);
    setGoogleProof(getFreshGoogleCredential());
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setPinError('');
    setPinBusy(false);
    void load();
  }, [accountModalOpen, accountModalSession, user, getFreshGoogleCredential, load]);

  if (!accountModalOpen || !user) return null;

  const handleLinkCredential = async (credential: string) => {
    setLinkError('');
    if (security?.hasPin && !linkPin) {
      setLinkError('Enter your current PIN first, then continue with Google.');
      return;
    }
    setLinkBusy(true);
    try {
      const res = await api.linkGoogle({
        credential,
        currentPin: security?.hasPin ? linkPin : undefined,
      });
      setSecurity(res.security);
      rememberGoogleCredential(credential);
      setGoogleProof(credential);
      setLinkPin('');
      showToast('Google linked. You can now use it to recover this account.', 'success');
    } catch (err) {
      setLinkError(errorMessage(err, 'Could not link Google.'));
    } finally {
      setLinkBusy(false);
    }
  };

  const handleVerifyCredential = (credential: string) => {
    rememberGoogleCredential(credential);
    setGoogleProof(credential);
    setPinError('');
  };

  const proofIsGoogle = Boolean(security?.googleLinked && googleProof);
  const needsCurrentPin = Boolean(security?.hasPin && !proofIsGoogle);
  const canVerifyWithGoogle = Boolean(security?.googleLinked && !googleProof && googleClientId);

  const handlePinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!security) return;
    setPinError('');
    if (!proofIsGoogle && !security.hasPin) {
      setPinError('Continue with Google to verify it’s you first.');
      return;
    }
    if (needsCurrentPin && !currentPin) {
      setPinError('Enter your current PIN or password.');
      return;
    }
    if (newPin.length < 4) {
      setPinError('Your new PIN or password must be at least 4 characters.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinError('The two new PINs don’t match.');
      return;
    }
    setPinBusy(true);
    try {
      const res = await api.setPin({
        newPin,
        ...(proofIsGoogle ? { googleCredential: googleProof ?? '' } : { currentPin }),
      });
      setSecurity(res.security);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      showToast(security.hasPin ? 'PIN updated.' : 'PIN added.', 'success');
    } catch (err) {
      if (err instanceof ApiError && err.details.code === 'REAUTH_REQUIRED') {
        setGoogleProof(null);
      }
      setPinError(errorMessage(err, 'Could not save your PIN.'));
    } finally {
      setPinBusy(false);
    }
  };

  return (
    <Modal open={accountModalOpen} labelledBy="account-modal-title" onClose={closeAccountModal}>
      <div className="modal-header">
        <div className="row-gap">
          <KeyRound size={18} aria-hidden="true" />
          <h2 id="account-modal-title" className="modal-title">
            Sign-in &amp; recovery
          </h2>
        </div>
        <button type="button" className="icon-btn" onClick={closeAccountModal} aria-label="Close modal">
          <X size={16} />
        </button>
      </div>

      {loadError && (
        <div className="error-banner" role="alert">
          {loadError}
        </div>
      )}
      {!security && !loadError && <p className="account-copy">Loading your account…</p>}

      {security && (
        <div className="stack-md">
          <section className="stack-sm" aria-labelledby="account-google-title">
            <h3 id="account-google-title" className="account-section-title">
              Google
            </h3>
            {security.googleLinked ? (
              <div className="info-banner">
                Linked to <strong>{security.googleEmail ?? 'your Google account'}</strong>. If you
                forget your PIN, type <strong>@{user.username}</strong> on the sign-in screen and tap{' '}
                <strong>Continue with Google</strong>.
              </div>
            ) : !googleClientId ? (
              <div className="info-banner">Google Sign-In isn’t set up on this server yet.</div>
            ) : (
              <>
                <p className="account-copy">
                  Link Google so you can get back in if you ever forget your PIN. Only the Google
                  account you link here can recover <strong>@{user.username}</strong>.
                </p>
                {security.hasPin && (
                  <div className="field-group">
                    <label htmlFor="account-link-pin" className="field-label">
                      Current PIN or password
                    </label>
                    <input
                      id="account-link-pin"
                      className="neu-input"
                      type="password"
                      autoComplete="current-password"
                      value={linkPin}
                      onChange={(e) => setLinkPin(e.target.value)}
                      disabled={linkBusy}
                    />
                  </div>
                )}
                <GoogleButton
                  clientId={googleClientId}
                  onCredential={(credential) => void handleLinkCredential(credential)}
                  onError={setLinkError}
                />
                {linkBusy && <p className="account-copy">Linking…</p>}
              </>
            )}
            {linkError && (
              <div className="error-banner" role="alert">
                {linkError}
              </div>
            )}
          </section>

          <div className="auth-divider" aria-hidden="true">
            <span>PIN</span>
          </div>

          <section aria-labelledby="account-pin-title">
            <h3 id="account-pin-title" className="account-section-title">
              {security.hasPin ? 'Change your PIN' : 'Add a PIN'}
            </h3>
            <form className="stack-md" onSubmit={handlePinSubmit} noValidate>
              {proofIsGoogle ? (
                <div className="info-banner">
                  Verified with Google, so you don’t need your old PIN.
                </div>
              ) : needsCurrentPin ? (
                <div className="field-group">
                  <label htmlFor="account-current-pin" className="field-label">
                    Current PIN or password
                  </label>
                  <input
                    id="account-current-pin"
                    className="neu-input"
                    type="password"
                    autoComplete="current-password"
                    value={currentPin}
                    onChange={(e) => setCurrentPin(e.target.value)}
                  />
                </div>
              ) : null}

              {canVerifyWithGoogle && (
                <div className="stack-sm">
                  <p className="account-copy">
                    {security.hasPin
                      ? 'Forgot it? Continue with your linked Google account instead.'
                      : 'Continue with Google to verify it’s you.'}
                  </p>
                  <GoogleButton
                    clientId={googleClientId}
                    onCredential={handleVerifyCredential}
                    onError={setPinError}
                  />
                </div>
              )}

              <div className="field-group">
                <label htmlFor="account-new-pin" className="field-label">
                  New PIN or password (4+ characters)
                </label>
                <input
                  id="account-new-pin"
                  className="neu-input"
                  type="password"
                  autoComplete="new-password"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label htmlFor="account-confirm-pin" className="field-label">
                  Confirm new PIN
                </label>
                <input
                  id="account-confirm-pin"
                  className="neu-input"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                />
              </div>

              {pinError && (
                <div className="error-banner" role="alert">
                  {pinError}
                </div>
              )}

              <button
                type="submit"
                id="account-pin-submit"
                className="btn btn-primary account-submit"
                disabled={pinBusy}
              >
                {pinBusy ? 'Please wait...' : security.hasPin ? 'Save new PIN' : 'Add PIN'}
              </button>
            </form>
          </section>
        </div>
      )}
    </Modal>
  );
}
