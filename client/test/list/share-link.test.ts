import { describe, expect, it } from 'vitest';
import { buildShareLink, parseShareLink } from '../../src/list/share-link';

describe('share link build/parse', () => {
  it('builds a link with list id in the path and key in the fragment', () => {
    const link = buildShareLink('https://lists.example.com', 'abc123XYZ_-000000', 'keyFragmentValue');
    expect(link).toBe('https://lists.example.com/l/abc123XYZ_-000000#k=keyFragmentValue');
  });

  it('parses list id and key fragment back out of a share link', () => {
    const parsed = parseShareLink('https://lists.example.com/l/abc123XYZ_-000000#k=keyFragmentValue');
    expect(parsed).toEqual({ listId: 'abc123XYZ_-000000', keyFragment: 'keyFragmentValue' });
  });

  it('throws on a link with no list id in the path', () => {
    expect(() => parseShareLink('https://lists.example.com/#k=keyFragmentValue')).toThrow();
  });

  it('throws on a link with no key fragment', () => {
    expect(() => parseShareLink('https://lists.example.com/l/abc123XYZ_-000000')).toThrow();
  });
});
