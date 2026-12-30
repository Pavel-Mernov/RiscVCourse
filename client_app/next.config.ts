import type { NextConfig } from 'next'

const config: NextConfig = {
  agentRules: false,
  output: process.env.RISCVC_BUILD_STANDALONE === '1' ? 'standalone' : undefined,
  outputFileTracingRoot: process.cwd(),
  turbopack: { root: process.cwd() },
  poweredByHeader: false,
  // Let the contest service return its own 90 s reference execution error.
  experimental: { proxyTimeout: 100_000 },
  async redirects() {
    return [{
      source: '/',
      has: [{ type: 'host', value: 'delta.riscvcourse.ru' }],
      destination: '/delta',
      permanent: false,
    }, {
      source: '/contests',
      has: [{ type: 'host', value: 'delta.riscvcourse.ru' }],
      destination: 'https://riscvcourse.ru/contests',
      permanent: false,
    }]
  },
  async rewrites() {
    const contestApi = process.env.CONTEST_API_UPSTREAM ?? 'https://contests.riscvcourse.ru/api'
    return ['contests', 'tasks', 'topics', 'authoring'].map(resource => ({
      source: `/contest-api/${resource}/:path*`,
      destination: `${contestApi}/${resource}/:path*`,
    }))
  },
}

export default config
