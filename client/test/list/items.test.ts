import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { addItem, setItemChecked, setItemNote, getItems } from '../../src/list/items';

describe('item CRDT operations', () => {
  it('adds an item and returns its generated id', () => {
    const ydoc = new Y.Doc();
    const id = addItem(ydoc, 'milk');
    expect(getItems(ydoc)).toEqual([{ id, text: 'milk', checked: false, note: '' }]);
  });

  it('checks an item off without affecting other fields', () => {
    const ydoc = new Y.Doc();
    const id = addItem(ydoc, 'eggs');
    setItemChecked(ydoc, id, true);
    expect(getItems(ydoc)).toEqual([{ id, text: 'eggs', checked: true, note: '' }]);
  });

  it('sets a note on an item', () => {
    const ydoc = new Y.Doc();
    const id = addItem(ydoc, 'bread');
    setItemNote(ydoc, id, 'whole wheat if they have it');
    expect(getItems(ydoc)).toEqual([{ id, text: 'bread', checked: false, note: 'whole wheat if they have it' }]);
  });

  it('merges concurrent edits from two doc replicas without conflict (checked by one, note by another)', () => {
    const docA = new Y.Doc();
    const id = addItem(docA, 'butter');
    const docB = new Y.Doc();
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

    setItemChecked(docA, id, true);
    setItemNote(docB, id, 'unsalted');

    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB));

    expect(getItems(docA)).toEqual([{ id, text: 'butter', checked: true, note: 'unsalted' }]);
    expect(getItems(docB)).toEqual([{ id, text: 'butter', checked: true, note: 'unsalted' }]);
  });
});
