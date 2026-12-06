import { afterEach, expect, it, vi } from 'vitest'
import { POST } from './route'

const context = { params: Promise.resolve({ id: 'return-address' }) }
const secret = 'g'.repeat(32)

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('checks the lesson entitlement before forwarding the public task and learner context', async () => {
  vi.stubEnv('AGENT_API_UPSTREAM', 'http://bravo:8000')
  vi.stubEnv('AGENT_CONTEST_API', 'http://contests:3002/api')
  vi.stubEnv('AGENT_INTERNAL_SERVICE_TOKEN', secret)
  const task = { id: 'return-address', name: 'Возврат', text: 'Условие из каталога', answer_type: 'code' }
  const question = { question: 'Куда записывается адрес возврата?', code: 'jal ra, inner',
    task: { title: 'Подменённое задание' }, hidden_tests: ['untrusted'] }
  let denied = true
  const fetcher = vi.fn(async (target: URL, init: RequestInit) => {
    if (target.hostname === 'contests') {
      expect(target.href).toBe('http://contests:3002/api/tasks/return-address')
      expect(init.headers).toEqual({ Authorization: 'Bearer learner' })
      return denied ? new Response(null, { status: 403 }) : Response.json({
        ...task, task_data: { correct_answer: 'SECRET', tests: ['SECRET'] },
      })
    }
    expect(target.href).toBe('http://bravo:8000/api/internal/task-tutor/')
    expect(init.headers).toMatchObject({ Authorization: 'Bearer learner', 'X-Tutor-Gateway': secret })
    expect(JSON.parse(String(init.body))).toEqual({
      question: question.question, code: question.code,
      task: { title: task.name, statement: task.text, type: task.answer_type },
    })
    return Response.json({ hint: 'Проверьте регистр ra.', sources: [] })
  })
  vi.stubGlobal('fetch', fetcher)
  const send = (authenticated = true) => POST(new Request('http://localhost/api/agent/tasks/return-address/tutor', {
    method: 'POST', headers: authenticated ? { Authorization: 'Bearer learner' } : {},
    body: JSON.stringify(question),
  }), context)

  expect((await send(false)).status).toBe(401)
  expect(fetcher).not.toHaveBeenCalled()
  expect((await send()).status).toBe(403)
  expect(fetcher).toHaveBeenCalledTimes(1)
  denied = false
  const reply = await send()
  expect(reply.status).toBe(200)
  expect(await reply.json()).toEqual({ hint: 'Проверьте регистр ra.', sources: [] })
  expect(fetcher).toHaveBeenCalledTimes(3)
})
