import { Disc3, LogOut, UserCheck } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AvatarChip } from './AvatarChip';

export function Header() {
  const { user, openAuthModal, logout } = useAuth();
  const location = useLocation();
  const inGroups = location.pathname.startsWith('/groups') || location.pathname.startsWith('/group/');

  return (
    <header className="nav-wrap">
      <nav className="glass-nav" aria-label="Main navigation">
        <div className="row-gap" style={{ gap: 12 }}>
          <Link to="/" className="nav-brand">
            <span className="nav-brand-mark" aria-hidden="true">
              <Disc3 size={17} strokeWidth={2.4} />
            </span>
            <span>JamClan</span>
          </Link>

          {user && (
            <div className="nav-links" aria-label="Sections">
              <Link
                to="/"
                className={`nav-link-pill ${!inGroups ? 'active' : ''}`}
              >
                Leagues
              </Link>
              <Link
                to="/groups"
                id="nav-groups-link"
                className={`nav-link-pill ${inGroups ? 'active' : ''}`}
              >
                Groups
              </Link>
            </div>
          )}
        </div>

        <div className="nav-actions">
          {user ? (
            <>
              <span
                className="phase-pill"
                style={{ padding: '5px 12px 5px 6px', gap: 8, color: 'var(--ink-primary)' }}
              >
                <AvatarChip
                  name={user.displayName}
                  avatarHue={user.avatarHue}
                  avatarUrl={user.avatarUrl}
                  size={24}
                  fontSize="0.68rem"
                  noBorder
                />
                <span>{user.displayName}</span>
              </span>

              <button
                type="button"
                id="nav-logout-btn"
                className="icon-btn"
                onClick={logout}
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={15} />
              </button>
            </>
          ) : (
            <button
              type="button"
              id="nav-signin-btn"
              className="btn btn-sm btn-primary"
              onClick={openAuthModal}
            >
              <UserCheck size={14} />
              Sign In
            </button>
          )}
        </div>
      </nav>
    </header>
  );
}
