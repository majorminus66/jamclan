/** Browser-side Web Push helpers (service worker + Push API). */

export type PushSupport =
  /** Ready to subscribe from this browser. */
  | 'supported'
  /** iOS/iPadOS Safari tab: push only works once added to the Home Screen. */
  | 'needs-install'
  | 'unsupported';

export function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
}

export function isIosDevice(): boolean {
  const ua = navigator.userAgent;
  // iPadOS 13+ reports as a Mac with touch.
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

export function getPushSupport(): PushSupport {
  // iOS only exposes push to sites installed to the Home Screen.
  if (isIosDevice() && !isStandalone()) return 'needs-install';
  const hasApis =
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  return hasApis ? 'supported' : 'unsupported';
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = base64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function getRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
  if (existing) return existing;
  await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, {
    scope: import.meta.env.BASE_URL,
  });
  return navigator.serviceWorker.ready;
}

export async function getCurrentSubscription(): Promise<PushSubscription | null> {
  if (getPushSupport() !== 'supported') return null;
  const reg = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
  return reg ? reg.pushManager.getSubscription() : null;
}

export function subscriptionToJson(sub: PushSubscription): {
  endpoint: string;
  keys: { p256dh: string; auth: string };
} {
  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!json.endpoint || !p256dh || !auth) throw new Error('This browser returned an incomplete push subscription.');
  return { endpoint: json.endpoint, keys: { p256dh, auth } };
}

/**
 * Asks for permission and subscribes this device. MUST be called directly from a tap/click
 * handler: iOS only shows the permission prompt for a user gesture.
 */
export async function enablePush(vapidPublicKey: string): Promise<PushSubscription> {
  // Request permission first, before any other await, to stay inside the user gesture.
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Notifications are blocked for this site. Allow them in your browser or device settings, then try again.'
        : 'Notification permission was dismissed.'
    );
  }
  const reg = await getRegistration();
  const existing = await reg.pushManager.getSubscription();
  if (existing) return existing;
  return reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
  });
}
