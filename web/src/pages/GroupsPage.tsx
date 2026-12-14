import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Crown, Plus, Ticket, Trophy, Users } from 'lucide-react';
import { AvatarChip } from '../components/AvatarChip';
import { CreateGroupModal } from '../components/CreateGroupModal';
import { CreateLeagueModal } from '../components/CreateLeagueModal';
import { JoinGroupModal } from '../components/JoinGroupModal';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { GroupListItem } from '../lib/types';

export function GroupsPage() {
  const { user, openAuthModal } = useAuth();
  const navigate = useNavigate();

  const [groups, setGroups] = useState<GroupListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [joinGroupOpen, setJoinGroupOpen] = useState(false);
  const [createLeagueForGroupId, setCreateLeagueForGroupId] = useState<string | null>(null);

  const loadGroups = useCallback(async () => {
    if (!user) {
      setGroups([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await api.listGroups();
      setGroups(res.groups);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load groups.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  if (!user) {
    return (
      <main className="page-container" style={{ paddingTop: 28 }}>
        <div className="neu-card" style={{ padding: 36, textAlign: 'center', alignItems: 'center' }}>
          <h1 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 800 }}>Sign in to view Groups</h1>
          <p style={{ margin: '6px 0 14px', color: 'var(--ink-secondary)' }}>
            Keep your friend crews together across seasons and track all-time awards and rivalries.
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
              Your Groups
            </h1>
            <p className="section-subtitle">
              Launch repeat leagues with the same crew and track lifetime points, wins, and rivalries.
            </p>
          </div>

          <div className="row-gap">
            <button
              type="button"
              id="join-group-btn"
              className="btn btn-neu btn-sm"
              onClick={() => setJoinGroupOpen(true)}
            >
              <Ticket size={15} />
              Join Group
            </button>
            <button
              type="button"
              id="new-group-btn"
              className="btn btn-primary btn-sm"
              onClick={() => setCreateGroupOpen(true)}
            >
              <Plus size={15} />
              New Group
            </button>
          </div>
        </div>

        {error && <div className="error-banner">{error}</div>}

        {loading ? (
          <div className="leagues-grid">
            {[0, 1].map((i) => (
              <div key={i} className="neu-card" style={{ minHeight: 190, opacity: 0.65 }}>
                Loading groups...
              </div>
            ))}
          </div>
        ) : groups.length === 0 ? (
          <div className="neu-card" style={{ padding: 40, textAlign: 'center', alignItems: 'center' }}>
            <Users size={28} color="var(--ink-muted)" />
            <h2 style={{ margin: '6px 0 0', fontSize: '1.22rem', fontWeight: 800 }}>
              No groups yet
            </h2>
            <p style={{ margin: '4px 0 14px', maxWidth: 460, color: 'var(--ink-secondary)' }}>
              Create a group for your regulars, or open any existing league and click “Save Crew as
              Group”.
            </p>
            <div className="row-gap">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setCreateGroupOpen(true)}
              >
                <Plus size={16} />
                Create Group
              </button>
              <button
                type="button"
                className="btn btn-neu"
                onClick={() => setJoinGroupOpen(true)}
              >
                <Ticket size={16} />
                Join Invite Code
              </button>
            </div>
          </div>
        ) : (
          <div className="leagues-grid">
            {groups.map((g) => (
              <div key={g.id} className="neu-card" style={{ justifyContent: 'space-between' }}>
                <div className="stack-sm">
                  <div className="league-card-top">
                    <div style={{ minWidth: 0 }}>
                      <div className="row-gap" style={{ gap: 8 }}>
                        <Link
                          to={`/group/${g.id}`}
                          className="league-card-title"
                          style={{ textDecoration: 'none', color: 'inherit' }}
                        >
                          {g.name}
                        </Link>
                        {g.role === 'admin' && (
                          <span title="Group Admin" style={{ display: 'inline-flex', color: 'var(--ink-secondary)' }}>
                            <Crown size={15} />
                          </span>
                        )}
                      </div>
                      {g.description && <p className="league-card-desc">{g.description}</p>}
                    </div>

                    <span className="phase-pill">
                      <Trophy size={12} />
                      {g.leagueCount} {g.leagueCount === 1 ? 'league' : 'leagues'}
                    </span>
                  </div>

                  <div className="neu-inset" style={{ padding: '12px 14px' }}>
                    <div className="row-between" style={{ fontSize: '0.84rem' }}>
                      <span style={{ color: 'var(--ink-secondary)', fontWeight: 600 }}>
                        {g.activeLeagueCount} active · {g.completedLeagueCount} completed
                      </span>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--ink-muted)' }}>
                        {g.inviteCode}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="league-card-footer">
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
                    <span style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                      {g.memberCount} {g.memberCount === 1 ? 'member' : 'members'}
                    </span>
                  </div>

                  <div className="row-gap">
                    <button
                      type="button"
                      className="btn btn-neu btn-sm"
                      onClick={() => setCreateLeagueForGroupId(g.id)}
                    >
                      <Plus size={14} />
                      New League
                    </button>
                    <Link to={`/group/${g.id}`} className="btn btn-primary btn-sm">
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

      <CreateGroupModal
        open={createGroupOpen}
        onClose={() => setCreateGroupOpen(false)}
        onCreated={(groupId) => {
          setCreateGroupOpen(false);
          navigate(`/group/${groupId}`);
        }}
      />

      <JoinGroupModal
        open={joinGroupOpen}
        onClose={() => setJoinGroupOpen(false)}
        onJoined={(groupId) => {
          setJoinGroupOpen(false);
          navigate(`/group/${groupId}`);
        }}
      />

      <CreateLeagueModal
        open={Boolean(createLeagueForGroupId)}
        groups={groups}
        defaultGroupId={createLeagueForGroupId}
        onClose={() => setCreateLeagueForGroupId(null)}
        onCreated={(leagueId) => {
          setCreateLeagueForGroupId(null);
          navigate(`/league/${leagueId}`);
        }}
      />
    </main>
  );
}
