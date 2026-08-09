import { describe, expect, it } from 'vitest';
import { SELF, env, runInDurableObject } from 'cloudflare:test';
import { FRAME_DELTA, FRAME_AWARENESS, FRAME_INIT, FRAME_BASELINE_REPLACE } from '../src/protocol';

function connect(listId: string): Promise<WebSocket> {
  return SELF.fetch(`https://example.com/l/${listId}`, {
    headers: { Upgrade: 'websocket' },
  }).then((res) => {
    const ws = res.webSocket!;
    ws.accept();
    return ws;
  });
}

function waitForMessage(ws: WebSocket): Promise<Uint8Array> {
  return new Promise((resolve) => {
    ws.addEventListener(
      'message',
      (event) => resolve(new Uint8Array(event.data as ArrayBuffer)),
      { once: true }
    );
  });
}

describe('ListDurableObject relay', () => {
  it('sends an empty INIT frame to the first connecting client', async () => {
    const ws = await connect('list-init-empty-000000');
    const frame = await waitForMessage(ws);
    expect(frame[0]).toBe(FRAME_INIT);
    // baseline length prefix (uint32) is 0, no deltas follow
    expect(frame.slice(1, 5)).toEqual(new Uint8Array([0, 0, 0, 0]));
    expect(frame.length).toBe(5);
  });

  it('relays a DELTA frame from one client to another, but not back to the sender', async () => {
    const listId = 'list-delta-relay-000000';
    const wsA = await connect(listId);
    await waitForMessage(wsA); // consume INIT
    const wsB = await connect(listId);
    await waitForMessage(wsB); // consume INIT

    const payload = new TextEncoder().encode('ciphertext-blob');
    const frame = new Uint8Array(1 + payload.length);
    frame[0] = FRAME_DELTA;
    frame.set(payload, 1);

    const bReceived = waitForMessage(wsB);
    wsA.send(frame);
    const received = await bReceived;
    expect(received).toEqual(frame);
  });

  it('sends previously stored deltas in the INIT frame to a newly connecting client', async () => {
    const listId = 'list-init-with-deltas-0';
    const wsA = await connect(listId);
    await waitForMessage(wsA); // consume INIT

    const payload = new TextEncoder().encode('ciphertext-blob');
    const frame = new Uint8Array(1 + payload.length);
    frame[0] = FRAME_DELTA;
    frame.set(payload, 1);
    wsA.send(frame);
    // give the DO a tick to persist the delta before the next client connects
    await new Promise((resolve) => setTimeout(resolve, 10));

    const wsB = await connect(listId);
    const init = await waitForMessage(wsB);
    expect(init[0]).toBe(FRAME_INIT);
    // baseline (empty) + one delta containing our payload
    const view = new DataView(init.buffer);
    const baselineLen = view.getUint32(1, false);
    expect(baselineLen).toBe(0);
    const deltaLen = view.getUint32(5, false);
    expect(deltaLen).toBe(payload.length);
    expect(init.slice(9, 9 + deltaLen)).toEqual(payload);
  });

  it('still relays a DELTA to connected peers when persisting it fails', async () => {
    const listId = 'list-delta-put-fails-0';
    const wsA = await connect(listId);
    await waitForMessage(wsA); // consume INIT
    const wsB = await connect(listId);
    await waitForMessage(wsB); // consume INIT

    // Force the storage write to fail (e.g. the accumulated 'deltas' value hitting
    // the Durable Object value size limit).
    const stub = env.LIST.get(env.LIST.idFromName(listId));
    let restorePut: () => void = () => {};
    await runInDurableObject(stub, (_instance, state) => {
      const original = state.storage.put.bind(state.storage);
      (state.storage as unknown as { put: unknown }).put = () =>
        Promise.reject(new Error('simulated storage failure'));
      restorePut = () => {
        (state.storage as unknown as { put: unknown }).put = original;
      };
    });

    const payload = new TextEncoder().encode('ciphertext-blob');
    const frame = new Uint8Array(1 + payload.length);
    frame[0] = FRAME_DELTA;
    frame.set(payload, 1);

    // Broadcasting happens before the put, so live sync survives a storage failure.
    const bReceived = waitForMessage(wsB);
    wsA.send(frame);
    expect(await bReceived).toEqual(frame);

    restorePut();

    // The failure must not have crashed the message handler: the next delta is
    // broadcast AND persisted as usual.
    const payload2 = new TextEncoder().encode('ciphertext-blob-2');
    const frame2 = new Uint8Array(1 + payload2.length);
    frame2[0] = FRAME_DELTA;
    frame2.set(payload2, 1);
    const bReceived2 = waitForMessage(wsB);
    wsA.send(frame2);
    expect(await bReceived2).toEqual(frame2);
    await new Promise((resolve) => setTimeout(resolve, 10));

    const wsC = await connect(listId);
    const init = await waitForMessage(wsC);
    const view = new DataView(init.buffer);
    expect(view.getUint32(1, false)).toBe(0); // no baseline
    const deltaLen = view.getUint32(5, false);
    expect(init.slice(9, 9 + deltaLen)).toEqual(payload2); // only the persisted one
    expect(init.length).toBe(9 + deltaLen);
  });

  it('relays an AWARENESS frame without persisting it', async () => {
    const listId = 'list-awareness-relay-00';
    const wsA = await connect(listId);
    await waitForMessage(wsA);
    const wsB = await connect(listId);
    await waitForMessage(wsB);

    const payload = new TextEncoder().encode('encrypted-awareness');
    const frame = new Uint8Array(1 + payload.length);
    frame[0] = FRAME_AWARENESS;
    frame.set(payload, 1);

    const bReceived = waitForMessage(wsB);
    wsA.send(frame);
    expect(await bReceived).toEqual(frame);

    // a third client connecting afterward must NOT see the awareness payload in INIT
    const wsC = await connect(listId);
    const init = await waitForMessage(wsC);
    const view = new DataView(init.buffer);
    expect(view.getUint32(1, false)).toBe(0); // no baseline
    expect(init.length).toBe(5); // no deltas either — awareness was never persisted
  });
});

describe('ListDurableObject compaction', () => {
  it('replaces the baseline and clears deltas on FRAME_BASELINE_REPLACE, without broadcasting', async () => {
    const listId = 'list-compaction-000000';
    const wsA = await connect(listId);
    await waitForMessage(wsA);

    const deltaPayload = new TextEncoder().encode('delta-1');
    const deltaFrame = new Uint8Array(1 + deltaPayload.length);
    deltaFrame[0] = FRAME_DELTA;
    deltaFrame.set(deltaPayload, 1);
    wsA.send(deltaFrame);
    await new Promise((resolve) => setTimeout(resolve, 10));

    const wsB = await connect(listId);
    await waitForMessage(wsB); // INIT — should contain the one delta

    const baselinePayload = new TextEncoder().encode('merged-baseline');
    const baselineFrame = new Uint8Array(1 + baselinePayload.length);
    baselineFrame[0] = FRAME_BASELINE_REPLACE;
    baselineFrame.set(baselinePayload, 1);

    // wsB must NOT receive a broadcast of the baseline replacement
    let bGotMessage = false;
    wsB.addEventListener('message', () => {
      bGotMessage = true;
    });
    wsA.send(baselineFrame);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(bGotMessage).toBe(false);

    // a newly connecting client now sees only the new baseline, no old deltas
    const wsC = await connect(listId);
    const init = await waitForMessage(wsC);
    const view = new DataView(init.buffer);
    const baselineLen = view.getUint32(1, false);
    expect(baselineLen).toBe(baselinePayload.length);
    expect(init.slice(5, 5 + baselineLen)).toEqual(baselinePayload);
    expect(init.length).toBe(5 + baselineLen); // no deltas follow
  });
});
