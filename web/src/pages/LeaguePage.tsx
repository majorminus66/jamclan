import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Copy,
  Crown,
  LogOut,
  MoreVertical,
  Plus,
  Settings,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { AvatarChip } from '../components/AvatarChip';
import { CreateClanModal } from '../components/CreateClanModal';
import { Leaderboard } from '../components/Leaderboard';
import { LeagueRulesFields, type LeagueRulesDraft } from '../components/LeagueRulesFields';
import { Modal } from '../components/Modal';
import { RelationshipsPanel } from '../components/RelationshipsPanel';
import { PageError, PageLoading, SignInGate } from '../components/PageStates';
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
  plural,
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

export function LeaguePage() {
  const { leagueId = '' } = useParams();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useToast();

  const [data, setData] = useState<LeagueDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<LeagueTab>('current');
  const [saveClanOpen, setSaveClanOpen] = useState(false);
  const [leagueMenuOpen, setLeagueMenuOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'delete' | 'leave' | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const leagueMenuRef = useRef<HTMLDivElement | null>(null);
  const leagueMenuBtnRef = useRef<HTMLButtonElement | null>(null);

  const [openingDraftId, setOpeningDraftId] = useState<string | null>(null);

  // League settings form
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editRules, setEditRules] = useState<LeagueRulesDraft>(INITIAL_RULES_DRAFT);
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    setLeagueMenuOpen(false);
    setConfirmAction(null);
    setActionError('');
  }, [leagueId]);

  useEffect(() => {
    if (!leagueMenuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (leagueMenuRef.current && !leagueMenuRef.current.contains(event.target as Node)) {
        setLeagueMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLeagueMenuOpen(false);
        leagueMenuBtnRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [leagueMenuOpen]);

  // Monotonic request id: only the newest response may update state, so an older,
  // slower request can never overwrite fresher submission/vote counts.
  const loadSeq = useRef(0);

  const loadLeague = useCallback(
    async (options: { silent?: boolean; syncForm?: boolean } = {}) => {
      if (!user || !leagueId) {
        setLoading(false);
        return;
      }
      const seq = ++loadSeq.current;
      if (!options.silent) {
        setLoading(true);
        setError('');
      }
      try {
        const res = await api.getLeague(leagueId);
        if (seq !== loadSeq.current) return;
        setData(res);
        setError('');
        // Background refreshes keep any in-progress settings edits intact.
        if (options.silent && !options.syncForm) return;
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
        if (seq !== loadSeq.current) return;
        if (!options.silent) {
          setError(err instanceof Error ? err.message : 'Failed to load league.');
        }
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    },
    [leagueId, user]
  );

  useEffect(() => {
    // Drop any previous league's data so stale counts are never rendered.
    setData(null);
    void loadLeague();
  }, [loadLeague]);

  // Re-sync when restored from the back/forward cache or when the tab becomes visible
  // again, so the Current Round card always reflects the latest counts.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void loadLeague({ silent: true });
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void loadLeague({ silent: true });
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [loadLeague]);

  const copyInvite = async () => {
    if (!data) return;
    const link = buildInviteLink(data.league.inviteCode);
    try {
      await navigator.clipboard.writeText(link);
      showToast(`Copied invite link (code: ${data.league.inviteCode})`, 'success');
    } catch {
      showToast(`Couldn't copy automatically. Invite code: ${data.league.inviteCode}`, 'error');
    }
  };

  const handleConfirmLeagueAction = async () => {
    if (!data || !confirmAction) return;
    setActionBusy(true);
    setActionError('');
    try {
      if (confirmAction === 'delete') {
        await api.deleteLeague(data.league.id);
        showToast(`Deleted "${data.league.name}"`, 'success');
      } else {
        await api.leaveLeague(data.league.id);
        showToast(`Left "${data.league.name}"`, 'success');
      }
      setConfirmAction(null);
      navigate('/');
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : confirmAction === 'delete'
            ? 'Could not delete league.'
            : 'Could not leave league.'
      );
    } finally {
      setActionBusy(false);
    }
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
      await loadLeague({ silent: true, syncForm: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update settings.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  if (!user && authLoading) return <PageLoading label="Loading league..." />;
  if (!user) {
    return (
      <SignInGate title="Sign in to view this league">
        Sign in or create a quick player profile to submit songs and vote.
      </SignInGate>
    );
  }
  if (loading) return <PageLoading label="Loading league..." />;
  if (error || !data) {
    return (
      <PageError message={error || 'League not found.'} backTo="/" backLabel="Back to JamClan" />
    );
  }

  const { league, clan, isCompleted, members, rounds, leaderboard, myRelationships } = data;
  const isHost = league.role === 'host';
  const hasActiveRound = rounds.some((r) => r.status === 'SUBMITTING' || r.status === 'VOTING');
  const currentRound =
    rounds.find((r) => r.status === 'VOTING' || r.status === 'SUBMITTING') ??
    rounds.find((r) => r.status === 'RESULTS') ??
    [...rounds].reverse().find((r) => r.status === 'DRAFT') ??
    null;
  const queuedDrafts = [...rounds]
    .filter((r) => r.status === 'DRAFT' && r.id !== currentRound?.id)
    .sort((a, b) => a.roundNumber - b.roundNumber);
  const seasonChampion = leaderboard.standings[0] ?? null;
  const hostMember =
    members.find((m) => m.userId === league.hostUserId) ??
    members.find((m) => m.role === 'host') ??
    null;
  const currentVoteNeeded = currentRound?.status === 'VOTING' && !currentRound.userHasVoted;
  const currentPickNeeded =
    currentRound?.status === 'SUBMITTING' && !currentRound.userHasSubmitted;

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
          <div className="league-hero-header">
            <div className="league-hero-title-wrap">
              <h1 style={{ margin: 0, fontSize: 'clamp(1.7rem, 4vw, 2.35rem)', fontWeight: 800, letterSpacing: '-0.035em' }}>
                {league.name}
              </h1>
              {league.description && (
                <p style={{ margin: '6px 0 0', color: 'var(--ink-secondary)', maxWidth: 640 }}>
                  {league.description}
                </p>
              )}
            </div>

            <div className="league-hero-menu-wrap" ref={leagueMenuRef}>
              <button
                ref={leagueMenuBtnRef}
                type="button"
                id="league-actions-menu-btn"
                className={`icon-btn ${leagueMenuOpen ? 'active' : ''}`}
                onClick={() => setLeagueMenuOpen((prev) => !prev)}
                aria-label="League actions"
                aria-haspopup="menu"
                aria-expanded={leagueMenuOpen}
                aria-pressed={leagueMenuOpen}
                aria-controls="league-actions-menu"
                title="League actions"
              >
                <MoreVertical size={18} aria-hidden="true" />
              </button>

              {leagueMenuOpen && (
                <div
                  id="league-actions-menu"
                  role="menu"
                  aria-label="League actions"
                  className="league-actions-menu glass-panel-strong"
                >
                  {isHost ? (
                    <button
                      type="button"
                      id="delete-league-menu-item"
                      role="menuitem"
                      className="btn btn-danger-ghost btn-sm league-actions-menu-item"
                      onClick={() => {
                        setLeagueMenuOpen(false);
                        setActionError('');
                        setConfirmAction('delete');
                      }}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                      Delete League
                    </button>
                  ) : (
                    <button
                      type="button"
                      id="leave-league-menu-item"
                      role="menuitem"
                      className="btn btn-danger-ghost btn-sm league-actions-menu-item"
                      onClick={() => {
                        setLeagueMenuOpen(false);
                        setActionError('');
                        setConfirmAction('leave');
                      }}
                    >
                      <LogOut size={15} aria-hidden="true" />
                      Leave League
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="row-gap">
            <span className="phase-pill">
              {league.rules.songsPerRound} {league.rules.songsPerRound === 1 ? 'song' : 'songs'} · +
              {league.rules.pointsPerRound} {league.rules.pointsPerRound === 1 ? 'pt' : 'pts'} (max{' '}
              {league.rules.maxPointsPerSong})
              {league.rules.downvotesPerRound > 0
                ? ` · ${league.rules.downvotesPerRound} ${
                    league.rules.downvotesPerRound === 1 ? 'downvote' : 'downvotes'
                  } (max -${league.rules.maxDownvotesPerSong}/song)`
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
                          ? ` — ${seasonChampion.displayName} wins (${plural(seasonChampion.totalPoints, 'pt')})`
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
                          : 'Ready to open submissions')}
                    </span>

                    <div className="row-gap">
                      {currentRound.status === 'SUBMITTING' && currentRound.userHasSubmitted && (
                        <span className="phase-pill phase-RESULTS">
                          <Check size={13} />
                          Pick Saved
                        </span>
                      )}
                      {currentPickNeeded && (
                        <span className="action-needed-pill" role="status">
                          <AlertCircle size={14} />
                          Action needed: Submit
                        </span>
                      )}
                      {currentVoteNeeded && (
                        <span className="action-needed-pill" role="status">
                          <AlertCircle size={14} />
                          Action needed: Vote
                        </span>
                      )}
                      {(currentRound.status === 'VOTING' || currentRound.status === 'RESULTS') &&
                        currentRound.userHasVoted && (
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
                          : currentRound.status === 'RESULTS'
                            ? 'Voting is closed — open the round to see full results and comments'
                            : 'Open the round workspace to submit, listen, or vote'}
                  </span>

                  <Link
                    to={`/league/${league.id}/round/${currentRound.id}`}
                    id="open-current-round-btn"
                    className="btn btn-primary"
                  >
                    {currentVoteNeeded
                      ? 'Vote Now'
                      : currentPickNeeded
                        ? 'Submit a Pick'
                        : currentRound.status === 'RESULTS'
                        ? 'View Results'
                        : `Open Round ${currentRound.roundNumber}`}
                    <ArrowRight size={16} />
                  </Link>
                </div>
              </div>
            ) : (
              <div className="neu-card">
                <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800 }}>
                  No rounds in this league
                </h2>
                <p style={{ margin: '4px 0 0', color: 'var(--ink-secondary)' }}>
                  This league has no scheduled rounds.
                </p>
              </div>
            )}

            {queuedDrafts.length > 0 && (
              <div className="neu-card stack-md">
                <div className="row-between">
                  <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
                    Upcoming Rounds ({queuedDrafts.length})
                  </h3>
                  <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                    {hasActiveRound
                      ? 'Complete the active round before opening'
                      : 'Finalized at league creation'}
                  </span>
                </div>

                <div className="stack-sm">
                  {queuedDrafts.map((r) => {
                    const hasIncompleteEarlierRound = rounds.some(
                      (other) => other.roundNumber < r.roundNumber && other.status !== 'RESULTS'
                    );
                    const canOpenDraft = !hasActiveRound && !hasIncompleteEarlierRound;
                    return (
                      <div key={r.id} className="neu-inset row-between" style={{ padding: '14px 16px' }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="row-gap" style={{ gap: 8 }}>
                            <span className="league-round-meta">Round {r.roundNumber}</span>
                            <span className="phase-pill phase-DRAFT">
                              <span className="phase-dot" />
                              {phaseLabel(r.status)}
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

                        {isHost && canOpenDraft ? (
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
                    );
                  })}
                </div>
              </div>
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
                    <div className="row-gap" style={{ gap: 8 }}>
                      {r.status === 'SUBMITTING' && !r.userHasSubmitted && (
                        <span className="action-needed-pill" role="status">
                          <AlertCircle size={14} />
                          Pick needed
                        </span>
                      )}
                      {r.status === 'SUBMITTING' && r.userHasSubmitted && (
                        <span className="phase-pill phase-RESULTS">
                          <Check size={13} />
                          Pick Saved
                        </span>
                      )}
                      {r.status === 'VOTING' && !r.userHasVoted && (
                        <span className="action-needed-pill" role="status">
                          <AlertCircle size={14} />
                          Vote needed
                        </span>
                      )}
                      {r.status === 'VOTING' && r.userHasVoted && (
                        <span className="phase-pill phase-RESULTS">
                          <Check size={13} />
                          Voted
                        </span>
                      )}
                      <span className={`phase-pill phase-${r.status}`}>
                        <span className="phase-dot" />
                        {phaseLabel(r.status)}
                      </span>
                    </div>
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
                <div className="row-between">
                  <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
                    League Rules & Pacing
                  </h3>
                  {hostMember && (
                    <span className="row-gap" style={{ gap: 8, fontSize: '0.88rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      <Crown size={15} aria-hidden="true" />
                      Hosted by
                      <AvatarChip
                        name={hostMember.displayName}
                        avatarHue={hostMember.avatarHue}
                        avatarUrl={hostMember.avatarUrl}
                        title={`${hostMember.displayName} (@${hostMember.username})`}
                      />
                      <strong style={{ color: 'var(--ink-primary)' }}>{hostMember.displayName}</strong>
                    </span>
                  )}
                </div>
                <p style={{ margin: '6px 0 0', color: 'var(--ink-secondary)' }}>
                  {league.rules.songsPerRound} {league.rules.songsPerRound === 1 ? 'song' : 'songs'} per
                  round · {league.rules.pointsPerRound} upvote{' '}
                  {league.rules.pointsPerRound === 1 ? 'pt' : 'pts'} per voter (max{' '}
                  {league.rules.maxPointsPerSong} per song) ·{' '}
                  {league.rules.downvotesPerRound > 0
                    ? `${league.rules.downvotesPerRound} downvote ${
                        league.rules.downvotesPerRound === 1 ? 'pt' : 'pts'
                      } (max -${league.rules.maxDownvotesPerSong} per song, ${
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

      <Modal
        open={confirmAction !== null}
        labelledBy="league-confirm-title"
        onClose={actionBusy ? undefined : () => setConfirmAction(null)}
      >
        <div className="modal-header">
          <div className="row-gap">
            {confirmAction === 'delete' ? (
              <Trash2 size={18} color="var(--accent-danger)" />
            ) : (
              <LogOut size={18} color="var(--accent-danger)" />
            )}
            <h2 id="league-confirm-title" className="modal-title">
              {confirmAction === 'delete' ? 'Delete League' : 'Leave League'}
            </h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => !actionBusy && setConfirmAction(null)}
            aria-label="Close modal"
            disabled={actionBusy}
          >
            <X size={16} />
          </button>
        </div>

        <div className="stack-md">
          <p style={{ margin: 0, color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
            {confirmAction === 'delete' ? (
              <>
                Are you sure you want to delete <strong>{league.name}</strong>? This permanently
                removes all rounds, submissions, votes, and standings for every member and cannot be
                undone.
              </>
            ) : (
              <>
                Are you sure you want to leave <strong>{league.name}</strong>? Any in-progress
                submissions or votes for open rounds will be removed. You can rejoin later with an
                invite code.
              </>
            )}
          </p>

          {actionError && <div className="error-banner">{actionError}</div>}

          <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              id="league-confirm-cancel-btn"
              className="btn btn-neu btn-sm"
              onClick={() => setConfirmAction(null)}
              disabled={actionBusy}
            >
              Cancel
            </button>
            <button
              type="button"
              id="league-confirm-submit-btn"
              className="btn btn-danger-ghost btn-sm"
              onClick={() => void handleConfirmLeagueAction()}
              disabled={actionBusy}
            >
              {confirmAction === 'delete' ? (
                <>
                  <Trash2 size={15} />
                  {actionBusy ? 'Deleting...' : 'Delete League'}
                </>
              ) : (
                <>
                  <LogOut size={15} />
                  {actionBusy ? 'Leaving...' : 'Leave League'}
                </>
              )}
            </button>
          </div>
        </div>
      </Modal>
    </main>
  );
}
