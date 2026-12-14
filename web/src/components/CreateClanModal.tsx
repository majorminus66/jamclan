import { useState, type FormEvent } from 'react';
import { Users, X } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../context/ToastContext';

interface CreateClanModalProps {
  open: boolean;
  fromLeagueId?: string;
  defaultName?: string;
  onClose: () => void;
  onCreated: (clanId: string) => void;
}

export function CreateClanModal({
  open,
  fromLeagueId,
  defaultName = '',
  onClose,
  onCreated,
}: CreateClanModalProps) {
  const { showToast } = useToast();
  const [name, setName] = useState(defaultName);
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.createClan({
        name: name.trim(),
        description: description.trim(),
        fromLeagueId,
      });
      showToast(
        fromLeagueId
          ? `Saved "${res.clan.name}" with all league members!`
          : `Created clan "${res.clan.name}"!`,
        'success'
      );
      setName('');
      setDescription('');
      onCreated(res.clan.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create clan.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-clan-title"
    >
      <div className="modal-card glass-panel-strong">
        <div className="modal-header">
          <div className="row-gap">
            <Users size={18} />
            <h2 id="create-clan-title" className="modal-title">
              {fromLeagueId ? 'Save League as Clan' : 'Create a Clan'}
            </h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack-md">
          {fromLeagueId && (
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
              All current players in this league will automatically join this clan so you can
              spin up new leagues together in one click and track all-time clan stats.
            </p>
          )}

          <div className="field-group">
            <label htmlFor="clan-name-input" className="field-label">
              Clan Name
            </label>
            <input
              id="clan-name-input"
              className="neu-input"
              type="text"
              placeholder="e.g. Sunday Vinyl Clan"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
              maxLength={60}
            />
          </div>

          <div className="field-group">
            <label htmlFor="clan-desc-input" className="field-label">
              Description (optional)
            </label>
            <textarea
              id="clan-desc-input"
              className="neu-textarea"
              placeholder="What keeps your clan spinning tracks together?"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={280}
            />
          </div>

          {error && <div className="error-banner">{error}</div>}

          <button
            type="submit"
            id="create-clan-submit-btn"
            className="btn btn-primary"
            disabled={busy}
            style={{ width: '100%' }}
          >
            {busy ? 'Creating...' : fromLeagueId ? 'Save Clan' : 'Create Clan'}
          </button>
        </form>
      </div>
    </div>
  );
}
