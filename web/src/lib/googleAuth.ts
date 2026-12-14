interface GoogleAccountsId {
  initialize: (config: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      type?: 'standard' | 'icon';
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      shape?: 'rectangular' | 'pill' | 'circle' | 'square';
      logo_alignment?: 'left' | 'center';
      width?: number;
    }
  ) => void;
  disableAutoSelect: () => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

const GSI_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
let gsiLoadPromise: Promise<GoogleAccountsId> | null = null;

export function loadGoogleIdentityServices(): Promise<GoogleAccountsId> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Sign-In is only available in the browser.'));
  }

  if (window.google?.accounts?.id) {
    return Promise.resolve(window.google.accounts.id);
  }

  if (gsiLoadPromise) {
    return gsiLoadPromise;
  }

  gsiLoadPromise = new Promise<GoogleAccountsId>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GSI_SCRIPT_SRC}"]`);
    const script = existing || document.createElement('script');

    const handleLoad = () => {
      if (window.google?.accounts?.id) {
        resolve(window.google.accounts.id);
      } else {
        gsiLoadPromise = null;
        reject(new Error('Google Sign-In script loaded without accounts.id API.'));
      }
    };

    const handleError = () => {
      gsiLoadPromise = null;
      reject(new Error('Could not load Google Sign-In script. Check network or content blockers.'));
    };

    script.addEventListener('load', handleLoad, { once: true });
    script.addEventListener('error', handleError, { once: true });

    if (!existing) {
      script.src = GSI_SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  });

  return gsiLoadPromise;
}

export async function renderGoogleSignInButton(params: {
  container: HTMLElement;
  clientId: string;
  onCredential: (credential: string) => void;
  onError?: (message: string) => void;
}): Promise<() => void> {
  let cancelled = false;
  try {
    const idApi = await loadGoogleIdentityServices();
    if (cancelled) return () => {};

    idApi.initialize({
      client_id: params.clientId,
      callback: (response) => {
        if (response.credential) {
          params.onCredential(response.credential);
        } else {
          params.onError?.('Google did not return an ID credential.');
        }
      },
      auto_select: false,
      cancel_on_tap_outside: true,
    });

    params.container.innerHTML = '';
    const targetWidth = Math.min(360, Math.max(240, params.container.clientWidth || 320));
    idApi.renderButton(params.container, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'continue_with',
      shape: 'pill',
      logo_alignment: 'center',
      width: targetWidth,
    });
  } catch (err) {
    if (!cancelled) {
      params.onError?.(err instanceof Error ? err.message : 'Unable to load Google Sign-In.');
    }
  }

  return () => {
    cancelled = true;
  };
}

export function disableGoogleAutoSelect(): void {
  try {
    window.google?.accounts?.id?.disableAutoSelect();
  } catch {
    // Ignore if GSI hasn't been loaded
  }
}
