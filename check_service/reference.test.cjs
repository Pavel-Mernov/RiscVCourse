const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const host = require('./host')

const task = { tests: ['', 'x'], solutions: { python3: 'echo' }, time_limit_ms: 500 }
const runtime = {
  ...host,
  compileCode: async (_, { input }) => ({ output: input, error: '' }),
  hasRunner: language => language === 'c',
  isCompileOnly: language => language === 'java',
  checkWithRunner: async (language, code, tests, timeout, collect) => {
    assert.equal(language, 'c')
    assert.equal(timeout, 500)
    for (const { input } of tests) collect(input + '\n')
    return 'OK'
  },
}

test('preserves empty stdin/stdout and checks runner agreement with student whitespace rules', async () => {
  const result = await host.referenceOutputs({ ...task, solutions: { python3: 'echo', c: 'echo' } }, runtime)
  assert.deepEqual(result, { expected_outputs: ['', 'x'] })
})

test('does not return partial answers for inconsistent references or failed executions', async () => {
  await assert.rejects(host.referenceOutputs({ ...task, solutions: { python3: 'echo', c: 'other' } }, {
    ...runtime, checkWithRunner: async (...args) => { args[4](''); args[4]('wrong') },
  }), /№2/)
  await assert.rejects(host.referenceOutputs(task, {
    ...runtime, compileCode: async () => ({ error: 'compile failed' }),
  }), /№1/)
  await assert.rejects(host.referenceOutputs({ ...task, solutions: { c: 'timeout' } }, {
    ...runtime, checkWithRunner: async () => 'TL',
  }), /TL/)
  await assert.rejects(host.referenceOutputs({ ...task, solutions: { java: 'build' } }, runtime), /не настроено/)
  await assert.rejects(host.referenceOutputs({ ...task, tests: [] }, runtime), /входные данные/)
})

test('reference errors identify the failing compiler and test without leaking transport details', async t => {
  const send = t.mock.method(global, 'fetch', async () => new Response(null, { status: 404 }))
  await assert.rejects(host.referenceOutputs(task), { status: 502, message: /python3.*№1.*HTTP 404.*PYTHON_COMPILER_URL/ })
  send.mock.mockImplementation(async () => {
    throw new TypeError('private endpoint', { cause: Object.assign(new Error('secret'), { code: 'ECONNREFUSED' }) })
  })
  await assert.rejects(host.referenceOutputs(task), error =>
    error.status === 502 && /python3.*№1.*ECONNREFUSED/.test(error.message) && !/secret|private/.test(error.message))
  send.mock.mockImplementation(async () => new Response(null, { headers: { 'grpc-status': '8' } }))
  await assert.rejects(host.referenceOutputs(task), { status: 502, message: /python3.*№1.*gRPC 8/ })
  await assert.rejects(host.referenceOutputs(task, { ...runtime, compileCode: async (_, { input }) => {
    if (input) throw Object.assign(new Error('timeout'), { status: 504 })
    return { output: '' }
  } }), { status: 504, message: /python3.*№2.*timeout/ })
})

test('only accepts authenticated internal generation requests', async t => {
  for (const [key, value] of Object.entries({ PORT: '0', INTERNAL_SERVICE_TOKEN: 'local-test-token' })) {
    const old = process.env[key]
    process.env[key] = value
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old })
  }
  t.mock.method(host, 'compileCode', runtime.compileCode)
  const server = await host.startServer(() => { throw new Error('Unexpected public request') })
  t.after(() => server.close())
  if (!server.listening) await once(server, 'listening')
  const send = token => fetch('http://127.0.0.1:' + server.address().port + '/internal/reference', {
    method: 'POST', headers: { 'X-Internal-Token': token }, body: JSON.stringify(task),
  })
  assert.equal((await send('invalid')).status, 401)
  assert.equal(host.compileCode.mock.callCount(), 0)
  const response = await send('local-test-token')
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { expected_outputs: ['', 'x'] })
  assert.equal(host.compileCode.mock.callCount(), 2)
})
