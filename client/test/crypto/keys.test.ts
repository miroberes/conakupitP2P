import { describe, expect, it } from 'vitest';
import { generateListKey, exportKeyToFragment, importKeyFromFragment } from '../../src/crypto/keys';

describe('list key generation and fragment round-trip', () => {
  it('generates an extractable AES-GCM 256-bit key', async () => {
    const key = await generateListKey();
    expect(key.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 });
    expect(key.extractable).toBe(true);
  });

  it('exports a key to a URL-fragment-safe string with no padding or reserved characters', async () => {
    const key = await generateListKey();
    const fragment = await exportKeyToFragment(key);
    expect(fragment).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('round-trips a key through export and import', async () => {
    const key = await generateListKey();
    const fragment = await exportKeyToFragment(key);
    const imported = await importKeyFromFragment(fragment);

    const plaintext = new TextEncoder().encode('round-trip check');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, imported, ciphertext);
    expect(new Uint8Array(decrypted)).toEqual(plaintext);
  });
});
