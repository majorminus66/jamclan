import { useEffect, useRef, useState } from 'react';
import { renderGoogleSignInButton } from '../lib/googleAuth';

interface GoogleButtonProps {
  clientId: string;
  onCredential: (credential: string) => void;
  onError?: (message: string) => void;
}

/** Google's "Continue with Google" button, sized to its slot (third-party iframe). */
export function GoogleButton({ clientId, onCredential, onError }: GoogleButtonProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  // Latest handlers without re-rendering Google's button on every parent render.
  const handlersRef = useRef({ onCredential, onError });
  handlersRef.current = { onCredential, onError };

  useEffect(() => {
    if (!mountRef.current) return;
    let active = true;
    let cleanup: (() => void) | undefined;
    setReady(false);

    void renderGoogleSignInButton({
      container: mountRef.current,
      clientId,
      onCredential: (credential) => {
        if (active) handlersRef.current.onCredential(credential);
      },
      onError: (msg) => {
        if (active) handlersRef.current.onError?.(msg);
      },
    }).then((fn) => {
      if (!active) {
        fn();
        return;
      }
      cleanup = fn;
      setReady(true);
    });

    return () => {
      active = false;
      cleanup?.();
    };
  }, [clientId]);

  return (
    <div className="google-signin-slot" aria-busy={!ready}>
      {!ready && (
        <div className="google-signin-placeholder" aria-hidden="true">
          Loading Google Sign-In…
        </div>
      )}
      <div ref={mountRef} className="google-signin-mount" />
    </div>
  );
}
