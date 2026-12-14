import { useState, type FormEvent } from 'react';
import { Users, X } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../context/ToastContext';

interface CreateGroupModalProps {
  open: boolean;
  fromLeagueId?: string;
  defaultName?: string;
  onClose: () => void;
  onCreated: (groupId: string) => void;
}

export function CreateGroupModal({
  open,
  fromLeagueId,
  defaultName = '',
  onClose,
  onCreated,
}: CreateGroupModalProps) {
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
      const res = await api.createGroup({
        name: name.trim(),
        description: description.trim(),
        fromLeagueId,
      });
      showToast(
        fromLeagueId
          ? `Saved "${res.group.name}" with all league members!`
          : `Created group "${res.group.name}"!`,
        'success'
      );
      setName('');
      setDescription('');
      onCreated(res.group.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-group-title"
    >
      <div className="modal-card glass-panel-strong">
        <div className="modal-header">
          <div className="row-gap">
            <Users size={18} />
            <h2 id="create-group-title" className="modal-title">
              {fromLeagueId ? 'Save Crew as Group' : 'Create a Friend Group'}
            </h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack-md">
          {fromLeagueId && (
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
              All current players in this league will automatically join this group so you can
              spin up new leagues together in one click and track all-time group stats.
            </p>
          )}

          <div className="field-group">
            <label htmlFor="group-name-input" className="field-label">
              Group Name
            </label>
            <input
              id="group-name-input"
              className="neu-input"
              type="text"
              placeholder="e.g. Sunday Vinyl Crew"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
              maxLength={60}
            />
          </div>

          <div className="field-group">
            <label htmlFor="group-desc-input" className="field-label">
              Description (optional)
            </label>
            <textarea
              id="group-desc-input"
              className="neu-textarea"
              placeholder="What keeps your crew spinning tracks together?"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={280}
            />
          </div>

          {error && <div className="error-banner">{error}</div>}

          <button
            type="submit"
            id="create-group-submit-btn"
            className="btn btn-primary"
            disabled={busy}
            style={{ width: '100%' }}
          >
            {busy ? 'Creating...' : fromLeagueId ? 'Save Group' : 'Create Group'}
          </button>
        </form>
      </div>
    </div>
  );
}
