import { describe, expect, it } from "vitest";
import {
  decryptJson,
  encryptJson,
  hashPassword,
  stableCredentialFingerprint,
  verifyPassword,
} from "../src/utils/crypto.js";

describe("crypto utilities", () => {
  it("hashes and verifies passwords with scrypt", async () => {
    const hash = await hashPassword("SuperSecret!2026");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("SuperSecret!2026", hash)).toBe(true);
    expect(await verifyPassword("WrongPassword", hash)).toBe(false);
  });

  it("round-trips AES-256-GCM encrypted broker credentials", () => {
    const key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const credentials = { api_key: "kite_123", api_secret: "secret_456" };
    const encrypted = encryptJson(credentials, key);
    expect(encrypted).not.toContain("kite_123");
    expect(decryptJson(encrypted, key)).toEqual(credentials);
  });

  it("produces deterministic fingerprints regardless of key order", () => {
    const a = stableCredentialFingerprint({ b: 2, a: 1 });
    const b = stableCredentialFingerprint({ a: 1, b: 2 });
    expect(a).toBe(b);
  });
});
