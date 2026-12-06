import type { NextConfig } from 'next'

const config: NextConfig = {
  agentRules: false,
  output: process.env.RISCVC_BUILD_STANDALONE === '1' ? 'standalone' : undefined,
  outputFileTracingRoot: process.cwd(),
  turbopack: { root: process.cwd() },
  poweredByHeader: false,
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
    return [{ source: '/contest-api/:path*', destination: `${contestApi}/:path*` }]
  },
}

export default config
