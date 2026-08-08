import { describe, expect, it } from 'vitest';
import { SELF } from 'cloudflare:test';

describe('worker routing', () => {
  it('returns 404 for paths that are not /l/<list_id>...', async () => {
    const response = await SELF.fetch('https://example.com/not-a-list-route');
    expect(response.status).toBe(404);
  });

  it('routes /l/<list_id> to the matching Durable Object', async () => {
    const response = await SELF.fetch('https://example.com/l/abcdefghijklmnop');
    expect(response.status).toBe(501); // stub DO response until Task 3
  });

  it('rejects list ids that are too short to be unguessable', async () => {
    const response = await SELF.fetch('https://example.com/l/short');
    expect(response.status).toBe(404);
  });
});
