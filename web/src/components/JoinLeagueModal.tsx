import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../context/ToastContext';

interface JoinLeagueModalProps {
  open: boolean;
  initialCode?: string;
  onClose: () => void;
  onJoined: (leagueId: string) => void;
}

export function JoinLeagueModal({
  open,
  initialCode = '',
  onClose,
  onJoined,
}: JoinLeagueModalProps) {
  const { showToast } = useToast();
  const [inviteCode, setInviteCode] = useState(initialCode);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialCode) setInviteCode(initialCode.toUpperCase());
  }, [initialCode]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.joinLeague(inviteCode);
      showToast(
        res.alreadyMember
          ? `Already in "${res.league.name}"`
          : `Joined "${res.league.name}"!`,
        'success'
      );
      setInviteCode('');
      onJoined(res.league.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join league.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-league-title"
    >
      <div className="modal-card glass-panel-strong">
        <div className="modal-header">
          <h2 id="join-league-title" className="modal-title">
            Join a League
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack-md">
          <div className="field-group">
            <label htmlFor="join-code-input" className="field-label">
              Invite Code
            </label>
            <input
              id="join-code-input"
              className="neu-input"
              type="text"
              placeholder="e.g. K7M9PQ"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              style={{ letterSpacing: '0.14em', fontWeight: 700, textTransform: 'uppercase' }}
              required
            />
          </div>

          {error && <div className="error-banner">{error}</div>}

          <button
            type="submit"
            id="join-league-submit-btn"
            className="btn btn-primary"
            disabled={busy}
            style={{ width: '100%' }}
          >
            {busy ? 'Joining...' : 'Join League'}
          </button>
        </form>
      </div>
    </div>
  );
}
