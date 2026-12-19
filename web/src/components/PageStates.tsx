import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

/** Full-page loading card shown while a page's data (or the saved session) loads. */
export function PageLoading({ label }: { label: string }) {
  return (
    <main className="page-container page-state">
      <div className="neu-card page-state-card" role="status">
        {label}
      </div>
    </main>
  );
}

/** Signed-out gate for pages that need an account. */
export function SignInGate({ title, children }: { title: string; children?: ReactNode }) {
  const { openAuthModal } = useAuth();
  return (
    <main className="page-container page-state">
      <div className="neu-card page-state-card page-state-gate">
        <h1 className="page-state-title">{title}</h1>
        {children && <p className="page-state-copy">{children}</p>}
        <button type="button" className="btn btn-primary" onClick={() => openAuthModal('login')}>
          Sign In or Create Account
        </button>
      </div>
    </main>
  );
}

/** Error state with a back link to the parent page. */
export function PageError({
  message,
  backTo,
  backLabel,
}: {
  message: string;
  backTo: string;
  backLabel: string;
}) {
  return (
    <main className="page-container page-state">
      <div className="stack-md">
        <Link to={backTo} className="btn btn-neu btn-sm page-state-back">
          <ArrowLeft size={15} />
          {backLabel}
        </Link>
        <div className="error-banner">{message}</div>
      </div>
    </main>
  );
}
