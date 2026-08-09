import type { Env } from '../src/env';

// Types the `env` object that `cloudflare:test` hands to tests, so bindings such as
// env.LIST (used to reach a Durable Object directly via runInDurableObject) typecheck.
declare module 'cloudflare:test' {
  interface ProvidedEnv extends Env {}
}
