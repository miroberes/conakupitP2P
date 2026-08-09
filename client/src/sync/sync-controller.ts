import * as Y from 'yjs';
import { Awareness, encodeAwarenessUpdate, applyAwarenessUpdate } from 'y-protocols/awareness.js';
import { RelayConnection } from './relay-connection';
import { encryptPayload, decryptPayload } from '../crypto/encrypt';
import { parseInitFrame } from './init-frame';
import { FRAME_DELTA, FRAME_BASELINE_REPLACE, FRAME_AWARENESS, FRAME_INIT } from './protocol';

export class SyncController {
  readonly awareness: Awareness;
  private readonly relay: RelayConnection;
  /**
   * Resolves once the server's INIT frame has been fully applied to the doc.
   * Compaction MUST NOT run before this: `compactNow()` snapshots the doc
   * synchronously and the server replaces its stored baseline+deltas with
   * whatever it receives, so compacting from a not-yet-initialised doc would
   * wipe the server's copy of the list.
   */
  private readonly initApplied: Promise<void>;
  private initAppliedResolve!: () => void;
  private closed = false;

  constructor(
    private readonly ydoc: Y.Doc,
    private readonly key: CryptoKey,
    relayOrigin: string,
    listId: string
  ) {
    this.initApplied = new Promise<void>((resolve) => {
      this.initAppliedResolve = resolve;
    });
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

    // Wait for BOTH the socket being open AND the INIT frame having been applied.
    // The 'open' event fires before the INIT frame arrives (a later, separately
    // decrypted message), so compacting on 'open' alone would upload an empty
    // snapshot as the new baseline and destroy the stored list.
    void Promise.all([this.relay.whenOpen(), this.initApplied]).then(() => this.compactNow());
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
        // Per-delta isolation: one corrupted delta must not truncate the replay.
        // A single try/catch around the whole loop would drop every delta after the
        // first bad one, and since the bad delta stays in server storage until the
        // next compaction, it would poison the list for every future joiner.
        for (let i = 0; i < deltas.length; i++) {
          try {
            Y.applyUpdate(this.ydoc, await decryptPayload(this.key, deltas[i]), this);
          } catch (error) {
            console.error(`SyncController: skipping undecryptable delta ${i} of ${deltas.length} in INIT frame`, error);
          }
        }
        this.initAppliedResolve();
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
    if (this.closed) return; // idempotent: callers may close explicitly and again on unmount
    this.closed = true;
    this.relay.close();
    this.awareness.destroy();
  }
}
