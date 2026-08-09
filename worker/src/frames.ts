import { FRAME_INIT } from './protocol';

/**
 * Wire format for the INIT frame: [FRAME_INIT][uint32 len][bytes]...
 * repeated for the baseline blob (possibly zero-length) followed by each delta,
 * in order. The server never inspects the bytes themselves.
 */
export function buildInitFrame(baseline: ArrayBuffer | undefined, deltas: ArrayBuffer[]): Uint8Array {
  const blobs = [baseline ?? new ArrayBuffer(0), ...deltas];
  const totalLen = blobs.reduce((sum, blob) => sum + 4 + blob.byteLength, 0);
  const out = new Uint8Array(1 + totalLen);
  out[0] = FRAME_INIT;
  const view = new DataView(out.buffer);
  let offset = 1;
  for (const blob of blobs) {
    view.setUint32(offset, blob.byteLength, false);
    offset += 4;
    out.set(new Uint8Array(blob), offset);
    offset += blob.byteLength;
  }
  return out;
}
