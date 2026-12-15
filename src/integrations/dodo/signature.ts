const utf8 = new TextEncoder();

function fromBase64(value: string) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

async function hmac(bytes: Uint8Array<ArrayBuffer>, usage: KeyUsage) {
  return crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

export async function verifyDodoWebhook(raw: ArrayBuffer, headers: Headers, secret?: string) {
  const id = headers.get('webhook-id');
  const signature = headers.get('webhook-signature');
  const timestamp = headers.get('webhook-timestamp');
  if (
    !secret ||
    !id ||
    !/^[a-zA-Z0-9_-]{1,200}$/u.test(id) ||
    !signature ||
    signature.length > 1024 ||
    !timestamp ||
    !/^\d{1,12}$/u.test(timestamp) ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300
  )
    return null;
  try {
    const key = await hmac(fromBase64(secret.replace(/^whsec_/u, '')), 'verify');
    const prefix = utf8.encode(`${id}.${timestamp}.`);
    const message = new Uint8Array(prefix.length + raw.byteLength);
    message.set(prefix);
    message.set(new Uint8Array(raw), prefix.length);
    for (const attempt of signature.trim().split(/\s+/u)) {
      if (
        attempt.startsWith('v1,') &&
        (await crypto.subtle.verify('HMAC', key, fromBase64(attempt.slice(3)), message))
      )
        return id;
    }
  } catch {
    return null;
  }
  return null;
}

type Intent = readonly [userId: string, productId: string, brandId: string, testMode: boolean];

const intentMessage = (intent: Intent) =>
  utf8.encode(JSON.stringify(['citescout:dodo:checkout:v1', ...intent]));

export async function signCheckoutIntent(secret: string, intent: Intent) {
  const key = await hmac(utf8.encode(secret), 'sign');
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, intentMessage(intent)));
  return btoa(String.fromCharCode(...signature));
}

export async function verifyCheckoutIntent(secret: string, intent: Intent, proof: string) {
  try {
    const key = await hmac(utf8.encode(secret), 'verify');
    return await crypto.subtle.verify('HMAC', key, fromBase64(proof), intentMessage(intent));
  } catch {
    return false;
  }
}
