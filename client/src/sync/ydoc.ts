import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';

export interface ListDoc {
  ydoc: Y.Doc;
  persistence: IndexeddbPersistence;
}

export function openListDoc(listId: string): ListDoc {
  const ydoc = new Y.Doc();
  const persistence = new IndexeddbPersistence(`list-${listId}`, ydoc);
  return { ydoc, persistence };
}
