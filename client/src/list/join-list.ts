import { parseShareLink } from './share-link';
import { importKeyFromFragment } from '../crypto/keys';

export interface JoinedList {
  listId: string;
  key: CryptoKey;
}

export async function joinList(shareLinkHref: string): Promise<JoinedList> {
  const { listId, keyFragment } = parseShareLink(shareLinkHref);
  const key = await importKeyFromFragment(keyFragment);
  return { listId, key };
}
