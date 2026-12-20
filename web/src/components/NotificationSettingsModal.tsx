import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, Send, Share, X } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import {
  enablePush,
  getCurrentSubscription,
  getPushSupport,
  subscriptionToJson,
} from '../lib/push';
import type { NotificationSettingKey, NotificationState } from '../lib/types';
import { Modal } from './Modal';

interface NotificationSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

const OPTIONS: Array<{ key: NotificationSettingKey; title: string; subtitle: string }> = [
  {
    key: 'clanLeagueStarted',
    title: 'League starting for a clan',
    subtitle: 'A clan you belong to starts a new league.',
  },
  {
    key: 'submissionsOpen',
    title: 'Submissions open',
    subtitle: 'A round opens for song picks.',
  },
  {
    key: 'votingOpen',
    title: 'Voting open',
    subtitle: 'A round moves to voting.',
  },
  {
    key: 'voting24h',
    title: 'Voting deadline: 24 hours left',
    subtitle: 'Only if you haven’t voted yet.',
  },
  {
    key: 'voting1h',
    title: 'Voting deadline: 1 hour left',
    subtitle: 'Only if you haven’t voted yet.',
  },
  {
    key: 'roundConcluded',
    title: 'Round conclusion',
    subtitle: 'Results are in for a round.',
  },
  {
    key: 'leagueConcluded',
    title: 'League conclusion',
    subtitle: 'A league wraps up with final standings.',
  },
];

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/** Per-event push toggles plus enabling/disabling push on this device (iOS needs Home Screen). */
export function NotificationSettingsModal({ open, onClose }: NotificationSettingsModalProps) {
  const { showToast } = useToast();
  const [state, setState] = useState<NotificationState | null>(null);
  const [loadError, setLoadError] = useState('');
  const [deviceOn, setDeviceOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const loadSeq = useRef(0);
  const support = getPushSupport();

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoadError('');
    try {
      const [next, sub] = await Promise.all([
        api.getNotificationState(),
        getCurrentSubscription().catch(() => null),
      ]);
      if (seq !== loadSeq.current) return;
      setState(next);
      setDeviceOn(Boolean(sub) && Notification.permission === 'granted');
    } catch (err) {
      if (seq === loadSeq.current) {
        setLoadError(errorMessage(err, 'Could not load notification settings.'));
      }
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setState(null);
    void load();
  }, [open, load]);

  const toggle = async (key: NotificationSettingKey, value: boolean) => {
    if (!state) return;
    const previous = state;
    setState({ ...state, settings: { ...state.settings, [key]: value } });
    try {
      setState(await api.updateNotificationSettings({ [key]: value }));
    } catch (err) {
      setState(previous);
      showToast(errorMessage(err, 'Could not save that setting.'), 'error');
    }
  };

  // Called straight from the click handler so iOS treats the permission prompt as user-initiated.
  const handleEnable = async () => {
    if (!state?.vapidPublicKey || busy) return;
    setBusy(true);
    try {
      const sub = await enablePush(state.vapidPublicKey);
      setState(await api.subscribePush(subscriptionToJson(sub)));
      setDeviceOn(true);
      showToast('Notifications are on for this device.', 'success');
    } catch (err) {
      showToast(errorMessage(err, 'Could not turn on notifications.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const sub = await getCurrentSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        setState(await api.unsubscribePush(endpoint));
      }
      setDeviceOn(false);
      showToast('Notifications are off for this device.', 'success');
    } catch (err) {
      showToast(errorMessage(err, 'Could not turn off notifications.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api.sendTestPush();
      showToast('Test notification sent.', 'success');
    } catch (err) {
      showToast(errorMessage(err, 'Could not send a test notification.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const blocked = support === 'supported' && Notification.permission === 'denied';

  return (
    <Modal open={open} labelledBy="notif-modal-title" onClose={onClose}>
      <div className="modal-header">
        <div className="row-gap">
          <Bell size={18} aria-hidden="true" />
          <h2 id="notif-modal-title" className="modal-title">
            Notifications
          </h2>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close modal">
          <X size={16} />
        </button>
      </div>

      {loadError && (
        <div className="error-banner" role="alert">
          {loadError}
        </div>
      )}
      {!state && !loadError && <p className="account-copy">Loading your settings…</p>}

      {state && (
        <div className="stack-md">
          <section className="stack-sm" aria-labelledby="notif-device-title">
            <h3 id="notif-device-title" className="account-section-title">
              This device
            </h3>

            {!state.pushConfigured ? (
              <div className="info-banner">
                Push notifications aren’t switched on for JamClan yet. Your choices below are saved
                and will apply once they are.
              </div>
            ) : support === 'needs-install' ? (
              <div className="info-banner" id="notif-install-hint">
                <strong>Install JamClan first.</strong> On iPhone and iPad, notifications only work
                from the Home Screen. Tap <Share size={13} aria-hidden="true" className="inline-icon" />{' '}
                Share in Safari, choose <strong>Add to Home Screen</strong>, open JamClan from
                there, then come back to this screen to turn notifications on.
              </div>
            ) : support === 'unsupported' ? (
              <div className="info-banner">
                This browser can’t receive push notifications. Try Chrome, Edge, Firefox, or Safari
                with JamClan added to your Home Screen.
              </div>
            ) : blocked ? (
              <div className="info-banner">
                Notifications are blocked for JamClan. Allow them in your browser or device
                settings, then reopen this screen.
              </div>
            ) : deviceOn ? (
              <>
                <p className="account-copy">Notifications are on for this device.</p>
                <div className="row-gap">
                  <button
                    type="button"
                    id="notif-test-btn"
                    className="btn btn-neu btn-sm"
                    onClick={() => void handleTest()}
                    disabled={busy}
                  >
                    <Send size={14} aria-hidden="true" />
                    Send a test
                  </button>
                  <button
                    type="button"
                    id="notif-disable-btn"
                    className="btn btn-danger-ghost btn-sm"
                    onClick={() => void handleDisable()}
                    disabled={busy}
                  >
                    <BellOff size={14} aria-hidden="true" />
                    Turn off
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="account-copy">
                  Get alerts on this device for the events you pick below.
                </p>
                <div>
                  <button
                    type="button"
                    id="notif-enable-btn"
                    className="btn btn-primary"
                    onClick={() => void handleEnable()}
                    disabled={busy}
                  >
                    <Bell size={16} aria-hidden="true" />
                    {busy ? 'Please wait...' : 'Turn on notifications'}
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="stack-sm" aria-labelledby="notif-events-title">
            <h3 id="notif-events-title" className="account-section-title">
              Notify me when
            </h3>
            {OPTIONS.map((opt) => (
              <label key={opt.key} htmlFor={`notif-${opt.key}`} className="toggle-row">
                <input
                  id={`notif-${opt.key}`}
                  type="checkbox"
                  className="toggle-checkbox"
                  checked={state.settings[opt.key]}
                  onChange={(e) => void toggle(opt.key, e.target.checked)}
                />
                <span className="toggle-copy">
                  <span className="toggle-title">{opt.title}</span>
                  <span className="toggle-subtitle">{opt.subtitle}</span>
                </span>
              </label>
            ))}
          </section>
        </div>
      )}
    </Modal>
  );
}
