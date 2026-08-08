import * as Y from 'yjs';

export interface Item {
  id: string;
  text: string;
  checked: boolean;
  note: string;
}

function itemsMap(ydoc: Y.Doc): Y.Map<Y.Map<unknown>> {
  return ydoc.getMap('items');
}

export function addItem(ydoc: Y.Doc, text: string): string {
  const id = crypto.randomUUID();
  const item = new Y.Map<unknown>();
  item.set('text', text);
  item.set('checked', false);
  item.set('note', '');
  itemsMap(ydoc).set(id, item);
  return id;
}

export function setItemChecked(ydoc: Y.Doc, itemId: string, checked: boolean): void {
  (itemsMap(ydoc).get(itemId) as Y.Map<unknown> | undefined)?.set('checked', checked);
}

export function setItemNote(ydoc: Y.Doc, itemId: string, note: string): void {
  (itemsMap(ydoc).get(itemId) as Y.Map<unknown> | undefined)?.set('note', note);
}

export function getItems(ydoc: Y.Doc): Item[] {
  const result: Item[] = [];
  itemsMap(ydoc).forEach((item, id) => {
    result.push({
      id,
      text: item.get('text') as string,
      checked: item.get('checked') as boolean,
      note: item.get('note') as string,
    });
  });
  return result;
}
