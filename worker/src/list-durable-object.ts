import type { Env } from './env';
import { FRAME_DELTA, FRAME_AWARENESS, FRAME_BASELINE_REPLACE } from './protocol';
import { buildInitFrame } from './frames';

export class ListDurableObject implements DurableObject {
  constructor(
    private readonly state: DurableObjectState,
    private readonly env: Env
  ) {}

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') === 'websocket') {
      return this.handleWebSocketUpgrade();
    }
    return new Response('Not found', { status: 404 });
  }

  private async handleWebSocketUpgrade(): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server);
    await this.sendInitFrame(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  private async sendInitFrame(ws: WebSocket): Promise<void> {
    const baseline = await this.state.storage.get<ArrayBuffer>('baseline');
    const deltas = (await this.state.storage.get<ArrayBuffer[]>('deltas')) ?? [];
    ws.send(buildInitFrame(baseline, deltas));
  }

  async webSocketMessage(ws: WebSocket, message: ArrayBuffer | string): Promise<void> {
    if (typeof message === 'string') return;
    const bytes = new Uint8Array(message);
    const type = bytes[0];
    const payload = bytes.slice(1);

    if (type === FRAME_DELTA) {
      const deltas = (await this.state.storage.get<ArrayBuffer[]>('deltas')) ?? [];
      deltas.push(payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength) as ArrayBuffer);
      await this.state.storage.put('deltas', deltas);
      this.broadcast(bytes, ws);
    } else if (type === FRAME_BASELINE_REPLACE) {
      const buffer = payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength) as ArrayBuffer;
      await this.state.storage.put('baseline', buffer);
      await this.state.storage.put('deltas', []);
    } else if (type === FRAME_AWARENESS) {
      this.broadcast(bytes, ws);
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    ws.close(code, reason);
  }

  private broadcast(frame: Uint8Array, sender: WebSocket): void {
    for (const ws of this.state.getWebSockets()) {
      if (ws !== sender) ws.send(frame);
    }
  }
}
