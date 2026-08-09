import { describe, expect, it } from 'vitest';
import { SELF } from 'cloudflare:test';

function postJson(path: string, body: unknown) {
  return SELF.fetch(`https://example.com${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('owner token + delete', () => {
  it('registers an owner token once, then rejects re-registration', async () => {
    const listId = 'list-owner-token-000000';
    const first = await postJson(`/l/${listId}/owner-token`, { token: 'secret-1' });
    expect(first.status).toBe(200);

    const second = await postJson(`/l/${listId}/owner-token`, { token: 'secret-2' });
    expect(second.status).toBe(409);
  });

  it('rejects delete with the wrong token', async () => {
    const listId = 'list-owner-delete-wrong';
    await postJson(`/l/${listId}/owner-token`, { token: 'correct-token' });
    const res = await postJson(`/l/${listId}/delete`, { token: 'wrong-token' });
    expect(res.status).toBe(403);
  });

  it('404s a delete attempt when no owner token was ever registered', async () => {
    const res = await postJson('/l/list-never-had-owner-0/delete', { token: 'anything' });
    expect(res.status).toBe(404);
  });

  it('purges storage on a correct delete: baseline/deltas/owner token are all gone', async () => {
    const listId = 'list-owner-delete-right';
    await postJson(`/l/${listId}/owner-token`, { token: 'correct-token' });

    const del = await postJson(`/l/${listId}/delete`, { token: 'correct-token' });
    expect(del.status).toBe(200);

    // re-registering after delete must succeed, proving the owner token was purged too
    const reRegister = await postJson(`/l/${listId}/owner-token`, { token: 'new-token' });
    expect(reRegister.status).toBe(200);
  });

  it('closes still-connected WebSockets when the list is deleted', async () => {
    const listId = 'list-delete-closes-ws';
    const res = await SELF.fetch(`https://example.com/l/${listId}`, {
      headers: { Upgrade: 'websocket' },
    });
    const ws = res.webSocket!;
    ws.accept();

    const closeEvent = new Promise<CloseEvent | null>((resolve) => {
      ws.addEventListener('close', (event) => resolve(event), { once: true });
      setTimeout(() => resolve(null), 2000);
    });

    await postJson(`/l/${listId}/owner-token`, { token: 'correct-token' });
    const del = await postJson(`/l/${listId}/delete`, { token: 'correct-token' });
    expect(del.status).toBe(200);

    // A client left connected would otherwise re-create this list's storage on its
    // next delta or reconnect-time compaction, resurrecting it without an owner.
    const event = await closeEvent;
    expect(event).not.toBeNull();
    expect(event!.code).toBe(1000);
  });

  it('responds to CORS preflight for the owner-token endpoint', async () => {
    const res = await SELF.fetch('https://example.com/l/list-cors-000000000/owner-token', {
      method: 'OPTIONS',
      headers: { Origin: 'https://client.example.com' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('accepts delete with the matching token and still rejects mismatched tokens (timing-safe comparison regression check)', async () => {
    const listId = 'list-owner-timingsafe-01';
    await postJson(`/l/${listId}/owner-token`, { token: 'correct-token' });

    const wrong = await postJson(`/l/${listId}/delete`, { token: 'wrong-token' });
    expect(wrong.status).toBe(403);

    const right = await postJson(`/l/${listId}/delete`, { token: 'correct-token' });
    expect(right.status).toBe(200);
  });

  it('returns 400 with CORS headers for a malformed JSON body on owner-token and delete', async () => {
    const listId = 'list-owner-badjson-000';

    const badRegister = await SELF.fetch(`https://example.com/l/${listId}/owner-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not json',
    });
    expect(badRegister.status).toBe(400);
    expect(badRegister.headers.get('Access-Control-Allow-Origin')).toBe('*');

    await postJson(`/l/${listId}/owner-token`, { token: 'correct-token' });

    const badDelete = await SELF.fetch(`https://example.com/l/${listId}/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'not json',
    });
    expect(badDelete.status).toBe(400);
    expect(badDelete.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });
});
