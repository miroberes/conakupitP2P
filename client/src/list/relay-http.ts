export async function registerOwnerToken(relayOrigin: string, listId: string, token: string): Promise<void> {
  const res = await fetch(`${relayOrigin}/l/${listId}/owner-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) throw new Error(`Failed to register owner token: ${res.status}`);
}

export async function deleteListOnRelay(relayOrigin: string, listId: string, token: string): Promise<void> {
  const res = await fetch(`${relayOrigin}/l/${listId}/delete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) throw new Error(`Failed to delete list: ${res.status}`);
}
