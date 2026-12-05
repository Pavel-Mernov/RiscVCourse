import { NextResponse } from 'next/server'

const courseId = "[a-z0-9_-]{1,96}"
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const read = new RegExp(`^(courses|courses/${courseId}/access|tariffs|offers|orders|orders/${uuid}|payments|licenses|v1/reminders|goals/[0-9]+(?:/explanation)?|agents/(?:goals|tasks|actions|orders/${uuid}/evidence|pricing/(?:catalog|policy))|analytics/(?:overview|cohorts|recovery))$`, 'i')
const write = new RegExp(`^(offers/${uuid}/(?:accept|decline)|course-advisor|courses/${courseId}/(?:select|recommend)|tariffs/[a-z0-9_-]{1,40}/select|commerce/impressions|agents/pricing/preview)$`, 'i')
const patch = /^agents\/(?:goals\/[0-9]+|pricing\/policy)$/
const put = /^agents\/pricing\/catalog\/[a-z0-9_-]{1,40}$/i

type Context = { params: Promise<{ path: string[] }> }

async function proxy(request: Request, { params }: Context) {
  const path = (await params).path.join('/')
  const allowed = request.method === 'GET' ? read : request.method === 'POST' ? write : request.method === 'PUT' ? put : patch
  if (!allowed.test(path)) return NextResponse.json({ detail: 'Маршрут не найден.' }, { status: 404 })

  const authorization = request.headers.get('authorization')
  const publicCatalog = request.method === 'GET' && path === 'courses'
  if (!publicCatalog && (!authorization || !/^Bearer [^\s]+$/i.test(authorization))) {
    return NextResponse.json({ detail: 'Войдите в аккаунт.' }, { status: 401 })
  }

  const upstream = process.env.AGENT_API_UPSTREAM
  if (!upstream) return NextResponse.json({ detail: 'Agent Service не подключён.' }, { status: 503 })

  try {
    const url = new URL(`api/${path}/`, upstream.replace(/\/?$/, '/'))
    url.search = new URL(request.url).search
    const body = request.method === 'GET' ? undefined : await request.text()
    if (body && body.length > 16384) return NextResponse.json({ detail: 'Запрос слишком большой.' }, { status: 413 })
    const response = await fetch(url, {
      method: request.method,
      headers: { ...(!publicCatalog && authorization ? { Authorization: authorization } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(path === 'course-advisor' ? 35000 : 10000),
    })
    if (response.status >= 300 && response.status < 400) {
      return NextResponse.json({ detail: 'Agent Service вернул неожиданный ответ.' }, { status: 502 })
    }
    if (response.status === 204) return new Response(null, { status: 204 })
    const data = await response.json()
    return NextResponse.json(data, { status: response.status, headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ detail: 'Agent Service недоступен.' }, { status: 502 })
  }
}

export const GET = proxy
export const POST = proxy
export const PATCH = proxy
export const PUT = proxy
