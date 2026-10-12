import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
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
}

export default nextConfig
