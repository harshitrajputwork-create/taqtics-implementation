/**
 * The local COF walkthrough runs only in development, behind its explicit opt-in, on a
 * dev server bound to loopback (`npm run sandbox`, i.e. `next dev --hostname 127.0.0.1`).
 * Next.js exposes no peer address, and the Host header is client-controlled, so the bind
 * address is what keeps other machines out; the Host checks below only stop DNS rebinding.
 */
export function isLocalCofSandboxEnabled(): boolean {
  return process.env.NODE_ENV === 'development' && process.env.LOCAL_COF_SANDBOX === 'true' && isLoopbackBind()
}

// next dev records its listening origin here; without --hostname it is http://localhost:<port>
// even though the server listens on every interface, so only an explicit loopback IP passes.
function isLoopbackBind(): boolean {
  try { return ['127.0.0.1', '[::1]'].includes(new URL(process.env.__NEXT_PRIVATE_ORIGIN ?? '').hostname) } catch { return false }
}

export function isLoopbackHost(value: string): boolean {
  try {
    const url = new URL(`http://${value}`)
    return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && !url.username && !url.password && url.pathname === '/'
  } catch { return false }
}

/** Only an enabled, loopback, unforwarded request to /sandbox/cof may skip workspace sign-in. */
export function isLocalCofSandboxRequest(pathname: string, host: string | null, forwardedHost: string | null): boolean {
  return isLocalCofSandboxEnabled()
    && (pathname === '/sandbox/cof' || pathname.startsWith('/sandbox/cof/'))
    && !!host && isLoopbackHost(host)
    && (!forwardedHost || forwardedHost === host)
}
