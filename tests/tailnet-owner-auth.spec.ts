import { expect, it } from 'vitest'

type HeaderSource = globalThis.Headers | Record<string, string | readonly string[] | undefined>
type RequestFacts = { headers: HeaderSource; signal?: AbortSignal; socket?: { destroyed: boolean } }
type AuthenticationProvider = { authenticate(request: RequestFacts): unknown }
type Plugin = {
  name: string
  inject: string[]
  apply(ctx: unknown, config: { allowedLogins: string[]; allowedHosts: string[] }): void
  __test?: unknown
}

const module = await import(new URL('../scripts/tailnet-owner-auth.mjs', import.meta.url).href) as unknown as Plugin

function setup() {
  const peer = { signal: new AbortController().signal }
  let provider: AuthenticationProvider | undefined
  let created = 0
  const ctx = {
    logger: { info: () => {} },
    connection: {
      createPeer: (options: unknown) => {
        created += 1
        expect(options).toEqual({ principal: { kind: 'owner' } })
        return peer
      },
      authentication: { register: (registered: AuthenticationProvider) => { provider = registered; return () => {} } },
    },
  }
  module.apply(ctx, {
    allowedLogins: ['vishalyadav733@gmail.com'],
    allowedHosts: ['vishal.taile57eb7.ts.net'],
  })
  if (provider === undefined) throw new Error('plugin did not register an authentication provider')
  return { peer, created: () => created, authenticate: (request: RequestFacts) => provider!.authenticate(request) }
}

const tailnet = { host: 'vishal.taile57eb7.ts.net:3082', 'tailscale-user-login': 'vishalyadav733@gmail.com' }

it('admits a tailnet Serve request as the shared owner peer', () => {
  const { peer, created, authenticate } = setup()
  expect(authenticate({ headers: tailnet })).toBe(peer)
  expect(authenticate({ headers: new Headers(tailnet) })).toBe(peer)
  expect(created()).toBe(1)
})

it('keeps token and pairing auth for requests without a verified tailnet identity', () => {
  const { authenticate } = setup()
  expect(authenticate({ headers: {} })).toBeUndefined()
  expect(authenticate({ headers: { host: tailnet.host } })).toBeUndefined()
  expect(authenticate({ headers: { ...tailnet, 'tailscale-user-login': 'other@example.com' } })).toBeUndefined()
  expect(authenticate({ headers: { ...tailnet, host: '127.0.0.1:3082' } })).toBeUndefined()
  expect(authenticate({ headers: { ...tailnet, host: 'other.taile57eb7.ts.net:3082' } })).toBeUndefined()
  expect(authenticate({ headers: tailnet, socket: { destroyed: true } })).toBeUndefined()
  const aborted = new AbortController()
  aborted.abort()
  expect(authenticate({ headers: tailnet, signal: aborted.signal })).toBeUndefined()
})

it('rejects an empty login or host allowlist instead of admitting everyone', () => {
  expect(() => module.apply({ logger: {}, connection: { createPeer: () => {}, authentication: { register: () => {} } } }, { allowedLogins: [], allowedHosts: ['host'] })).toThrow(/allowedLogins/)
  expect(() => module.apply({ logger: {}, connection: { createPeer: () => {}, authentication: { register: () => {} } } }, { allowedLogins: ['a@b'], allowedHosts: [] })).toThrow(/allowedHosts/)
})
