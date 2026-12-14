import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Disc, ListMusic, Plus, Ticket, Trophy, Users } from 'lucide-react';
import { AvatarChip } from '../components/AvatarChip';
import { CreateGroupModal } from '../components/CreateGroupModal';
import { CreateLeagueModal } from '../components/CreateLeagueModal';
import { HeroBanner } from '../components/HeroBanner';
import { JoinLeagueModal } from '../components/JoinLeagueModal';
import { LeagueCard } from '../components/LeagueCard';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { GroupListItem, LeagueListItem } from '../lib/types';

export function HomePage() {
  const { user, loading: authLoading, openAuthModal } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [leagues, setLeagues] = useState<LeagueListItem[]>([]);
  const [groups, setGroups] = useState<GroupListItem[]>([]);
  const [loadingLeagues, setLoadingLeagues] = useState(false);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [initialInviteCode, setInitialInviteCode] = useState('');

  const loadLeagues = useCallback(async () => {
    if (!user) {
      setLeagues([]);
      setGroups([]);
      return;
    }
    setLoadingLeagues(true);
    setError('');
    try {
      const [leagueRes, groupRes] = await Promise.all([
        api.listLeagues(),
        api.listGroups().catch(() => ({ groups: [] as GroupListItem[] })),
      ]);
      setLeagues(leagueRes.leagues);
      setGroups(groupRes.groups);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your leagues.');
    } finally {
      setLoadingLeagues(false);
    }
  }, [user]);

  useEffect(() => {
    void loadLeagues();
  }, [loadLeagues]);

  useEffect(() => {
    const joinParam = searchParams.get('join');
    if (joinParam) {
      setInitialInviteCode(joinParam.toUpperCase());
      if (user) {
        setJoinOpen(true);
        const next = new URLSearchParams(searchParams);
        next.delete('join');
        setSearchParams(next, { replace: true });
      } else if (!authLoading) {
        openAuthModal();
      }
    }
  }, [searchParams, setSearchParams, user, authLoading, openAuthModal]);

  return (
    <main className="page-container">
      <HeroBanner
        isSignedIn={Boolean(user)}
        onCreateLeague={() => setCreateOpen(true)}
        onJoinLeague={() => setJoinOpen(true)}
        onSignIn={openAuthModal}
      />

      {!user ? (
        <section aria-label="How JamClan works">
          <div className="section-header">
            <div>
              <h2 className="section-title">How Your League Plays Out</h2>
              <p className="section-subtitle">
                Built for close friend groups — only the host connects Spotify.
              </p>
            </div>
          </div>

          <div className="grid-3">
            <article className="neu-card">
              <div className="nav-brand-mark" style={{ width: 42, height: 42, borderRadius: 14 }}>
                <Disc size={20} />
              </div>
              <h3 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 800 }}>
                1. Drop Hidden Tracks
              </h3>
              <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--ink-secondary)' }}>
                Search Spotify by song name or paste a link. Picks stay secret until the round
                locks.
              </p>
            </article>

            <article className="neu-card">
              <div className="nav-brand-mark" style={{ width: 42, height: 42, borderRadius: 14 }}>
                <ListMusic size={20} />
              </div>
              <h3 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 800 }}>
                2. Spin One Playlist
              </h3>
              <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--ink-secondary)' }}>
                The host generates a shuffled Spotify playlist link in one click for everyone to
                listen together.
              </p>
            </article>

            <article className="neu-card">
              <div className="nav-brand-mark" style={{ width: 42, height: 42, borderRadius: 14 }}>
                <Trophy size={20} />
              </div>
              <h3 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 800 }}>
                3. Vote & Reveal
              </h3>
              <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--ink-secondary)' }}>
                Spend your point budget, drop witty banter, and reveal who actually picked the banger.
              </p>
            </article>
          </div>
        </section>
      ) : (
        <div className="stack-lg">
          <section aria-label="Existing leagues">
            <div className="section-header">
              <div>
                <h2 className="section-title">Your Leagues</h2>
                <p className="section-subtitle">
                  {leagues.length > 0
                    ? `${leagues.length} ${leagues.length === 1 ? 'league' : 'leagues'}`
                    : 'Create your first league or paste a friend’s invite code.'}
                </p>
              </div>

              <div className="row-gap">
                <button
                  type="button"
                  id="leagues-join-btn"
                  className="btn btn-neu btn-sm"
                  onClick={() => setJoinOpen(true)}
                >
                  <Ticket size={15} />
                  Join Code
                </button>
                <button
                  type="button"
                  id="leagues-create-btn"
                  className="btn btn-primary btn-sm"
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus size={15} />
                  New League
                </button>
              </div>
            </div>

            {error && <div className="error-banner" style={{ marginBottom: 18 }}>{error}</div>}

            {loadingLeagues ? (
              <div className="leagues-grid">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="neu-card" style={{ minHeight: 220, opacity: 0.65 }}>
                    <div className="league-round-meta">Loading league...</div>
                  </div>
                ))}
              </div>
            ) : leagues.length === 0 ? (
              <div className="neu-card" style={{ padding: 40, textAlign: 'center', alignItems: 'center' }}>
                <h3 style={{ margin: 0, fontSize: '1.22rem', fontWeight: 800 }}>
                  No leagues yet
                </h3>
                <p style={{ margin: '4px 0 12px', maxWidth: 420, color: 'var(--ink-secondary)' }}>
                  Start a new league for your group chat, or enter an invite code from a friend.
                </p>
                <div className="row-gap">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setCreateOpen(true)}
                  >
                    <Plus size={16} />
                    Create a League
                  </button>
                  <button
                    type="button"
                    className="btn btn-neu"
                    onClick={() => setJoinOpen(true)}
                  >
                    <Ticket size={16} />
                    Join with Code
                  </button>
                </div>
              </div>
            ) : (
              <div className="leagues-grid">
                {leagues.map((league) => (
                  <LeagueCard key={league.id} league={league} />
                ))}
              </div>
            )}
          </section>

          <section aria-label="Friend groups">
            <div className="section-header">
              <div>
                <h2 className="section-title">Your Groups</h2>
                <p className="section-subtitle">
                  Reusable friend crews with lifetime stats, victories, and taste rivals.
                </p>
              </div>

              <div className="row-gap">
                <button
                  type="button"
                  className="btn btn-neu btn-sm"
                  onClick={() => setCreateGroupOpen(true)}
                >
                  <Users size={15} />
                  New Group
                </button>
                <Link to="/groups" className="btn btn-glass btn-sm">
                  View All Groups
                  <ArrowRight size={14} />
                </Link>
              </div>
            </div>

            {groups.length > 0 && (
              <div className="leagues-grid">
                {groups.slice(0, 3).map((g) => (
                  <Link
                    key={g.id}
                    to={`/group/${g.id}`}
                    className="neu-card neu-card-interactive"
                    style={{ padding: 18, gap: 10 }}
                  >
                    <div className="row-between">
                      <span style={{ fontWeight: 800, fontSize: '1.05rem' }}>{g.name}</span>
                      <span className="phase-pill">
                        {g.leagueCount} {g.leagueCount === 1 ? 'league' : 'leagues'}
                      </span>
                    </div>
                    <div className="row-between">
                      <div className="row-gap">
                        <div className="avatar-stack">
                          {g.membersPreview.slice(0, 4).map((m) => (
                            <AvatarChip
                              key={m.userId}
                              name={m.displayName}
                              avatarHue={m.avatarHue}
                              avatarUrl={m.avatarUrl}
                            />
                          ))}
                        </div>
                        <span style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                          {g.memberCount} players
                        </span>
                      </div>
                      <span className="row-gap" style={{ gap: 4, fontSize: '0.82rem', fontWeight: 700 }}>
                        Crew stats <ArrowRight size={14} />
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <CreateLeagueModal
        open={createOpen}
        groups={groups}
        onClose={() => setCreateOpen(false)}
        onCreated={(leagueId) => {
          setCreateOpen(false);
          navigate(`/league/${leagueId}`);
        }}
      />

      <CreateGroupModal
        open={createGroupOpen}
        onClose={() => setCreateGroupOpen(false)}
        onCreated={(groupId) => {
          setCreateGroupOpen(false);
          navigate(`/group/${groupId}`);
        }}
      />

      <JoinLeagueModal
        open={joinOpen}
        initialCode={initialInviteCode}
        onClose={() => setJoinOpen(false)}
        onJoined={(leagueId) => {
          setJoinOpen(false);
          navigate(`/league/${leagueId}`);
        }}
      />
    </main>
  );
}
