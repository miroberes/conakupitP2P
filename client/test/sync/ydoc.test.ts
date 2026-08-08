import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { openListDoc } from '../../src/sync/ydoc';

describe('openListDoc', () => {
  it('returns a Y.Doc and an IndexedDB persistence provider that syncs', async () => {
    const { ydoc, persistence } = openListDoc('list-for-ydoc-test-000');
    expect(ydoc).toBeInstanceOf(Y.Doc);
    await persistence.whenSynced;
    ydoc.getMap('items').set('item-1', { text: 'milk', checked: false });
    expect(ydoc.getMap('items').get('item-1')).toEqual({ text: 'milk', checked: false });
  });

  it('persists data across two doc instances opened with the same list id', async () => {
    const listId = 'list-for-ydoc-persist-0';
    const first = openListDoc(listId);
    await first.persistence.whenSynced;
    first.ydoc.getMap('items').set('item-1', { text: 'eggs', checked: false });
    // give the IndexedDB write a tick to flush
    await new Promise((resolve) => setTimeout(resolve, 10));

    const second = openListDoc(listId);
    await second.persistence.whenSynced;
    expect(second.ydoc.getMap('items').get('item-1')).toEqual({ text: 'eggs', checked: false });
  });
});
