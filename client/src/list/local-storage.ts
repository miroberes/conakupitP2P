const OWNER_TOKEN_PREFIX = 'list-owner-token:';
const NICKNAME_KEY = 'nickname';

export function saveOwnerToken(listId: string, token: string): void {
  localStorage.setItem(OWNER_TOKEN_PREFIX + listId, token);
}

export function loadOwnerToken(listId: string): string | null {
  return localStorage.getItem(OWNER_TOKEN_PREFIX + listId);
}

export function saveNickname(nickname: string): void {
  localStorage.setItem(NICKNAME_KEY, nickname);
}

export function loadNickname(): string | null {
  return localStorage.getItem(NICKNAME_KEY);
}
