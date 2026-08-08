import { describe, expect, it } from 'vitest';
import { parseInitFrame } from '../../src/sync/init-frame';

describe('parseInitFrame', () => {
  it('parses a payload with an empty baseline and no deltas', () => {
    const payload = new Uint8Array([0, 0, 0, 0]); // uint32 length 0
    expect(parseInitFrame(payload)).toEqual([new Uint8Array([])]);
  });

  it('parses a payload with a baseline and two deltas', () => {
    const baseline = new Uint8Array([1, 2, 3]);
    const deltaA = new Uint8Array([4, 5]);
    const deltaB = new Uint8Array([6]);
    const view = new DataView(new ArrayBuffer(4));
    function lengthPrefixed(bytes: Uint8Array): Uint8Array {
      const out = new Uint8Array(4 + bytes.length);
      new DataView(out.buffer).setUint32(0, bytes.length, false);
      out.set(bytes, 4);
      return out;
    }
    const payload = new Uint8Array([
      ...lengthPrefixed(baseline),
      ...lengthPrefixed(deltaA),
      ...lengthPrefixed(deltaB),
    ]);
    expect(parseInitFrame(payload)).toEqual([baseline, deltaA, deltaB]);
  });

  it('throws a clear error when the length header is truncated', () => {
    // Only 3 bytes remain — not enough for a full uint32 length header.
    const payload = new Uint8Array([0, 0, 0]);
    expect(() => parseInitFrame(payload)).toThrow(
      'Malformed INIT frame: truncated length header',
    );
  });

  it('throws a clear error when the declared blob length exceeds available bytes', () => {
    // Declares a length of 10 but only 2 bytes of blob data follow.
    const payload = new Uint8Array([0, 0, 0, 10, 1, 2]);
    expect(() => parseInitFrame(payload)).toThrow(
      'Malformed INIT frame: declared blob length exceeds available bytes',
    );
  });
});
