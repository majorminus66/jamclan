import { useState } from 'react';
import { Flame, Handshake, HeartHandshake, ShieldAlert, Swords } from 'lucide-react';
import { oneDecimal, plural, signedPts } from '../lib/format';
import type { UserRelationshipSummary } from '../lib/types';
import { AvatarChip } from './AvatarChip';

interface RelationshipsPanelProps {
  primaryLabel?: string;
  secondaryLabel?: string;
  primary: UserRelationshipSummary | null;
  secondary?: UserRelationshipSummary | null;
  title?: string;
  subtitle?: string;
}

export function RelationshipsPanel({
  primaryLabel = 'This League',
  secondaryLabel = 'All-Time Together',
  primary,
  secondary = null,
  title = 'Your League Dynamics',
  subtitle,
}: RelationshipsPanelProps) {
  const hasSecondary = Boolean(secondary && secondary.leaguesCount > 0);
  const [scope, setScope] = useState<'primary' | 'secondary'>(
    hasSecondary && !primary ? 'secondary' : 'primary'
  );

  const active = scope === 'secondary' && hasSecondary ? secondary : primary ?? secondary;
  if (!active) return null;

  const hasAnyCard = Boolean(
    active.biggestFan || active.greatestCritic || active.topAlly || active.topEnemy
  );
  if (!hasAnyCard) return null;

  // Describe exactly what the selected toggle covers: the primary scope is this league's
  // completed rounds (the league may still be in progress); the secondary scope is every
  // completed league you've shared with these players.
  const showingSecondary = active === secondary && active !== primary;
  const defaultSubtitle = showingSecondary
    ? `Fan loyalty and voting alignment across ${plural(active.leaguesCount, 'completed league')} together.`
    : primaryLabel === 'This League'
      ? 'Fan loyalty and voting alignment from completed rounds in this league.'
      : `Fan loyalty and voting alignment from ${primaryLabel.toLowerCase()}.`;

  return (
    <section className="stack-md" aria-label={title}>
      <div className="row-between">
        <div>
          <h3 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 800 }}>{title}</h3>
          <p style={{ margin: '2px 0 0', fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
            {subtitle ?? defaultSubtitle}
          </p>
        </div>

        {primary && hasSecondary && (
          <div className="neu-tabs" role="tablist" aria-label="Stats scope">
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'primary'}
              className={`neu-tab ${scope === 'primary' ? 'active' : ''}`}
              onClick={() => setScope('primary')}
            >
              {primaryLabel}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'secondary'}
              className={`neu-tab ${scope === 'secondary' ? 'active' : ''}`}
              onClick={() => setScope('secondary')}
            >
              {secondaryLabel} ({secondary!.leaguesCount})
            </button>
          </div>
        )}
      </div>

      <div className="grid-4">
        <div className="neu-card dyn-card">
          <div className="dyn-card-label">
            <HeartHandshake size={14} color="#158d46" />
            <span>Biggest Fan</span>
          </div>
          {active.biggestFan ? (
            <>
              <div className="row-gap" style={{ gap: 9 }}>
                <AvatarChip
                  name={active.biggestFan.displayName}
                  avatarHue={active.biggestFan.avatarHue}
                  avatarUrl={active.biggestFan.avatarUrl}
                  size={28}
                  fontSize="0.68rem"
                  noBorder
                />
                <div style={{ fontWeight: 800, fontSize: '1rem' }}>
                  {active.biggestFan.displayName}
                </div>
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                Gave you <strong>{signedPts(active.biggestFan.points)}</strong> ({oneDecimal(active.biggestFan.avgPointsPerRound)}/rd)
              </div>
              {active.biggestFanOf && (
                <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  You favored: <strong>{active.biggestFanOf.displayName}</strong> ({signedPts(active.biggestFanOf.points)})
                </div>
              )}
            </>
          ) : (
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              No fan data recorded yet.
            </p>
          )}
        </div>

        <div className="neu-card dyn-card">
          <div className="dyn-card-label">
            <ShieldAlert size={14} color="#d9486b" />
            <span>Greatest Critic</span>
          </div>
          {active.greatestCritic ? (
            <>
              <div className="row-gap" style={{ gap: 9 }}>
                <AvatarChip
                  name={active.greatestCritic.displayName}
                  avatarHue={active.greatestCritic.avatarHue}
                  avatarUrl={active.greatestCritic.avatarUrl}
                  size={28}
                  fontSize="0.68rem"
                  noBorder
                />
                <div style={{ fontWeight: 800, fontSize: '1rem' }}>
                  {active.greatestCritic.displayName}
                </div>
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                Gave you <strong>{signedPts(active.greatestCritic.points)} net</strong> across{' '}
                {plural(active.greatestCritic.roundsScored, 'round')}
              </div>
              {(active.greatestCritic.upvotes > 0 || active.greatestCritic.downvotes > 0) && (
                <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  {signedPts(active.greatestCritic.upvotes)} up ·{' '}
                  {plural(active.greatestCritic.downvotes, 'downvote')}
                </div>
              )}
              {active.greatestCriticOf && (
                <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  Your toughest score: <strong>{active.greatestCriticOf.displayName}</strong> ({signedPts(active.greatestCriticOf.points)})
                </div>
              )}
            </>
          ) : (
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              Not enough contrast yet.
            </p>
          )}
        </div>

        <div className="neu-card dyn-card">
          <div className="dyn-card-label">
            <Handshake size={14} color="#4e79c7" />
            <span>Taste Ally</span>
          </div>
          {active.topAlly ? (
            <>
              <div className="row-gap" style={{ gap: 9 }}>
                <AvatarChip
                  name={active.topAlly.displayName}
                  avatarHue={active.topAlly.avatarHue}
                  avatarUrl={active.topAlly.avatarUrl}
                  size={28}
                  fontSize="0.68rem"
                  noBorder
                />
                <div style={{ fontWeight: 800, fontSize: '1rem' }}>
                  {active.topAlly.displayName}
                </div>
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                <strong>{active.topAlly.similarityPct}% taste match</strong> across {plural(active.topAlly.sharedTracks, 'track')}
              </div>
              {active.allies.length > 1 && (
                <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  Also aligned: {active.allies.slice(1, 3).map((a) => `${a.displayName} (${a.similarityPct}%)`).join(', ')}
                </div>
              )}
            </>
          ) : (
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              Vote across more tracks to spot allies.
            </p>
          )}
        </div>

        <div className="neu-card dyn-card">
          <div className="dyn-card-label">
            <Swords size={14} color="#8c52ff" />
            <span>Taste Rival</span>
          </div>
          {active.topEnemy ? (
            <>
              <div className="row-gap" style={{ gap: 9 }}>
                <AvatarChip
                  name={active.topEnemy.displayName}
                  avatarHue={active.topEnemy.avatarHue}
                  avatarUrl={active.topEnemy.avatarUrl}
                  size={28}
                  fontSize="0.68rem"
                  noBorder
                />
                <div style={{ fontWeight: 800, fontSize: '1rem' }}>
                  {active.topEnemy.displayName}
                </div>
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                <strong>{active.topEnemy.similarityPct}% alignment</strong> across {plural(active.topEnemy.sharedTracks, 'track')}
              </div>
              {active.enemies.length > 1 && (
                <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  Also opposed: {active.enemies.slice(1, 3).map((e) => `${e.displayName} (${e.similarityPct}%)`).join(', ')}
                </div>
              )}
            </>
          ) : (
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
              <Flame size={12} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />
              No opposite-taste rival yet.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
