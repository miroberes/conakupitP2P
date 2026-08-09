const IV_LENGTH_BYTES = 12;

export async function encryptPayload(key: CryptoKey, plaintext: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH_BYTES));
  // TypeScript 5.7+ types a bare `Uint8Array` as `Uint8Array<ArrayBufferLike>`, while
  // WebCrypto's `BufferSource` demands an `ArrayBuffer`-backed view. Every array reaching
  // here is `ArrayBuffer`-backed (never a `SharedArrayBuffer`), so narrowing the type
  // parameter is safe and — unlike a `buffer.slice()` copy — does not duplicate plaintext.
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext as Uint8Array<ArrayBuffer>)
  );
  const out = new Uint8Array(iv.length + ciphertext.length);
  out.set(iv, 0);
  out.set(ciphertext, iv.length);
  return out;
}

export async function decryptPayload(key: CryptoKey, blob: Uint8Array): Promise<Uint8Array> {
  const iv = blob.slice(0, IV_LENGTH_BYTES);
  const ciphertext = blob.slice(IV_LENGTH_BYTES);
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  return new Uint8Array(plaintext);
}
