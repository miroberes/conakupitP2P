import { useState } from 'react';
import { createList } from '../list/create-list';
import { joinList } from '../list/join-list';

const RELAY_ORIGIN = import.meta.env.VITE_RELAY_ORIGIN as string;

export interface ActiveList {
  listId: string;
  key: CryptoKey;
  shareLink?: string;
}

export function CreateOrJoin({ onActivate }: { onActivate: (list: ActiveList) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate() {
    setBusy(true);
    setError(null);
    try {
      const created = await createList(RELAY_ORIGIN, window.location.origin);
      onActivate({ listId: created.listId, key: created.key, shareLink: created.shareLink });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleJoinFromCurrentUrl() {
    setBusy(true);
    setError(null);
    try {
      const joined = await joinList(window.location.href);
      onActivate(joined);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const hasShareLinkInUrl = window.location.pathname.startsWith('/l/');

  return (
    <div>
      {error && <p role="alert">{error}</p>}
      {hasShareLinkInUrl ? (
        <button disabled={busy} onClick={handleJoinFromCurrentUrl}>
          Join this list
        </button>
      ) : (
        <button disabled={busy} onClick={handleCreate}>
          Create a new list
        </button>
      )}
    </div>
  );
}
