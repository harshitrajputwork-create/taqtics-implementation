/** The local COF walkthrough runs only in development, behind its explicit opt-in. */
export function isLocalCofSandboxEnabled(): boolean {
  return process.env.NODE_ENV === 'development' && process.env.LOCAL_COF_SANDBOX === 'true'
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
