import { webcrypto } from 'node:crypto';
import 'fake-indexeddb/auto';

// jsdom does not implement crypto.subtle; use Node's WebCrypto implementation instead.
if (!globalThis.crypto?.subtle) {
  // @ts-expect-error -- jsdom's incomplete Crypto stub vs. Node's full WebCrypto implementation
  globalThis.crypto = webcrypto;
}

// Vitest's jsdom environment replaces the global Uint8Array/ArrayBuffer with jsdom's
// own realm's constructors, but Node-native APIs (TextEncoder, crypto.subtle) still
// construct instances using Node's native realm. That split makes cross-API equality
// checks (e.g. TextEncoder output vs. crypto.subtle output) fail even when the bytes
// match. Restore the native constructors, recovered via Buffer's prototype chain
// (Buffer is left untouched by jsdom's environment setup) — the same fix Vitest's own
// "node" test environment applies internally for this exact reason.
const NativeUint8Array = Object.getPrototypeOf(Buffer.prototype).constructor;
globalThis.Uint8Array = NativeUint8Array;
globalThis.ArrayBuffer = new NativeUint8Array(0).buffer.constructor;
