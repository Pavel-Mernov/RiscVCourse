const path = require('node:path')
const grpc = require('@grpc/grpc-js')
const protoLoader = require('@grpc/proto-loader')

const definition = protoLoader.loadSync(path.join(__dirname, 'compiler.proto'), { defaults: true })
const { Compiler } = grpc.loadPackageDefinition(definition).riscvcourse.compiler.v1
const endpointPath = '/riscvcourse.compiler.v1.Compiler/Compile'
let client
let clientUrl

function compileAsm(url, request) {
  if (url !== clientUrl) {
    const endpoint = new URL(url)
    if (!['https:', 'http:'].includes(endpoint.protocol) ||
        !['/', endpointPath].includes(endpoint.pathname) || endpoint.username ||
        endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error('Invalid ASM_COMPILER_URL')
    }
    const tls = endpoint.protocol === 'https:'
    const address = `${endpoint.hostname}:${endpoint.port || (tls ? 443 : 80)}`
    const nextClient = new Compiler(address, tls ? grpc.credentials.createSsl() : grpc.credentials.createInsecure())
    client?.close()
    client = nextClient
    clientUrl = url
  }

  // The ASM service accepts a positive timeout of at most five seconds.
  const timeoutMs = Math.min(5000, Math.max(1, Math.trunc(request.timeout ?? 2000)))
  return new Promise((resolve, reject) => {
    client.compile({ code: request.code, input: request.input ?? '', timeoutMs },
      { deadline: Date.now() + timeoutMs + 2000 }, (error, result) => {
        if (error) reject(error)
        else resolve({ output: result.output, error: result.error })
      })
  })
}

module.exports = { compileAsm }
