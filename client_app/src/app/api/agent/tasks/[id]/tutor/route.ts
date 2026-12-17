import { NextResponse } from 'next/server'

const error = (detail: string, status: number) => NextResponse.json({ detail }, { status })

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const authorization = request.headers.get('authorization')
  if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) return error('Войдите в аккаунт.', 401)
  const { id } = await context.params
  if (!/^[a-z0-9_-]{1,96}$/i.test(id)) return error('Задание не найдено.', 404)
  const upstream = process.env.AGENT_API_UPSTREAM
  const secret = process.env.AGENT_INTERNAL_SERVICE_TOKEN
  if (!upstream || !secret || secret.length < 32) return error('ИИ-наставник не настроен.', 503)

  let input
  try {
    const text = await request.text()
    if (Buffer.byteLength(text) > 34000) return error('Запрос слишком большой.', 413)
    input = JSON.parse(text)
    if (!input || typeof input !== 'object' || Array.isArray(input)) return error('Укажите вопрос.', 400)
  } catch {
    return error('Запрос не удалось прочитать.', 400)
  }

  try {
    const contest = process.env.AGENT_CONTEST_API ?? 'http://contest-service:3002/api'
    const taskResponse = await fetch(new URL(`tasks/${id}`, contest.replace(/\/?$/, '/')), {
      headers: { Authorization: authorization }, signal: AbortSignal.timeout(8000), redirect: 'error', cache: 'no-store',
    })
    if ([401, 403, 404].includes(taskResponse.status)) {
      return error('Задание недоступно для этой учётной записи.', taskResponse.status)
    }
    if (!taskResponse.ok) return error('Сервис заданий временно недоступен.', 503)
    const task = await taskResponse.json()
    if (task.id !== id || typeof task.text !== 'string' || typeof task.name !== 'string' ||
        (task.answer_type != null && typeof task.answer_type !== 'string')) {
      return error('Не удалось получить условие задания.', 502)
    }
    const response = await fetch(new URL('api/internal/task-tutor/', upstream.replace(/\/?$/, '/')), {
      method: 'POST', signal: AbortSignal.timeout(20000), redirect: 'error', cache: 'no-store',
      headers: { Authorization: authorization, 'X-Tutor-Gateway': secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: input.question, code: input.code, language: input.language, verdict: input.verdict,
        previous_question: input.previous_question, previous_hint: input.previous_hint,
        task: {
          title: task.name.slice(0, 240), statement: task.text.slice(0, 6500),
          ...(task.answer_type ? { type: task.answer_type } : {}),
        },
      }),
    })
    return NextResponse.json(await response.json(), { status: response.status, headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return error('Не удалось получить подсказку. Попробуйте ещё раз.', 502)
  }
}
