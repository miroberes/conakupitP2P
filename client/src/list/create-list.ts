import { generateListId, generateOwnerToken } from './ids';
import { generateListKey, exportKeyToFragment } from '../crypto/keys';
import { buildShareLink } from './share-link';
import { registerOwnerToken } from './relay-http';
import { saveOwnerToken } from './local-storage';

export interface CreatedList {
  listId: string;
  key: CryptoKey;
  shareLink: string;
  ownerToken: string;
}

export async function createList(relayOrigin: string, appOrigin: string): Promise<CreatedList> {
  const listId = generateListId();
  const ownerToken = generateOwnerToken();
  const key = await generateListKey();
  const keyFragment = await exportKeyToFragment(key);

  await registerOwnerToken(relayOrigin, listId, ownerToken);
  saveOwnerToken(listId, ownerToken);

  return { listId, key, shareLink: buildShareLink(appOrigin, listId, keyFragment), ownerToken };
}
