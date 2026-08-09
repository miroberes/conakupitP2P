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
    const url = new URL(request.url);
    if (url.pathname.endsWith('/owner-token') && request.method === 'POST') {
      return this.registerOwnerToken(request);
    }
    if (url.pathname.endsWith('/delete') && request.method === 'POST') {
      return this.deleteList(request);
    }
    return new Response('Not found', { status: 404 });
  }

  private async registerOwnerToken(request: Request): Promise<Response> {
    let token: string;
    try {
      ({ token } = await request.json<{ token: string }>());
    } catch {
      return withCors(new Response('Invalid JSON body', { status: 400 }));
    }
    const existing = await this.state.storage.get<string>('ownerToken');
    if (existing !== undefined) {
      return withCors(new Response('Owner token already set', { status: 409 }));
    }
    await this.state.storage.put('ownerToken', token);
    return withCors(new Response(null, { status: 200 }));
  }

  private async deleteList(request: Request): Promise<Response> {
    let token: string;
    try {
      ({ token } = await request.json<{ token: string }>());
    } catch {
      return withCors(new Response('Invalid JSON body', { status: 400 }));
    }
    const existing = await this.state.storage.get<string>('ownerToken');
    if (existing === undefined) {
      return withCors(new Response('No owner token registered', { status: 404 }));
    }
    if (!timingSafeEqual(token, existing)) {
      return withCors(new Response('Forbidden', { status: 403 }));
    }
    await this.state.storage.deleteAll();
    // Disconnect every still-connected client. Otherwise their live SyncControllers
    // would recreate this list's storage on the next local edit (FRAME_DELTA) or on
    // reconnect-time compaction — resurrecting a list whose owner token was just
    // purged, leaving it unowned and undeletable (and claimable by anyone who knows
    // the list id). 1000 is the standard "normal closure" code; reserved codes such
    // as 1005 are rejected by the runtime.
    for (const ws of this.state.getWebSockets()) {
      ws.close(1000, 'list deleted');
    }
    return withCors(new Response(null, { status: 200 }));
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
      // Broadcast BEFORE persisting. Persisting first meant a storage failure (e.g.
      // the accumulated 'deltas' value hitting the size limit) threw before the
      // broadcast, silently breaking live sync for every connected peer. Losing
      // durability for one delta is a strictly better failure mode than that: peers
      // still converge in real time, only a future joiner's INIT replay is affected.
      this.broadcast(bytes, ws);
      try {
        const deltas = (await this.state.storage.get<ArrayBuffer[]>('deltas')) ?? [];
        deltas.push(payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength) as ArrayBuffer);
        await this.state.storage.put('deltas', deltas);
      } catch (error) {
        // Byte length and error only — never the payload bytes, which are ciphertext
        // and must never be logged (E2EE constraint: the relay logs no content).
        console.error(`ListDurableObject: failed to persist a ${payload.byteLength}-byte delta`, error);
      }
    } else if (type === FRAME_BASELINE_REPLACE) {
      const buffer = payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength) as ArrayBuffer;
      await this.state.storage.put('baseline', buffer);
      await this.state.storage.put('deltas', []);
    } else if (type === FRAME_AWARENESS) {
      this.broadcast(bytes, ws);
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    // This callback NOTIFIES the DO that the socket already closed on the runtime
    // side — it is not a request to close it. Calling ws.close() again here would
    // re-close an already-closed socket, and if the original close code was a
    // reserved/internal code (e.g. 1005 "No Status Received", common for
    // client-initiated closes), the runtime throws "Invalid WebSocket close code".
    // this.state.getWebSockets() (used in broadcast()) already excludes closed
    // sockets automatically, so no cleanup is needed here.
  }

  private broadcast(frame: Uint8Array, sender: WebSocket): void {
    for (const ws of this.state.getWebSockets()) {
      if (ws !== sender) ws.send(frame);
    }
  }
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  return new Response(response.body, { status: response.status, headers });
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) diff |= aBytes[i] ^ bBytes[i];
  return diff === 0;
}
