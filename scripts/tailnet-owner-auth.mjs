/**
 * Tailnet owner authentication through Tailscale Serve identity headers.
 *
 * Tailscale Serve removes any client-supplied Tailscale identity and adds the
 * verified Tailscale-User-Login for requests that came through the tailnet.
 * This provider trusts that header only for the configured owner logins and
 * Hosts. Local loopback traffic and every other client keep the ordinary DSH
 * token / pairing / remote-connection authentication.
 */
export const name = 'tailnet-owner-auth'
export const inject = ['connection', 'connection.authentication']

/** Read a header from either a Fetch Headers object or node's header record. */
function header(headers, name) {
  if (headers && typeof headers.get === 'function') return headers.get(name) ?? undefined
  if (!headers) return undefined
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() !== name) continue
    const value = headers[key]
    return Array.isArray(value) ? value.join(', ') : (value ?? undefined)
  }
  return undefined
}

/** The hostname portion of a Host header, without a port or IPv6 brackets. */
function hostnameOf(value) {
  const host = value.trim().toLowerCase()
  if (host.startsWith('[')) return host.slice(0, host.indexOf(']') + 1)
  const colon = host.indexOf(':')
  return colon === -1 ? host : host.slice(0, colon)
}

/**
 * Register the Tailscale Serve identity provider.
 * @param ctx - plugin scope owning the shared owner Peer.
 * @param config - allowed Tailscale logins and tailnet Host names.
 */
export function apply(ctx, config = {}) {
  const allowedLogins = new Set((config.allowedLogins ?? []).map(value => String(value).trim().toLowerCase()))
  const allowedHosts = new Set((config.allowedHosts ?? []).map(value => String(value).trim().toLowerCase()))
  if (allowedLogins.size === 0) throw new Error('tailnet-owner-auth: allowedLogins must not be empty')
  if (allowedHosts.size === 0) throw new Error('tailnet-owner-auth: allowedHosts must not be empty')

  const peer = ctx.connection.createPeer({ principal: { kind: 'owner' } })
  ctx.connection.authentication.register({
    authenticate(request) {
      if (request.signal?.aborted || request.socket?.destroyed) return undefined
      const login = header(request.headers, 'tailscale-user-login')
      if (login === undefined || !allowedLogins.has(login.trim().toLowerCase())) return undefined
      const host = header(request.headers, 'host')
      if (host === undefined || !allowedHosts.has(hostnameOf(host))) return undefined
      return peer
    },
  })
  ctx.logger?.info?.('tailnet-owner-auth: Tailscale Serve requests for %s are admitted as owner', [...allowedHosts].join(', '))
}
