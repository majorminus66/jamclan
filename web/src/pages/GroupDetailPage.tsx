import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Award, Copy, Crown, Flame, Plus, Sparkles, Trophy, Users } from 'lucide-react';
import { AvatarChip } from '../components/AvatarChip';
import { CreateLeagueModal } from '../components/CreateLeagueModal';
import { RelationshipsPanel } from '../components/RelationshipsPanel';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { phaseLabel } from '../lib/format';
import type { GroupDetailPayload, GroupListItem } from '../lib/types';

type GroupTab = 'overview' | 'leagues';

export function GroupDetailPage() {
  const { groupId = '' } = useParams();
  const { user, openAuthModal } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [data, setData] = useState<GroupDetailPayload | null>(null);
  const [allGroups, setAllGroups] = useState<GroupListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<GroupTab>('overview');
  const [createLeagueOpen, setCreateLeagueOpen] = useState(false);

  const loadGroup = useCallback(async () => {
    if (!user || !groupId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [detailRes, listRes] = await Promise.all([
        api.getGroup(groupId),
        api.listGroups().catch(() => ({ groups: [] as GroupListItem[] })),
      ]);
      setData(detailRes);
      setAllGroups(listRes.groups);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load group.');
    } finally {
      setLoading(false);
    }
  }, [groupId, user]);

  useEffect(() => {
    void loadGroup();
  }, [loadGroup]);

  const copyInviteCode = async () => {
    if (!data) return;
    await navigator.clipboard.writeText(data.group.inviteCode).catch(() => {});
    showToast(`Copied group invite code: ${data.group.inviteCode}`, 'success');
  };

  if (!user) {
    return (
      <main className="page-container" style={{ paddingTop: 28 }}>
        <div className="neu-card" style={{ padding: 36, textAlign: 'center', alignItems: 'center' }}>
          <h1 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 800 }}>Sign in to view this group</h1>
          <button type="button" className="btn btn-primary" style={{ marginTop: 14 }} onClick={openAuthModal}>
            Sign In
          </button>
        </div>
      </main>
    );
  }

  if (loading) {
    return (
      <main className="page-container" style={{ paddingTop: 28 }}>
        <div className="neu-card" style={{ padding: 36 }}>
          Loading group stats...
        </div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="page-container" style={{ paddingTop: 28 }}>
        <div className="stack-md">
          <Link to="/groups" className="btn btn-neu btn-sm" style={{ alignSelf: 'flex-start' }}>
            <ArrowLeft size={15} />
            All Groups
          </Link>
          <div className="error-banner">{error || 'Group not found.'}</div>
        </div>
      </main>
    );
  }

  const { group, summary, members, highlights, standings, leagues, myRelationships } = data;

  const highlightCards = [
    {
      label: 'Most Points',
      icon: Trophy,
      color: '#d99a1e',
      leader: highlights.mostPoints,
      suffix: 'pts total',
      empty: 'Finish a round to crown the points leader.',
    },
    {
      label: 'League Victories',
      icon: Crown,
      color: '#7c58e6',
      leader: highlights.mostLeagueVictories,
      suffix: highlights.mostLeagueVictories?.value === 1 ? 'league won' : 'leagues won',
      empty: 'Complete a league to track season champions.',
    },
    {
      label: 'Round Victories',
      icon: Award,
      color: '#158d46',
      leader: highlights.mostRoundVictories,
      suffix: highlights.mostRoundVictories?.value === 1 ? 'round won' : 'rounds won',
      empty: 'No completed round winners yet.',
    },
    {
      label: 'Most Downvotes',
      icon: Flame,
      color: '#d9486b',
      leader: highlights.mostDownvotesReceived,
      suffix: 'downvote pts received',
      secondary: highlights.mostDownvotesGiven
        ? `Harshest critic: ${highlights.mostDownvotesGiven.displayName} (-${highlights.mostDownvotesGiven.value})`
        : null,
      empty: 'No downvotes dropped yet.',
    },
  ];

  return (
    <main className="page-container" style={{ paddingTop: 22 }}>
      <div className="stack-lg">
        <div className="row-between">
          <Link to="/groups" className="btn btn-neu btn-sm">
            <ArrowLeft size={15} />
            All Groups
          </Link>

          <div className="row-gap">
            <button type="button" className="btn btn-glass btn-sm" onClick={copyInviteCode}>
              <Copy size={14} />
              Crew Code: <strong style={{ letterSpacing: '0.08em' }}>{group.inviteCode}</strong>
            </button>
            <button
              type="button"
              id="group-new-league-btn"
              className="btn btn-primary btn-sm"
              onClick={() => setCreateLeagueOpen(true)}
            >
              <Plus size={15} />
              Start New League with Crew
            </button>
          </div>
        </div>

        <section className="neu-card">
          <div className="row-between" style={{ alignItems: 'flex-start' }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 'clamp(1.7rem, 4vw, 2.35rem)', fontWeight: 800, letterSpacing: '-0.035em' }}>
                {group.name}
              </h1>
              {group.description && (
                <p style={{ margin: '6px 0 0', color: 'var(--ink-secondary)', maxWidth: 640 }}>
                  {group.description}
                </p>
              )}
            </div>

            <div className="row-gap">
              <span className="phase-pill">
                <Users size={12} />
                {members.length} {members.length === 1 ? 'member' : 'members'}
              </span>
              <span className="phase-pill">
                <Sparkles size={12} />
                {summary.completedLeagues}/{summary.totalLeagues} leagues finished · {summary.completedRounds} rounds
              </span>
            </div>
          </div>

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
        </section>

        <div className="neu-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'overview'}
            className={`neu-tab ${tab === 'overview' ? 'active' : ''}`}
            onClick={() => setTab('overview')}
          >
            Group Stats & Dynamics
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'leagues'}
            className={`neu-tab ${tab === 'leagues' ? 'active' : ''}`}
            onClick={() => setTab('leagues')}
          >
            Leagues ({leagues.length})
          </button>
        </div>

        {tab === 'overview' && (
          <div className="stack-lg">
            <section className="grid-4" aria-label="Group record holders">
              {highlightCards.map((card) => {
                const Icon = card.icon;
                return (
                  <div key={card.label} className="neu-card dyn-card">
                    <div className="dyn-card-label">
                      <Icon size={14} color={card.color} />
                      <span>{card.label}</span>
                    </div>
                    {card.leader ? (
                      <>
                        <div className="row-gap" style={{ gap: 9 }}>
                          <AvatarChip
                            name={card.leader.displayName}
                            avatarHue={card.leader.avatarHue}
                            avatarUrl={card.leader.avatarUrl}
                            size={28}
                            fontSize="0.68rem"
                            noBorder
                          />
                          <div style={{ fontWeight: 800, fontSize: '1rem' }}>
                            {card.leader.displayName}
                          </div>
                        </div>
                        <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                          <strong>{card.leader.value}</strong> {card.suffix}
                          {card.leader.tiedCount > 1 ? ` (tied with ${card.leader.tiedCount - 1})` : ''}
                        </div>
                        {card.secondary && (
                          <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                            {card.secondary}
                          </div>
                        )}
                      </>
                    ) : (
                      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                        {card.empty}
                      </p>
                    )}
                  </div>
                );
              })}
            </section>

            <RelationshipsPanel
              title="Your Crew Dynamics"
              subtitle="Who champions your tracks, who roasts them, and who votes like you."
              primaryLabel="Group Leagues"
              secondaryLabel="All-Time Together"
              primary={myRelationships.inGroup}
              secondary={myRelationships.allTimeWithGroup}
            />

            <div className="neu-card table-scroll">
              <h3 style={{ margin: '0 0 12px', fontSize: '1.08rem', fontWeight: 800 }}>
                All-Time Group Standings
              </h3>
              <table className="standings-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Player</th>
                    <th>Points</th>
                    <th>Leagues Won</th>
                    <th>Round Wins</th>
                    <th>Downvotes</th>
                    <th>Top Track</th>
                  </tr>
                </thead>
                <tbody>
                  {standings.map((entry) => (
                    <tr key={entry.userId}>
                      <td className="tabular-nums" style={{ fontWeight: 800 }}>
                        <div className="row-gap" style={{ gap: 6 }}>
                          <span>#{entry.rank}</span>
                          {entry.isTied && <span className="tie-pill">Tied</span>}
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
                              {entry.roundsPlayed} rounds · {entry.totalVoters} voters
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="tabular-nums" style={{ fontWeight: 800, fontSize: '1rem' }}>
                        {entry.totalPoints}
                      </td>
                      <td className="tabular-nums" style={{ fontWeight: 700 }}>
                        {entry.leagueWins}
                      </td>
                      <td className="tabular-nums">{entry.roundWins}</td>
                      <td className="tabular-nums" style={{ color: 'var(--ink-secondary)' }}>
                        {entry.downvotesReceived > 0 ? `-${entry.downvotesReceived}` : '0'}
                      </td>
                      <td>
                        {entry.bestTrack ? (
                          <span style={{ fontSize: '0.84rem' }}>
                            <strong>{entry.bestTrack.trackName}</strong> ({entry.bestTrack.points} pts)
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
        )}

        {tab === 'leagues' && (
          <div className="stack-md">
            {leagues.length === 0 ? (
              <div className="neu-card" style={{ padding: 32, textAlign: 'center', alignItems: 'center' }}>
                <p style={{ margin: '0 0 12px', color: 'var(--ink-secondary)' }}>
                  No leagues played under {group.name} yet.
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setCreateLeagueOpen(true)}
                >
                  <Plus size={16} />
                  Start First Crew League
                </button>
              </div>
            ) : (
              leagues.map((l) => (
                <Link
                  key={l.id}
                  to={`/league/${l.id}`}
                  className="neu-card neu-card-interactive"
                  style={{ padding: 20, gap: 10 }}
                >
                  <div className="row-between">
                    <div className="row-gap">
                      <h3 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 800 }}>{l.name}</h3>
                      {l.isCompleted && (
                        <span className="phase-pill phase-RESULTS">Season Complete</span>
                      )}
                    </div>
                    <span className="phase-pill">
                      {l.completedRounds}/{l.totalRounds} rounds complete
                    </span>
                  </div>
                  {l.description && (
                    <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                      {l.description}
                    </p>
                  )}
                  {l.activeRound && (
                    <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                      Latest: Round {l.activeRound.roundNumber} · {l.activeRound.prompt} (
                      {phaseLabel(l.activeRound.status)})
                    </div>
                  )}
                </Link>
              ))
            )}
          </div>
        )}
      </div>

      <CreateLeagueModal
        open={createLeagueOpen}
        groups={allGroups}
        defaultGroupId={group.id}
        onClose={() => setCreateLeagueOpen(false)}
        onCreated={(leagueId) => {
          setCreateLeagueOpen(false);
          navigate(`/league/${leagueId}`);
        }}
      />
    </main>
  );
}
