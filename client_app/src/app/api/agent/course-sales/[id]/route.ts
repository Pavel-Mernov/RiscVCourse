import { NextResponse } from 'next/server'

type Context = { params: Promise<{ id: string }> }
const error = (detail: string, status: number) => NextResponse.json({ detail }, { status })

async function proxy(request: Request, context: Context) {
  const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!token) return error('Войдите в аккаунт.', 401)
  const { id } = await context.params
  if (!/^[a-z0-9_-]{1,96}$/i.test(id)) return error('Некорректный ID курса.', 400)
  const contestApi = process.env.AGENT_CONTEST_API ?? 'http://contest-service:3002/api'
  const agentApi = process.env.AGENT_API_UPSTREAM
  const serviceToken = process.env.AGENT_INTERNAL_SERVICE_TOKEN
  if (!agentApi || !serviceToken) return error('Управление продажами не настроено.', 503)
  try {
    const access = await fetch(new URL('authoring/access', contestApi.replace(/\/?$/, '/')), {
      headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(5000),
    })
    if (access.status === 401) return error('Сессия недействительна.', 401)
    if (access.status === 403) return error('Управление доступно преподавателям.', 403)
    if (access.status !== 204) return error('Сервис курсов недоступен.', 502)

    const courseResponse = await fetch(new URL(`contests/${encodeURIComponent(id)}`, contestApi.replace(/\/?$/, '/')), {
      redirect: 'error', signal: AbortSignal.timeout(5000),
    })
    if (!courseResponse.ok) return error('Курс не найден.', courseResponse.status === 404 ? 404 : 502)
    const course = await courseResponse.json()
    if (course.paid_access !== true) {
      if (request.method === 'GET') {
        return NextResponse.json({ configured: false, active: false, amount: null, currency: 'RUB', days: 30, paid_access: false })
      }
      return error('Продажи доступны только для платного курса.', 409)
    }

    const body = request.method === 'PUT' ? await request.json() : undefined
    const upstream = await fetch(new URL(`api/internal/authoring/courses/${encodeURIComponent(id)}/sales/`, agentApi.replace(/\/?$/, '/')), {
      method: request.method,
      headers: { Authorization: `Service ${serviceToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify({ ...body, name: course.title, description: course.description ?? '' }) : undefined,
      redirect: 'error', signal: AbortSignal.timeout(10000), cache: 'no-store',
    })
    const data = await upstream.json()
    return NextResponse.json({ ...data, paid_access: true }, { status: upstream.status })
  } catch {
    return error('Не удалось изменить состояние продаж.', 502)
  }
}

export const GET = proxy
export const PUT = proxy
