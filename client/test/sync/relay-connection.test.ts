import { describe, expect, it, vi } from 'vitest';
import { RelayConnection } from '../../src/sync/relay-connection';

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  binaryType = '';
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
  close() {
    this.listeners['close']?.forEach((h) => h({}));
  }
  emitOpen() {
    this.listeners['open']?.forEach((h) => h({}));
  }
  emitMessage(data: ArrayBuffer) {
    this.listeners['message']?.forEach((h) => h({ data }));
  }
}

describe('RelayConnection', () => {
  it('builds a ws(s) URL from relayOrigin + listId only, never including a key fragment', () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    new RelayConnection('https://relay.example.com', 'abc123XYZ_-000000', () => {});
    const ws = FakeWebSocket.instances.at(-1)!;
    expect(ws.url).toBe('wss://relay.example.com/l/abc123XYZ_-000000');
    expect(ws.url).not.toContain('#');
    vi.unstubAllGlobals();
  });

  it('resolves whenOpen() once the socket fires open', async () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const conn = new RelayConnection('https://relay.example.com', 'listid0000000000', () => {});
    const ws = FakeWebSocket.instances.at(-1)!;
    let resolved = false;
    conn.whenOpen().then(() => {
      resolved = true;
    });
    expect(resolved).toBe(false);
    ws.emitOpen();
    await Promise.resolve();
    expect(resolved).toBe(true);
    vi.unstubAllGlobals();
  });

  it('sends a 1-byte type prefix followed by the payload', () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const conn = new RelayConnection('https://relay.example.com', 'listid0000000000', () => {});
    const ws = FakeWebSocket.instances.at(-1)!;
    conn.send(0x01, new Uint8Array([9, 9, 9]));
    expect(ws.sent[0]).toEqual(new Uint8Array([0x01, 9, 9, 9]));
    vi.unstubAllGlobals();
  });

  it('splits an incoming frame into (type, payload) and invokes onFrame', () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const received: Array<[number, Uint8Array]> = [];
    new RelayConnection('https://relay.example.com', 'listid0000000000', (type, payload) => {
      received.push([type, payload]);
    });
    const ws = FakeWebSocket.instances.at(-1)!;
    const frame = new Uint8Array([0x10, 1, 2, 3]);
    ws.emitMessage(frame.buffer);
    expect(received).toEqual([[0x10, new Uint8Array([1, 2, 3])]]);
    vi.unstubAllGlobals();
  });
});
