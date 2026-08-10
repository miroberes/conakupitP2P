import { useEffect, useState } from 'react';
import * as Y from 'yjs';
import { openListDoc } from '../sync/ydoc';
import { SyncController } from '../sync/sync-controller';
import { addItem, setItemChecked, setItemNote, getItems, type Item } from '../list/items';
import { loadNickname, saveNickname, loadOwnerToken } from '../list/local-storage';
import { deleteList } from '../list/delete-list';
import { PresenceBar } from './PresenceBar';
import type { ActiveList } from './CreateOrJoin';

const RELAY_ORIGIN = import.meta.env.VITE_RELAY_ORIGIN as string;
const PERSISTENCE_SYNC_TIMEOUT_MS = 5000;

// y-indexeddb's `whenSynced` only resolves via a `synced` event fired from
// inside a `.then()` chain with no `.catch` anywhere in the library — if
// IndexedDB fails (disabled by policy, quota exceeded, private-browsing
// restrictions, a corrupted database), the promise never resolves and never
// rejects. Race it against a timeout so a broken local DB can't hang the UI
// forever; the network path (SyncController's own INIT-frame gate) remains
// authoritative and safe either way.
async function withTimeout(promise: Promise<unknown>, ms: number): Promise<'resolved' | 'timed-out'> {
  let timedOut = false;
  const timeout = new Promise<void>((resolve) => setTimeout(() => { timedOut = true; resolve(); }, ms));
  await Promise.race([promise, timeout]);
  return timedOut ? 'timed-out' : 'resolved';
}

export function ListView({ list, onDeleted }: { list: ActiveList; onDeleted: () => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [newItemText, setNewItemText] = useState('');
  const [ydoc, setYdoc] = useState<Y.Doc | null>(null);
  const [controller, setController] = useState<SyncController | null>(null);
  const isOwner = loadOwnerToken(list.listId) !== null;

  useEffect(() => {
    const { ydoc, persistence } = openListDoc(list.listId);
    let cancelled = false;
    let syncController: SyncController | null = null;
    const refresh = () => setItems(getItems(ydoc));

    // The SyncController auto-compacts (uploading the doc as the server's new
    // baseline) once it is connected and initialised, so ideally it isn't
    // created until IndexedDB has restored any local state — otherwise a doc
    // that is only momentarily empty could be uploaded over the real list.
    // However, SyncController itself already gates auto-compaction on its own
    // `initApplied` promise (resolved only once the server's INIT frame is
    // decrypted and applied), which is sufficient on its own to prevent that
    // data loss. So we only wait *briefly* for local persistence here as
    // defense in depth for unsynced local edits — a stuck/broken IndexedDB
    // must not block the view forever.
    void (async () => {
      const outcome = await withTimeout(persistence.whenSynced, PERSISTENCE_SYNC_TIMEOUT_MS);
      if (cancelled) return;
      if (outcome === 'timed-out') {
        console.warn(
          'ListView: local IndexedDB persistence did not sync within 5s for list',
          list.listId,
          "— proceeding without it; the server's INIT frame remains authoritative."
        );
      }

      syncController = new SyncController(ydoc, list.key, RELAY_ORIGIN, list.listId);

      const nickname = loadNickname() ?? window.prompt('Pick a nickname') ?? 'Anonymous';
      saveNickname(nickname);
      syncController.awareness.setLocalState({ nickname });

      setYdoc(ydoc);
      setController(syncController);
      ydoc.on('update', refresh);
      refresh();
    })();

    return () => {
      cancelled = true;
      ydoc.off('update', refresh);
      syncController?.close();
      // Destroying the doc also destroys the IndexeddbPersistence bound to it
      // (y-indexeddb registers a 'destroy' listener on the doc).
      ydoc.destroy();
    };
  }, [list.listId, list.key]);

  if (!ydoc || !controller) return <p>Loading…</p>;

  return (
    <div>
      {list.shareLink && (
        <p>
          Share link: <input readOnly value={list.shareLink} onFocus={(event) => event.currentTarget.select()} />
        </p>
      )}
      <PresenceBar awareness={controller.awareness} />
      {isOwner && (
        <button
          onClick={async () => {
            if (window.confirm('Delete this list for everyone? This cannot be undone.')) {
              await deleteList(RELAY_ORIGIN, list.listId);
              // Tear the local session down immediately: a still-live SyncController
              // would re-create the list's storage on the server on its next edit or
              // reconnect, resurrecting a now-unowned list.
              controller.close();
              onDeleted();
            }
          }}
        >
          Delete list
        </button>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (newItemText.trim()) addItem(ydoc, newItemText.trim());
          setNewItemText('');
        }}
      >
        <input value={newItemText} onChange={(event) => setNewItemText(event.target.value)} placeholder="Add item" />
        <button type="submit">Add</button>
      </form>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <input
              type="checkbox"
              checked={item.checked}
              onChange={(event) => setItemChecked(ydoc, item.id, event.target.checked)}
            />
            {item.text}
            <input
              value={item.note}
              onChange={(event) => setItemNote(ydoc, item.id, event.target.value)}
              placeholder="note"
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
