import { describe, expect, it } from 'vitest';
import { generateListKey } from '../../src/crypto/keys';
import { encryptPayload, decryptPayload } from '../../src/crypto/encrypt';

describe('encryptPayload / decryptPayload', () => {
  it('round-trips arbitrary bytes', async () => {
    const key = await generateListKey();
    const plaintext = new TextEncoder().encode('opaque CRDT update bytes');
    const blob = await encryptPayload(key, plaintext);
    const decrypted = await decryptPayload(key, blob);
    expect(decrypted).toEqual(plaintext);
  });

  it('produces a different ciphertext (different IV) for the same plaintext each call', async () => {
    const key = await generateListKey();
    const plaintext = new TextEncoder().encode('same plaintext twice');
    const blobA = await encryptPayload(key, plaintext);
    const blobB = await encryptPayload(key, plaintext);
    expect(blobA).not.toEqual(blobB);
  });

  it('fails to decrypt with the wrong key', async () => {
    const key = await generateListKey();
    const otherKey = await generateListKey();
    const blob = await encryptPayload(key, new TextEncoder().encode('secret'));
    await expect(decryptPayload(otherKey, blob)).rejects.toThrow();
  });

  it('prefixes the blob with a 12-byte IV', async () => {
    const key = await generateListKey();
    const plaintext = new TextEncoder().encode('x');
    const blob = await encryptPayload(key, plaintext);
    // AES-GCM adds a 16-byte auth tag to the ciphertext: 12 (iv) + 1 (plaintext) + 16 (tag) = 29
    expect(blob.length).toBe(12 + 1 + 16);
  });
});
