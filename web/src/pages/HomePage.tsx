import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Disc, ListMusic, Plus, Ticket, Trophy } from 'lucide-react';
import { AvatarChip } from '../components/AvatarChip';
import { CreateClanModal } from '../components/CreateClanModal';
import { CreateLeagueModal } from '../components/CreateLeagueModal';
import { HeroBanner } from '../components/HeroBanner';
import { JoinCodeModal } from '../components/JoinCodeModal';
import { LeagueCard } from '../components/LeagueCard';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { normalizeInviteCodeInput } from '../lib/config';
import type { ClanListItem, LeagueListItem } from '../lib/types';

export function HomePage() {
  const { user, loading: authLoading, openAuthModal } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [leagues, setLeagues] = useState<LeagueListItem[]>([]);
  const [clans, setClans] = useState<ClanListItem[]>([]);
  const [loadingLeagues, setLoadingLeagues] = useState(false);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createClanOpen, setCreateClanOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinMode, setJoinMode] = useState<'any' | 'clan'>('any');
  const [initialInviteCode, setInitialInviteCode] = useState('');

  const openJoinModal = (mode: 'any' | 'clan' = 'any') => {
    setJoinMode(mode);
    setInitialInviteCode('');
    setJoinOpen(true);
  };

  // The invite code from a `?join=` link we've already turned into an open modal,
  // so re-runs of the effect below (auth refresh, URL clean-up) never reset it.
  const handledJoinCode = useRef<string | null>(null);

  // Monotonic request id: only the newest response may update state.
  const loadSeq = useRef(0);

  const loadLeagues = useCallback(
    async (options: { silent?: boolean } = {}) => {
      const seq = ++loadSeq.current;
      if (!user) {
        setLeagues([]);
        setClans([]);
        setLoadingLeagues(false);
        return;
      }
      if (!options.silent) {
        setLoadingLeagues(true);
        setError('');
      }
      try {
        const [leagueRes, clanRes] = await Promise.all([
          api.listLeagues(),
          api.listClans().catch(() => ({ clans: [] as ClanListItem[] })),
        ]);
        if (seq !== loadSeq.current) return;
        setLeagues(leagueRes.leagues);
        setClans(clanRes.clans);
        setError('');
      } catch (err) {
        if (seq !== loadSeq.current || options.silent) return;
        setError(err instanceof Error ? err.message : 'Could not load your leagues.');
      } finally {
        if (seq === loadSeq.current) setLoadingLeagues(false);
      }
    },
    [user]
  );

  useEffect(() => {
    void loadLeagues();
  }, [loadLeagues]);

  // Refresh league cards (action-needed pills, counts) when the tab becomes visible again.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void loadLeagues({ silent: true });
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [loadLeagues]);

  useEffect(() => {
    const hashJoin = searchParams.get('join');
    const searchJoin = new URLSearchParams(window.location.search).get('join');
    const joinParam = hashJoin || searchJoin;
    if (joinParam) {
      const code = normalizeInviteCodeInput(joinParam);
      setInitialInviteCode(code);
      setJoinMode('any');
      if (user) {
        if (handledJoinCode.current !== code || !joinOpen) {
          handledJoinCode.current = code;
          setJoinOpen(true);
        }
        if (hashJoin) {
          const next = new URLSearchParams(searchParams);
          next.delete('join');
          setSearchParams(next, { replace: true });
        }
        if (searchJoin) {
          const url = new URL(window.location.href);
          url.searchParams.delete('join');
          window.history.replaceState(null, '', url.toString());
        }
      } else if (!authLoading) {
        openAuthModal();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, setSearchParams, user, authLoading, openAuthModal]);

  return (
    <main className="page-container">
      <HeroBanner
        isSignedIn={Boolean(user)}
        onCreateLeague={() => setCreateOpen(true)}
        onJoinWithCode={() => openJoinModal('any')}
        onSignIn={openAuthModal}
      />

      {!user ? (
        <section aria-label="How JamClan works">
          <div className="section-header">
            <div>
              <h2 className="section-title">How Your League Plays Out</h2>
              <p className="section-subtitle">
                Built for close-knit clans — only the host connects Spotify.
              </p>
            </div>
          </div>

          <div className="grid-3">
            <article className="neu-card">
              <div className="step-icon-badge">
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
              <div className="step-icon-badge">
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
              <div className="step-icon-badge">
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
                  onClick={() => openJoinModal('any')}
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
                  Start a new league for your clan, or enter an invite code from a friend.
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
                    onClick={() => openJoinModal('any')}
                  >
                    <Ticket size={16} />
                    Join with Invite Code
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

          <section aria-label="Clans">
            <div className="section-header">
              <div>
                <h2 className="section-title">Your Clans</h2>
                <p className="section-subtitle">
                  Reusable clans with lifetime stats, victories, and taste rivals.
                </p>
              </div>

              <div className="row-gap">
                <button
                  type="button"
                  id="home-join-clan-btn"
                  className="btn btn-neu btn-sm"
                  onClick={() => openJoinModal('clan')}
                >
                  <Ticket size={15} />
                  Join Clan
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setCreateClanOpen(true)}
                >
                  <Plus size={15} />
                  New Clan
                </button>
                <Link to="/clans" className="btn btn-neu btn-sm">
                  View All Clans
                  <ArrowRight size={14} />
                </Link>
              </div>
            </div>

            {clans.length > 0 && (
              <div className="leagues-grid">
                {clans.slice(0, 3).map((c) => (
                  <Link
                    key={c.id}
                    to={`/clan/${c.id}`}
                    className="neu-card neu-card-interactive"
                    style={{ padding: 18, gap: 10 }}
                  >
                    <div className="row-between">
                      <span style={{ fontWeight: 800, fontSize: '1.05rem' }}>{c.name}</span>
                      <span className="phase-pill">
                        {c.leagueCount} {c.leagueCount === 1 ? 'league' : 'leagues'}
                      </span>
                    </div>
                    <div className="row-between">
                      <div className="row-gap">
                        <div className="avatar-stack">
                          {c.membersPreview.slice(0, 4).map((m) => (
                            <AvatarChip
                              key={m.userId}
                              name={m.displayName}
                              avatarHue={m.avatarHue}
                              avatarUrl={m.avatarUrl}
                            />
                          ))}
                        </div>
                        <span style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                          {c.memberCount} players
                        </span>
                      </div>
                      <span className="row-gap" style={{ gap: 4, fontSize: '0.82rem', fontWeight: 700 }}>
                        Clan stats <ArrowRight size={14} />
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
        clans={clans}
        onClose={() => setCreateOpen(false)}
        onCreated={(leagueId) => {
          setCreateOpen(false);
          navigate(`/league/${leagueId}`);
        }}
      />

      <CreateClanModal
        open={createClanOpen}
        onClose={() => setCreateClanOpen(false)}
        onCreated={(clanId) => {
          setCreateClanOpen(false);
          navigate(`/clan/${clanId}`);
        }}
      />

      <JoinCodeModal
        open={joinOpen}
        mode={joinMode}
        initialCode={initialInviteCode}
        onClose={() => {
          setJoinOpen(false);
          setInitialInviteCode('');
        }}
        onJoinedLeague={(leagueId) => {
          setJoinOpen(false);
          setInitialInviteCode('');
          navigate(`/league/${leagueId}`);
        }}
        onJoinedClan={(clanId) => {
          setJoinOpen(false);
          setInitialInviteCode('');
          navigate(`/clan/${clanId}`);
        }}
      />
    </main>
  );
}
