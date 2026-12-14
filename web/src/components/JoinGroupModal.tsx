import { useState, type FormEvent } from 'react';
import { Ticket, X } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../context/ToastContext';

interface JoinGroupModalProps {
  open: boolean;
  onClose: () => void;
  onJoined: (groupId: string) => void;
}

export function JoinGroupModal({ open, onClose, onJoined }: JoinGroupModalProps) {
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
      const res = await api.joinGroup(inviteCode.trim().toUpperCase());
      showToast(
        res.alreadyMember
          ? `Already in "${res.group.name}"!`
          : `Joined group "${res.group.name}"!`,
        'success'
      );
      setInviteCode('');
      onJoined(res.group.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join group.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-group-title"
    >
      <div className="modal-card glass-panel-strong">
        <div className="modal-header">
          <div className="row-gap">
            <Ticket size={18} />
            <h2 id="join-group-title" className="modal-title">
              Join a Group
            </h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack-md">
          <div className="field-group">
            <label htmlFor="group-invite-input" className="field-label">
              Group Invite Code
            </label>
            <input
              id="group-invite-input"
              className="neu-input"
              style={{ textTransform: 'uppercase', letterSpacing: '0.12em', fontWeight: 700 }}
              type="text"
              placeholder="CREW88"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              maxLength={10}
              required
            />
          </div>

          {error && <div className="error-banner">{error}</div>}

          <button
            type="submit"
            id="join-group-submit-btn"
            className="btn btn-primary"
            disabled={busy}
            style={{ width: '100%' }}
          >
            {busy ? 'Joining...' : 'Join Group'}
          </button>
        </form>
      </div>
    </div>
  );
}
