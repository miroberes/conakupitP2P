import { useEffect, useState } from 'react';
import * as Y from 'yjs';
import { openListDoc } from '../sync/ydoc';
import { SyncController } from '../sync/sync-controller';
import { addItem, setItemChecked, setItemNote, getItems, type Item } from '../list/items';
import type { ActiveList } from './CreateOrJoin';

const RELAY_ORIGIN = import.meta.env.VITE_RELAY_ORIGIN as string;

export function ListView({ list }: { list: ActiveList }) {
  const [items, setItems] = useState<Item[]>([]);
  const [newItemText, setNewItemText] = useState('');
  const [ydoc, setYdoc] = useState<Y.Doc | null>(null);

  useEffect(() => {
    const { ydoc } = openListDoc(list.listId);
    const controller = new SyncController(ydoc, list.key, RELAY_ORIGIN, list.listId);
    setYdoc(ydoc);
    const refresh = () => setItems(getItems(ydoc));
    ydoc.on('update', refresh);
    refresh();
    return () => {
      ydoc.off('update', refresh);
      ydoc.destroy();
    };
  }, [list.listId, list.key]);

  if (!ydoc) return <p>Loading…</p>;

  return (
    <div>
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
