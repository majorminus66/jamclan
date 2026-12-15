import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Copy,
  Plus,
  Settings,
  Trophy,
  Users,
} from 'lucide-react';
import { AvatarChip } from '../components/AvatarChip';
import { CreateClanModal } from '../components/CreateClanModal';
import { Leaderboard } from '../components/Leaderboard';
import { LeagueRulesFields, type LeagueRulesDraft } from '../components/LeagueRulesFields';
import { RelationshipsPanel } from '../components/RelationshipsPanel';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { buildInviteLink } from '../lib/config';
import {
  deadlineModeLabel,
  formatDeadline,
  formatDurationWindow,
  formatTimeRemaining,
  phaseLabel,
} from '../lib/format';
import type { LeagueDetailPayload } from '../lib/types';

type LeagueTab = 'current' | 'rounds' | 'leaderboard' | 'settings';

const INITIAL_RULES_DRAFT: LeagueRulesDraft = {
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
  scheduleApplyScope: 'upcoming',
};

function toIsoOrNull(localDateTime: string): string | null {
  const trimmed = localDateTime.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function LeaguePage() {
  const { leagueId = '' } = useParams();
  const navigate = useNavigate();
  const { user, openAuthModal } = useAuth();
  const { showToast } = useToast();

  const [data, setData] = useState<LeagueDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<LeagueTab>('current');
  const [saveClanOpen, setSaveClanOpen] = useState(false);

  // New round form
  const [prompt, setPrompt] = useState('');
  const [roundDesc, setRoundDesc] = useState('');
  const [customSubDeadline, setCustomSubDeadline] = useState('');
  const [customVoteDeadline, setCustomVoteDeadline] = useState('');
  const [creatingRound, setCreatingRound] = useState(false);
  const [openingDraftId, setOpeningDraftId] = useState<string | null>(null);

  // League settings form
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editRules, setEditRules] = useState<LeagueRulesDraft>(INITIAL_RULES_DRAFT);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadLeague = useCallback(async () => {
    if (!user || !leagueId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await api.getLeague(leagueId);
      setData(res);
      setEditName(res.league.name);
      setEditDesc(res.league.description);
      setEditRules({
        songsPerRound: res.league.rules.songsPerRound,
        pointsPerRound: res.league.rules.pointsPerRound,
        maxPointsPerSong: res.league.rules.maxPointsPerSong,
        downvotesPerRound: res.league.rules.downvotesPerRound,
        maxDownvotesPerSong: res.league.rules.maxDownvotesPerSong,
        requireAllDownvotes: res.league.rules.requireAllDownvotes,
        deadlineMode: res.league.deadlines.mode,
        submissionDurationHours: res.league.deadlines.submissionDurationHours,
        votingDurationHours: res.league.deadlines.votingDurationHours,
        breakBetweenRoundsHours: res.league.deadlines.breakBetweenRoundsHours,
        scheduleApplyScope: 'upcoming',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load league.');
    } finally {
      setLoading(false);
    }
  }, [leagueId, user]);

  useEffect(() => {
    void loadLeague();
  }, [loadLeague]);

  const copyInvite = async () => {
    if (!data) return;
    const link = buildInviteLink(data.league.inviteCode);
    await navigator.clipboard.writeText(link).catch(() => {});
    showToast(`Copied invite link (code: ${data.league.inviteCode})`, 'success');
  };

  const handleOpenQueuedRound = async (roundId: string, roundNumber: number) => {
    if (!data) return;
    setOpeningDraftId(roundId);
    try {
      await api.updateRound(roundId, { status: 'SUBMITTING' });
      showToast(`Round ${roundNumber} opened for submissions!`, 'success');
      navigate(`/league/${data.league.id}/round/${roundId}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not open round.', 'error');
    } finally {
      setOpeningDraftId(null);
    }
  };

  const handleCreateRound = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setCreatingRound(true);
    try {
      const res = await api.createRound(data.league.id, {
        prompt,
        description: roundDesc,
        submissionDeadline: toIsoOrNull(customSubDeadline),
        votingDeadline: toIsoOrNull(customVoteDeadline),
        status: 'SUBMITTING',
      });
      setPrompt('');
      setRoundDesc('');
      setCustomSubDeadline('');
      setCustomVoteDeadline('');
      showToast(`Round ${res.round.roundNumber} opened for submissions!`, 'success');
      navigate(`/league/${data.league.id}/round/${res.round.id}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create round.', 'error');
    } finally {
      setCreatingRound(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSavingSettings(true);
    try {
      await api.updateLeague(data.league.id, {
        name: editName,
        description: editDesc,
        songsPerRound: editRules.songsPerRound,
        pointsPerRound: editRules.pointsPerRound,
        maxPointsPerSong: Math.min(editRules.maxPointsPerSong, editRules.pointsPerRound),
        downvotesPerRound: editRules.downvotesPerRound,
        maxDownvotesPerSong:
          editRules.downvotesPerRound > 0
            ? Math.min(editRules.maxDownvotesPerSong, editRules.downvotesPerRound)
            : 1,
        requireAllDownvotes: editRules.downvotesPerRound > 0 && editRules.requireAllDownvotes,
        deadlineMode: editRules.deadlineMode,
        submissionDurationHours: editRules.submissionDurationHours,
        votingDurationHours: editRules.votingDurationHours,
        breakBetweenRoundsHours: editRules.breakBetweenRoundsHours,
        scheduleApplyScope: editRules.scheduleApplyScope ?? 'upcoming',
      });
      showToast('League settings updated!', 'success');
      await loadLeague();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update settings.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  if (!user) {
    return (
      <main className="page-container" style={{ paddingTop: 28 }}>
        <div className="neu-card" style={{ padding: 36, textAlign: 'center', alignItems: 'center' }}>
          <h1 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 800 }}>Sign in to view this league</h1>
          <p style={{ margin: '8px 0 18px', color: 'var(--ink-secondary)' }}>
            Sign in or create a quick player profile to submit songs and vote.
          </p>
          <button type="button" className="btn btn-primary" onClick={openAuthModal}>
            Sign In / Create Account
          </button>
        </div>
      </main>
    );
  }

  if (loading) {
    return (
      <main className="page-container" style={{ paddingTop: 28 }}>
        <div className="neu-card" style={{ padding: 32 }}>Loading league...</div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="page-container" style={{ paddingTop: 28 }}>
        <div className="stack-md">
          <Link to="/" className="btn btn-neu btn-sm" style={{ alignSelf: 'flex-start' }}>
            <ArrowLeft size={15} />
            Back to JamClan
          </Link>
          <div className="error-banner">{error || 'League not found.'}</div>
        </div>
      </main>
    );
  }

  const { league, clan, isCompleted, members, rounds, leaderboard, myRelationships } = data;
  const isHost = league.role === 'host';
  const currentRound =
    rounds.find((r) => r.status === 'VOTING' || r.status === 'SUBMITTING') ??
    rounds.find((r) => r.status === 'RESULTS') ??
    [...rounds].reverse().find((r) => r.status === 'DRAFT') ??
    null;
  const queuedDrafts = [...rounds]
    .filter((r) => r.status === 'DRAFT' && r.id !== currentRound?.id)
    .sort((a, b) => a.roundNumber - b.roundNumber);
  const seasonChampion = leaderboard.standings[0] ?? null;

  return (
    <main className="page-container" style={{ paddingTop: 22 }}>
      <div className="stack-lg">
        <div className="row-between">
          <div className="row-gap">
            <Link to="/" className="btn btn-neu btn-sm">
              <ArrowLeft size={15} />
              All Leagues
            </Link>
            {clan && (
              <Link to={`/clan/${clan.id}`} className="btn btn-neu btn-sm">
                <Users size={14} />
                Clan: {clan.name}
              </Link>
            )}
          </div>

          <div className="row-gap">
            <button type="button" id="copy-invite-btn" className="btn btn-neu btn-sm" onClick={copyInvite}>
              <Copy size={14} />
              Invite Code: <strong style={{ letterSpacing: '0.08em' }}>{league.inviteCode}</strong>
            </button>
            {!clan && isHost && (
              <button
                type="button"
                id="save-clan-btn"
                className="btn btn-primary btn-sm"
                onClick={() => setSaveClanOpen(true)}
              >
                <Plus size={15} />
                Save as Clan
              </button>
            )}
          </div>
        </div>

        <section className="neu-card">
          <div className="row-between" style={{ alignItems: 'flex-start' }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 'clamp(1.7rem, 4vw, 2.35rem)', fontWeight: 800, letterSpacing: '-0.035em' }}>
                {league.name}
              </h1>
              {league.description && (
                <p style={{ margin: '6px 0 0', color: 'var(--ink-secondary)', maxWidth: 640 }}>
                  {league.description}
                </p>
              )}
            </div>

            <div className="row-gap">
              <span className="phase-pill">
                {league.rules.songsPerRound} song · +{league.rules.pointsPerRound} pts (max{' '}
                {league.rules.maxPointsPerSong})
                {league.rules.downvotesPerRound > 0
                  ? ` · -${league.rules.downvotesPerRound} down (max -${league.rules.maxDownvotesPerSong})`
                  : ''}
              </span>
              <span className="phase-pill">
                <Clock size={12} />
                {deadlineModeLabel(league.deadlines.mode)} pacing ·{' '}
                {formatDurationWindow(league.deadlines.submissionDurationHours)} submit /{' '}
                {formatDurationWindow(league.deadlines.votingDurationHours)} vote
                {league.deadlines.breakBetweenRoundsHours > 0
                  ? ` · ${formatDurationWindow(league.deadlines.breakBetweenRoundsHours)} break`
                  : ''}
              </span>
            </div>
          </div>

          <div className="row-between">
            <div className="row-gap">
              <div className="avatar-stack">
                {members.slice(0, 8).map((m) => (
                  <AvatarChip
                    key={m.userId}
                    name={m.displayName}
                    avatarHue={m.avatarHue}
                    avatarUrl={m.avatarUrl}
                    title={`${m.displayName} (@${m.username})`}
                  />
                ))}
              </div>
              <span style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                {members.map((m) => m.displayName).join(', ')}
              </span>
            </div>
          </div>
        </section>

        <div>
          <div className="neu-tabs" role="tablist" aria-label="League views">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'current'}
              className={`neu-tab ${tab === 'current' ? 'active' : ''}`}
              onClick={() => setTab('current')}
            >
              Current Round
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'rounds'}
              className={`neu-tab ${tab === 'rounds' ? 'active' : ''}`}
              onClick={() => setTab('rounds')}
            >
              All Rounds ({rounds.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'leaderboard'}
              className={`neu-tab ${tab === 'leaderboard' ? 'active' : ''}`}
              onClick={() => setTab('leaderboard')}
            >
              Leaderboard
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'settings'}
              className={`neu-tab ${tab === 'settings' ? 'active' : ''}`}
              onClick={() => setTab('settings')}
            >
              Rules & Host
            </button>
          </div>
        </div>

        {tab === 'current' && (
          <div className="stack-lg">
            {isCompleted && (
              <div className="neu-card stack-md">
                <div className="row-between">
                  <div className="row-gap">
                    <Trophy size={20} color="#d99a1e" />
                    <div>
                      <h2 style={{ margin: 0, fontSize: '1.22rem', fontWeight: 800 }}>
                        Season Complete
                        {seasonChampion && seasonChampion.totalPoints > 0
                          ? ` — ${seasonChampion.displayName} wins (${seasonChampion.totalPoints} pts)`
                          : ''}
                      </h2>
                      <p style={{ margin: '2px 0 0', fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                        Every round is wrapped and your cross-league relationship stats have been
                        updated.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-neu btn-sm"
                    onClick={() => setTab('leaderboard')}
                  >
                    Full Standings
                  </button>
                </div>

                {myRelationships && (myRelationships.thisLeague || myRelationships.allTime) && (
                  <RelationshipsPanel
                    primaryLabel="This League"
                    secondaryLabel="All-Time Together"
                    primary={myRelationships.thisLeague}
                    secondary={myRelationships.allTime}
                  />
                )}
              </div>
            )}
            {currentRound ? (
              <div className="neu-card">
                <div className="row-between">
                  <span className="league-round-meta" style={{ fontSize: '0.82rem' }}>
                    Round {currentRound.roundNumber}
                  </span>
                  <span className={`phase-pill phase-${currentRound.status}`}>
                    <span className="phase-dot" />
                    {phaseLabel(currentRound.status)}
                  </span>
                </div>

                <div>
                  <h2 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 800, letterSpacing: '-0.025em' }}>
                    {currentRound.prompt}
                  </h2>
                  {currentRound.description && (
                    <p style={{ margin: '6px 0 0', color: 'var(--ink-secondary)' }}>
                      {currentRound.description}
                    </p>
                  )}
                </div>

                <div className="neu-inset" style={{ padding: 16 }}>
                  <div className="row-between">
                    <span style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                      {currentRound.status === 'SUBMITTING' &&
                        `${currentRound.submittedCount ?? 0} of ${members.length} players submitted`}
                      {currentRound.status === 'VOTING' &&
                        `${currentRound.votedCount ?? 0} of ${members.length} players voted`}
                      {currentRound.status === 'RESULTS' && 'Voting closed — results are unlocked'}
                      {currentRound.status === 'DRAFT' &&
                        (currentRound.opensAt
                          ? `Scheduled to open ${formatDeadline(currentRound.opensAt)}`
                          : 'Round drafted — ready to open submissions')}
                    </span>

                    <div className="row-gap">
                      {currentRound.userHasSubmitted && (
                        <span className="phase-pill phase-RESULTS">
                          <Check size={13} />
                          Pick Saved
                        </span>
                      )}
                      {currentRound.userHasVoted && (
                        <span className="phase-pill phase-RESULTS">
                          <Check size={13} />
                          Voted
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="row-between">
                  <span style={{ fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
                    {currentRound.status === 'DRAFT' && currentRound.opensAt
                      ? `Opens ${formatDeadline(currentRound.opensAt)} (${formatTimeRemaining(currentRound.opensAt)})`
                      : currentRound.submissionDeadline && currentRound.status === 'SUBMITTING'
                        ? `Submit by ${formatDeadline(currentRound.submissionDeadline)} (${formatTimeRemaining(currentRound.submissionDeadline)})`
                        : currentRound.votingDeadline && currentRound.status === 'VOTING'
                          ? `Vote by ${formatDeadline(currentRound.votingDeadline)} (${formatTimeRemaining(currentRound.votingDeadline)})`
                          : 'Open the round workspace to submit, listen, or vote'}
                  </span>

                  <Link
                    to={`/league/${league.id}/round/${currentRound.id}`}
                    id="open-current-round-btn"
                    className="btn btn-primary"
                  >
                    Open Round {currentRound.roundNumber}
                    <ArrowRight size={16} />
                  </Link>
                </div>
              </div>
            ) : (
              <div className="neu-card">
                <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800 }}>
                  {isHost ? 'Launch Round 1' : 'No rounds created yet'}
                </h2>
                <p style={{ margin: '4px 0 0', color: 'var(--ink-secondary)' }}>
                  {isHost
                    ? 'Write your first round theme below to open submissions.'
                    : 'Your host is setting up the first round theme.'}
                </p>
              </div>
            )}

            {queuedDrafts.length > 0 && (
              <div className="neu-card stack-md">
                <div className="row-between">
                  <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
                    Upcoming Queued Rounds ({queuedDrafts.length})
                  </h3>
                  <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                    Drafted by host
                  </span>
                </div>

                <div className="stack-sm">
                  {queuedDrafts.map((r) => (
                    <div key={r.id} className="neu-inset row-between" style={{ padding: '14px 16px' }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="row-gap" style={{ gap: 8 }}>
                          <span className="league-round-meta">Round {r.roundNumber}</span>
                          <span className="phase-pill phase-DRAFT">
                            <span className="phase-dot" />
                            Draft
                          </span>
                          {r.opensAt && (
                            <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
                              Opens {formatDeadline(r.opensAt)}
                            </span>
                          )}
                        </div>
                        <p style={{ margin: '4px 0 0', fontWeight: 700 }}>{r.prompt}</p>
                        {r.description && (
                          <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
                            {r.description}
                          </p>
                        )}
                      </div>

                      {isHost ? (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={openingDraftId === r.id}
                          onClick={() => void handleOpenQueuedRound(r.id, r.roundNumber)}
                        >
                          {openingDraftId === r.id ? 'Opening...' : 'Open for Submissions'}
                        </button>
                      ) : (
                        <Link to={`/league/${league.id}/round/${r.id}`} className="btn btn-neu btn-sm">
                          View
                        </Link>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {isHost && (
              <form onSubmit={handleCreateRound} className="neu-card stack-md">
                <div className="row-gap">
                  <Plus size={18} />
                  <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
                    Add Round (Round {rounds.length + 1})
                  </h3>
                </div>
                <div className="field-group">
                  <label htmlFor="new-round-prompt" className="field-label">
                    Round Theme
                  </label>
                  <input
                    id="new-round-prompt"
                    className="neu-input"
                    type="text"
                    placeholder="Enter round theme"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    required
                    minLength={2}
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="new-round-desc" className="field-label">
                    Subtitle (optional)
                  </label>
                  <input
                    id="new-round-desc"
                    className="neu-input"
                    type="text"
                    placeholder="Optional subtitle for this round"
                    value={roundDesc}
                    onChange={(e) => setRoundDesc(e.target.value)}
                  />
                </div>
                <div className="grid-2">
                  <div className="field-group">
                    <label htmlFor="new-round-sub-deadline" className="field-label">
                      Custom Submission Deadline (optional)
                    </label>
                    <input
                      id="new-round-sub-deadline"
                      className="neu-input"
                      type="datetime-local"
                      value={customSubDeadline}
                      onChange={(e) => setCustomSubDeadline(e.target.value)}
                    />
                  </div>
                  <div className="field-group">
                    <label htmlFor="new-round-vote-deadline" className="field-label">
                      Custom Voting Deadline (optional)
                    </label>
                    <input
                      id="new-round-vote-deadline"
                      className="neu-input"
                      type="datetime-local"
                      value={customVoteDeadline}
                      onChange={(e) => setCustomVoteDeadline(e.target.value)}
                    />
                  </div>
                </div>
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                  {`Leave blank to auto-schedule ${formatDurationWindow(
                    league.deadlines.submissionDurationHours
                  )} for submissions and ${formatDurationWindow(
                    league.deadlines.votingDurationHours
                  )} for voting (${deadlineModeLabel(league.deadlines.mode)} pacing${
                    league.deadlines.breakBetweenRoundsHours > 0
                      ? `, ${formatDurationWindow(league.deadlines.breakBetweenRoundsHours)} break`
                      : ''
                  }).`}
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="submit"
                    id="create-round-submit-btn"
                    className="btn btn-primary"
                    disabled={creatingRound}
                  >
                    {creatingRound ? 'Opening...' : 'Open Round for Submissions'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {tab === 'rounds' && (
          <div className="stack-md">
            {rounds.length === 0 ? (
              <div className="neu-card">No rounds yet.</div>
            ) : (
              rounds.map((r) => (
                <Link
                  key={r.id}
                  to={`/league/${league.id}/round/${r.id}`}
                  className="neu-card neu-card-interactive"
                  style={{ padding: 20, gap: 10 }}
                >
                  <div className="row-between">
                    <span className="league-round-meta">Round {r.roundNumber}</span>
                    <span className={`phase-pill phase-${r.status}`}>
                      <span className="phase-dot" />
                      {phaseLabel(r.status)}
                    </span>
                  </div>
                  <div className="row-between">
                    <div>
                      <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>{r.prompt}</h3>
                      {r.description && (
                        <p style={{ margin: '3px 0 0', fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                          {r.description}
                        </p>
                      )}
                    </div>
                    <ArrowRight size={16} />
                  </div>
                </Link>
              ))
            )}
          </div>
        )}

        {tab === 'leaderboard' && (
          <Leaderboard
            standings={leaderboard.standings}
            awards={leaderboard.awards}
            relationships={myRelationships}
          />
        )}

        {tab === 'settings' && (
          <div className="stack-lg">
            {isHost ? (
              <form onSubmit={handleSaveSettings} className="neu-card stack-md">
                <div className="row-gap">
                  <Settings size={18} />
                  <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
                    League Rules & Deadlines
                  </h3>
                </div>

                <div className="field-group">
                  <label htmlFor="settings-name" className="field-label">
                    League Name
                  </label>
                  <input
                    id="settings-name"
                    className="neu-input"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    required
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="settings-desc" className="field-label">
                    Description
                  </label>
                  <textarea
                    id="settings-desc"
                    className="neu-textarea"
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                  />
                </div>

                <LeagueRulesFields
                  idPrefix="settings-league"
                  value={editRules}
                  onChange={setEditRules}
                  showApplyScope
                />

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="submit" className="btn btn-primary" disabled={savingSettings}>
                    {savingSettings ? 'Saving...' : 'Save Settings'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="neu-card">
                <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
                  League Rules & Pacing
                </h3>
                <p style={{ margin: '6px 0 0', color: 'var(--ink-secondary)' }}>
                  {league.rules.songsPerRound} song(s) per round · {league.rules.pointsPerRound}{' '}
                  upvote pts per voter (max {league.rules.maxPointsPerSong} per track) ·{' '}
                  {league.rules.downvotesPerRound > 0
                    ? `${league.rules.downvotesPerRound} downvote pts (max -${league.rules.maxDownvotesPerSong} per song, ${
                        league.rules.requireAllDownvotes ? 'required' : 'optional'
                      })`
                    : 'No downvotes'}
                </p>
                <p style={{ margin: '6px 0 0', color: 'var(--ink-secondary)' }}>
                  League pacing: <strong>{deadlineModeLabel(league.deadlines.mode)}</strong> —{' '}
                  {formatDurationWindow(league.deadlines.submissionDurationHours)} submissions,{' '}
                  {formatDurationWindow(league.deadlines.votingDurationHours)} voting
                  {league.deadlines.breakBetweenRoundsHours > 0
                    ? `, ${formatDurationWindow(league.deadlines.breakBetweenRoundsHours)} break between rounds`
                    : ', no break between rounds'}
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      <CreateClanModal
        open={saveClanOpen}
        fromLeagueId={league.id}
        defaultName={`${league.name} Clan`}
        onClose={() => setSaveClanOpen(false)}
        onCreated={(clanId) => {
          setSaveClanOpen(false);
          navigate(`/clan/${clanId}`);
        }}
      />
    </main>
  );
}
