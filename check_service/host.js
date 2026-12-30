const { timingSafeEqual } = require('node:crypto')
const http = require('node:http')
const { compileGrpc, callGrpc } = require('./compilerGrpc')
const defaultCheckTimeout = 25_000
const artifactCompilers = {
  c: { service: 'ccpp', language: 1 },
  'c++': { service: 'ccpp', language: 2 },
  'c#': { service: 'csharp' },
  java: { service: 'jvm', language: 1 },
  kotlin: { service: 'jvm', language: 2 },
  php: { service: 'php' },
  js: { service: 'js', language: 1 },
  ts: { service: 'js', language: 2 },
  jn: { service: 'js', language: 3 },
  go: { service: 'go' },
  rust: { service: 'rust' },
}
const codeLanguages = new Set(['riscv', 'asm', 'python3', 'js', 'ts', 'jn', 'java', 'kotlin', 'c', 'c++', 'c#', 'php', 'go', 'rust'])

const env = process.env
const maxBodyBytes = 12 * 1024

function readBody(req, limit = maxBodyBytes) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size > limit) {
        reject(Object.assign(new Error('Request body is too large'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {})
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

async function startServer(handler) {
  const server = http.createServer(async (req, res) => {
    const allowedOrigins = new Set([
      env.FRONTEND_ORIGIN || 'https://riscvcourse.ru',
      'https://www.riscvcourse.ru',
      'http://localhost:5173',
    ])
    const origin = req.headers.origin
    if (origin && allowedOrigins.has(origin)) res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end()
      return
    }
    try {
      const url = new URL(req.url, 'http://check-service')
      const reference = req.method === 'POST' && url.pathname === '/internal/reference'
      if (reference) {
        const expected = Buffer.from(env.INTERNAL_SERVICE_TOKEN || '')
        const actual = Buffer.from(req.headers['x-internal-token'] || '')
        if (!expected.length || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
          res.writeHead(401).end()
          return
        }
      }
      const request = {
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: req.headers,
        body: req.method === 'POST' ? await readBody(req, reference ? 1024 * 1024 : maxBodyBytes) : {},
      }
      const result = reference
        ? { body: await referenceOutputs(request.body) }
        : await handler(request)
      res.writeHead(result.status || 200, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(result.body ?? {}))
    } catch (error) {
      const status = Number(error?.status) || 500
      if (status >= 500) console.error(error.message)
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: status === 500 ? 'Internal check service error' : error.message }))
    }
  })
  server.listen(Number(env.PORT || 3006), '0.0.0.0', () => {
    console.log(`Check Service running on port ${env.PORT || 3006}`)
  })
  return server
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    method: options.method || 'GET',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  const payload = await response.json().catch(() => ({}))
  return response.ok ? payload : { status: response.status, error: payload.error || `Upstream returned ${response.status}` }
}

async function compileCode(url, request) {
  const deadline = request.deadline ?? Date.now() + defaultCheckTimeout
  if (deadline <= Date.now())
    throw Object.assign(new Error('Превышено время проверки всех тестов'), { status: 504 })
  try {
    if (request.language === 'asm') {
      const { output, error } = await compileGrpc('asm', url, { ...request, deadline }, { input: request.input ?? '' })
      return { output, error }
    }
    return await callCompiler(url, { ...request, deadline })
  } catch (cause) {
    if (Date.now() >= deadline)
      throw Object.assign(new Error('Превышено время проверки всех тестов', { cause }), { status: 504 })
    throw Object.assign(new Error('Сервис компиляции недоступен', { cause }), { status: 502 })
  }
}

async function compileArtifact(url, language, code, timeout) {
  if (typeof code !== 'string' || !code.trim())
    throw Object.assign(new Error('Код решения не может быть пустым'), { status: 400 })
  const { service, language: compilerLanguage } = artifactCompilers[language]
  try {
    const result = await compileGrpc(service, url, { code, timeout },
      compilerLanguage === undefined ? {} : { language: compilerLanguage })
    const diagnostics = Array.isArray(result.diagnostics) ? result.diagnostics.join('\n') : result.diagnostics
    return { kind: 'compilation', success: result.success === true, diagnostics: (diagnostics || '').slice(0, 8000) }
  } catch (cause) {
    if (cause.code === 4)
      throw Object.assign(new Error('Время компиляции истекло', { cause }), { status: 504 })
    throw Object.assign(new Error('Сервис компиляции недоступен', { cause }), { status: 502 })
  }
}

function runnerUrl(language) {
  switch (artifactCompilers[language]?.service) {
    case 'ccpp': return env.CCPP_RUNNER_URL
    case 'go': return env.GO_RUNNER_URL
    case 'rust': return env.RUST_RUNNER_URL
    case 'csharp': return env.CSHARP_RUNNER_URL
    case 'js': return env.JS_RUNNER_URL
    case 'jvm': return env.JVM_RUNNER_URL
    case 'php': return env.PHP_RUNNER_URL
  }
}

async function checkWithRunner(language, code, tests, timeout, collect) {
  if (!Array.isArray(tests) || tests.length === 0)
    throw Object.assign(new Error('Для задачи не настроены тесты'), { status: 500 })
  if (typeof code !== 'string' || !code.trim())
    throw Object.assign(new Error('Код решения не может быть пустым'), { status: 400 })
  const { service, language: compilerLanguage } = artifactCompilers[language]
  const label = { ccpp: 'C/C++', csharp: 'C#', go: 'Go', rust: 'Rust', js: 'JS/TS/JunoScript', jvm: 'JVM', php: 'PHP' }[service]
  try {
    const url = runnerUrl(language)
    const languageFields = compilerLanguage === undefined ? {} : { language: compilerLanguage }
    const compileFields = service === 'ccpp' ? { ...languageFields, executable: true } : languageFields
    const compiled = await compileGrpc(service, url, { code, timeout: Math.max(timeout, defaultCheckTimeout) }, compileFields)
    if (!compiled.success) return 'RE'
    let artifact
    switch (service) {
      case 'ccpp':
      case 'go':
      case 'rust':
        if (!compiled.executable?.length) throw new Error(`${label} compiler returned an empty executable`)
        artifact = { executable: compiled.executable }
        break
      case 'csharp':
        if (!compiled.assembly?.length) throw new Error('C# compiler returned an empty assembly')
        artifact = { assembly: compiled.assembly }
        break
      case 'js':
        if (!['commonjs', 'module'].includes(compiled.moduleFormat)) throw new Error('Compiler returned an invalid JavaScript module format')
        artifact = { javascript: compiled.javascript, moduleFormat: compiled.moduleFormat }
        break
      case 'jvm':
        if (!compiled.jar?.length) throw new Error('JVM compiler returned an empty JAR')
        artifact = { ...languageFields, jar: compiled.jar }
        break
      case 'php':
        artifact = { code }
        break
    }
    const deadline = Date.now() + Math.max(defaultCheckTimeout, timeout + 5000)
    for (const test of tests) {
      const result = await callGrpc(service, url, 'run', { timeout, deadline }, {
        ...artifact, input: test.input ?? '',
      })
      if (result.timedOut) return 'TL'
      if (result.error?.length) return 'RE'
      if (collect) collect(result.output)
      else if (String(result.output).trim() !== String(test.output).trim()) return 'WA'
    }
    return 'OK'
  } catch (cause) {
    if (cause.status === 422) throw cause
    const status = cause.code === 4 ? 504 : 502
    throw Object.assign(new Error(status === 504 ? `Время проверки ${label} истекло` : `Исполнитель ${label} недоступен`, { cause }), { status })
  }
}

// Report only protocol/error codes. Raw transport errors can include private URLs.
function referenceFailure(error, language, number) {
  if (![502, 504].includes(error.status)) throw error
  const cause = error.cause
  const code = cause?.cause?.code ?? cause?.code
  let detail = error.message
  if (Number.isInteger(cause?.httpStatus)) {
    detail = 'компилятор вернул HTTP ' + cause.httpStatus
    if (language === 'python3' && cause.httpStatus === 404)
      detail += '. Проверьте приватный адрес и путь Compile в PYTHON_COMPILER_URL'
  } else if (Number.isInteger(code)) {
    detail += ' (gRPC ' + code + ')'
  } else if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,48}$/.test(code)) {
    detail += ' (' + code + ')'
  }
  throw Object.assign(new Error('Эталон ' + language + ', тест №' + number + ' — ' + detail, { cause: error }),
    { status: error.status })
}

// Use the same compiler, time limits and output comparison as student checks.
async function referenceOutputs({ tests, solutions, time_limit_ms } = {}, runtime = module.exports) {
  const fail = message => { throw Object.assign(new Error(message), { status: 422 }) }
  if (!Array.isArray(tests) || !tests.length || tests.some(input => typeof input !== 'string'))
    fail('Добавьте входные данные тестов')
  if (!solutions || typeof solutions !== 'object' || !Object.keys(solutions).length)
    fail('Добавьте эталонное решение')
  const timeout = runtime.timeoutFor(time_limit_ms)
  let expected
  for (const [language, code] of Object.entries(solutions)) {
    if (!codeLanguages.has(language) || typeof code !== 'string' || !code.trim())
      fail('Некорректное эталонное решение')
    if (runtime.isCompileOnly(language)) fail('Для ' + language + ' не настроено выполнение программ')
    const outputs = []
    let size = 0
    const collect = output => {
      if (typeof output !== 'string') fail('Исполнитель не вернул результат')
      size += Buffer.byteLength(output)
      if (size > 1024 * 1024) fail('Общий размер ответов превышает 1 МБ')
      if (expected && output.trim() !== expected[outputs.length].trim())
        fail('Ответ эталона ' + language + ' отличается на тесте №' + (outputs.length + 1))
      outputs.push(output)
    }
    if (runtime.hasRunner(language)) {
      const verdict = await runtime.checkWithRunner(language, code, tests.map(input => ({ input })), timeout, collect)
        .catch(error => referenceFailure(error, language, outputs.length + 1))
      if (verdict !== 'OK') fail('Эталон ' + language + ', тест №' + (outputs.length + 1) + ' — ' + verdict)
    } else {
      const deadline = runtime.checkDeadline(timeout)
      for (const input of tests) {
        const result = await runtime.compileCode(runtime.compilerUrl(language), { language, code, input, timeout, deadline })
          .catch(error => referenceFailure(error, language, outputs.length + 1))
        if (result.error?.trim()) fail('Ошибка эталона ' + language + ' на тесте №' + (outputs.length + 1) + ' — ' + result.error.slice(0, 500))
        collect(result.output)
      }
    }
    if (outputs.length !== tests.length) fail('Получены ответы не на все тесты')
    expected ??= outputs
  }
  return { expected_outputs: expected }
}

async function callCompiler(url, request) {
  const payload = new TextEncoder().encode(JSON.stringify({
    code: request.code,
    input: request.input,
    timeoutMs: request.timeout,
  }))
  const frame = new Uint8Array(5 + payload.length)
  new DataView(frame.buffer).setUint32(1, payload.length)
  frame.set(payload, 5)
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/grpc-web+json', 'X-Grpc-Web': '1' },
    body: frame,
    signal: AbortSignal.timeout(Math.max(1, request.deadline - Date.now())),
  })
  if (!response.ok) throw Object.assign(new Error(`Compiler returned HTTP ${response.status}`), { httpStatus: response.status })

  const buffer = await response.arrayBuffer()
  const view = new DataView(buffer)
  const decoder = new TextDecoder()
  let status = response.headers.get('grpc-status')
  let message = response.headers.get('grpc-message')
  let result
  for (let offset = 0; offset < buffer.byteLength;) {
    if (buffer.byteLength - offset < 5) throw new Error('Incomplete gRPC-Web header')
    const flags = view.getUint8(offset)
    const size = view.getUint32(offset + 1)
    offset += 5
    if (size > buffer.byteLength - offset) throw new Error('Incomplete gRPC-Web response')
    const body = decoder.decode(new Uint8Array(buffer, offset, size))
    offset += size
    if (flags === 0) result = JSON.parse(body)
    if (flags === 128) {
      for (const line of body.split('\r\n')) {
        const separator = line.indexOf(':')
        if (separator < 0) continue
        const value = line.slice(separator + 1).trim()
        if (line.slice(0, separator).toLowerCase() === 'grpc-status') status = value
        if (line.slice(0, separator).toLowerCase() === 'grpc-message') message = value
      }
    }
  }
  if (status !== '0' || !result) throw Object.assign(
    new Error(message ? decodeURIComponent(message) : `gRPC status ${status || '?'}`),
    { code: status && status !== '0' ? Number(status) : 'INVALID_GRPC_RESPONSE' })
  return { output: result.output || '', error: result.error || '' }
}

module.exports = {
  startServer,
  referenceOutputs,
  requestJson,
  compileCode,
  compileArtifact,
  checkWithRunner,
  hasRunner: language => Boolean(runnerUrl(language)),
  isCompileOnly: language => Object.hasOwn(artifactCompilers, language) && !runnerUrl(language),
  checkDeadline: timeout =>
    Date.now() + (timeout > defaultCheckTimeout ? timeout + 2000 : defaultCheckTimeout),
  allowsCodeLanguage: (languages, language = 'riscv') =>
    codeLanguages.has(language) &&
    (!Array.isArray(languages) || languages.length === 0 || languages.includes(language)),
  contestUrl: () => env.CONTEST_SERVICE_URL || 'http://contest-service:3002',
  submissionUrl: () => env.SUBMISSION_SERVICE_URL || 'http://submission-service:3004',
  compilerUrl: (language = 'riscv') => {
    if (language === 'python3')
      return env.PYTHON_COMPILER_URL || 'https://python.riscvcourse.ru/riscvcourse.compiler.v1.Compiler/Compile'
    if (language === 'riscv')
      return env.COMPILER_URL || 'https://riscv.riscvcourse.ru/riscvcourse.compiler.v1.Compiler/Compile'
    if (language === 'asm')
      return env.ASM_COMPILER_URL || 'https://asm.riscvcourse.ru/riscvcourse.compiler.v1.Compiler/Compile'
    if (language === 'c' || language === 'c++')
      return env.CCPP_COMPILER_URL || 'https://ccpp.riscvcourse.ru/riscvcourse.ccpp.v1.Compiler/Compile'
    if (language === 'c#')
      return env.CSHARP_COMPILER_URL || 'https://cs.riscvcourse.ru/riscvcourse.csharp.v1.Compiler/Compile'
    if (language === 'java' || language === 'kotlin')
      return env.JVM_COMPILER_URL || 'https://java.riscvcourse.ru/riscvcourse.jvm.v1.Compiler/Compile'
    if (language === 'php')
      return env.PHP_COMPILER_URL || 'https://php.riscvcourse.ru/riscvcourse.php.v1.Compiler/Compile'
    if (language === 'js' || language === 'ts' || language === 'jn')
      return env.JS_COMPILER_URL || 'https://js.riscvcourse.ru/riscvcourse.js.v1.Compiler/Compile'
    if (language === 'go')
      return env.GO_COMPILER_URL || 'https://go.riscvcourse.ru/riscvcourse.go.v1.Compiler/Compile'
    if (language === 'rust')
      return env.RUST_COMPILER_URL || 'https://rust.riscvcourse.ru/riscvcourse.rust.v1.Compiler/Compile'
    return ''
  },
  internalToken: () => env.INTERNAL_SERVICE_TOKEN || '',
  encode: encodeURIComponent,
  trim: value => String(value ?? '').trim(),
  timeoutFor: value => {
    const timeout = value ?? defaultCheckTimeout
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 60_000)
      throw Object.assign(new Error('Лимит времени задачи должен быть от 1 до 60000 мс'), { status: 422 })
    return timeout
  },
  isExpired: value => Date.now() > Date.parse(value),
  correctAnswerNumbers: answers => answers.flatMap((answer, index) => answer.is_correct ? [index] : []),
  sameNumberSet: (left, right) => Array.isArray(left) && left.length === right.length && [...left].sort((a, b) => a - b).every((value, index) => value === right[index]),
  hasTrimmedAnswer: (answers, answer) => Array.isArray(answers) && answers.some(value => String(value).trim() === String(answer ?? '').trim()),
  submissionText: (body, task) => {
    if (body.answer != null) return body.answer
    if (body.answerNumber != null) return task.task_data.answers[body.answerNumber]
    return (body.answers || []).map(index => task.task_data.answers[index]?.answer).filter(value => value != null)
  },
  withVerdict: (submission, verdict, points) => ({ ...submission, verdict, ...(points == null ? {} : { points }) }),
}
