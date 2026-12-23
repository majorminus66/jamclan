import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Clock, ListMusic, Lock, Sparkles } from 'lucide-react';
import { AvatarChip } from '../components/AvatarChip';
import { LiveResultsPanel } from '../components/LiveResultsPanel';
import { ResultsReveal } from '../components/ResultsReveal';
import { TrackPicker } from '../components/TrackPicker';
import { VotingBallot } from '../components/VotingBallot';
import { PageError, PageLoading, SignInGate } from '../components/PageStates';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { deadlineModeLabel, formatDeadline, formatTimeRemaining, phaseLabel } from '../lib/format';
import { createRoundPlaylist, getStoredSpotifySession } from '../lib/spotifyPkce';
import type { RoundStatus, RoundWorkspacePayload } from '../lib/types';

function toLocalDateTimeInput(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const offsetMinutes = date.getTimezoneOffset();
  const local = new Date(date.getTime() - offsetMinutes * 60_000);
  return local.toISOString().slice(0, 16);
}

function toIsoOrNull(localDateTime: string): string | null {
  if (!localDateTime.trim()) return null;
  const parsed = new Date(localDateTime);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function RoundPage() {
  const { leagueId = '', roundId = '' } = useParams();
  const { user, loading: authLoading, spotifySession, connectSpotify } = useAuth();
  const { showToast } = useToast();

  const [data, setData] = useState<RoundWorkspacePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [phaseBusy, setPhaseBusy] = useState(false);
  const [playlistBusy, setPlaylistBusy] = useState(false);
  const [votingTab, setVotingTab] = useState<'results' | 'ballot'>('ballot');

  const [editingDeadlines, setEditingDeadlines] = useState(false);
  const [savingDeadlines, setSavingDeadlines] = useState(false);
  const [editOpensAt, setEditOpensAt] = useState('');
  const [editSubDeadline, setEditSubDeadline] = useState('');
  const [editVoteDeadline, setEditVoteDeadline] = useState('');

  // Monotonic request id: only the newest response may update state, so a slow,
  // older request can never overwrite fresher counts.
  const loadSeq = useRef(0);
  const hasVotedRef = useRef(false);

  const loadRound = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!user || !roundId) {
        setLoading(false);
        return;
      }
      const seq = ++loadSeq.current;
      if (!options.silent) {
        setLoading(true);
        setError('');
      }
      try {
        const res = await api.getRound(roundId);
        if (seq !== loadSeq.current) return;
        const justVoted = res.hasVoted && !hasVotedRef.current;
        hasVotedRef.current = res.hasVoted;
        setData(res);
        setError('');
        if (!options.silent || justVoted) {
          setVotingTab(res.hasVoted && res.liveResults ? 'results' : 'ballot');
        }
      } catch (err) {
        if (seq !== loadSeq.current) return;
        if (!options.silent) {
          setError(err instanceof Error ? err.message : 'Failed to load round.');
        }
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    },
    [roundId, user]
  );

  useEffect(() => {
    // Drop any previous round's data so a different round never renders stale counts.
    setData(null);
    setEditingDeadlines(false);
    hasVotedRef.current = false;
    void loadRound();
  }, [loadRound]);

  // Re-sync when the page is restored from the back/forward cache or the tab regains
  // focus, so counts never stay stale after activity elsewhere.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void loadRound({ silent: true });
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void loadRound({ silent: true });
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [loadRound]);

  // Tick once a minute so countdowns stay current, and re-fetch as soon as the active
  // deadline passes so the round moves to its next phase without a manual reload.
  const [, setClockTick] = useState(0);
  const phaseDeadline =
    data?.round.status === 'SUBMITTING'
      ? data.round.submissionDeadline
      : data?.round.status === 'VOTING'
        ? data.round.votingDeadline
        : data?.round.status === 'DRAFT'
          ? data.round.opensAt
          : null;
  useEffect(() => {
    const interval = window.setInterval(() => setClockTick((n) => n + 1), 60_000);
    let timeout: number | undefined;
    const dueMs = phaseDeadline ? Date.parse(phaseDeadline) - Date.now() : NaN;
    // setTimeout overflows past ~24.8 days; the minute tick covers anything that far out.
    if (Number.isFinite(dueMs) && dueMs < 2_000_000_000) {
      timeout = window.setTimeout(() => void loadRound({ silent: true }), Math.max(0, dueMs) + 2_000);
    }
    return () => {
      window.clearInterval(interval);
      if (timeout !== undefined) window.clearTimeout(timeout);
    };
  }, [phaseDeadline, loadRound]);

  const openDeadlineEditor = () => {
    if (!data) return;
    if (!editingDeadlines) {
      setEditOpensAt(toLocalDateTimeInput(data.round.opensAt));
      setEditSubDeadline(toLocalDateTimeInput(data.round.submissionDeadline));
      setEditVoteDeadline(toLocalDateTimeInput(data.round.votingDeadline));
    }
    setEditingDeadlines((v) => !v);
  };

  const handleWorkspaceUpdated = useCallback(
    async (autoAdvancedTo?: RoundStatus | null, nextRoundOpenedId?: string | null) => {
      if (autoAdvancedTo === 'VOTING') {
        showToast('Everyone submitted — round automatically advanced to Voting!', 'success');
      } else if (autoAdvancedTo === 'RESULTS') {
        showToast(
          nextRoundOpenedId
            ? 'All ballots are in — results unlocked & next round opened!'
            : 'All ballots are in — results are now unlocked!',
          'success'
        );
      }
      await loadRound({ silent: true });
    },
    [loadRound, showToast]
  );

  const handleTransition = async (status: RoundStatus) => {
    if (!data) return;
    setPhaseBusy(true);
    try {
      await api.updateRound(data.round.id, { status });
      showToast(`Round moved to ${phaseLabel(status)}!`, 'success');
      await loadRound({ silent: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not change round phase.', 'error');
    } finally {
      setPhaseBusy(false);
    }
  };

  const handleSaveDeadlines = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSavingDeadlines(true);
    try {
      await api.updateRound(data.round.id, {
        ...(data.round.status === 'DRAFT' ? { opensAt: toIsoOrNull(editOpensAt) } : {}),
        ...(data.round.status === 'DRAFT' || data.round.status === 'SUBMITTING'
          ? { submissionDeadline: toIsoOrNull(editSubDeadline) }
          : {}),
        votingDeadline: toIsoOrNull(editVoteDeadline),
      });
      showToast('Round schedule updated.', 'success');
      setEditingDeadlines(false);
      await loadRound({ silent: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update schedule.', 'error');
    } finally {
      setSavingDeadlines(false);
    }
  };

  const handleGeneratePlaylist = async () => {
    if (!data) return;
    // A failed token refresh clears storage, so check it as well as context state.
    if (!spotifySession || !getStoredSpotifySession()) {
      await connectSpotify();
      return;
    }

    // Completed rounds return ranked results instead of ballot tracks.
    const isComplete = data.round.status === 'RESULTS';
    const tracks = isComplete ? (data.results ?? []) : data.ballotTracks;
    const trackIds = tracks.map((t) => t.spotifyTrackId);
    if (trackIds.length === 0) {
      showToast('No tracks available to add to a playlist.', 'error');
      return;
    }

    setPlaylistBusy(true);
    try {
      const created = await createRoundPlaylist({
        name: `${data.league.name} · Rd ${data.round.roundNumber}: ${data.round.prompt}`,
        description: `JamClan ${isComplete ? '' : 'anonymous '}round playlist — ${data.round.prompt}`,
        trackIds,
      });

      await api.updateRound(data.round.id, {
        spotifyPlaylistId: created.id,
        spotifyPlaylistUrl: created.url,
      });

      showToast('Spotify playlist generated & shared with your league!', 'success');
      await loadRound({ silent: true });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not create Spotify playlist.',
        'error'
      );
    } finally {
      setPlaylistBusy(false);
    }
  };

  const publishPlaylistLabel = playlistBusy
    ? 'Publishing...'
    : spotifySession
      ? 'Publish Spotify Playlist'
      : 'Connect Spotify to Publish Playlist';

  if (!user && authLoading) return <PageLoading label="Loading round..." />;
  if (!user) {
    return (
      <SignInGate title="Sign in to play this round">
        Sign in or create a quick player profile to submit songs and vote.
      </SignInGate>
    );
  }
  if (loading) return <PageLoading label="Loading round..." />;
  if (error || !data) {
    return (
      <PageError
        message={error || 'Round not found.'}
        backTo={`/league/${leagueId}`}
        backLabel="Back to League"
      />
    );
  }

  const {
    league,
    round,
    blockingRound,
    memberStatus,
    mySubmissions,
    ballotTracks,
    myVotes,
    hasVoted,
    effectivePointBudget,
    effectiveDownvoteBudget,
    liveResults,
    liveVotedCount,
    results,
  } = data;
  const isHost = league.role === 'host';
  const submittedTotal = memberStatus.filter((m) => m.hasSubmitted).length;
  const activeDeadline =
    round.status === 'SUBMITTING'
      ? round.submissionDeadline
      : round.status === 'VOTING'
        ? round.votingDeadline
        : null;
  const activeCountdown = formatTimeRemaining(activeDeadline);

  return (
    <main className="page-container" style={{ paddingTop: 22 }}>
      <div className="stack-lg">
        <div className="row-between">
          <Link to={`/league/${league.id}`} className="btn btn-neu btn-sm">
            <ArrowLeft size={15} />
            {league.name}
          </Link>

          <span className={`phase-pill phase-${round.status}`}>
            <span className="phase-dot" />
            Round {round.roundNumber} · {phaseLabel(round.status)}
          </span>
        </div>

        <section className="neu-card">
          <div className="row-between" style={{ alignItems: 'flex-start' }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 'clamp(1.65rem, 4vw, 2.3rem)', fontWeight: 800, letterSpacing: '-0.03em' }}>
                {round.prompt}
              </h1>
              {round.description && (
                <p style={{ margin: '6px 0 0', color: 'var(--ink-secondary)' }}>
                  {round.description}
                </p>
              )}
            </div>

            <div className="row-gap">
              <span className="phase-pill">
                <Clock size={12} />
                {deadlineModeLabel(league.deadlines.mode)}
              </span>
              {round.status === 'DRAFT' && round.opensAt && (
                <span className="phase-pill" title={formatDeadline(round.opensAt)}>
                  Opens {formatTimeRemaining(round.opensAt) || formatDeadline(round.opensAt)} ·{' '}
                  {formatDeadline(round.opensAt)}
                </span>
              )}
              {activeDeadline && (
                <span className="phase-pill" title={formatDeadline(activeDeadline)}>
                  {activeCountdown || formatDeadline(activeDeadline)} ·{' '}
                  {formatDeadline(activeDeadline)}
                </span>
              )}
            </div>
          </div>

          <div className="row-gap" style={{ gap: 8 }}>
            {memberStatus.map((m) => {
              const tracking = round.status === 'SUBMITTING' || round.status === 'VOTING';
              const done = round.status === 'SUBMITTING' ? m.hasSubmitted : m.hasVoted;
              return (
                <span
                  key={m.userId}
                  className="phase-pill"
                  style={{
                    padding: '5px 11px 5px 6px',
                    color: !tracking || done ? 'var(--ink-primary)' : 'var(--ink-muted)',
                  }}
                  title={
                    !tracking
                      ? undefined
                      : round.status === 'SUBMITTING'
                        ? done
                          ? 'Submitted'
                          : 'Waiting on submission'
                        : done
                          ? 'Voted'
                          : 'Waiting on vote'
                  }
                >
                  <AvatarChip
                    name={m.displayName}
                    avatarHue={m.avatarHue}
                    avatarUrl={m.avatarUrl}
                    size={22}
                    fontSize="0.62rem"
                    noBorder
                  />
                  <span>{m.displayName}</span>
                  {tracking && done && (
                    <Check size={13} color="#1db954" />
                  )}
                </span>
              );
            })}
          </div>
        </section>

        {isHost && round.status !== 'RESULTS' && (
          <section className="glass-panel" style={{ padding: '16px 20px' }}>
            <div className="row-between">
              <div className="row-gap">
                <Sparkles size={16} />
                <span style={{ fontWeight: 700, fontSize: '0.92rem' }}>Host Controls</span>
              </div>

              <div className="row-gap">
                <button
                  type="button"
                  id="host-edit-deadlines-btn"
                  className="btn btn-neu btn-sm"
                  onClick={openDeadlineEditor}
                >
                  <Clock size={14} />
                  {editingDeadlines ? 'Close Schedule' : 'Edit Deadlines'}
                </button>

                {round.status === 'DRAFT' && (
                  <button
                    type="button"
                    id="host-open-submissions-btn"
                    className="btn btn-primary btn-sm"
                    disabled={phaseBusy || Boolean(blockingRound)}
                    title={
                      blockingRound
                        ? `Round ${blockingRound.roundNumber} must complete before opening this round.`
                        : undefined
                    }
                    onClick={() => void handleTransition('SUBMITTING')}
                  >
                    Open Submissions
                  </button>
                )}

                {round.status === 'SUBMITTING' && (
                  <button
                    type="button"
                    id="host-start-voting-btn"
                    className="btn btn-primary btn-sm"
                    disabled={phaseBusy || submittedTotal === 0}
                    onClick={() => void handleTransition('VOTING')}
                  >
                    <Lock size={14} />
                    Close Submissions & Start Voting ({submittedTotal} submitted)
                  </button>
                )}

                {round.status === 'VOTING' && (
                  <>
                    <button
                      type="button"
                      id="host-generate-playlist-btn"
                      className="btn btn-spotify btn-sm"
                      disabled={playlistBusy}
                      onClick={() => void handleGeneratePlaylist()}
                    >
                      <ListMusic size={15} />
                      {!playlistBusy && round.spotifyPlaylistUrl
                        ? 'Regenerate Spotify Playlist'
                        : publishPlaylistLabel}
                    </button>

                  </>
                )}
              </div>
            </div>

            {editingDeadlines && (
              <form
                onSubmit={(e) => void handleSaveDeadlines(e)}
                className="stack-md"
                style={{
                  marginTop: 14,
                  paddingTop: 14,
                  borderTop: '1px solid var(--glass-border)',
                }}
              >
                <div className="grid-3">
                  {round.status === 'DRAFT' && (
                    <div className="field-group">
                      <label htmlFor="edit-round-opens-at" className="field-label">
                        Round Opens
                      </label>
                      <input
                        id="edit-round-opens-at"
                        className="neu-input"
                        type="datetime-local"
                        value={editOpensAt}
                        onChange={(e) => setEditOpensAt(e.target.value)}
                      />
                    </div>
                  )}

                  {(round.status === 'DRAFT' || round.status === 'SUBMITTING') && (
                    <div className="field-group">
                      <label htmlFor="edit-round-sub-deadline" className="field-label">
                        Submission Deadline
                      </label>
                      <input
                        id="edit-round-sub-deadline"
                        className="neu-input"
                        type="datetime-local"
                        value={editSubDeadline}
                        onChange={(e) => setEditSubDeadline(e.target.value)}
                      />
                    </div>
                  )}

                  <div className="field-group">
                    <label htmlFor="edit-round-vote-deadline" className="field-label">
                      Voting Deadline
                    </label>
                    <input
                      id="edit-round-vote-deadline"
                      className="neu-input"
                      type="datetime-local"
                      value={editVoteDeadline}
                      onChange={(e) => setEditVoteDeadline(e.target.value)}
                    />
                  </div>
                </div>

                <div className="row-between">
                  <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                    Adjusting this round overrides automatic deadlines for the edited timestamps.
                  </span>
                  <button
                    type="submit"
                    id="save-round-deadlines-btn"
                    className="btn btn-primary btn-sm"
                    disabled={savingDeadlines}
                  >
                    {savingDeadlines ? 'Saving...' : 'Save Deadlines'}
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        {round.status === 'DRAFT' && (
          <div className="neu-card" style={{ padding: 32, textAlign: 'center' }}>
            <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>
              {blockingRound
                ? `Round ${blockingRound.roundNumber} (${phaseLabel(blockingRound.status)}) must complete before this round can open for submissions.`
                : round.opensAt
                  ? `Scheduled to open ${formatDeadline(round.opensAt)} (${formatTimeRemaining(round.opensAt)}).`
                  : 'This round is queued and waiting for submissions to open.'}
            </p>
          </div>
        )}

        {round.status === 'SUBMITTING' && (
          <div className="stack-lg">
            {Array.from({ length: league.rules.songsPerRound }, (_, slotIndex) => (
              <TrackPicker
                key={slotIndex}
                roundId={round.id}
                slotIndex={slotIndex}
                existing={mySubmissions.find((s) => s.slotIndex === slotIndex)}
                onSaved={handleWorkspaceUpdated}
              />
            ))}
          </div>
        )}

        {round.status === 'VOTING' && (
          <div className="stack-lg">
            {hasVoted && liveResults && (
              <div className="neu-tabs" role="tablist" aria-label="Voting workspace">
                <button
                  type="button"
                  role="tab"
                  id="voting-tab-results"
                  aria-selected={votingTab === 'results'}
                  className={`neu-tab ${votingTab === 'results' ? 'active' : ''}`}
                  onClick={() => setVotingTab('results')}
                >
                  Results So Far ({liveVotedCount ?? memberStatus.filter((m) => m.hasVoted).length}/{memberStatus.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  id="voting-tab-ballot"
                  aria-selected={votingTab === 'ballot'}
                  className={`neu-tab ${votingTab === 'ballot' ? 'active' : ''}`}
                  onClick={() => setVotingTab('ballot')}
                >
                  My Ballot
                </button>
              </div>
            )}

            {hasVoted && liveResults && votingTab === 'results' ? (
              <LiveResultsPanel
                liveResults={liveResults}
                votedCount={liveVotedCount ?? memberStatus.filter((m) => m.hasVoted).length}
                totalMembers={memberStatus.length}
                spotifyPlaylistId={round.spotifyPlaylistId}
                spotifyPlaylistUrl={round.spotifyPlaylistUrl}
              />
            ) : (
              <VotingBallot
                roundId={round.id}
                rules={league.rules}
                effectivePointBudget={effectivePointBudget}
                effectiveDownvoteBudget={effectiveDownvoteBudget}
                ballotTracks={ballotTracks}
                initialVotes={myVotes}
                hasVoted={hasVoted}
                spotifyPlaylistId={round.spotifyPlaylistId}
                spotifyPlaylistUrl={round.spotifyPlaylistUrl}
                onVoted={handleWorkspaceUpdated}
              />
            )}
          </div>
        )}

        {round.status === 'RESULTS' && results && (
          <ResultsReveal
            results={results}
            spotifyPlaylistId={round.spotifyPlaylistId}
            spotifyPlaylistUrl={round.spotifyPlaylistUrl}
            onPublishPlaylist={isHost ? () => void handleGeneratePlaylist() : undefined}
            publishBusy={playlistBusy}
            publishLabel={publishPlaylistLabel}
          />
        )}
      </div>
    </main>
  );
}
