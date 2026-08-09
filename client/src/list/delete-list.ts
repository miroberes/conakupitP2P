import { loadOwnerToken } from './local-storage';
import { deleteListOnRelay } from './relay-http';

export async function deleteList(relayOrigin: string, listId: string): Promise<void> {
  const token = loadOwnerToken(listId);
  if (!token) {
    throw new Error(`No owner token stored locally for list ${listId} — cannot delete`);
  }
  await deleteListOnRelay(relayOrigin, listId, token);
}
