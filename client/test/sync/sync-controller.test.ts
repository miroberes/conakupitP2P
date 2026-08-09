import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { generateListKey } from '../../src/crypto/keys';
import { decryptPayload } from '../../src/crypto/encrypt';
import { SyncController } from '../../src/sync/sync-controller';
import { FRAME_DELTA, FRAME_AWARENESS, FRAME_BASELINE_REPLACE, FRAME_INIT } from '../../src/sync/protocol';

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];
  binaryType = '';
  // Starts OPEN so tests that only exercise frame encoding need not emit 'open';
  // the pre-open buffering path itself is covered in relay-connection.test.ts.
  readyState: number = FakeWebSocket.OPEN;
  sent: Uint8Array[] = [];
  listeners: Record<string, ((event: any) => void)[]> = {};
  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }
  addEventListener(type: string, handler: (event: any) => void) {
    (this.listeners[type] ??= []).push(handler);
  }
  send(data: Uint8Array) {
    this.sent.push(data);
  }
  closed = false;
  close() {
    this.closed = true;
    this.readyState = FakeWebSocket.CLOSED;
  }
  emitOpen() {
    this.readyState = FakeWebSocket.OPEN;
    this.listeners['open']?.forEach((h) => h({}));
  }
  emitMessage(data: ArrayBuffer) {
    this.listeners['message']?.forEach((h) => h({ data }));
  }
}

function buildInitFrame(baseline: Uint8Array, deltas: Uint8Array[]): ArrayBuffer {
  const blobs = [baseline, ...deltas];
  const totalLen = blobs.reduce((sum, b) => sum + 4 + b.length, 0);
  const out = new Uint8Array(1 + totalLen);
  out[0] = FRAME_INIT;
  const view = new DataView(out.buffer);
  let offset = 1;
  for (const blob of blobs) {
    view.setUint32(offset, blob.length, false);
    offset += 4;
    out.set(blob, offset);
    offset += blob.length;
  }
  return out.buffer;
}

/**
 * Yields to the event loop long enough for any already-scheduled promise chain
 * (including WebCrypto's async work) to run to completion, so a test can assert
 * that something did NOT happen rather than waiting for it to happen.
 */
async function flushAsync(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('SyncController', () => {
  it('encrypts local Yjs updates and sends them as FRAME_DELTA', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const key = await generateListKey();
    const ydoc = new Y.Doc();
    new SyncController(ydoc, key, 'https://relay.example.com', 'listid0000000000');
    const ws = FakeWebSocket.instances.at(-1)!;

    ydoc.getMap('items').set('a', 1);

    await vi.waitFor(() => {
      expect(ws.sent.length).toBeGreaterThan(0);
    });

    const frame = ws.sent[ws.sent.length - 1];
    expect(frame[0]).toBe(FRAME_DELTA);
    const decrypted = await decryptPayload(key, frame.slice(1));
    const check = new Y.Doc();
    Y.applyUpdate(check, decrypted);
    expect(check.getMap('items').get('a')).toBe(1);
    vi.unstubAllGlobals();
  });

  it('decrypts an incoming FRAME_DELTA and applies it to the local Yjs doc', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const key = await generateListKey();
    const ydoc = new Y.Doc();
    new SyncController(ydoc, key, 'https://relay.example.com', 'listid0000000001');
    const ws = FakeWebSocket.instances.at(-1)!;

    const remoteDoc = new Y.Doc();
    remoteDoc.getMap('items').set('b', 2);
    const update = Y.encodeStateAsUpdate(remoteDoc);
    const { encryptPayload } = await import('../../src/crypto/encrypt');
    const encrypted = await encryptPayload(key, update);
    const frame = new Uint8Array(1 + encrypted.length);
    frame[0] = FRAME_DELTA;
    frame.set(encrypted, 1);

    ws.emitMessage(frame.buffer);

    await vi.waitFor(() => {
      expect(ydoc.getMap('items').get('b')).toBe(2);
    });

    vi.unstubAllGlobals();
  });

  it('logs and does not crash or apply anything when a FRAME_DELTA payload fails to decrypt', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const key = await generateListKey();
    const ydoc = new Y.Doc();
    new SyncController(ydoc, key, 'https://relay.example.com', 'listid0000000005');
    const ws = FakeWebSocket.instances.at(-1)!;

    // Garbage payload: not valid AES-GCM ciphertext for this key, so decryptPayload rejects.
    const garbage = new Uint8Array(32).fill(0xff);
    const frame = new Uint8Array(1 + garbage.length);
    frame[0] = FRAME_DELTA;
    frame.set(garbage, 1);

    expect(() => ws.emitMessage(frame.buffer)).not.toThrow();

    await vi.waitFor(() => {
      expect(consoleErrorSpy).toHaveBeenCalled();
    });

    expect(ydoc.getMap('items').size).toBe(0);
    expect(consoleErrorSpy.mock.calls[0][0]).toContain(String(FRAME_DELTA));

    consoleErrorSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it('applies an INIT frame baseline and deltas after decrypting each', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const key = await generateListKey();
    const { encryptPayload } = await import('../../src/crypto/encrypt');

    const baselineDoc = new Y.Doc();
    baselineDoc.getMap('items').set('base', 'x');
    const encryptedBaseline = await encryptPayload(key, Y.encodeStateAsUpdate(baselineDoc));

    const ydoc = new Y.Doc();
    new SyncController(ydoc, key, 'https://relay.example.com', 'listid0000000002');
    const ws = FakeWebSocket.instances.at(-1)!;

    ws.emitMessage(buildInitFrame(encryptedBaseline, []));

    await vi.waitFor(() => {
      expect(ydoc.getMap('items').get('base')).toBe('x');
    });

    vi.unstubAllGlobals();
  });

  it('skips an undecryptable delta in an INIT frame and still applies the deltas after it', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const key = await generateListKey();
    const { encryptPayload } = await import('../../src/crypto/encrypt');

    const sourceDoc = new Y.Doc();
    sourceDoc.getMap('items').set('first', 1);
    const goodDelta1 = await encryptPayload(key, Y.encodeStateAsUpdate(sourceDoc));
    const stateAfterFirst = Y.encodeStateVector(sourceDoc);
    sourceDoc.getMap('items').set('third', 3);
    const goodDelta2 = await encryptPayload(key, Y.encodeStateAsUpdate(sourceDoc, stateAfterFirst));

    // Not valid AES-GCM ciphertext for this key, e.g. a delta corrupted in storage.
    const corruptedDelta = new Uint8Array(48).fill(0xff);

    const ydoc = new Y.Doc();
    new SyncController(ydoc, key, 'https://relay.example.com', 'listid0000000008');
    const ws = FakeWebSocket.instances.at(-1)!;

    ws.emitMessage(buildInitFrame(new Uint8Array(0), [goodDelta1, corruptedDelta, goodDelta2]));

    // The delta AFTER the corrupted one is the regression guard: a single try/catch
    // around the whole loop would abort on the corrupted delta and never apply it.
    await vi.waitFor(() => {
      expect(ydoc.getMap('items').get('third')).toBe(3);
    });
    expect(ydoc.getMap('items').get('first')).toBe(1);

    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(String(consoleErrorSpy.mock.calls[0][0])).toContain('delta 1');

    consoleErrorSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it('encrypts awareness updates and sends them as FRAME_AWARENESS', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const key = await generateListKey();
    const ydoc = new Y.Doc();
    const controller = new SyncController(ydoc, key, 'https://relay.example.com', 'listid0000000003');
    const ws = FakeWebSocket.instances.at(-1)!;

    controller.awareness.setLocalState({ nickname: 'Alex' });

    await vi.waitFor(() => {
      expect(ws.sent.length).toBeGreaterThan(0);
    });

    const frame = ws.sent[ws.sent.length - 1];
    expect(frame[0]).toBe(FRAME_AWARENESS);
    const decrypted = await decryptPayload(key, frame.slice(1));
    expect(decrypted.length).toBeGreaterThan(0); // encoded awareness update, opaque here by design
    vi.unstubAllGlobals();
  });

  it('compactNow() encrypts the full merged state and sends it as FRAME_BASELINE_REPLACE', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const key = await generateListKey();
    const ydoc = new Y.Doc();
    ydoc.getMap('items').set('a', 1);
    const controller = new SyncController(ydoc, key, 'https://relay.example.com', 'listid0000000004');
    const ws = FakeWebSocket.instances.at(-1)!;
    ws.sent = []; // clear the delta sent by the initial `set` above

    await controller.compactNow();

    expect(ws.sent.length).toBe(1);
    expect(ws.sent[0][0]).toBe(FRAME_BASELINE_REPLACE);
    const decrypted = await decryptPayload(key, ws.sent[0].slice(1));
    const check = new Y.Doc();
    Y.applyUpdate(check, decrypted);
    expect(check.getMap('items').get('a')).toBe(1);
    vi.unstubAllGlobals();
  });

  it('automatically compacts once the connection opens AND the INIT frame has been applied, uploading the INIT content', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const key = await generateListKey();
    const { encryptPayload } = await import('../../src/crypto/encrypt');

    // Content the server already holds for this list; the joining client learns
    // about it only from the INIT frame, which arrives AFTER the 'open' event.
    const serverDoc = new Y.Doc();
    serverDoc.getMap('items').set('from-server', 'x');
    const encryptedBaseline = await encryptPayload(key, Y.encodeStateAsUpdate(serverDoc));

    const ydoc = new Y.Doc();
    ydoc.getMap('items').set('from-local', 1); // e.g. state restored from IndexedDB
    new SyncController(ydoc, key, 'https://relay.example.com', 'listid0000000007');
    const ws = FakeWebSocket.instances.at(-1)!;
    ws.sent = []; // clear the delta sent by the `set` above

    ws.emitOpen();
    await flushAsync();

    // Regression guard for the connect-time compaction bug: compacting on 'open'
    // alone would upload a doc missing the server's content and wipe the list.
    expect(ws.sent.some((frame) => frame[0] === FRAME_BASELINE_REPLACE)).toBe(false);

    ws.emitMessage(buildInitFrame(encryptedBaseline, []));

    await vi.waitFor(() => {
      expect(ws.sent.some((frame) => frame[0] === FRAME_BASELINE_REPLACE)).toBe(true);
    });

    const baselineFrame = ws.sent.find((frame) => frame[0] === FRAME_BASELINE_REPLACE)!;
    const check = new Y.Doc();
    Y.applyUpdate(check, await decryptPayload(key, baselineFrame.slice(1)));
    expect(check.getMap('items').get('from-server')).toBe('x');
    expect(check.getMap('items').get('from-local')).toBe(1);
    vi.unstubAllGlobals();
  });

  it('close() closes the underlying WebSocket connection', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const key = await generateListKey();
    const ydoc = new Y.Doc();
    const controller = new SyncController(ydoc, key, 'https://relay.example.com', 'listid0000000006');
    const ws = FakeWebSocket.instances.at(-1)!;

    expect(ws.closed).toBe(false);

    controller.close();

    expect(ws.closed).toBe(true);
    vi.unstubAllGlobals();
  });
});
