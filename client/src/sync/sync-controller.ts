import * as Y from 'yjs';
import { Awareness, encodeAwarenessUpdate, applyAwarenessUpdate } from 'y-protocols/awareness.js';
import { RelayConnection } from './relay-connection';
import { encryptPayload, decryptPayload } from '../crypto/encrypt';
import { parseInitFrame } from './init-frame';
import { FRAME_DELTA, FRAME_BASELINE_REPLACE, FRAME_AWARENESS, FRAME_INIT } from './protocol';

export class SyncController {
  readonly awareness: Awareness;
  private readonly relay: RelayConnection;

  constructor(
    private readonly ydoc: Y.Doc,
    private readonly key: CryptoKey,
    relayOrigin: string,
    listId: string
  ) {
    this.awareness = new Awareness(ydoc);
    this.relay = new RelayConnection(relayOrigin, listId, (type, payload) => {
      void this.handleFrame(type, payload);
    });

    this.ydoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === this) return;
      void this.sendDelta(update);
    });

    this.awareness.on(
      'update',
      ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        if (origin === this) return;
        const changed = added.concat(updated, removed);
        void this.sendAwareness(encodeAwarenessUpdate(this.awareness, changed));
      }
    );

    void this.relay.whenOpen().then(() => this.compactNow());
  }

  whenOpen(): Promise<void> {
    return this.relay.whenOpen();
  }

  async compactNow(): Promise<void> {
    const fullState = Y.encodeStateAsUpdate(this.ydoc);
    this.relay.send(FRAME_BASELINE_REPLACE, await encryptPayload(this.key, fullState));
  }

  private async handleFrame(type: number, payload: Uint8Array): Promise<void> {
    try {
      if (type === FRAME_INIT) {
        const [baseline, ...deltas] = parseInitFrame(payload);
        if (baseline.length > 0) {
          Y.applyUpdate(this.ydoc, await decryptPayload(this.key, baseline), this);
        }
        for (const delta of deltas) {
          Y.applyUpdate(this.ydoc, await decryptPayload(this.key, delta), this);
        }
        return;
      }
      if (type === FRAME_DELTA) {
        Y.applyUpdate(this.ydoc, await decryptPayload(this.key, payload), this);
        return;
      }
      if (type === FRAME_AWARENESS) {
        applyAwarenessUpdate(this.awareness, await decryptPayload(this.key, payload), this);
        return;
      }
    } catch (error) {
      console.error(`SyncController: failed to decrypt frame type ${type}`, error);
    }
  }

  private async sendDelta(update: Uint8Array): Promise<void> {
    this.relay.send(FRAME_DELTA, await encryptPayload(this.key, update));
  }

  private async sendAwareness(update: Uint8Array): Promise<void> {
    this.relay.send(FRAME_AWARENESS, await encryptPayload(this.key, update));
  }

  close(): void {
    this.relay.close();
    this.awareness.destroy();
  }
}
