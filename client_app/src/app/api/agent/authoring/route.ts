import { NextResponse } from 'next/server'

const error = (detail: string, status: number) => NextResponse.json({ detail }, { status })

export async function POST(request: Request) {
    const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
    if (!token) return error('Войдите в аккаунт.', 401)
    const upstream = process.env.AGENT_API_UPSTREAM
    const secret = process.env.AGENT_INTERNAL_SERVICE_TOKEN
    if (!upstream || !secret) return error('Agent Service не настроен.', 503)

    const text = await request.text()
    if (Buffer.byteLength(text) > 2 * 1024 * 1024) return error('Запрос слишком большой.', 413)
    try {
        const contestApi = process.env.AGENT_CONTEST_API ?? 'http://contest-service:3002/api'
        const access = await fetch(new URL('authoring/access', contestApi.replace(/\/?$/, '/')), {
            headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(5000),
        })
        if (access.status === 401) return error('Сессия недействительна. Войдите снова.', 401)
        if (access.status === 403) return error('Генерация доступна преподавателям.', 403)
        if (access.status !== 204) return error('Не удалось проверить доступ через сервис курсов.', 502)

        const response = await fetch(new URL('api/internal/authoring/draft/', upstream.replace(/\/?$/, '/')), {
            method: 'POST', body: text, redirect: 'error', signal: AbortSignal.timeout(25000),
            headers: { Authorization: `Service ${secret}`, 'Content-Type': 'application/json' },
        })
        if (response.status === 401 || response.status === 403) {
            return error('Agent Service не подтвердил сервисную авторизацию.', 502)
        }
        return NextResponse.json(await response.json(), { status: response.status })
    } catch {
        return error('Не удалось получить ответ от Agent Service.', 502)
    }
}
