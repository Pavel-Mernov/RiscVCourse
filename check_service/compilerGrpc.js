const path = require('node:path')
const grpc = require('@grpc/grpc-js')
const protoLoader = require('@grpc/proto-loader')

const protocols = {
  asm: 'compiler',
  ccpp: 'ccpp',
  csharp: 'csharp',
  jvm: 'jvm',
  js: 'js',
  php: 'php',
  go: 'go',
  rust: 'rust',
}
const clients = new Map()

function clientFor(service, url, method) {
  const cached = clients.get(service)
  if (cached?.url === url) return cached.client

  const protocol = protocols[service]
  const endpointPath = `/riscvcourse.${protocol}.v1.Compiler/${method === 'run' ? 'Run' : 'Compile'}`
  const endpoint = new URL(url)
  if (!['https:', 'http:'].includes(endpoint.protocol) ||
      !['/', endpointPath].includes(endpoint.pathname) || endpoint.username ||
      endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error(`Invalid compiler URL for ${service}`)
  }
  const definition = protoLoader.loadSync(path.join(__dirname, `${protocol}.proto`), { defaults: true })
  const { Compiler } = grpc.loadPackageDefinition(definition).riscvcourse[protocol].v1
  const tls = endpoint.protocol === 'https:'
  const address = `${endpoint.hostname}:${endpoint.port || (tls ? 443 : 80)}`
  const options = ['go', 'rust'].includes(service) ? { 'grpc.max_receive_message_length': 8 * 1024 * 1024 + 1024 } : undefined
  const client = new Compiler(address, tls ? grpc.credentials.createSsl() : grpc.credentials.createInsecure(), options)
  cached?.client.close()
  clients.set(service, { url, client })
  return client
}

function callGrpc(service, url, method, request, fields) {
  const client = clientFor(service, url, method)
  const timeoutMs = request.timeout ?? 25_000
  return new Promise((resolve, reject) => {
    client[method]({ timeoutMs, ...fields },
      { deadline: Math.min(request.deadline ?? Infinity, Date.now() + timeoutMs + (service === 'asm' ? 2000 : 5000)) }, (error, result) => {
        if (error) reject(error)
        else resolve(result)
      })
  })
}

function compileGrpc(service, url, request, fields) {
  return callGrpc(service, url, 'compile', request, { code: request.code, ...fields })
}

module.exports = { compileGrpc, callGrpc }
