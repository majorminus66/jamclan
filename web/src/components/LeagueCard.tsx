import { AlertCircle, ArrowRight, CheckCircle2, Clock, Crown, Trophy } from 'lucide-react';
import { Link } from 'react-router-dom';
import { deadlineModeLabel, formatDeadline, formatTimeRemaining, phaseLabel } from '../lib/format';
import type { LeagueListItem } from '../lib/types';
import { AvatarChip } from './AvatarChip';

interface LeagueCardProps {
  league: LeagueListItem;
}

export function LeagueCard({ league }: LeagueCardProps) {
  const active = league.activeRound;
  const isCompleted = Boolean(league.isCompleted);
  const voteNeeded = !isCompleted && active?.status === 'VOTING' && !active.userHasVoted;
  const pickNeeded = !isCompleted && active?.status === 'SUBMITTING' && !active.userHasSubmitted;
  const totalMembers = Math.max(1, league.memberCount);

  let progressDone = 0;
  let progressLabel = 'No active round yet';
  let ctaLabel = 'Open league';

  if (active) {
    if (active.status === 'SUBMITTING') {
      progressDone = active.submittedCount;
      progressLabel = `${active.submittedCount} of ${totalMembers} submitted`;
      ctaLabel = active.userHasSubmitted ? 'Edit pick' : 'Submit track';
    } else if (active.status === 'VOTING') {
      progressDone = active.votedCount;
      progressLabel = `${active.votedCount} of ${totalMembers} voted`;
      ctaLabel = active.userHasVoted ? 'View ballot' : 'Cast ballot';
    } else if (active.status === 'RESULTS') {
      progressDone = totalMembers;
      progressLabel = isCompleted ? 'Season complete' : 'Round complete';
      ctaLabel = isCompleted ? 'View final standings' : 'View results';
    } else {
      progressLabel = active.opensAt
        ? `Opens ${formatDeadline(active.opensAt)}`
        : 'Upcoming';
      ctaLabel = 'View round';
    }
  }

  const pct = Math.min(100, Math.round((progressDone / totalMembers) * 100));
  const activeDeadlineIso =
    active?.status === 'SUBMITTING'
      ? active.submissionDeadline
      : active?.status === 'VOTING'
        ? active.votingDeadline
        : active?.status === 'DRAFT'
          ? (active.opensAt ?? null)
          : null;
  const timeRemaining = formatTimeRemaining(activeDeadlineIso);

  return (
    <Link
      to={`/league/${league.id}`}
      className="neu-card neu-card-interactive"
      aria-label={`Open ${league.name}`}
    >
      <div className="league-card-top">
        <div style={{ minWidth: 0 }}>
          <div className="row-gap" style={{ gap: 8 }}>
            <h3 className="league-card-title">{league.name}</h3>
            {league.role === 'host' && (
              <span
                title="You host this league"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  color: 'var(--ink-secondary)',
                }}
              >
                <Crown size={15} />
              </span>
            )}
          </div>
          {league.description && <p className="league-card-desc">{league.description}</p>}
        </div>

        {isCompleted ? (
          <span className="phase-pill phase-COMPLETE">
            <Trophy size={13} />
            Season Complete
          </span>
        ) : (
          <span className={`phase-pill phase-${active?.status ?? 'DRAFT'}`}>
            <span className="phase-dot" />
            {active ? phaseLabel(active.status) : 'New'}
          </span>
        )}
      </div>

      <div className="neu-inset league-round-box">
        {active ? (
          <>
            <div className="league-round-meta">
              <span>Round {active.roundNumber}</span>
              <span className="tabular-nums">
                {progressLabel}
                {timeRemaining ? ` · ${timeRemaining}` : ''}
              </span>
            </div>
            <p className="league-round-prompt">{active.prompt}</p>
            {pickNeeded && (
              <span className="action-needed-pill" role="status">
                <AlertCircle size={14} />
                Action needed: Submit
              </span>
            )}
            {!isCompleted && active.status === 'SUBMITTING' && active.userHasSubmitted && (
              <span className="status-done-pill">
                <CheckCircle2 size={14} />
                Pick saved
              </span>
            )}
            {voteNeeded && (
              <span className="action-needed-pill" role="status">
                <AlertCircle size={14} />
                Action needed: Vote
              </span>
            )}
            {!isCompleted && active.status === 'VOTING' && active.userHasVoted && (
              <span className="status-done-pill">
                <CheckCircle2 size={14} />
                You voted
              </span>
            )}
            <div className="progress-well" aria-hidden="true">
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </>
        ) : (
          <>
            <div className="league-round-meta">
              <span>Ready to start</span>
              <span className="row-gap" style={{ gap: 4 }}>
                <Clock size={12} />
                {deadlineModeLabel(league.deadlines.mode)}
              </span>
            </div>
            <p className="league-round-prompt" style={{ color: 'var(--ink-secondary)' }}>
              No rounds scheduled for this league
            </p>
          </>
        )}
      </div>

      <div className="league-card-footer">
        <div className="row-gap">
          <div className="avatar-stack">
            {league.membersPreview.slice(0, 4).map((m) => (
              <AvatarChip
                key={m.userId}
                name={m.displayName}
                avatarHue={m.avatarHue}
                avatarUrl={m.avatarUrl}
              />
            ))}
          </div>
          <span style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
            {league.memberCount} {league.memberCount === 1 ? 'player' : 'players'}
          </span>
        </div>

        <span
          className="row-gap"
          style={{
            gap: 5,
            fontSize: '0.86rem',
            fontWeight: 700,
            color: 'var(--ink-primary)',
          }}
        >
          {ctaLabel}
          <ArrowRight size={15} />
        </span>
      </div>
    </Link>
  );
}
