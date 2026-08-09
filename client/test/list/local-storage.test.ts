import { beforeEach, describe, expect, it } from 'vitest';
import { saveOwnerToken, loadOwnerToken, saveNickname, loadNickname } from '../../src/list/local-storage';

beforeEach(() => {
  localStorage.clear();
});

describe('local storage helpers', () => {
  it('saves and loads an owner token scoped per list id', () => {
    saveOwnerToken('list-a', 'token-a');
    saveOwnerToken('list-b', 'token-b');
    expect(loadOwnerToken('list-a')).toBe('token-a');
    expect(loadOwnerToken('list-b')).toBe('token-b');
  });

  it('returns null for a list with no stored owner token', () => {
    expect(loadOwnerToken('unknown-list')).toBeNull();
  });

  it('saves and loads a nickname', () => {
    expect(loadNickname()).toBeNull();
    saveNickname('Alex');
    expect(loadNickname()).toBe('Alex');
  });
});
