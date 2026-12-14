import { useEffect, useState, type FormEvent } from 'react';
import { ListMusic, Plus, Trash2, Users, X } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import type { ClanListItem } from '../lib/types';
import { LeagueRulesFields, type LeagueRulesDraft } from './LeagueRulesFields';

interface CreateLeagueModalProps {
  open: boolean;
  clans?: ClanListItem[];
  defaultClanId?: string | null;
  onClose: () => void;
  onCreated: (leagueId: string) => void;
}

interface DraftRoundInput {
  prompt: string;
  description: string;
}

const DEFAULT_RULES: LeagueRulesDraft = {
  songsPerRound: 1,
  pointsPerRound: 10,
  maxPointsPerSong: 5,
  downvotesPerRound: 1,
  maxDownvotesPerSong: 1,
  requireAllDownvotes: false,
  deadlineMode: 'steady',
  submissionDurationHours: 72,
  votingDurationHours: 96,
  breakBetweenRoundsHours: 0,
  firstRoundStartsAt: '',
};

function createBlankRound(): DraftRoundInput {
  return { prompt: '', description: '' };
}

function toIsoOrNull(localDateTime: string | undefined): string | null {
  const trimmed = (localDateTime ?? '').trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function CreateLeagueModal({
  open,
  clans = [],
  defaultClanId = null,
  onClose,
  onCreated,
}: CreateLeagueModalProps) {
  const { showToast } = useToast();
  const { spotifySession, connectSpotify } = useAuth();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [clanId, setClanId] = useState(defaultClanId ?? '');
  const [rulesDraft, setRulesDraft] = useState<LeagueRulesDraft>(DEFAULT_RULES);
  const [rounds, setRounds] = useState<DraftRoundInput[]>([createBlankRound()]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setClanId(defaultClanId ?? '');
    }
  }, [open, defaultClanId]);

  if (!open) return null;

  const updateRound = (idx: number, patch: Partial<DraftRoundInput>) => {
    setRounds((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const addRound = () => {
    if (rounds.length >= 25) return;
    setRounds((prev) => [...prev, createBlankRound()]);
  };

  const removeRound = (idx: number) => {
    if (rounds.length <= 1) return;
    setRounds((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!spotifySession) {
      setError('Connect Spotify to create a league.');
      return;
    }

    const cleanedRounds = rounds.map((r) => ({
      prompt: r.prompt.trim().slice(0, 120),
      description: r.description.trim().slice(0, 400),
    }));

    if (cleanedRounds.some((r) => r.prompt.length < 2)) {
      setError('Enter a theme (at least 2 characters) for every round.');
      return;
    }

    setBusy(true);
    try {
      const res = await api.createLeague({
        name,
        description,
        clanId: clanId || null,
        songsPerRound: rulesDraft.songsPerRound,
        pointsPerRound: rulesDraft.pointsPerRound,
        maxPointsPerSong: Math.min(rulesDraft.maxPointsPerSong, rulesDraft.pointsPerRound),
        downvotesPerRound: rulesDraft.downvotesPerRound,
        maxDownvotesPerSong:
          rulesDraft.downvotesPerRound > 0
            ? Math.min(rulesDraft.maxDownvotesPerSong, rulesDraft.downvotesPerRound)
            : 1,
        requireAllDownvotes: rulesDraft.downvotesPerRound > 0 && rulesDraft.requireAllDownvotes,
        deadlineMode: rulesDraft.deadlineMode,
        submissionDurationHours: rulesDraft.submissionDurationHours,
        votingDurationHours: rulesDraft.votingDurationHours,
        breakBetweenRoundsHours: rulesDraft.breakBetweenRoundsHours,
        firstRoundStartsAt: toIsoOrNull(rulesDraft.firstRoundStartsAt),
        rounds: cleanedRounds,
      });
      showToast(`Created "${res.league.name}"!`, 'success');
      setName('');
      setDescription('');
      setClanId(defaultClanId ?? '');
      setRulesDraft(DEFAULT_RULES);
      setRounds([createBlankRound()]);
      onCreated(res.league.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create league.');
    } finally {
      setBusy(false);
    }
  };

  const selectedClan = clans.find((c) => c.id === clanId);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-league-title"
    >
      <div className="modal-card modal-card-wide glass-panel-strong">
        <div className="modal-header">
          <h2 id="create-league-title" className="modal-title">
            Start a New League
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>

        {!spotifySession ? (
          <div className="stack-md" id="create-league-spotify-gate">
            <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '0.92rem' }}>
              As host, connect your Spotify account first. JamClan uses it to publish each
              round&apos;s shared playlist. You only need to do this once.
            </p>
            <button
              type="button"
              id="create-league-connect-spotify-btn"
              className="btn btn-spotify"
              style={{ width: '100%' }}
              onClick={() =>
                void connectSpotify().catch((err) =>
                  setError(err instanceof Error ? err.message : 'Failed to start Spotify login.'),
                )
              }
            >
              <ListMusic size={15} />
              Connect Spotify to Continue
            </button>
            {error && <div className="error-banner">{error}</div>}
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="stack-md">
          {clans.length > 0 && (
            <div className="field-group">
              <label htmlFor="league-clan-select" className="field-label">
                <span className="row-gap" style={{ gap: 6 }}>
                  <Users size={13} />
                  Clan (optional)
                </span>
              </label>
              <select
                id="league-clan-select"
                className="neu-select"
                value={clanId}
                onChange={(e) => setClanId(e.target.value)}
              >
                <option value="">Standalone League (invite friends manually)</option>
                {clans.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.memberCount} {c.memberCount === 1 ? 'player' : 'players'})
                  </option>
                ))}
              </select>
              {selectedClan && (
                <span style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>
                  Automatically adds all {selectedClan.memberCount} members of{' '}
                  <strong>{selectedClan.name}</strong> and records stats to clan history.
                </span>
              )}
            </div>
          )}

          <div className="field-group">
            <label htmlFor="league-name-input" className="field-label">
              League Name
            </label>
            <input
              id="league-name-input"
              className="neu-input"
              type="text"
              placeholder="Enter league name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
            />
          </div>

          <div className="field-group">
            <label htmlFor="league-desc-input" className="field-label">
              House Notes (optional)
            </label>
            <textarea
              id="league-desc-input"
              className="neu-textarea"
              placeholder="Optional league notes or house rules"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <LeagueRulesFields
            idPrefix="create-league"
            value={rulesDraft}
            onChange={setRulesDraft}
            showKickoffPicker
          />

          <div className="stack-sm">
            <div className="row-between">
              <span className="field-label">Round Themes ({rounds.length})</span>
              <button
                type="button"
                id="add-round-draft-btn"
                className="btn btn-neu btn-sm"
                onClick={addRound}
                disabled={rounds.length >= 25}
              >
                <Plus size={14} />
                Add Round
              </button>
            </div>
            <p style={{ margin: 0, fontSize: '0.79rem', color: 'var(--ink-secondary)' }}>
              Write your own round themes. Round 1 opens for submissions right away; additional
              rounds are queued as drafts.
            </p>

            <div className="stack-sm">
              {rounds.map((r, idx) => (
                <div key={idx} className="neu-inset round-draft-card">
                  <div className="row-between">
                    <span className="field-label" style={{ color: 'var(--ink-primary)' }}>
                      Round {idx + 1}
                    </span>
                    {rounds.length > 1 && (
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 28, height: 28 }}
                        onClick={() => removeRound(idx)}
                        aria-label={`Remove Round ${idx + 1}`}
                        title={`Remove Round ${idx + 1}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                  <input
                    id={`create-round-prompt-${idx}`}
                    className="neu-input"
                    type="text"
                    placeholder={`Enter theme for Round ${idx + 1}`}
                    value={r.prompt}
                    onChange={(e) => updateRound(idx, { prompt: e.target.value })}
                    required
                    minLength={2}
                    maxLength={120}
                  />
                  <input
                    id={`create-round-desc-${idx}`}
                    className="neu-input"
                    type="text"
                    placeholder="Subtitle (optional)"
                    value={r.description}
                    onChange={(e) => updateRound(idx, { description: e.target.value })}
                    maxLength={400}
                  />
                </div>
              ))}
            </div>
          </div>

          {error && <div className="error-banner">{error}</div>}

          <button
            type="submit"
            id="create-league-submit-btn"
            className="btn btn-primary"
            disabled={busy}
            style={{ width: '100%' }}
          >
            {busy ? 'Creating...' : 'Create League'}
          </button>
        </form>
        )}
      </div>
    </div>
  );
}
