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

export function ListView({ list }: { list: ActiveList }) {
  const [items, setItems] = useState<Item[]>([]);
  const [newItemText, setNewItemText] = useState('');
  const [ydoc, setYdoc] = useState<Y.Doc | null>(null);
  const [controller, setController] = useState<SyncController | null>(null);
  const isOwner = loadOwnerToken(list.listId) !== null;

  useEffect(() => {
    const { ydoc } = openListDoc(list.listId);
    const syncController = new SyncController(ydoc, list.key, RELAY_ORIGIN, list.listId);

    const nickname = loadNickname() ?? window.prompt('Pick a nickname') ?? 'Anonymous';
    saveNickname(nickname);
    syncController.awareness.setLocalState({ nickname });

    setYdoc(ydoc);
    setController(syncController);
    const refresh = () => setItems(getItems(ydoc));
    ydoc.on('update', refresh);
    refresh();
    return () => {
      ydoc.off('update', refresh);
      ydoc.destroy();
      syncController.close();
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
