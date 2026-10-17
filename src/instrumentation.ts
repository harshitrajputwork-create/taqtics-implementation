import type { Instrumentation } from 'next'

// Server errors go to the Vercel logs as one searchable line ("server_error").
// Only the route and error are logged: never headers, cookies or form data.
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const error = err instanceof Error ? err : new Error(String(err))
  console.error(JSON.stringify({
    event: 'server_error',
    message: error.message.slice(0, 500),
    digest: typeof err === 'object' && err !== null && 'digest' in err ? String((err as { digest: unknown }).digest) : undefined,
    method: request.method,
    path: request.path.split('?')[0],
    route: context.routePath,
    type: context.routeType,
  }))
}
