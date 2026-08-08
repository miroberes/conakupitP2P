import type { Env } from './env';
import { ListDurableObject } from './list-durable-object';

export { ListDurableObject };

const LIST_PATH = /^\/l\/([A-Za-z0-9_-]{16,64})(\/.*)?$/;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = url.pathname.match(LIST_PATH);
    if (!match) {
      return new Response('Not found', { status: 404 });
    }
    const listId = match[1];
    const id = env.LIST.idFromName(listId);
    const stub = env.LIST.get(id);
    return stub.fetch(request);
  },
} satisfies ExportedHandler<Env>;
