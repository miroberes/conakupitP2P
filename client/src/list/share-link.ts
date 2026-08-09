export interface ParsedShareLink {
  listId: string;
  keyFragment: string;
}

const LIST_PATH = /^\/l\/([A-Za-z0-9_-]{16,64})$/;

export function buildShareLink(origin: string, listId: string, keyFragment: string): string {
  return `${origin}/l/${listId}#k=${keyFragment}`;
}

export function parseShareLink(href: string): ParsedShareLink {
  const url = new URL(href);
  const match = url.pathname.match(LIST_PATH);
  if (!match) {
    throw new Error('Invalid share link: no list id in path');
  }
  const fragment = url.hash.startsWith('#k=') ? url.hash.slice(3) : '';
  if (!fragment) {
    throw new Error('Invalid share link: missing key fragment');
  }
  return { listId: match[1], keyFragment: fragment };
}
