import { Flame, HeartHandshake, Sparkles } from 'lucide-react';
import { oneDecimal, plural } from '../lib/format';
import type { LeaderboardEntry, LeagueAwards, UserRelationshipSummary } from '../lib/types';
import { AvatarChip } from './AvatarChip';
import { RelationshipsPanel } from './RelationshipsPanel';

interface LeaderboardProps {
  standings: LeaderboardEntry[];
  awards: LeagueAwards;
  relationships?: {
    thisLeague: UserRelationshipSummary | null;
    allTime: UserRelationshipSummary | null;
  };
}

export function Leaderboard({ standings, awards, relationships }: LeaderboardProps) {
  const hasAwards = Boolean(awards.crowdPleaser || awards.biggestFan || awards.polarizingPick);

  return (
    <div className="stack-lg">
      {hasAwards && (
        <div className="grid-3">
          {awards.crowdPleaser && (
            <div className="neu-card" style={{ padding: 20, gap: 8 }}>
              <div className="row-gap" style={{ color: 'var(--ink-secondary)', fontSize: '0.8rem', fontWeight: 700 }}>
                <Sparkles size={15} />
                CROWD PLEASER
              </div>
              <div style={{ fontWeight: 800, fontSize: '1.04rem' }}>
                {awards.crowdPleaser.trackName}
              </div>
              <div style={{ fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                Picked by {awards.crowdPleaser.submitterName} ·{' '}
                {plural(awards.crowdPleaser.voterCount, 'upvoter')} ({plural(awards.crowdPleaser.totalPoints, 'pt')})
              </div>
            </div>
          )}

          {awards.biggestFan && (
            <div className="neu-card" style={{ padding: 20, gap: 8 }}>
              <div className="row-gap" style={{ color: 'var(--ink-secondary)', fontSize: '0.8rem', fontWeight: 700 }}>
                <HeartHandshake size={15} />
                BIGGEST FAN
              </div>
              <div style={{ fontWeight: 800, fontSize: '1.04rem' }}>
                {awards.biggestFan.fromName} → {awards.biggestFan.toName}
              </div>
              <div style={{ fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                Awarded {plural(awards.biggestFan.totalPointsGiven, 'total point')} across completed rounds
              </div>
            </div>
          )}

          {awards.polarizingPick && (
            <div className="neu-card" style={{ padding: 20, gap: 8 }}>
              <div className="row-gap" style={{ color: 'var(--ink-secondary)', fontSize: '0.8rem', fontWeight: 700 }}>
                <Flame size={15} />
                BOLDEST / POLARIZING
              </div>
              <div style={{ fontWeight: 800, fontSize: '1.04rem' }}>
                {awards.polarizingPick.trackName}
              </div>
              <div style={{ fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
                {awards.polarizingPick.submitterName} · +{plural(awards.polarizingPick.positivePoints, 'pt')} ·{' '}
                {plural(awards.polarizingPick.downvotes, 'downvote')}
              </div>
            </div>
          )}
        </div>
      )}

      {relationships && (relationships.thisLeague || relationships.allTime) && (
        <RelationshipsPanel
          primaryLabel="This League"
          secondaryLabel="All-Time Together"
          primary={relationships.thisLeague}
          secondary={relationships.allTime}
        />
      )}

      <div className="neu-card table-scroll">
        <table className="standings-table">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Player</th>
              <th>Points</th>
              <th title="Unique players who gave this player positive points">Upvoters</th>
              <th>Wins</th>
              <th>Avg / Rd</th>
              <th>Top Track</th>
            </tr>
          </thead>
          <tbody>
            {standings.map((entry) => (
              <tr key={entry.userId}>
                <td className="tabular-nums" style={{ fontWeight: 800 }}>
                  <div className="row-gap" style={{ gap: 6 }}>
                    <span>#{entry.rank}</span>
                    {entry.tieBreakerReason === 'more_voters' && (
                      <span className="tie-pill" title="Won tiebreaker by unique upvoters">
                        TB
                      </span>
                    )}
                    {entry.isTied && (
                      <span className="tie-pill" title="Tied on points and total upvoters">
                        Tied
                      </span>
                    )}
                  </div>
                </td>
                <td>
                  <div className="row-gap" style={{ gap: 10 }}>
                    <AvatarChip
                      name={entry.displayName}
                      avatarHue={entry.avatarHue}
                      avatarUrl={entry.avatarUrl}
                      size={28}
                      fontSize="0.7rem"
                      noBorder
                    />
                    <div>
                      <div style={{ fontWeight: 700 }}>{entry.displayName}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                        @{entry.username}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="tabular-nums" style={{ fontWeight: 800, fontSize: '1rem' }}>
                  {entry.totalPoints}
                </td>
                <td className="tabular-nums" style={{ color: 'var(--ink-secondary)' }}>
                  {entry.totalVoters}
                </td>
                <td className="tabular-nums">{entry.roundWins}</td>
                <td className="tabular-nums">{oneDecimal(entry.averagePointsPerRound)}</td>
                <td>
                  {entry.bestTrack ? (
                    <span style={{ fontSize: '0.86rem' }}>
                      <strong>{entry.bestTrack.trackName}</strong> ({plural(entry.bestTrack.points, 'pt')})
                    </span>
                  ) : (
                    <span style={{ color: 'var(--ink-muted)', fontSize: '0.84rem' }}>—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
