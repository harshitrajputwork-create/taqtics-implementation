import type { NextConfig } from 'next'

const isDev = process.env.NODE_ENV === 'development'

function supabaseOrigins(): string {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')
    return `${url.origin} ${url.protocol === 'https:' ? 'wss' : 'ws'}://${url.host}`
  } catch {
    return 'https://*.supabase.co wss://*.supabase.co'
  }
}

// Next's inline hydration scripts need 'unsafe-inline' without nonces; the
// other directives still block framing, plugins, base-tag and form hijacking.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  `connect-src 'self' ${supabaseOrigins()}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ['upgrade-insecure-requests']),
].join('; ')

const nextConfig: NextConfig = {
  poweredByHeader: false,
  allowedDevOrigins: ['127.0.0.1'],
  turbopack: { root: process.cwd() },
  serverExternalPackages: ['unpdf', '@electric-sql/pglite'],
  outputFileTracingExcludes: {
    '/*': [
      '.local-demo/**/*',
      'node_modules/@electric-sql/pglite/**/*',
      '.next/node_modules/@electric-sql/pglite*',
    ],
  },
  experimental: { serverActions: { bodySizeLimit: '10mb' } },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: contentSecurityPolicy },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
          // Browsers that have seen the site once refuse plain HTTP for two years; local http dev is left alone.
          ...(isDev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]),
        ],
      },
      {
        // The signed COF viewer frames this file on the client page, so only
        // this path may be framed, and only by the app itself.
        source: '/clients/:id/signed-cof',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; frame-ancestors 'self'" },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        ],
      },
    ]
  },
}

export default nextConfig
