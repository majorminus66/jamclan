import { useEffect, useRef, useState } from 'react';
import { Bell, KeyRound, LogOut, User, UserCheck } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import clamLogo from '../assets/clam-logo.webp';
import { useAuth } from '../context/AuthContext';
import { AvatarChip } from './AvatarChip';
import { NotificationSettingsModal } from './NotificationSettingsModal';

export function Header() {
  const { user, openAuthModal, openAccountModal, logout } = useAuth();
  const location = useLocation();
  const inClans = location.pathname.startsWith('/clans') || location.pathname.startsWith('/clan/');
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const profileBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setMenuOpen(false);
    if (!user) setNotifOpen(false);
  }, [location.pathname, user]);

  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        profileBtnRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <header className="nav-wrap">
      <nav className="glass-nav" aria-label="Main navigation">
        <div className="nav-left">
          <Link to="/" className="nav-brand">
            <img src={clamLogo} alt="" aria-hidden="true" className="nav-brand-logo" />
            <span>JamClan</span>
          </Link>

          {user && (
            <div className="nav-links" aria-label="Sections">
              <Link
                to="/"
                className={`nav-link-pill ${!inClans ? 'active' : ''}`}
              >
                Leagues
              </Link>
              <Link
                to="/clans"
                id="nav-clans-link"
                className={`nav-link-pill ${inClans ? 'active' : ''}`}
              >
                Clans
              </Link>
            </div>
          )}
        </div>

        <div className="nav-actions">
          {user ? (
            <div ref={profileMenuRef} className="nav-profile-wrap">
              <button
                ref={profileBtnRef}
                type="button"
                id="nav-profile-btn"
                className={`icon-btn nav-profile-btn ${menuOpen ? 'active' : ''}`}
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label={`Profile menu (${user.displayName})`}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-controls="nav-profile-menu"
                title={user.displayName}
              >
                <User size={17} strokeWidth={2.2} aria-hidden="true" />
              </button>

              {menuOpen && (
                <div
                  id="nav-profile-menu"
                  role="menu"
                  aria-label="Account options"
                  className="profile-menu glass-panel-strong"
                >
                  <div className="profile-menu-user">
                    <AvatarChip
                      name={user.displayName}
                      avatarHue={user.avatarHue}
                      avatarUrl={user.avatarUrl}
                      size={32}
                      fontSize="0.74rem"
                      noBorder
                    />
                    <div className="profile-menu-identity">
                      <div className="profile-menu-name">{user.displayName}</div>
                      <div className="profile-menu-handle">
                        {user.email || `@${user.username}`}
                      </div>
                    </div>
                  </div>
                  <div className="profile-menu-divider" role="separator" />
                  <button
                    type="button"
                    id="nav-notifications-btn"
                    role="menuitem"
                    className="btn btn-neu btn-sm profile-menu-logout"
                    onClick={() => {
                      setMenuOpen(false);
                      setNotifOpen(true);
                    }}
                  >
                    <Bell size={15} aria-hidden="true" />
                    Notifications
                  </button>
                  <button
                    type="button"
                    id="nav-account-btn"
                    role="menuitem"
                    className="btn btn-neu btn-sm profile-menu-logout"
                    onClick={() => {
                      setMenuOpen(false);
                      openAccountModal();
                    }}
                  >
                    <KeyRound size={15} aria-hidden="true" />
                    Sign-in &amp; recovery
                  </button>
                  <button
                    type="button"
                    id="nav-logout-btn"
                    role="menuitem"
                    className="btn btn-danger-ghost btn-sm profile-menu-logout"
                    onClick={() => {
                      setMenuOpen(false);
                      logout();
                    }}
                  >
                    <LogOut size={15} aria-hidden="true" />
                    Log out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              id="nav-signin-btn"
              className="btn btn-primary btn-sm"
              onClick={openAuthModal}
            >
              <UserCheck size={14} />
              Sign In
            </button>
          )}
        </div>
      </nav>
      {user && (
        <NotificationSettingsModal open={notifOpen} onClose={() => setNotifOpen(false)} />
      )}
    </header>
  );
}
