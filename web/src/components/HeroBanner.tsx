import { Plus, Ticket, UserPlus } from 'lucide-react';
import clamLogo from '../assets/clam-logo.webp';

interface HeroBannerProps {
  isSignedIn: boolean;
  onCreateLeague: () => void;
  onJoinWithCode: () => void;
  onSignIn: () => void;
}

export function HeroBanner({
  isSignedIn,
  onCreateLeague,
  onJoinWithCode,
  onSignIn,
}: HeroBannerProps) {
  return (
    <section className="hero-stage" aria-label="JamClan overview">
      <div className="hero-aurora" aria-hidden="true">
        <div className="hero-blob hero-blob-pink" />
        <div className="hero-blob hero-blob-purple" />
        <div className="hero-blob hero-blob-blue" />
      </div>
      <div className="hero-glass-veil" aria-hidden="true" />

      <div className="hero-content">
        <img
          src={clamLogo}
          alt=""
          aria-hidden="true"
          className="hero-logo"
        />
        <h1 className="hero-wordmark">JamClan</h1>
        <p className="hero-subtitle">
          A competitive music game for your clan. Drop hidden tracks for each theme, spin one shared
          Spotify playlist, and vote to crown the winner.
        </p>

        <div className="hero-actions">
          {isSignedIn ? (
            <>
              <button
                type="button"
                id="hero-create-league-btn"
                className="btn btn-primary"
                onClick={onCreateLeague}
              >
                <Plus size={17} />
                Create a League
              </button>
              <button
                type="button"
                id="hero-join-code-btn"
                className="btn btn-neu"
                onClick={onJoinWithCode}
              >
                <Ticket size={17} />
                Join with Invite Code
              </button>
            </>
          ) : (
            <button
              type="button"
              id="hero-get-started-btn"
              className="btn btn-primary"
              onClick={onSignIn}
            >
              <UserPlus size={17} />
              Sign In or Create Account
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
