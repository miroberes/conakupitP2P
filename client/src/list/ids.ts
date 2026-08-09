import { base64UrlEncode } from '../crypto/base64url';

export function generateListId(): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(16))); // 128 bits
}

export function generateOwnerToken(): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(32))); // 256 bits
}
