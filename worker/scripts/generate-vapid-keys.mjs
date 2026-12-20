// Generates a VAPID keypair for web push. Run once, then store both values as Worker secrets:
//   npx wrangler secret put VAPID_PUBLIC_KEY
//   npx wrangler secret put VAPID_PRIVATE_KEY
// Never commit these values. Rotating them invalidates every existing push subscription.
import { webcrypto } from 'node:crypto';

const b64url = (bytes) => Buffer.from(bytes).toString('base64url');
const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
  'sign',
]);
const jwk = await webcrypto.subtle.exportKey('jwk', pair.privateKey);
const publicKey = new Uint8Array(await webcrypto.subtle.exportKey('raw', pair.publicKey));

console.log(`VAPID_PUBLIC_KEY=${b64url(publicKey)}`);
console.log(`VAPID_PRIVATE_KEY=${jwk.d}`);
