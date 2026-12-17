import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'

const error = (detail: string, status: number) => NextResponse.json({ detail }, { status })

export async function POST(request: Request) {
  const authorization = request.headers.get('authorization')
  if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) return error('Войдите в аккаунт.', 401)
  const agent = process.env.AGENT_API_UPSTREAM
  const secret = process.env.AGENT_INTERNAL_SERVICE_TOKEN
  if (!agent || !secret) return error('Передача учебного прогресса не настроена.', 503)

  const body = await request.json().catch(() => null)
  const contestId = body?.contestId
  if (typeof contestId !== 'string' || !/^[a-z0-9_-]{1,96}$/i.test(contestId)) return error('Выберите курс.', 400)

  const budget = body?.budgetRub
  if (budget !== undefined && (typeof budget !== 'string' || !/^\d{1,8}(?:\.\d{1,2})?$/.test(budget))) {
    return error('Укажите бюджет в рублях с точностью до копеек.', 400)
  }
  const preferredTopic = body?.preferredTopic
  if (preferredTopic !== undefined && (budget === undefined || !['memory', 'stack'].includes(preferredTopic))) {
    return error('Выберите тему курса из списка.', 400)
  }
  const windowId = budget === undefined ? null : Math.floor(Date.now() / 3_600_000)
  const kind = budget === undefined ? 'student.progress_updated' : 'student.course_path_requested'

  const signal = AbortSignal.timeout(15000)
  const authenticated = { headers: { Authorization: authorization }, signal, cache: 'no-store' } as const
  try {
    const userinfo = process.env.AGENT_KEYCLOAK_USERINFO_URL ??
      'https://auth.riscvcourse.ru/realms/riscvcourse/protocol/openid-connect/userinfo'
    const identity = await fetch(userinfo, { ...authenticated, redirect: 'error' })
    if (!identity.ok) return error('Не удалось подтвердить сессию.', identity.status === 401 ? 401 : 502)
    const user = await identity.json()
    const email = user.email ?? user.preferred_username
    if (typeof user.sub !== 'string' || typeof email !== 'string') return error('Не удалось определить аккаунт.', 403)

    // Bravo verifies the audience and buyer identity before we send a trusted event.
    const agentUrl = new URL(agent.replace(/\/?$/, '/'))
    const buyer = await fetch(new URL('api/offers/', agentUrl), { ...authenticated, redirect: 'error' })
    if (!buyer.ok) return error('Agent Service не подтвердил доступ покупателя.', buyer.status)

    const contestApi = process.env.AGENT_CONTEST_API ?? 'https://contests.riscvcourse.ru/api'
    const submissionApi = process.env.AGENT_SUBMISSION_API ?? 'https://submission.riscvcourse.ru/api'
    const response = await fetch(`${contestApi}/contests/${contestId}/tasks`, authenticated)
    if (!response.ok) return error('Не удалось получить задания курса.', response.status)
    const tasks: { id: string; answer_type?: string | null }[] = await response.json()
    const assignedTasks = tasks.filter(task => task.answer_type && task.answer_type !== 'theory')
    if (!assignedTasks.length) return error('В курсе нет заданий с проверкой.', 422)
    if (assignedTasks.length > 100) return error('Курс слишком большой для запроса рекомендации.', 422)

    let completed = 0
    let attempts = 0
    for (let offset = 0; offset < assignedTasks.length; offset += 8) {
      await Promise.all(assignedTasks.slice(offset, offset + 8).map(async task => {
        const query = new URLSearchParams({ taskId: task.id, userId: email })
        const submissions = await fetch(`${submissionApi}/submissions?${query}`, { signal, cache: 'no-store' })
        if (!submissions.ok) throw new Error('Submissions unavailable')
        const rows: { verdict?: string }[] = await submissions.json()
        attempts += rows.length
        if (rows.some(row => row.verdict === 'OK')) completed++
      }))
    }
    const payload = {
      contest_id: contestId, assigned: assignedTasks.length, completed, attempts,
      ...(budget === undefined ? {} : { budget_rub: Number(budget).toFixed(2) }),
      ...(preferredTopic === undefined ? {} : { preferred_topic: preferredTopic }),
    }
    const key = createHash('sha256').update(JSON.stringify([user.sub, kind, payload, windowId])).digest('hex')
    const event = await fetch(new URL('api/internal/events/', agentUrl), {
      method: 'POST', signal, redirect: 'error',
      headers: { Authorization: `Service ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, kind, subject: user.sub, payload }),
    })
    if (!event.ok) return error('Agent Service не принял учебное событие.', event.status)
    return NextResponse.json(await event.json(), { status: 202 })
  } catch {
    return error('Не удалось отправить учебный прогресс.', 502)
  }
}
