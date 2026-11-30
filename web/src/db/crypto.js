// Web Crypto helpers for the local database (BUILD_PLAN.md 7.9).
// A key derived from the 6-digit PIN (PBKDF2, SHA-256) encrypts record fields with AES-GCM.
// Every encryption gets a fresh random IV. AES-GCM also detects tampering: a changed byte fails to decrypt.

export const PBKDF2_ITERATIONS = 310000;
export const PIN_RE = /^\d{6}$/;

const te = new TextEncoder();
const td = new TextDecoder();

export class DecryptError extends Error {
  constructor() {
    super('Could not decrypt. The data was changed or the key is wrong.');
    this.name = 'DecryptError';
  }
}

export class WrongPinError extends Error {
  /** @param {number} [left] tries left before the data is wiped */
  constructor(left) {
    super(left === undefined ? 'That PIN is not correct.' : `That PIN is not correct. ${left} ${left === 1 ? 'try' : 'tries'} left before the data on this phone is removed.`);
    this.name = 'WrongPinError';
    this.left = left;
  }
}

export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

/** AES-256-GCM key from the PIN. Not extractable, so it never leaves Web Crypto. */
export async function deriveKey(pin, salt, iterations = PBKDF2_ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', te.encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Encrypts any JSON value. Returns { iv, ct } (both Uint8Array), safe to store in IndexedDB. */
export async function encryptJson(key, value) {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(value))));
  return { iv, ct };
}

export async function decryptJson(key, blob) {
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: blob.iv }, key, blob.ct);
    return JSON.parse(td.decode(plain));
  } catch {
    throw new DecryptError();
  }
}
