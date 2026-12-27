import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  type ScryptOptions,
  timingSafeEqual,
} from "node:crypto";

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_COST = 16384; // N=2^14
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELIZATION = 1;
const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;

function scryptAsync(
  password: string,
  salt: string,
  keyLength: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, options, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("base64url");
  const derived = await scryptAsync(password, salt, SCRYPT_KEY_LENGTH, {
    N: SCRYPT_COST,
    r: SCRYPT_BLOCK_SIZE,
    p: SCRYPT_PARALLELIZATION,
  });
  return `scrypt$${SCRYPT_COST}$${SCRYPT_BLOCK_SIZE}$${SCRYPT_PARALLELIZATION}$${salt}$${derived.toString("base64url")}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return false;
  }
  const [, nRaw, rRaw, pRaw, salt, expectedB64] = parts;
  if (!nRaw || !rRaw || !pRaw || !salt || !expectedB64) {
    return false;
  }
  const N = Number(nRaw);
  const r = Number(rRaw);
  const p = Number(pRaw);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) {
    return false;
  }
  const expected = Buffer.from(expectedB64, "base64url");
  const derived = await scryptAsync(password, salt, expected.length, { N, r, p });
  return expected.length === derived.length && timingSafeEqual(expected, derived);
}

export function deriveEncryptionKey(rawKey: string): Buffer {
  if (!rawKey) {
    throw new Error("ENCRYPTION_KEY is not configured");
  }
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    return Buffer.from(rawKey, "hex");
  }
  const b64 = Buffer.from(rawKey, "base64");
  if (b64.length === 32) {
    return b64;
  }
  return createHash("sha256").update(rawKey, "utf8").digest();
}

export function encryptJson(payload: unknown, rawKey: string): string {
  const key = deriveEncryptionKey(rawKey);
  const iv = randomBytes(GCM_IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]).toString("base64");
}

export function decryptJson<T = Record<string, unknown>>(encrypted: string, rawKey: string): T {
  const key = deriveEncryptionKey(rawKey);
  const packed = Buffer.from(encrypted, "base64");
  if (packed.length < GCM_IV_BYTES + GCM_TAG_BYTES) {
    throw new Error("Invalid encrypted payload");
  }
  const iv = packed.subarray(0, GCM_IV_BYTES);
  const tag = packed.subarray(GCM_IV_BYTES, GCM_IV_BYTES + GCM_TAG_BYTES);
  const ciphertext = packed.subarray(GCM_IV_BYTES + GCM_TAG_BYTES);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString("utf8")) as T;
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function stableCredentialFingerprint(credentials: Record<string, unknown>): string {
  const sorted = Object.keys(credentials)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      acc[key] = credentials[key];
      return acc;
    }, {});
  return sha256Hex(JSON.stringify(sorted));
}
