import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ExternalLink, Lock, Minus, Play, Plus } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { formatDuration } from '../lib/format';
import type { BallotTrack, LeagueRules, RoundStatus, VoteEntry } from '../lib/types';
import { AlbumArt } from './AlbumArt';
import { Modal } from './Modal';
import { SpotifyEmbed } from './SpotifyEmbed';

interface VotingBallotProps {
  roundId: string;
  rules: LeagueRules;
  effectivePointBudget: number;
  effectiveDownvoteBudget: number;
  ballotTracks: BallotTrack[];
  initialVotes: VoteEntry[];
  hasVoted: boolean;
  spotifyPlaylistId: string | null;
  spotifyPlaylistUrl: string | null;
  onVoted: (
    autoAdvancedTo?: RoundStatus | null,
    nextRoundOpenedId?: string | null
  ) => Promise<void>;
}

export function VotingBallot({
  roundId,
  rules,
  effectivePointBudget,
  effectiveDownvoteBudget,
  ballotTracks,
  initialVotes,
  hasVoted,
  spotifyPlaylistId,
  spotifyPlaylistUrl,
  onVoted,
}: VotingBallotProps) {
  const { showToast } = useToast();

  const [pointsMap, setPointsMap] = useState<Record<string, number>>({});
  const [commentsMap, setCommentsMap] = useState<Record<string, string>>({});
  const [openPlayers, setOpenPlayers] = useState<Record<string, boolean>>({});
  const [showPlaylistEmbed, setShowPlaylistEmbed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Re-seed the ballot only when the saved votes actually change, so a background
  // refresh of the round doesn't wipe a ballot that is being filled in.
  const initialVotesKey = JSON.stringify(initialVotes);
  useEffect(() => {
    const nextPts: Record<string, number> = {};
    const nextComments: Record<string, string> = {};
    for (const v of initialVotes) {
      nextPts[v.submissionId] = v.points;
      nextComments[v.submissionId] = v.comment;
    }
    setPointsMap(nextPts);
    setCommentsMap(nextComments);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialVotesKey]);

  const maxDownPerSong = Math.max(1, rules.maxDownvotesPerSong);

  const {
    positiveUsed,
    downvotesUsed,
    remainingPoints,
    remainingDownvotes,
    otherTracksCount,
  } = useMemo(() => {
    let pos = 0;
    let downs = 0;
    let others = 0;
    for (const t of ballotTracks) {
      if (t.isOwnSubmission) continue;
      others += 1;
      const pts = pointsMap[t.id] ?? 0;
      if (pts > 0) pos += pts;
      if (pts < 0) downs += Math.abs(pts);
    }
    return {
      positiveUsed: pos,
      downvotesUsed: downs,
      remainingPoints: Math.max(0, effectivePointBudget - pos),
      remainingDownvotes: Math.max(0, effectiveDownvoteBudget - downs),
      otherTracksCount: others,
    };
  }, [ballotTracks, pointsMap, effectivePointBudget, effectiveDownvoteBudget]);

  // A submitted ballot is final: every score and comment control is locked.
  const locked = hasVoted || saving;

  const adjustPoints = (trackId: string, delta: number) => {
    if (hasVoted) return;
    setError('');
    setPointsMap((prev) => {
      const current = prev[trackId] ?? 0;
      if (delta > 0) {
        if (current < 0) {
          return { ...prev, [trackId]: current + 1 };
        }
        if (current >= rules.maxPointsPerSong || remainingPoints <= 0) {
          return prev;
        }
        return { ...prev, [trackId]: current + 1 };
      } else {
        if (current > 0) {
          return { ...prev, [trackId]: current - 1 };
        }
        if (
          effectiveDownvoteBudget === 0 ||
          Math.abs(current) >= maxDownPerSong ||
          remainingDownvotes <= 0
        ) {
          return prev;
        }
        return { ...prev, [trackId]: current - 1 };
      }
    });
  };

  const handleSubmitBallot = async () => {
    setConfirmOpen(false);
    setError('');
    setSaving(true);
    try {
      const entries: VoteEntry[] = ballotTracks
        .filter((t) => !t.isOwnSubmission)
        .map((t) => ({
          submissionId: t.id,
          points: pointsMap[t.id] ?? 0,
          comment: (commentsMap[t.id] ?? '').trim(),
        }))
        .filter((e) => e.points !== 0 || e.comment.length > 0);

      const res = await api.submitVotes(roundId, entries);
      if (!res.autoAdvancedTo) {
        showToast('Ballot submitted!', 'success');
      }
      await onVoted(res.autoAdvancedTo, res.nextRoundOpenedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit ballot.');
    } finally {
      setSaving(false);
    }
  };

  const downvotesSatisfied =
    !rules.requireAllDownvotes ||
    effectiveDownvoteBudget === 0 ||
    downvotesUsed === effectiveDownvoteBudget;
  const readyToSubmit =
    otherTracksCount === 0 || (positiveUsed === effectivePointBudget && downvotesSatisfied);

  return (
    <div className="stack-lg">
      {spotifyPlaylistUrl && (
        <div className="neu-card stack-md">
          <div className="row-between">
            <div>
              <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
                Round Spotify Playlist
              </h3>
              <p style={{ margin: '3px 0 0', fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                Tracks are shuffled anonymously so no one knows who picked what.
              </p>
            </div>
            <div className="row-gap">
              {spotifyPlaylistId && (
                <button
                  type="button"
                  className="btn btn-neu btn-sm"
                  onClick={() => setShowPlaylistEmbed((v) => !v)}
                >
                  <Play size={14} />
                  {showPlaylistEmbed ? 'Hide Playlist' : 'Listen Inline'}
                </button>
              )}
              <a
                href={spotifyPlaylistUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-spotify btn-sm"
              >
                Open in Spotify
                <ExternalLink size={14} />
              </a>
            </div>
          </div>
          {showPlaylistEmbed && spotifyPlaylistId && (
            <SpotifyEmbed kind="playlist" spotifyId={spotifyPlaylistId} title="Round Playlist" />
          )}
        </div>
      )}

      <div className="glass-panel voting-sticky-bar">
        <div className="row-gap" style={{ gap: 18 }}>
          <div>
            <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-muted)' }}>
              Upvotes Left
            </div>
            <div className="tabular-nums" style={{ fontSize: '1.25rem', fontWeight: 800 }}>
              {remainingPoints}{' '}
              <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                / {effectivePointBudget} {effectivePointBudget === 1 ? 'pt' : 'pts'}
              </span>
            </div>
          </div>

          {rules.downvotesPerRound > 0 && effectiveDownvoteBudget > 0 && (
            <div>
              <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-muted)' }}>
                Downvotes Left ({rules.requireAllDownvotes ? 'required' : 'optional'})
              </div>
              <div className="tabular-nums" style={{ fontSize: '1.05rem', fontWeight: 700 }}>
                {remainingDownvotes}{' '}
                <span style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                  / {effectiveDownvoteBudget} {effectiveDownvoteBudget === 1 ? 'pt' : 'pts'} (max -{Math.min(maxDownPerSong, effectiveDownvoteBudget)}/song
                  {effectiveDownvoteBudget < rules.downvotesPerRound ? ', capped for round size' : ''})
                </span>
              </div>
            </div>
          )}

          {rules.downvotesPerRound > 0 && effectiveDownvoteBudget === 0 && (
            <div aria-disabled="true" style={{ opacity: 0.7 }}>
              <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-muted)' }}>
                Downvotes
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.9rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                <Lock size={13} />
                Downvotes disabled for this round size
              </div>
            </div>
          )}

          {hasVoted && (
            <span className="phase-pill phase-RESULTS">
              <CheckCircle2 size={14} />
              Ballot Submitted (final)
            </span>
          )}
        </div>

        <button
          type="button"
          id="submit-ballot-btn"
          className="btn btn-primary"
          disabled={saving || !readyToSubmit || hasVoted}
          onClick={() => setConfirmOpen(true)}
        >
          {saving
            ? 'Submitting...'
            : otherTracksCount > 0 && remainingPoints > 0
              ? `Spend ${remainingPoints} more upvote${remainingPoints === 1 ? '' : 's'}`
              : otherTracksCount > 0 && !downvotesSatisfied
                ? `Assign ${remainingDownvotes} more downvote${remainingDownvotes === 1 ? '' : 's'}`
                : hasVoted
                  ? 'Ballot Locked'
                  : 'Cast Ballot'}
        </button>
      </div>

      {error && <div className="error-banner">{error}</div>}

      <Modal
        open={confirmOpen}
        labelledBy="confirm-ballot-title"
        onClose={() => setConfirmOpen(false)}
      >
        <div className="stack-md">
          <h2 id="confirm-ballot-title" className="modal-title">
            Submit final ballot?
          </h2>
          <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>
            Once submitted, your votes are final and cannot be changed.
          </p>
          <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-neu" onClick={() => setConfirmOpen(false)}>
              Go back
            </button>
            <button
              type="button"
              id="confirm-submit-ballot-btn"
              className="btn btn-primary"
              onClick={handleSubmitBallot}
            >
              Yes, submit
            </button>
          </div>
        </div>
      </Modal>

      <div className="stack-md">
        {ballotTracks.map((track, idx) => {
          const pts = pointsMap[track.id] ?? 0;
          const isPlayerOpen = Boolean(openPlayers[track.id]);

          return (
            <article key={track.id} className="neu-card result-card">
              <div className="result-card-header">
                <span
                  className="rank-badge tabular-nums result-card-rank"
                  style={{ width: 30, height: 30, fontSize: '0.8rem' }}
                >
                  {idx + 1}
                </span>
                <AlbumArt
                  url={track.albumArtUrl}
                  trackName={track.trackName}
                  className="result-card-art"
                />
                <div className="result-card-meta">
                  <p className="result-track-title">{track.trackName}</p>
                  <p className="result-track-artist">
                    {track.artistNames}
                    {track.durationMs > 0 ? ` · ${formatDuration(track.durationMs)}` : ''}
                  </p>
                </div>

                <div className="result-card-actions">
                  <div className="result-card-buttons">
                    <button
                      type="button"
                      className="btn btn-neu btn-sm"
                      onClick={() =>
                        setOpenPlayers((prev) => ({ ...prev, [track.id]: !prev[track.id] }))
                      }
                    >
                      <Play size={13} />
                      {isPlayerOpen ? 'Close' : 'Play'}
                    </button>
                    <a
                      href={track.spotifyUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="icon-btn"
                      title="Open track in Spotify"
                      aria-label={`Open ${track.trackName} in Spotify`}
                    >
                      <ExternalLink size={15} />
                    </a>
                  </div>
                </div>
              </div>

              {/* Comments are never shown before final results. */}
              {track.noteHiddenUntilResults && (
                <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', fontStyle: 'italic' }}>
                  Your comment is hidden until final results are revealed.
                </div>
              )}

              {isPlayerOpen && (
                <SpotifyEmbed kind="track" spotifyId={track.spotifyTrackId} title={track.trackName} />
              )}

              {track.isOwnSubmission ? (
                <div className="row-between">
                  <span className="phase-pill">
                    <Lock size={12} />
                    Your Submission (locked from self-voting)
                  </span>
                </div>
              ) : (
                <div className="row-between" style={{ gap: 12 }}>
                  <input
                    className="neu-input"
                    style={{ flex: 1, minWidth: 'min(190px, 100%)', padding: '10px 13px' }}
                    type="text"
                    maxLength={280}
                    placeholder={hasVoted ? 'No comment' : 'Leave a comment'}
                    aria-label={`Leave a comment on ${track.trackName}`}
                    value={commentsMap[track.id] ?? ''}
                    readOnly={hasVoted}
                    disabled={locked}
                    aria-readonly={hasVoted}
                    onChange={(e) => {
                      if (hasVoted) return;
                      setCommentsMap((prev) => ({ ...prev, [track.id]: e.target.value }));
                    }}
                  />

                  <div className="row-gap">
                    {(() => {
                      const canStepDown =
                        pts > 0 ||
                        (effectiveDownvoteBudget > 0 &&
                          Math.abs(pts) < maxDownPerSong &&
                          remainingDownvotes > 0);
                      const canStepUp =
                        pts < 0 || (pts < rules.maxPointsPerSong && remainingPoints > 0);

                      return (
                        <div className="stepper-shell">
                          <button
                            type="button"
                            className="stepper-btn"
                            aria-label={`Decrease points for ${track.trackName}`}
                            onClick={() => adjustPoints(track.id, -1)}
                            disabled={locked || !canStepDown}
                          >
                            <Minus size={14} />
                          </button>
                          <span
                            className={`stepper-value tabular-nums${
                              pts < 0 ? ' stepper-value-negative' : ''
                            }`}
                            style={{
                              color:
                                pts > 0
                                  ? 'var(--ink-primary)'
                                  : pts < 0
                                    ? 'var(--accent-danger)'
                                    : 'var(--ink-muted)',
                            }}
                          >
                            {pts > 0 ? `+${pts}` : pts}
                          </span>
                          <button
                            type="button"
                            className="stepper-btn"
                            aria-label={`Increase points for ${track.trackName}`}
                            onClick={() => adjustPoints(track.id, 1)}
                            disabled={locked || !canStepUp}
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
