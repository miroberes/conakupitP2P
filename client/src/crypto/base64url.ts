export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// The `Uint8Array<ArrayBuffer>` return type (rather than a bare `Uint8Array`, which
// TypeScript 5.7+ widens to `Uint8Array<ArrayBufferLike>`) records that the bytes are
// always `ArrayBuffer`-backed, so callers can pass the result straight to WebCrypto's
// `BufferSource` parameters without a cast.
export function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
  const padded = value
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(value.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
