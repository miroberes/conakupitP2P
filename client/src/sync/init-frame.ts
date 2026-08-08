export function parseInitFrame(payload: Uint8Array): Uint8Array[] {
  const blobs: Uint8Array[] = [];
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  let offset = 0;
  while (offset < payload.length) {
    const len = view.getUint32(offset, false);
    offset += 4;
    blobs.push(payload.slice(offset, offset + len));
    offset += len;
  }
  return blobs;
}
