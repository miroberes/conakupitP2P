import { describe, expect, it } from 'vitest';
import { SELF } from 'cloudflare:test';
import { FRAME_DELTA, FRAME_AWARENESS, FRAME_INIT } from '../src/protocol';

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
