export type FrameHandler = (type: number, payload: Uint8Array) => void;

export class RelayConnection {
  private readonly ws: WebSocket;
  private readonly openPromise: Promise<void>;

  constructor(relayOrigin: string, listId: string, private readonly onFrame: FrameHandler) {
    const wsUrl = `${relayOrigin.replace(/^http/, 'ws')}/l/${listId}`;
    this.ws = new WebSocket(wsUrl);
    this.ws.binaryType = 'arraybuffer';
    this.openPromise = new Promise((resolve) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
    });
    this.ws.addEventListener('message', (event: MessageEvent) => {
      const bytes = new Uint8Array(event.data as ArrayBuffer);
      this.onFrame(bytes[0], bytes.slice(1));
    });
  }

  whenOpen(): Promise<void> {
    return this.openPromise;
  }

  send(type: number, payload: Uint8Array): void {
    const frame = new Uint8Array(1 + payload.length);
    frame[0] = type;
    frame.set(payload, 1);
    this.ws.send(frame);
  }

  close(): void {
    this.ws.close();
  }
}
