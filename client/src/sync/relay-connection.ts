export type FrameHandler = (type: number, payload: Uint8Array) => void;

export class RelayConnection {
  private readonly ws: WebSocket;
  private readonly openPromise: Promise<void>;
  /**
   * Frames handed to send() before the socket finished opening. ws.send() throws
   * while the socket is still CONNECTING, and callers do send that early (awareness
   * state is set right after construction, and y-indexeddb can emit an update as
   * soon as local state is restored), so they are queued and flushed in order.
   */
  private pending: Array<Uint8Array> = [];

  constructor(relayOrigin: string, listId: string, private readonly onFrame: FrameHandler) {
    const wsUrl = `${relayOrigin.replace(/^http/, 'ws')}/l/${listId}`;
    this.ws = new WebSocket(wsUrl);
    this.ws.binaryType = 'arraybuffer';
    this.openPromise = new Promise((resolve) => {
      this.ws.addEventListener(
        'open',
        () => {
          const queued = this.pending;
          this.pending = [];
          for (const frame of queued) this.ws.send(frame);
          resolve();
        },
        { once: true }
      );
    });
    this.ws.addEventListener('message', (event: MessageEvent) => {
      const bytes = new Uint8Array(event.data as ArrayBuffer);
      this.onFrame(bytes[0], bytes.slice(1));
    });
    // No automatic reconnection (deliberately out of scope) — but make a dropped or
    // failed connection observable instead of silently ending sync forever. Only
    // frame counts/codes are logged, never payload bytes.
    this.ws.addEventListener('close', (event: CloseEvent) => {
      console.warn(
        `RelayConnection: connection to list ${listId} closed (code ${event.code}); sync has stopped. ${this.pending.length} unsent frame(s) queued.`
      );
    });
    this.ws.addEventListener('error', () => {
      console.error(`RelayConnection: connection error for list ${listId}; sync may have stopped.`);
    });
  }

  whenOpen(): Promise<void> {
    return this.openPromise;
  }

  send(type: number, payload: Uint8Array): void {
    const frame = new Uint8Array(1 + payload.length);
    frame[0] = type;
    frame.set(payload, 1);
    if (this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(frame);
      return;
    }
    // Still CONNECTING (or already closing/closed): ws.send() would throw and the
    // frame would be lost. Queue it; the 'open' handler flushes in order.
    this.pending.push(frame);
  }

  close(): void {
    this.ws.close();
  }
}
