import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Crown, Plus, Ticket, Trophy, Users } from 'lucide-react';
import { AvatarChip } from '../components/AvatarChip';
import { CreateClanModal } from '../components/CreateClanModal';
import { CreateLeagueModal } from '../components/CreateLeagueModal';
import { JoinCodeModal } from '../components/JoinCodeModal';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { ClanListItem } from '../lib/types';

export function ClansPage() {
  const { user, openAuthModal } = useAuth();
  const navigate = useNavigate();

  const [clans, setClans] = useState<ClanListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createClanOpen, setCreateClanOpen] = useState(false);
  const [joinClanOpen, setJoinClanOpen] = useState(false);
  const [createLeagueForClanId, setCreateLeagueForClanId] = useState<string | null>(null);

  const loadClans = useCallback(async () => {
    if (!user) {
      setClans([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await api.listClans();
      setClans(res.clans);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load clans.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadClans();
  }, [loadClans]);

  if (!user) {
    return (
      <main className="page-container" style={{ paddingTop: 28 }}>
        <div className="neu-card" style={{ padding: 36, textAlign: 'center', alignItems: 'center' }}>
          <h1 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 800 }}>Sign in to view Clans</h1>
          <p style={{ margin: '6px 0 14px', color: 'var(--ink-secondary)' }}>
            Keep your clans together across seasons and track all-time awards and rivalries.
          </p>
          <button type="button" className="btn btn-primary" onClick={openAuthModal}>
            Sign In
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="page-container" style={{ paddingTop: 24 }}>
      <div className="stack-lg">
        <div className="section-header" style={{ marginBottom: 0 }}>
          <div>
            <h1 className="section-title" style={{ fontSize: 'clamp(1.6rem, 3.6vw, 2.2rem)' }}>
              Your Clans
            </h1>
            <p className="section-subtitle">
              Launch repeat leagues with the same clan and track lifetime points, wins, and rivalries.
            </p>
          </div>

          <div className="row-gap">
            <button
              type="button"
              id="join-clan-btn"
              className="btn btn-neu btn-sm"
              onClick={() => setJoinClanOpen(true)}
            >
              <Ticket size={15} />
              Join Clan
            </button>
            <button
              type="button"
              id="new-clan-btn"
              className="btn btn-primary btn-sm"
              onClick={() => setCreateClanOpen(true)}
            >
              <Plus size={15} />
              New Clan
            </button>
          </div>
        </div>

        {error && <div className="error-banner">{error}</div>}

        {loading ? (
          <div className="leagues-grid">
            {[0, 1].map((i) => (
              <div key={i} className="neu-card" style={{ minHeight: 190, opacity: 0.65 }}>
                Loading clans...
              </div>
            ))}
          </div>
        ) : clans.length === 0 ? (
          <div className="neu-card" style={{ padding: 40, textAlign: 'center', alignItems: 'center' }}>
            <Users size={28} color="var(--ink-muted)" />
            <h2 style={{ margin: '6px 0 0', fontSize: '1.22rem', fontWeight: 800 }}>
              No clans yet
            </h2>
            <p style={{ margin: '4px 0 14px', maxWidth: 460, color: 'var(--ink-secondary)' }}>
              Create a clan for your regulars, or join one with a clan invite code. League hosts can also turn an existing league into a clan from the league page.
            </p>
            <div className="row-gap">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setCreateClanOpen(true)}
              >
                <Plus size={16} />
                Create Clan
              </button>
              <button
                type="button"
                className="btn btn-neu"
                onClick={() => setJoinClanOpen(true)}
              >
                <Ticket size={16} />
                Join Clan
              </button>
            </div>
          </div>
        ) : (
          <div className="leagues-grid">
            {clans.map((c) => (
              <div
                key={c.id}
                className="neu-card"
                style={{ justifyContent: 'space-between', cursor: 'pointer' }}
                role="link"
                tabIndex={0}
                onClick={() => navigate(`/clan/${c.id}`)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    navigate(`/clan/${c.id}`);
                  }
                }}
              >
                <div className="stack-sm">
                  <div className="league-card-top">
                    <div style={{ minWidth: 0 }}>
                      <div className="row-gap" style={{ gap: 8 }}>
                        <Link
                          to={`/clan/${c.id}`}
                          className="league-card-title"
                          style={{ textDecoration: 'none', color: 'inherit' }}
                        >
                          {c.name}
                        </Link>
                        {c.role === 'admin' && (
                          <span title="Clan Admin" style={{ display: 'inline-flex', color: 'var(--ink-secondary)' }}>
                            <Crown size={15} />
                          </span>
                        )}
                      </div>
                      {c.description && <p className="league-card-desc">{c.description}</p>}
                    </div>

                    <span className="phase-pill">
                      <Trophy size={12} />
                      {c.leagueCount} {c.leagueCount === 1 ? 'league' : 'leagues'}
                    </span>
                  </div>

                  <div className="neu-inset" style={{ padding: '12px 14px' }}>
                    <div className="row-between" style={{ fontSize: '0.84rem' }}>
                      <span style={{ color: 'var(--ink-secondary)', fontWeight: 600 }}>
                        {c.activeLeagueCount} active · {c.completedLeagueCount} completed
                      </span>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--ink-muted)' }}>
                        {c.inviteCode}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="league-card-footer">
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
                    <span style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      {c.memberCount} {c.memberCount === 1 ? 'member' : 'members'}
                    </span>
                  </div>

                  <div className="row-gap">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCreateLeagueForClanId(c.id);
                      }}
                    >
                      <Plus size={15} />
                      New League
                    </button>
                    <Link to={`/clan/${c.id}`} className="btn btn-neu btn-sm">
                      Stats
                      <ArrowRight size={14} />
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <CreateClanModal
        open={createClanOpen}
        onClose={() => setCreateClanOpen(false)}
        onCreated={(clanId) => {
          setCreateClanOpen(false);
          navigate(`/clan/${clanId}`);
        }}
      />

      <JoinCodeModal
        open={joinClanOpen}
        mode="clan"
        onClose={() => setJoinClanOpen(false)}
        onJoinedClan={(clanId) => {
          setJoinClanOpen(false);
          navigate(`/clan/${clanId}`);
        }}
        onJoinedLeague={(leagueId) => {
          setJoinClanOpen(false);
          navigate(`/league/${leagueId}`);
        }}
      />

      <CreateLeagueModal
        open={Boolean(createLeagueForClanId)}
        clans={clans}
        defaultClanId={createLeagueForClanId}
        onClose={() => setCreateLeagueForClanId(null)}
        onCreated={(leagueId) => {
          setCreateLeagueForClanId(null);
          navigate(`/league/${leagueId}`);
        }}
      />
    </main>
  );
}
