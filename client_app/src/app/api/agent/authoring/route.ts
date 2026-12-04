import { jwtDecode } from 'jwt-decode'
import { NextResponse } from 'next/server'

const error = (detail: string, status: number) => NextResponse.json({ detail }, { status })

export async function POST(request: Request) {
    const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
    if (!token) return error('Войдите в аккаунт.', 401)
    const upstream = process.env.AGENT_API_UPSTREAM
    const secret = process.env.AGENT_INTERNAL_SERVICE_TOKEN
    if (!upstream || !secret) return error('Agent Service не настроен.', 503)

    const text = await request.text()
    if (Buffer.byteLength(text) > 30_000) return error('Запрос слишком большой.', 413)
    let claims: { sub?: string; realm_access?: { roles?: string[] } }
    try {
        claims = jwtDecode(token)
    } catch {
        return error('Недействительная сессия.', 401)
    }
    try {
        const userinfo = process.env.AGENT_KEYCLOAK_USERINFO_URL ??
            'https://auth.riscvcourse.ru/realms/riscvcourse/protocol/openid-connect/userinfo'
        const identity = await fetch(userinfo, {
            headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(5000),
        })
        if (!identity.ok) return error('Не удалось подтвердить сессию.', identity.status === 401 ? 401 : 502)
        const user = await identity.json()
        if (!claims.sub || user.sub !== claims.sub || !Array.isArray(claims.realm_access?.roles)
            || !claims.realm_access.roles.includes('teacher')) {
            return error('Генерация доступна преподавателям.', 403)
        }

        const response = await fetch(new URL('api/internal/authoring/draft/', upstream.replace(/\/?$/, '/')), {
            method: 'POST', body: text, redirect: 'error', signal: AbortSignal.timeout(25000),
            headers: { Authorization: `Service ${secret}`, 'Content-Type': 'application/json' },
        })
        return NextResponse.json(await response.json(), { status: response.status })
    } catch {
        return error('Не удалось получить ответ от Agent Service.', 502)
    }
}
