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
    let checkingAccess = true
    try {
        const contestApi = process.env.AGENT_CONTEST_API ?? 'http://contest-service:3002/api'
        const access = await fetch(new URL('authoring/access', contestApi.replace(/\/?$/, '/')), {
            headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(5000),
        })
        if (access.status === 401) return error('Сессия недействительна. Войдите снова.', 401)
        if (access.status === 403) return error('Генерация доступна преподавателям.', 403)
        if (access.status !== 204) return error('Не удалось проверить доступ через сервис курсов.', 502)

        checkingAccess = false
        const response = await fetch(new URL('api/internal/authoring/draft/', upstream.replace(/\/?$/, '/')), {
            // Allow the agent's 150 s deadline to return a useful error first.
            method: 'POST', body: text, redirect: 'error', signal: AbortSignal.timeout(165_000),
            headers: { Authorization: `Service ${secret}`, 'Content-Type': 'application/json' },
        })
        if (response.status === 401 || response.status === 403) {
            return error('Agent Service не подтвердил сервисную авторизацию.', 502)
        }
        return NextResponse.json(await response.json(), { status: response.status })
    } catch (cause) {
        const timedOut = cause instanceof Error && cause.name === 'TimeoutError'
        if (checkingAccess) return timedOut
            ? error('Сервис курсов не успел проверить права доступа. Повторите запрос.', 504)
            : error('Не удалось подключиться к сервису курсов для проверки прав доступа.', 502)
        if (timedOut) return error('Сервис генерации не ответил вовремя. Попробуйте разбить запрос на части.', 504)
        if (cause instanceof SyntaxError) return error('Сервис генерации вернул ответ в неверном формате.', 502)
        return error('Не удалось подключиться к сервису генерации. Повторите запрос позже.', 502)
    }
}
