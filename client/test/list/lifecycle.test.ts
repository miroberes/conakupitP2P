import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createList } from '../../src/list/create-list';
import { joinList } from '../../src/list/join-list';
import { deleteList } from '../../src/list/delete-list';
import { loadOwnerToken } from '../../src/list/local-storage';

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 200 }))
  );
});

describe('list lifecycle', () => {
  it('createList generates ids/key, registers the owner token, saves it locally, and returns a share link', async () => {
    const result = await createList('https://relay.example.com', 'https://app.example.com');
    expect(result.listId).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(result.shareLink).toBe(`https://app.example.com/l/${result.listId}#k=${await exportKeyOf(result.key)}`);
    expect(loadOwnerToken(result.listId)).toBe(result.ownerToken);
    expect(fetch).toHaveBeenCalledWith(
      `https://relay.example.com/l/${result.listId}/owner-token`,
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('joinList parses the share link and imports the key, without touching local storage', async () => {
    const created = await createList('https://relay.example.com', 'https://app.example.com');
    const joined = await joinList(created.shareLink);
    expect(joined.listId).toBe(created.listId);
    expect(await exportKeyOf(joined.key)).toBe(await exportKeyOf(created.key));
  });

  it('deleteList reads the owner token from local storage and sends it to the relay', async () => {
    const created = await createList('https://relay.example.com', 'https://app.example.com');
    await deleteList('https://relay.example.com', created.listId);
    expect(fetch).toHaveBeenCalledWith(
      `https://relay.example.com/l/${created.listId}/delete`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ token: created.ownerToken }),
      })
    );
  });

  it('deleteList throws if no owner token is stored locally for that list', async () => {
    await expect(deleteList('https://relay.example.com', 'some-other-list-id')).rejects.toThrow();
  });
});

async function exportKeyOf(key: CryptoKey): Promise<string> {
  const { exportKeyToFragment } = await import('../../src/crypto/keys');
  return exportKeyToFragment(key);
}
