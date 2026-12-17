import { useState } from 'react';
import { ExternalLink, Eye, Play, Sparkles } from 'lucide-react';
import type { LiveSubmissionResult } from '../lib/types';
import { AlbumArt } from './AlbumArt';
import { SpotifyEmbed } from './SpotifyEmbed';

interface LiveResultsPanelProps {
  liveResults: LiveSubmissionResult[];
  votedCount: number;
  totalMembers: number;
  spotifyPlaylistId: string | null;
  spotifyPlaylistUrl: string | null;
}

function tieLabel(item: LiveSubmissionResult): string | null {
  if (item.tieBreakerReason === 'more_voters') {
    return `Won tiebreaker · ${item.voterCount} voters`;
  }
  if (item.tieBreakerReason === 'highest_single_vote') {
    return `Won tiebreaker · +${item.highestSingleVote} top vote`;
  }
  if (item.tieBreakerReason === 'tied' || item.isTied) {
    return `Tied #${item.rank}`;
  }
  return null;
}

export function LiveResultsPanel({
  liveResults,
  votedCount,
  totalMembers,
  spotifyPlaylistId,
  spotifyPlaylistUrl,
}: LiveResultsPanelProps) {
  const [openPlayers, setOpenPlayers] = useState<Record<string, boolean>>({});
  const [showPlaylistEmbed, setShowPlaylistEmbed] = useState(false);

  return (
    <div className="stack-lg">
      <div className="neu-card stack-md">
        <div className="row-between">
          <div>
            <div className="row-gap">
              <Eye size={17} />
              <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
                Results So Far (Live)
              </h3>
              <span className="phase-pill phase-VOTING tabular-nums">
                <span className="phase-dot" />
                {votedCount} of {totalMembers} ballots in
              </span>
            </div>
            <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
              Unlocked because you voted — submitters and voters remain anonymous until voting closes.
            </p>
          </div>

          {spotifyPlaylistUrl && (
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
                Open Playlist
                <ExternalLink size={14} />
              </a>
            </div>
          )}
        </div>

        {showPlaylistEmbed && spotifyPlaylistId && (
          <SpotifyEmbed kind="playlist" spotifyId={spotifyPlaylistId} title="Round Playlist" />
        )}
      </div>

      <div className="stack-md">
        {liveResults.map((item) => {
          const isPlayerOpen = Boolean(openPlayers[item.submissionId]);
          const tieBadge = tieLabel(item);
          const rankClass =
            item.rank === 1
              ? 'rank-1'
              : item.rank === 2
                ? 'rank-2'
                : item.rank === 3
                  ? 'rank-3'
                  : '';

          return (
            <article key={item.submissionId} className="neu-card result-card">
              <div className="result-card-header">
                <span className={`rank-badge tabular-nums result-card-rank ${rankClass}`}>
                  #{item.rank}
                </span>

                <AlbumArt
                  url={item.albumArtUrl}
                  trackName={item.trackName}
                  className="result-card-art"
                />

                <div className="result-card-meta">
                  <h3 className="result-track-title">{item.trackName}</h3>
                  <p className="result-track-artist">
                    {item.artistNames}
                    {item.albumName ? ` · ${item.albumName}` : ''}
                  </p>
                  {(item.isOwnSubmission || tieBadge) && (
                    <div className="result-meta-footer">
                      {item.isOwnSubmission && (
                        <span className="phase-pill phase-RESULTS">Your Pick</span>
                      )}
                      {tieBadge && (
                        <span className="tie-pill">
                          <Sparkles size={11} />
                          {tieBadge}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="result-card-actions">
                  <div className="result-score-block">
                    <div className="result-score-total tabular-nums">
                      {item.totalPoints} pts
                    </div>
                    <div className="result-score-sub">
                      {item.voterCount} voter{item.voterCount === 1 ? '' : 's'}
                      {item.downvotes > 0 ? ` · -${item.downvotes} down` : ''}
                      {item.myPoints !== null && item.myPoints !== 0
                        ? ` · you: ${item.myPoints > 0 ? `+${item.myPoints}` : item.myPoints}`
                        : ''}
                    </div>
                  </div>

                  <div className="result-card-buttons">
                    <button
                      type="button"
                      className={`icon-btn${isPlayerOpen ? ' active' : ''}`}
                      aria-pressed={isPlayerOpen}
                      onClick={() =>
                        setOpenPlayers((prev) => ({
                          ...prev,
                          [item.submissionId]: !prev[item.submissionId],
                        }))
                      }
                      title="Preview song"
                      aria-label={`Play ${item.trackName}`}
                    >
                      <Play size={14} />
                    </button>
                    <a
                      href={item.spotifyUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="icon-btn"
                      title="Open in Spotify"
                      aria-label={`Open ${item.trackName} in Spotify`}
                    >
                      <ExternalLink size={14} />
                    </a>
                  </div>
                </div>
              </div>

              {item.note && (
                <div className="neu-inset result-note-box">
                  <span className="result-note-label">Submitter note</span>
                  <p className="result-note-text">{item.note}</p>
                </div>
              )}
              {!item.note && item.noteHiddenUntilResults && (
                <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', fontStyle: 'italic' }}>
                  Your comment is hidden until voting ends.
                </div>
              )}

              {isPlayerOpen && (
                <SpotifyEmbed kind="track" spotifyId={item.spotifyTrackId} title={item.trackName} />
              )}

              {item.anonymousComments.length > 0 && (
                <div className="result-voters-list">
                  {item.anonymousComments.map((c, idx) => {
                    const commentText = c.comment.trim();
                    const scoreClass =
                      c.points > 0
                        ? 'is-positive'
                        : c.points < 0
                          ? 'is-negative'
                          : 'is-neutral';

                    return (
                      <div
                        key={idx}
                        className={`result-voter-row${commentText ? ' has-comment' : ''}`}
                      >
                        <div className="result-voter-header">
                          <span className="result-voter-name" style={{ color: 'var(--ink-secondary)' }}>
                            {c.isMyVote ? 'You' : 'Anonymous'}
                          </span>
                          <span className={`result-vote-badge tabular-nums ${scoreClass}`}>
                            {c.points > 0 ? `+${c.points}` : c.points}
                          </span>
                        </div>
                        {commentText && <p className="result-voter-comment">{commentText}</p>}
                      </div>
                    );
                  })}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
