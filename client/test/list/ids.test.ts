import { describe, expect, it } from 'vitest';
import { generateListId, generateOwnerToken } from '../../src/list/ids';

describe('list id and owner token generation', () => {
  it('generates a URL-safe list id matching the worker routing pattern (16-64 chars)', () => {
    const id = generateListId();
    expect(id).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });

  it('generates a different id on each call', () => {
    expect(generateListId()).not.toBe(generateListId());
  });

  it('generates a URL-safe owner token distinct from list ids in length (32 bytes vs 16)', () => {
    const token = generateOwnerToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token.length).toBeGreaterThan(generateListId().length);
  });
});
