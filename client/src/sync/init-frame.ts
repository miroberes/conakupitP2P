export function parseInitFrame(payload: Uint8Array): Uint8Array[] {
  const blobs: Uint8Array[] = [];
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  let offset = 0;
  while (offset < payload.length) {
    if (offset + 4 > payload.length) {
      throw new Error('Malformed INIT frame: truncated length header');
    }
    const len = view.getUint32(offset, false);
    offset += 4;
    if (offset + len > payload.length) {
      throw new Error('Malformed INIT frame: declared blob length exceeds available bytes');
    }
    blobs.push(payload.slice(offset, offset + len));
    offset += len;
  }
  return blobs;
}
