import { NextResponse } from 'next/server'
import type { Contest } from '../../../../types/types'

const error = (detail: string, status: number) => NextResponse.json({ detail }, { status })

type Access = { response: NextResponse } | { authorization: string; contestApi: string }

async function authorize(request: Request): Promise<Access> {
  const authorization = request.headers.get('authorization') ?? ''
  if (!/^Bearer [^\s]+$/i.test(authorization)) return { response: error('Войдите в аккаунт.', 401) }
  const contestApi = process.env.AGENT_CONTEST_API ?? 'http://contest-service:3002/api'
  try {
    const response = await fetch(new URL('authoring/access', contestApi.replace(/\/?$/, '/')), {
      headers: { authorization }, redirect: 'error', signal: AbortSignal.timeout(5000),
    })
    if (response.status === 401) return { response: error('Сессия недействительна.', 401) }
    if (response.status === 403) return { response: error('Доступ разрешён преподавателям.', 403) }
    if (response.status !== 204) return { response: error('Не удалось проверить права доступа.', 502) }
    return { authorization, contestApi }
  } catch {
    return { response: error('Сервис курсов недоступен.', 502) }
  }
}

function deltaRequest(path: string, init?: RequestInit) {
  const upstream = process.env.DELTA_API_UPSTREAM
  const token = process.env.DELTA_SERVICE_TOKEN
  if (!upstream || !token) return undefined
  return fetch(new URL(path, upstream.replace(/\/?$/, '/')), {
    ...init, redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { ...init?.headers, Authorization: `Service ${token}` },
  })
}

export async function GET(request: Request) {
  const access = await authorize(request)
  if ('response' in access) return access.response
  const localRequest = deltaRequest('courses')
  if (!localRequest) return error('Локальная база Delta не настроена.', 503)
  try {
    const [source, local] = await Promise.all([
      fetch(new URL('contests', access.contestApi.replace(/\/?$/, '/')), {
        redirect: 'error', signal: AbortSignal.timeout(5000),
      }),
      localRequest,
    ])
    if (!source.ok || !local.ok) return error('Не удалось загрузить базы курсов.', 502)
    return NextResponse.json({ source: await source.json(), local: await local.json() })
  } catch {
    return error('Не удалось загрузить базы курсов.', 502)
  }
}

export async function POST(request: Request) {
  const access = await authorize(request)
  if ('response' in access) return access.response
  let courseId: string
  try {
    const body = await request.json()
    courseId = typeof body?.courseId === 'string' ? body.courseId : ''
    if (!courseId || courseId.length > 128) throw new Error()
  } catch {
    return error('Некорректный ID курса.', 400)
  }
  try {
    const source = await fetch(new URL(`contests/${encodeURIComponent(courseId)}`, access.contestApi.replace(/\/?$/, '/')), {
      redirect: 'error', signal: AbortSignal.timeout(5000),
    })
    if (source.status === 404) return error('Курс отсутствует в общей базе.', 404)
    if (!source.ok) return error('Не удалось получить курс из общей базы.', 502)
    const course = await source.json() as Contest
    const saved = deltaRequest(`courses/${encodeURIComponent(courseId)}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(course),
    })
    if (!saved) return error('Локальная база Delta не настроена.', 503)
    const response = await saved
    if (!response.ok) return error('Не удалось добавить курс в локальную базу.', 502)
    return NextResponse.json(await response.json())
  } catch {
    return error('Не удалось добавить курс в локальную базу.', 502)
  }
}

export async function DELETE(request: Request) {
  const access = await authorize(request)
  if ('response' in access) return access.response
  const courseId = new URL(request.url).searchParams.get('courseId') ?? ''
  if (!courseId || courseId.length > 128) return error('Некорректный ID курса.', 400)
  try {
    const removed = deltaRequest(`courses/${encodeURIComponent(courseId)}`, { method: 'DELETE' })
    if (!removed) return error('Локальная база Delta не настроена.', 503)
    const response = await removed
    if (response.status === 404) return error('Курс уже отсутствует в локальной базе.', 404)
    if (!response.ok) return error('Не удалось удалить курс из локальной базы.', 502)
    return NextResponse.json({ removed: true })
  } catch {
    return error('Не удалось удалить курс из локальной базы.', 502)
  }
}
