import { describe, expect, it, vi } from 'vitest';
import { RelayConnection } from '../../src/sync/relay-connection';

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];
  binaryType = '';
  // A real socket starts CONNECTING, and send() on a CONNECTING socket throws.
  readyState: number = FakeWebSocket.CONNECTING;
  sent: Uint8Array[] = [];
  listeners: Record<string, ((event: any) => void)[]> = {};
  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }
  addEventListener(type: string, handler: (event: any) => void) {
    (this.listeners[type] ??= []).push(handler);
  }
  send(data: Uint8Array) {
    if (this.readyState !== FakeWebSocket.OPEN) {
      throw new Error("InvalidStateError: still in CONNECTING state (matches the browser's behaviour)");
    }
    this.sent.push(data);
  }
  close(code = 1000) {
    this.readyState = FakeWebSocket.CLOSED;
    this.listeners['close']?.forEach((h) => h({ code }));
  }
  emitOpen() {
    this.readyState = FakeWebSocket.OPEN;
    this.listeners['open']?.forEach((h) => h({}));
  }
  emitError() {
    this.listeners['error']?.forEach((h) => h({}));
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
    ws.emitOpen();
    conn.send(0x01, new Uint8Array([9, 9, 9]));
    expect(ws.sent[0]).toEqual(new Uint8Array([0x01, 9, 9, 9]));
    vi.unstubAllGlobals();
  });

  it('buffers frames sent before the socket opens and flushes them in order once it does', () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const conn = new RelayConnection('https://relay.example.com', 'listid0000000000', () => {});
    const ws = FakeWebSocket.instances.at(-1)!;

    // Real callers do this: ListView sets awareness state right after constructing the
    // controller, and y-indexeddb can emit an update before the socket has opened.
    expect(() => conn.send(0x03, new Uint8Array([1]))).not.toThrow();
    expect(() => conn.send(0x01, new Uint8Array([2]))).not.toThrow();
    expect(ws.sent).toEqual([]); // nothing sent yet, but nothing dropped either

    ws.emitOpen();

    expect(ws.sent).toEqual([new Uint8Array([0x03, 1]), new Uint8Array([0x01, 2])]);
  });

  it('does not re-send buffered frames on a later flush', () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const conn = new RelayConnection('https://relay.example.com', 'listid0000000000', () => {});
    const ws = FakeWebSocket.instances.at(-1)!;

    conn.send(0x01, new Uint8Array([7]));
    ws.emitOpen();
    conn.send(0x01, new Uint8Array([8]));

    expect(ws.sent).toEqual([new Uint8Array([0x01, 7]), new Uint8Array([0x01, 8])]);
    vi.unstubAllGlobals();
  });

  it('logs a diagnostic when the connection closes', () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    new RelayConnection('https://relay.example.com', 'listid0000000000', () => {});
    const ws = FakeWebSocket.instances.at(-1)!;

    ws.close(1006);

    expect(warnSpy).toHaveBeenCalled();
    expect(String(warnSpy.mock.calls[0][0])).toContain('1006');
    warnSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it('logs a diagnostic when the connection errors', () => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    new RelayConnection('https://relay.example.com', 'listid0000000000', () => {});
    const ws = FakeWebSocket.instances.at(-1)!;

    ws.emitError();

    expect(errorSpy).toHaveBeenCalled();
    expect(String(errorSpy.mock.calls[0][0])).toContain('listid0000000000');
    errorSpy.mockRestore();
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
