import { useState } from 'react';
import { ExternalLink, ListMusic, Play, Sparkles, Trophy } from 'lucide-react';
import { plural } from '../lib/format';
import type { RankedSubmissionResult } from '../lib/types';
import { AlbumArt } from './AlbumArt';
import { AvatarChip } from './AvatarChip';
import { SpotifyEmbed } from './SpotifyEmbed';

interface ResultsRevealProps {
  results: RankedSubmissionResult[];
  spotifyPlaylistId: string | null;
  spotifyPlaylistUrl: string | null;
  /** Host only: publishes the playlist if the round finished without one. */
  onPublishPlaylist?: () => void;
  publishBusy?: boolean;
  publishLabel?: string;
}

function tieReasonText(item: RankedSubmissionResult): string | null {
  if (item.tieBreakerReason === 'more_voters') {
    return `Tiebreaker · ${plural(item.voterCount, 'upvoter')}`;
  }
  if (item.tieBreakerReason === 'highest_single_vote') {
    return `Tiebreaker · +${item.highestSingleVote} top vote`;
  }
  if (item.tieBreakerReason === 'tied' || item.isTied) {
    return `Tied #${item.rank}`;
  }
  return null;
}

export function ResultsReveal({
  results,
  spotifyPlaylistId,
  spotifyPlaylistUrl,
  onPublishPlaylist,
  publishBusy = false,
  publishLabel,
}: ResultsRevealProps) {
  const [openPlayers, setOpenPlayers] = useState<Record<string, boolean>>({});
  const [showPlaylistEmbed, setShowPlaylistEmbed] = useState(false);

  if (results.length === 0) {
    return (
      <div className="neu-card" style={{ textAlign: 'center', padding: 36 }}>
        <p style={{ margin: 0, color: 'var(--ink-secondary)' }}>
          No tracks were submitted in this round.
        </p>
      </div>
    );
  }

  return (
    <div className="stack-lg">
      <div className="neu-card stack-md">
        <div className="row-between">
          <div className="row-gap">
            <Trophy size={18} />
            <span style={{ fontWeight: 800 }}>Round Playlist & Final Standings</span>
          </div>
          <div className="row-gap">
            {spotifyPlaylistUrl ? (
              <>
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
              </>
            ) : onPublishPlaylist ? (
              <button
                type="button"
                id="results-publish-playlist-btn"
                className="btn btn-spotify btn-sm"
                disabled={publishBusy}
                onClick={onPublishPlaylist}
              >
                <ListMusic size={15} />
                {publishLabel}
              </button>
            ) : (
              <span className="field-label">The host hasn&apos;t published it yet</span>
            )}
          </div>
        </div>
        {showPlaylistEmbed && spotifyPlaylistId && (
          <SpotifyEmbed kind="playlist" spotifyId={spotifyPlaylistId} title="Round Playlist" />
        )}
      </div>

      <div className="stack-md">
        {results.map((item) => {
          const isPlayerOpen = Boolean(openPlayers[item.submissionId]);
          const tieBadge = tieReasonText(item);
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
                  <div className="result-meta-footer">
                    <span className="result-submitter-chip">
                      <AvatarChip
                        name={item.submitterDisplayName}
                        avatarHue={item.submitterAvatarHue}
                        avatarUrl={item.submitterAvatarUrl}
                        size={20}
                        fontSize="0.58rem"
                        noBorder
                      />
                      <span>
                        Picked by <strong>{item.submitterDisplayName}</strong>
                      </span>
                    </span>
                    {tieBadge && (
                      <span className="tie-pill">
                        <Sparkles size={11} />
                        {tieBadge}
                      </span>
                    )}
                  </div>
                </div>

                <div className="result-card-actions">
                  <div className="result-score-block">
                    <div className="result-score-total tabular-nums">
                      {plural(item.totalPoints, 'pt')}
                    </div>
                    <div className="result-score-sub">
                      {plural(item.voterCount, 'upvoter')}
                      {item.downvotes > 0 ? ` · ${plural(item.downvotes, 'downvote')}` : ''}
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
                  <span className="result-note-label">{item.submitterDisplayName}</span>
                  <p className="result-note-text">{item.note}</p>
                </div>
              )}

              {isPlayerOpen && (
                <SpotifyEmbed kind="track" spotifyId={item.spotifyTrackId} title={item.trackName} />
              )}

              {item.voters.length > 0 && (
                <div className="result-voters-list">
                  {item.voters.map((v) => {
                    const commentText = v.comment.trim();
                    const scoreClass =
                      v.points > 0
                        ? 'is-positive'
                        : v.points < 0
                          ? 'is-negative'
                          : 'is-neutral';

                    return (
                      <div
                        key={v.voterUserId}
                        className={`result-voter-row${commentText ? ' has-comment' : ''}`}
                      >
                        <div className="result-voter-header">
                          <div className="result-voter-identity">
                            <AvatarChip
                              name={v.voterDisplayName}
                              avatarHue={v.voterAvatarHue}
                              avatarUrl={v.voterAvatarUrl}
                              size={22}
                              fontSize="0.62rem"
                              noBorder
                            />
                            <span className="result-voter-name">{v.voterDisplayName}</span>
                          </div>
                          <span className={`result-vote-badge tabular-nums ${scoreClass}`}>
                            {v.points > 0 ? `+${v.points}` : v.points}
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
