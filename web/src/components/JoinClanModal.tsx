import { useState, type FormEvent } from 'react';
import { Ticket, X } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../context/ToastContext';

interface JoinClanModalProps {
  open: boolean;
  onClose: () => void;
  onJoined: (clanId: string) => void;
}

export function JoinClanModal({ open, onClose, onJoined }: JoinClanModalProps) {
  const { showToast } = useToast();
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.joinClan(inviteCode.trim().toUpperCase());
      showToast(
        res.alreadyMember
          ? `Already in "${res.clan.name}"!`
          : `Joined clan "${res.clan.name}"!`,
        'success'
      );
      setInviteCode('');
      onJoined(res.clan.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join clan.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-clan-title"
    >
      <div className="modal-card glass-panel-strong">
        <div className="modal-header">
          <div className="row-gap">
            <Ticket size={18} />
            <h2 id="join-clan-title" className="modal-title">
              Join a Clan
            </h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack-md">
          <div className="field-group">
            <label htmlFor="clan-invite-input" className="field-label">
              Clan Invite Code
            </label>
            <input
              id="clan-invite-input"
              className="neu-input"
              style={{ textTransform: 'uppercase', letterSpacing: '0.12em', fontWeight: 700 }}
              type="text"
              placeholder="CLAN88"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              maxLength={10}
              required
            />
          </div>

          {error && <div className="error-banner">{error}</div>}

          <button
            type="submit"
            id="join-clan-submit-btn"
            className="btn btn-primary"
            disabled={busy}
            style={{ width: '100%' }}
          >
            {busy ? 'Joining...' : 'Join Clan'}
          </button>
        </form>
      </div>
    </div>
  );
}
