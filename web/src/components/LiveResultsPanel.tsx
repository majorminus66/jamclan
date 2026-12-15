import { useState } from 'react';
import { ExternalLink, Eye, MessageSquare, Play, Sparkles } from 'lucide-react';
import type { LiveSubmissionResult } from '../lib/types';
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
            <article key={item.submissionId} className="neu-card" style={{ padding: 20, gap: 12 }}>
              <div className="row-between" style={{ alignItems: 'flex-start' }}>
                <div className="row-gap" style={{ minWidth: 0, flex: 1 }}>
                  <span className={`rank-badge tabular-nums ${rankClass}`}>#{item.rank}</span>

                  {item.albumArtUrl ? (
                    <img src={item.albumArtUrl} alt="" className="track-art" />
                  ) : (
                    <div className="track-art" />
                  )}

                  <div className="track-meta">
                    <div className="row-gap" style={{ gap: 8 }}>
                      <p className="track-title" style={{ margin: 0 }}>{item.trackName}</p>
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
                    <p className="track-artist">{item.artistNames}</p>
                  </div>
                </div>

                <div className="row-gap">
                  <div style={{ textAlign: 'right' }}>
                    <div
                      className="tabular-nums"
                      style={{ fontSize: '1.3rem', fontWeight: 800, lineHeight: 1 }}
                    >
                      {item.totalPoints} pts
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)', marginTop: 3 }}>
                      {item.voterCount} voter{item.voterCount === 1 ? '' : 's'}
                      {item.downvotes > 0 ? ` · -${item.downvotes} down` : ''}
                      {item.myPoints !== null && item.myPoints !== 0
                        ? ` · you: ${item.myPoints > 0 ? `+${item.myPoints}` : item.myPoints}`
                        : ''}
                    </div>
                  </div>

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

              {item.note && (
                <div
                  className="neu-inset"
                  style={{
                    padding: '9px 13px',
                    fontSize: '0.84rem',
                    color: 'var(--ink-secondary)',
                    fontStyle: 'italic',
                  }}
                >
                  “{item.note}”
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
                <div className="stack-sm">
                  {item.anonymousComments.map((c, idx) => (
                    <div
                      key={idx}
                      className="row-between"
                      style={{
                        fontSize: '0.84rem',
                        padding: '7px 12px',
                        borderRadius: 12,
                        background: 'rgba(255, 255, 255, 0.45)',
                      }}
                    >
                      <div className="row-gap" style={{ gap: 7, color: 'var(--ink-secondary)' }}>
                        <MessageSquare size={12} />
                        <span>“{c.comment}”</span>
                        <span style={{ fontSize: '0.76rem', color: 'var(--ink-muted)', fontWeight: 700 }}>
                          {c.isMyVote ? '(You)' : '(Anonymous)'}
                        </span>
                      </div>
                      <span
                        className="tabular-nums"
                        style={{
                          fontWeight: 800,
                          color: c.points < 0 ? 'var(--accent-danger)' : 'var(--ink-primary)',
                        }}
                      >
                        {c.points > 0 ? `+${c.points}` : c.points}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
