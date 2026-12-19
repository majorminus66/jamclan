import { useEffect, useRef, useState, type FormEvent } from 'react';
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

  // Seed the field only when the modal opens (or a new pre-filled code arrives while it
  // is open). Parent re-renders, URL clean-up, or clearing `initialCode` afterwards must
  // never wipe what's in the box before the user presses Join.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (!open) {
      wasOpen.current = false;
      return;
    }
    const seed = initialCode ? normalizeInviteCodeInput(initialCode) : '';
    if (!wasOpen.current) {
      wasOpen.current = true;
      setError('');
      setInviteCode(seed);
    } else if (seed) {
      setInviteCode(seed);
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
    if (busy) return;
    setError('');
    // Fall back to the pre-filled code if the field state hasn't caught up yet.
    const normalized =
      normalizeInviteCodeInput(inviteCode) || normalizeInviteCodeInput(initialCode);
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
        onJoinedLeague(res.league.id);
      } else {
        showToast(
          res.alreadyMember
            ? `Already in clan "${res.clan.name}"!`
            : `Joined clan "${res.clan.name}"!`,
          'success'
        );
        onJoinedClan(res.clan.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join with that invite code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} labelledBy="join-code-title" onClose={onClose}>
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

      <form onSubmit={handleSubmit} className="stack-md" noValidate>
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
