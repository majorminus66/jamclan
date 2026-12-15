import { useEffect, useState, type FormEvent } from 'react';
import { Ticket, X } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { normalizeInviteCodeInput } from '../lib/config';
import { Modal } from './Modal';

export interface JoinCodeModalProps {
  open: boolean;
  initialCode?: string;
  mode?: 'any' | 'clan';
  onClose: () => void;
  onJoinedLeague: (leagueId: string) => void;
  onJoinedClan: (clanId: string) => void;
}

export function JoinCodeModal({
  open,
  initialCode = '',
  mode = 'any',
  onClose,
  onJoinedLeague,
  onJoinedClan,
}: JoinCodeModalProps) {
  const { showToast } = useToast();
  const [inviteCode, setInviteCode] = useState(
    initialCode ? normalizeInviteCodeInput(initialCode) : ''
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setError('');
      setInviteCode(initialCode ? normalizeInviteCodeInput(initialCode) : '');
    }
  }, [open, initialCode]);

  if (!open) return null;

  const handleCodeChange = (raw: string) => {
    setError('');
    if (/[?&#]join=/i.test(raw)) {
      setInviteCode(normalizeInviteCodeInput(raw));
    } else {
      setInviteCode(raw.toUpperCase());
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const normalized = normalizeInviteCodeInput(inviteCode);
    if (!normalized) {
      setError('Enter an invite code to join.');
      return;
    }

    setBusy(true);
    try {
      const res = await api.joinByInviteCode(normalized, mode === 'clan' ? 'clan' : 'league');
      if (res.type === 'league') {
        showToast(
          res.alreadyMember
            ? `Already in "${res.league.name}"`
            : `Joined "${res.league.name}"!`,
          'success'
        );
        setInviteCode('');
        onJoinedLeague(res.league.id);
      } else {
        showToast(
          res.alreadyMember
            ? `Already in clan "${res.clan.name}"!`
            : `Joined clan "${res.clan.name}"!`,
          'success'
        );
        setInviteCode('');
        onJoinedClan(res.clan.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join with that invite code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} labelledBy="join-code-title">
      <div className="modal-header">
        <div className="row-gap">
          <Ticket size={18} />
          <h2 id="join-code-title" className="modal-title">
            {mode === 'clan' ? 'Join a Clan' : 'Join with Invite Code'}
          </h2>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close modal">
          <X size={16} />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="stack-md">
        <div className="field-group">
          <label htmlFor="join-code-input" className="field-label">
            {mode === 'clan' ? 'Clan Invite Code' : 'Invite Code'}
          </label>
          <input
            id="join-code-input"
            className="neu-input"
            type="text"
            placeholder={mode === 'clan' ? 'e.g. L5T7P9' : 'e.g. K7M9PQ'}
            value={inviteCode}
            onChange={(e) => handleCodeChange(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="characters"
            spellCheck={false}
            style={{ letterSpacing: '0.14em', fontWeight: 700, textTransform: 'uppercase' }}
            required
          />
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
            {mode === 'clan'
              ? 'Enter a clan invite code or link — league codes work here too.'
              : 'Works for both league and clan invite codes or invite links.'}
          </p>
        </div>

        {error && <div className="error-banner">{error}</div>}

        <button
          type="submit"
          id="join-code-submit-btn"
          className="btn btn-primary"
          disabled={busy}
          style={{ width: '100%' }}
        >
          {busy ? 'Joining...' : mode === 'clan' ? 'Join Clan' : 'Join'}
        </button>
      </form>
    </Modal>
  );
}
