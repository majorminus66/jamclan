import { useState } from 'react';
import { ExternalLink, MessageSquare, Play, Sparkles, Trophy } from 'lucide-react';
import type { RankedSubmissionResult } from '../lib/types';
import { AvatarChip } from './AvatarChip';
import { SpotifyEmbed } from './SpotifyEmbed';

interface ResultsRevealProps {
  results: RankedSubmissionResult[];
  spotifyPlaylistId: string | null;
  spotifyPlaylistUrl: string | null;
}

function tieReasonText(item: RankedSubmissionResult): string | null {
  if (item.tieBreakerReason === 'more_voters') {
    return `Tiebreaker · ${item.voterCount} voters`;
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
      {spotifyPlaylistUrl && (
        <div className="neu-card stack-md">
          <div className="row-between">
            <div className="row-gap">
              <Trophy size={18} />
              <span style={{ fontWeight: 800 }}>Round Playlist & Final Standings</span>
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
                Open Playlist
                <ExternalLink size={14} />
              </a>
            </div>
          </div>
          {showPlaylistEmbed && spotifyPlaylistId && (
            <SpotifyEmbed kind="playlist" spotifyId={spotifyPlaylistId} title="Round Playlist" />
          )}
        </div>
      )}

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
            <article key={item.submissionId} className="neu-card" style={{ padding: 22, gap: 14 }}>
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
                      {tieBadge && (
                        <span className="tie-pill">
                          <Sparkles size={11} />
                          {tieBadge}
                        </span>
                      )}
                    </div>
                    <p className="track-artist">{item.artistNames}</p>
                    <div className="row-gap" style={{ marginTop: 6, gap: 7 }}>
                      <AvatarChip
                        name={item.submitterDisplayName}
                        avatarHue={item.submitterAvatarHue}
                        avatarUrl={item.submitterAvatarUrl}
                        size={22}
                        fontSize="0.62rem"
                        noBorder
                      />
                      <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                        Picked by {item.submitterDisplayName}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="row-gap">
                  <div style={{ textAlign: 'right' }}>
                    <div
                      className="tabular-nums"
                      style={{ fontSize: '1.35rem', fontWeight: 800, lineHeight: 1 }}
                    >
                      {item.totalPoints} pts
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)', marginTop: 3 }}>
                      {item.voterCount} voter{item.voterCount === 1 ? '' : 's'}
                      {item.downvotes > 0 ? ` · ${item.downvotes} downvote` : ''}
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
                    padding: '10px 14px',
                    fontSize: '0.86rem',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  <strong>{item.submitterDisplayName}:</strong> “{item.note}”
                </div>
              )}

              {isPlayerOpen && (
                <SpotifyEmbed kind="track" spotifyId={item.spotifyTrackId} title={item.trackName} />
              )}

              {item.voters.length > 0 && (
                <div className="stack-sm" style={{ paddingTop: 2 }}>
                  {item.voters.map((v) => (
                    <div
                      key={v.voterUserId}
                      className="row-between"
                      style={{
                        fontSize: '0.84rem',
                        padding: '7px 12px',
                        borderRadius: 12,
                        background: 'rgba(255, 255, 255, 0.45)',
                      }}
                    >
                      <div className="row-gap" style={{ gap: 8 }}>
                        <AvatarChip
                          name={v.voterDisplayName}
                          avatarHue={v.voterAvatarHue}
                          avatarUrl={v.voterAvatarUrl}
                          size={22}
                          fontSize="0.62rem"
                          noBorder
                        />
                        <span style={{ fontWeight: 700 }}>{v.voterDisplayName}</span>
                        {v.comment && (
                          <span
                            className="row-gap"
                            style={{ gap: 5, color: 'var(--ink-secondary)' }}
                          >
                            <MessageSquare size={12} />
                            “{v.comment}”
                          </span>
                        )}
                      </div>
                      <span
                        className="tabular-nums"
                        style={{
                          fontWeight: 800,
                          color: v.points < 0 ? 'var(--accent-danger)' : 'var(--ink-primary)',
                        }}
                      >
                        {v.points > 0 ? `+${v.points}` : v.points}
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
